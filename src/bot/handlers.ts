import { Buffer } from 'node:buffer';
import { Bot, type Context, InputFile } from 'grammy';
import type { DevinClient } from '../devin/client.js';
import { DevinApiError } from '../devin/client.js';
import { logger } from '../logger.js';
import type { Storage } from '../storage/db.js';
import { formatSessionSummary } from './format.js';

const HELP_TEXT = [
  'Bot ini bridge antara Telegram dan Devin AI.',
  '',
  'Commands:',
  '/new <prompt> — bikin session Devin baru',
  '/list — list session yang pernah lo bikin',
  '/switch <session_id> — pindah ke session lain',
  '/current — tampilin session yang lagi aktif',
  '/url — kasih URL session aktif (buat lihat di web)',
  '/stop — stop polling untuk session aktif (sessionnya ga di-hapus)',
  '/help — tampilin pesan ini',
  '',
  'Apapun yang lo ketik (yang bukan command) bakal dikirim sebagai pesan ke session aktif.',
  'Lo juga bisa kirim file/foto — bakal di-attach ke pesan berikutnya.',
].join('\n');

interface HandlerDeps {
  devin: DevinClient;
  storage: Storage;
  apiBase: string;
  botToken: string;
}

function rememberUser(ctx: Context, storage: Storage): { userId: number; chatId: number } | null {
  const userId = ctx.from?.id;
  const chatId = ctx.chat?.id;
  if (!userId || !chatId) return null;
  storage.rememberChat(userId, chatId);
  return { userId, chatId };
}

export function registerHandlers(bot: Bot<Context>, deps: HandlerDeps): void {
  const { devin, storage } = deps;

  bot.command('start', async (ctx) => {
    rememberUser(ctx, storage);
    await ctx.reply(HELP_TEXT);
  });

  bot.command('help', async (ctx) => {
    rememberUser(ctx, storage);
    await ctx.reply(HELP_TEXT);
  });

  bot.command('new', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const prompt = ctx.match?.toString().trim();
    if (!prompt) {
      await ctx.reply('Pakai: /new <prompt awal>\nContoh: /new fix the failing tests in src/main.ts');
      return;
    }
    try {
      await ctx.reply('Lagi bikin session...');
      const resp = await devin.createSession({ prompt });
      storage.addSession({
        telegramUserId: ids.userId,
        devinSessionId: resp.session_id,
        title: prompt.slice(0, 80),
        url: resp.url,
      });
      await ctx.reply(
        `Session baru dibikin.\nid: ${resp.session_id}\n${resp.url}\n\nKirim pesan apapun di chat ini buat lanjutin.`,
      );
    } catch (err) {
      logger.error({ err }, 'createSession failed');
      await ctx.reply(`Gagal bikin session: ${(err as Error).message}`);
    }
  });

  bot.command('list', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const sessions = storage.listForUser(ids.userId);
    if (sessions.length === 0) {
      await ctx.reply('Belum ada session. Pakai /new <prompt> buat mulai.');
      return;
    }
    const lines = sessions.slice(0, 20).map((row, i) => {
      const marker = row.is_current ? '➡️' : '  ';
      const polling = row.is_polling ? '' : ' (polling off)';
      const title = row.title ?? '(no title)';
      return `${marker} ${i + 1}. ${title}${polling}\n     ${row.devin_session_id}`;
    });
    await ctx.reply(
      `${lines.join('\n')}\n\nPindah session: /switch <session_id>`,
    );
  });

  bot.command('switch', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const target = ctx.match?.toString().trim();
    if (!target) {
      await ctx.reply('Pakai: /switch <session_id>');
      return;
    }
    const ok = storage.setCurrent(ids.userId, target);
    if (!ok) {
      await ctx.reply(`Session ${target} ga ada di history lo. Pake /list buat lihat session yg ada.`);
      return;
    }
    const current = storage.getCurrent(ids.userId);
    await ctx.reply(
      `Switched.\n${formatSessionSummary({
        sessionId: current!.devin_session_id,
        title: current!.title,
        url: current!.url,
      })}`,
    );
  });

  bot.command('current', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const current = storage.getCurrent(ids.userId);
    if (!current) {
      await ctx.reply('Belum ada session aktif. Pakai /new <prompt> buat mulai.');
      return;
    }
    try {
      const session = await devin.getSession(current.devin_session_id);
      await ctx.reply(
        formatSessionSummary({
          sessionId: current.devin_session_id,
          title: current.title ?? session.title ?? null,
          url: current.url,
          statusEnum: session.status_enum,
        }),
      );
    } catch (err) {
      await ctx.reply(
        formatSessionSummary({
          sessionId: current.devin_session_id,
          title: current.title,
          url: current.url,
        }) + `\n\n(Gagal ambil status: ${(err as Error).message})`,
      );
    }
  });

  bot.command('url', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const current = storage.getCurrent(ids.userId);
    if (!current) {
      await ctx.reply('Belum ada session aktif.');
      return;
    }
    await ctx.reply(current.url ?? `https://app.devin.ai/sessions/${current.devin_session_id.replace(/^devin-/, '')}`);
  });

  bot.command('stop', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const current = storage.getCurrent(ids.userId);
    if (!current) {
      await ctx.reply('Belum ada session aktif.');
      return;
    }
    storage.setPolling(ids.userId, current.devin_session_id, false);
    await ctx.reply(`Polling untuk session ${current.devin_session_id} di-stop. Sessionnya tetap jalan di Devin.`);
  });

  // Handle photos / documents — upload as attachment.
  bot.on(['message:photo', 'message:document'], async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const current = storage.getCurrent(ids.userId);
    if (!current) {
      await ctx.reply('Belum ada session aktif. Pake /new <prompt> dulu.');
      return;
    }

    let fileId: string | undefined;
    let filename = 'attachment';
    if (ctx.message?.document) {
      fileId = ctx.message.document.file_id;
      filename = ctx.message.document.file_name ?? filename;
    } else if (ctx.message?.photo && ctx.message.photo.length > 0) {
      const largest = ctx.message.photo[ctx.message.photo.length - 1];
      fileId = largest.file_id;
      filename = `photo-${largest.file_unique_id}.jpg`;
    }
    if (!fileId) return;

    try {
      const file = await ctx.api.getFile(fileId);
      if (!file.file_path) throw new Error('Telegram file has no path');
      const downloadUrl = `https://api.telegram.org/file/bot${deps.botToken}/${file.file_path}`;
      const res = await fetch(downloadUrl);
      if (!res.ok) throw new Error(`Failed to download file from Telegram: ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const url = await devin.uploadAttachment(filename, buf);
      storage.addPendingAttachment(ids.userId, url);
      const caption = ctx.message?.caption?.trim();
      if (caption) {
        await sendMessageToCurrent(ctx, deps, caption);
      } else {
        await ctx.reply(
          `File ke-upload. Bakal di-attach ke pesan berikutnya.\nLink: ${url}`,
        );
      }
    } catch (err) {
      logger.error({ err }, 'attachment failed');
      await ctx.reply(`Gagal upload attachment: ${(err as Error).message}`);
    }
  });

  // Plain text → send to current Devin session.
  bot.on('message:text', async (ctx) => {
    const ids = rememberUser(ctx, storage);
    if (!ids) return;
    const text = ctx.message.text;
    if (!text || text.startsWith('/')) return;
    await sendMessageToCurrent(ctx, deps, text);
  });

  bot.catch(async (err) => {
    logger.error({ err: err.error }, 'Unhandled bot error');
  });
}

async function sendMessageToCurrent(
  ctx: Context,
  deps: HandlerDeps,
  text: string,
): Promise<void> {
  const userId = ctx.from?.id;
  if (!userId) return;
  const current = deps.storage.getCurrent(userId);
  if (!current) {
    await ctx.reply('Belum ada session aktif. Pake /new <prompt> dulu.');
    return;
  }
  const pendingUrls = deps.storage.takePendingAttachments(userId);
  let payload = text;
  if (pendingUrls.length > 0) {
    const lines = pendingUrls.map((url) => `ATTACHMENT:"${url}"`);
    payload = `${text}\n\n${lines.join('\n')}`;
  }
  try {
    await deps.devin.sendMessage(current.devin_session_id, payload);
    // Indicate to the user that the message was forwarded.
    await ctx.api.sendChatAction(ctx.chat!.id, 'typing');
  } catch (err) {
    if (err instanceof DevinApiError) {
      await ctx.reply(`Gagal kirim ke Devin (${err.status}): ${err.bodyText.slice(0, 200)}`);
    } else {
      await ctx.reply(`Gagal kirim ke Devin: ${(err as Error).message}`);
    }
  }
}

// Re-export InputFile for compatibility (not used elsewhere yet).
export { InputFile };
