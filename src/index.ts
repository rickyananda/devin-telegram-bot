import { Bot } from 'grammy';
import { config } from './config.js';
import { DevinClient } from './devin/client.js';
import { Storage } from './storage/db.js';
import { registerHandlers } from './bot/handlers.js';
import { SessionPoller } from './bot/poller.js';
import { logger } from './logger.js';

async function main(): Promise<void> {
  const storage = new Storage(config.dbPath);
  const devin = new DevinClient({
    apiBase: config.devinApiBase,
    apiKey: config.devinApiKey,
  });
  const bot = new Bot(config.telegramBotToken);

  registerHandlers(bot, {
    devin,
    storage,
    apiBase: config.devinApiBase,
    botToken: config.telegramBotToken,
  });

  await bot.api.setMyCommands([
    { command: 'new', description: 'Bikin session Devin baru' },
    { command: 'list', description: 'List session yang pernah lo bikin' },
    { command: 'switch', description: 'Pindah ke session lain' },
    { command: 'current', description: 'Tampilin session yang lagi aktif' },
    { command: 'url', description: 'Kasih URL session aktif' },
    { command: 'stop', description: 'Stop polling session aktif' },
    { command: 'help', description: 'Tampilin bantuan' },
  ]);

  const poller = new SessionPoller(
    bot,
    devin,
    storage,
    Math.max(1, config.pollIntervalSeconds) * 1000,
  );
  poller.start();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down...');
    poller.stop();
    await bot.stop();
    storage.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  logger.info('Starting Telegram bot...');
  await bot.start({
    drop_pending_updates: true,
    onStart: (info) => {
      logger.info({ username: info.username }, 'Bot started');
    },
  });
}

main().catch((err) => {
  logger.error({ err }, 'Fatal error');
  process.exit(1);
});
