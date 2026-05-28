import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

function parseAllowedUserIds(raw: string | undefined): Set<number> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n)),
  );
}

export const config = {
  telegramBotToken: required('TELEGRAM_BOT_TOKEN'),
  devinApiKey: required('DEVIN_API_KEY'),
  devinApiBase: optional('DEVIN_API_BASE', 'https://api.devin.ai').replace(/\/+$/, ''),
  allowedTelegramUserIds: parseAllowedUserIds(process.env.ALLOWED_TELEGRAM_USER_IDS),
  pollIntervalSeconds: Number(optional('POLL_INTERVAL_SECONDS', '4')),
  dbPath: optional('DB_PATH', './data/bot.db'),
  logLevel: optional('LOG_LEVEL', 'info'),
} as const;

export type Config = typeof config;
