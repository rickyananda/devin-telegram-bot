import type { Context, MiddlewareFn } from 'grammy';
import { config } from '../config.js';
import { logger } from '../logger.js';

export const authMiddleware: MiddlewareFn<Context> = async (ctx, next) => {
  const userId = ctx.from?.id;
  if (!userId) {
    return; // ignore messages without a sender
  }
  const allowed = config.allowedTelegramUserIds;
  if (allowed.size === 0) {
    logger.warn(
      { userId },
      'ALLOWED_TELEGRAM_USER_IDS is empty — bot is open to everyone. Set it to restrict access.',
    );
    return next();
  }
  if (!allowed.has(userId)) {
    logger.warn({ userId, username: ctx.from?.username }, 'Rejected unauthorized user');
    await ctx.reply(
      `Maaf, lo nggak punya akses ke bot ini.\nTelegram ID lo: ${userId}\n` +
        `Kalo lo adminnya, tambahin ID itu ke ALLOWED_TELEGRAM_USER_IDS.`,
    );
    return;
  }
  return next();
};
