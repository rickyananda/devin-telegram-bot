/**
 * Telegram limits a single text message to 4096 characters.
 * Use a slightly smaller chunk to leave room for prefixes.
 */
const TELEGRAM_MESSAGE_LIMIT = 3800;

/**
 * Split long text into Telegram-safe chunks, preferring to break at newlines.
 */
export function chunkForTelegram(text: string, limit = TELEGRAM_MESSAGE_LIMIT): string[] {
  if (text.length <= limit) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    let cut = remaining.lastIndexOf('\n', limit);
    if (cut < limit / 2) cut = limit;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).replace(/^\n+/, '');
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

export function statusEmoji(statusEnum: string | null | undefined): string {
  switch (statusEnum) {
    case 'working':
      return '🟡';
    case 'blocked':
      return '🟠';
    case 'finished':
      return '🟢';
    case 'expired':
      return '⚫';
    default:
      return '⚪';
  }
}

export function formatSessionSummary(opts: {
  sessionId: string;
  title?: string | null;
  url?: string | null;
  statusEnum?: string | null;
}): string {
  const title = opts.title?.trim() || '(no title)';
  const status = opts.statusEnum ? ` ${statusEmoji(opts.statusEnum)} ${opts.statusEnum}` : '';
  const url = opts.url ? `\n${opts.url}` : '';
  return `${title}${status}\nid: ${opts.sessionId}${url}`;
}
