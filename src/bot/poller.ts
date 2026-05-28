import type { Bot, Context } from 'grammy';
import type { DevinClient } from '../devin/client.js';
import { DevinApiError } from '../devin/client.js';
import type { DevinSessionMessage } from '../devin/types.js';
import { logger } from '../logger.js';
import type { Storage, UserSessionRow } from '../storage/db.js';
import { chunkForTelegram, statusEmoji } from './format.js';

const DEVIN_MESSAGE_TYPES = new Set([
  'devin_message',
  'devin_chat_message',
  'assistant_message',
]);

const TERMINAL_STATUSES = new Set(['finished', 'expired']);

export class SessionPoller {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly bot: Bot<Context>,
    private readonly devin: DevinClient,
    private readonly storage: Storage,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.timer) return;
    logger.info({ intervalMs: this.intervalMs }, 'Session poller started');
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const sessions = this.storage.listPolling();
      for (const row of sessions) {
        try {
          await this.pollSession(row);
        } catch (err) {
          logger.error(
            { err, sessionId: row.devin_session_id, userId: row.telegram_user_id },
            'Error polling session',
          );
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async pollSession(row: UserSessionRow): Promise<void> {
    let session;
    try {
      session = await this.devin.getSession(row.devin_session_id);
    } catch (err) {
      if (err instanceof DevinApiError && err.status === 404) {
        logger.warn({ sessionId: row.devin_session_id }, 'Session not found, disabling polling');
        this.storage.setPolling(row.telegram_user_id, row.devin_session_id, false);
        return;
      }
      throw err;
    }

    const messages = session.messages ?? [];
    const lastSeen = row.last_event_id;
    const newMessages: DevinSessionMessage[] = [];

    if (!lastSeen) {
      // First poll: just record the latest event_id, don't replay history.
      const latest = messages[messages.length - 1];
      if (latest) {
        this.storage.setLastEventId(row.telegram_user_id, row.devin_session_id, latest.event_id);
      }
    } else {
      let foundLast = false;
      for (const msg of messages) {
        if (foundLast) {
          newMessages.push(msg);
        } else if (msg.event_id === lastSeen) {
          foundLast = true;
        }
      }
      if (!foundLast) {
        // last_event_id is gone (history truncated?). Replay last few.
        newMessages.push(...messages.slice(-5));
      }
    }

    const chatId = this.storage.getChatId(row.telegram_user_id);
    if (!chatId) {
      return;
    }

    for (const msg of newMessages) {
      if (!DEVIN_MESSAGE_TYPES.has(msg.type)) {
        this.storage.setLastEventId(row.telegram_user_id, row.devin_session_id, msg.event_id);
        continue;
      }
      const text = msg.message?.trim();
      if (!text) {
        this.storage.setLastEventId(row.telegram_user_id, row.devin_session_id, msg.event_id);
        continue;
      }
      const chunks = chunkForTelegram(text);
      for (const chunk of chunks) {
        await this.bot.api.sendMessage(chatId, chunk);
      }
      this.storage.setLastEventId(row.telegram_user_id, row.devin_session_id, msg.event_id);
    }

    if (
      session.status_enum &&
      TERMINAL_STATUSES.has(session.status_enum) &&
      newMessages.length > 0
    ) {
      const emoji = statusEmoji(session.status_enum);
      const pr = session.pull_request?.url ? `\nPR: ${session.pull_request.url}` : '';
      await this.bot.api.sendMessage(
        chatId,
        `${emoji} Session ${session.status_enum}.${pr}`,
      );
      this.storage.setPolling(row.telegram_user_id, row.devin_session_id, false);
    }
  }
}
