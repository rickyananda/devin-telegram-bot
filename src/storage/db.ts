import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface UserSessionRow {
  telegram_user_id: number;
  devin_session_id: string;
  title: string | null;
  url: string | null;
  created_at: string;
  is_current: number;
  is_polling: number;
  last_event_id: string | null;
  pending_attachment_urls: string | null;
}

export class Storage {
  private readonly db: Database.Database;

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma('journal_mode = WAL');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS user_sessions (
        telegram_user_id INTEGER NOT NULL,
        devin_session_id TEXT NOT NULL,
        title TEXT,
        url TEXT,
        created_at TEXT NOT NULL,
        is_current INTEGER NOT NULL DEFAULT 0,
        is_polling INTEGER NOT NULL DEFAULT 1,
        last_event_id TEXT,
        pending_attachment_urls TEXT,
        PRIMARY KEY (telegram_user_id, devin_session_id)
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_current
        ON user_sessions (telegram_user_id, is_current);

      CREATE INDEX IF NOT EXISTS idx_user_sessions_polling
        ON user_sessions (is_polling);

      CREATE TABLE IF NOT EXISTS user_chats (
        telegram_user_id INTEGER PRIMARY KEY,
        chat_id INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  /** Remember which chat to reply in for a given Telegram user. */
  rememberChat(telegramUserId: number, chatId: number): void {
    this.db
      .prepare(
        `INSERT INTO user_chats (telegram_user_id, chat_id, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(telegram_user_id) DO UPDATE SET
           chat_id = excluded.chat_id,
           updated_at = excluded.updated_at`,
      )
      .run(telegramUserId, chatId);
  }

  getChatId(telegramUserId: number): number | undefined {
    const row = this.db
      .prepare<[number], { chat_id: number }>(
        'SELECT chat_id FROM user_chats WHERE telegram_user_id = ?',
      )
      .get(telegramUserId);
    return row?.chat_id;
  }

  addSession(opts: {
    telegramUserId: number;
    devinSessionId: string;
    title?: string | null;
    url?: string | null;
  }): void {
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE user_sessions SET is_current = 0 WHERE telegram_user_id = ?`,
        )
        .run(opts.telegramUserId);
      this.db
        .prepare(
          `INSERT INTO user_sessions
           (telegram_user_id, devin_session_id, title, url, created_at, is_current, is_polling, last_event_id, pending_attachment_urls)
           VALUES (?, ?, ?, ?, datetime('now'), 1, 1, NULL, NULL)
           ON CONFLICT(telegram_user_id, devin_session_id) DO UPDATE SET
             is_current = 1,
             is_polling = 1,
             title = COALESCE(excluded.title, user_sessions.title),
             url = COALESCE(excluded.url, user_sessions.url)`,
        )
        .run(
          opts.telegramUserId,
          opts.devinSessionId,
          opts.title ?? null,
          opts.url ?? null,
        );
    });
    tx();
  }

  setCurrent(telegramUserId: number, devinSessionId: string): boolean {
    const exists = this.db
      .prepare<[number, string], { c: number }>(
        `SELECT 1 AS c FROM user_sessions WHERE telegram_user_id = ? AND devin_session_id = ?`,
      )
      .get(telegramUserId, devinSessionId);
    if (!exists) return false;
    const tx = this.db.transaction(() => {
      this.db
        .prepare(`UPDATE user_sessions SET is_current = 0 WHERE telegram_user_id = ?`)
        .run(telegramUserId);
      this.db
        .prepare(
          `UPDATE user_sessions SET is_current = 1, is_polling = 1
           WHERE telegram_user_id = ? AND devin_session_id = ?`,
        )
        .run(telegramUserId, devinSessionId);
    });
    tx();
    return true;
  }

  getCurrent(telegramUserId: number): UserSessionRow | undefined {
    return this.db
      .prepare<[number], UserSessionRow>(
        `SELECT * FROM user_sessions WHERE telegram_user_id = ? AND is_current = 1 LIMIT 1`,
      )
      .get(telegramUserId);
  }

  listForUser(telegramUserId: number): UserSessionRow[] {
    return this.db
      .prepare<[number], UserSessionRow>(
        `SELECT * FROM user_sessions WHERE telegram_user_id = ? ORDER BY created_at DESC`,
      )
      .all(telegramUserId);
  }

  listPolling(): UserSessionRow[] {
    return this.db
      .prepare<[], UserSessionRow>(
        `SELECT * FROM user_sessions WHERE is_polling = 1 ORDER BY created_at DESC`,
      )
      .all();
  }

  setLastEventId(
    telegramUserId: number,
    devinSessionId: string,
    eventId: string,
  ): void {
    this.db
      .prepare(
        `UPDATE user_sessions SET last_event_id = ?
         WHERE telegram_user_id = ? AND devin_session_id = ?`,
      )
      .run(eventId, telegramUserId, devinSessionId);
  }

  setPolling(
    telegramUserId: number,
    devinSessionId: string,
    polling: boolean,
  ): void {
    this.db
      .prepare(
        `UPDATE user_sessions SET is_polling = ?
         WHERE telegram_user_id = ? AND devin_session_id = ?`,
      )
      .run(polling ? 1 : 0, telegramUserId, devinSessionId);
  }

  addPendingAttachment(telegramUserId: number, url: string): void {
    const current = this.db
      .prepare<[number], { pending_attachment_urls: string | null }>(
        `SELECT pending_attachment_urls FROM user_sessions
         WHERE telegram_user_id = ? AND is_current = 1 LIMIT 1`,
      )
      .get(telegramUserId);
    if (!current) return;
    const existing = current.pending_attachment_urls
      ? (JSON.parse(current.pending_attachment_urls) as string[])
      : [];
    existing.push(url);
    this.db
      .prepare(
        `UPDATE user_sessions SET pending_attachment_urls = ?
         WHERE telegram_user_id = ? AND is_current = 1`,
      )
      .run(JSON.stringify(existing), telegramUserId);
  }

  takePendingAttachments(telegramUserId: number): string[] {
    const current = this.getCurrent(telegramUserId);
    if (!current || !current.pending_attachment_urls) return [];
    const urls = JSON.parse(current.pending_attachment_urls) as string[];
    this.db
      .prepare(
        `UPDATE user_sessions SET pending_attachment_urls = NULL
         WHERE telegram_user_id = ? AND devin_session_id = ?`,
      )
      .run(telegramUserId, current.devin_session_id);
    return urls;
  }

  close(): void {
    this.db.close();
  }
}
