# devin-telegram-bot

A Telegram bot that bridges your chats to the [Devin AI](https://devin.ai) API. Talk to Devin from Telegram — create sessions, switch between them, send files, and get Devin's replies streamed back to your Telegram chat.

## Features

- `/new <prompt>` — create a new Devin session
- `/list` — list all sessions the bot has tracked for you
- `/switch <session_id>` — switch the "active" session
- `/current` — show the active session and its live status
- `/url` — get the web URL of the active session
- `/stop` — stop polling the active session (it keeps running in Devin)
- Plain text messages → forwarded to the active session
- Photos & documents → uploaded to Devin attachments and auto-attached to your next message
- Background poller that forwards Devin's replies back to your Telegram chat

## Quick start

### 1. Create a Telegram bot

1. Open [@BotFather](https://t.me/BotFather) in Telegram
2. Run `/newbot`, pick a name and a username (must end with `bot`, e.g. `my_devin_bot`)
3. Copy the **HTTP API token** — this is your `TELEGRAM_BOT_TOKEN`

### 2. Get a Devin API key

1. Go to https://app.devin.ai/settings/api-keys
2. Create a new Personal API Key (`apk_user_*`)
3. Copy it — this is your `DEVIN_API_KEY`

### 3. Find your Telegram user ID

1. Open [@userinfobot](https://t.me/userinfobot) in Telegram and send `/start`
2. Copy the numeric `Id` value
3. This is your `ALLOWED_TELEGRAM_USER_IDS`. **Always set this** — otherwise anyone who finds your bot can burn your Devin ACUs.

### 4. Run locally

```bash
git clone https://github.com/rickyananda/devin-telegram-bot.git
cd devin-telegram-bot
cp .env.example .env
# fill in TELEGRAM_BOT_TOKEN, DEVIN_API_KEY, ALLOWED_TELEGRAM_USER_IDS
npm install
npm run build
npm start
```

For development with hot reload:

```bash
npm run dev
```

### 5. Or run with Docker

```bash
cp .env.example .env  # fill it in
docker compose up -d --build
docker compose logs -f bot
```

## Configuration

All config is via env vars (see [.env.example](.env.example)):

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | yes | — | Bot token from @BotFather |
| `DEVIN_API_KEY` | yes | — | Devin Personal API Key (`apk_user_*`) |
| `ALLOWED_TELEGRAM_USER_IDS` | recommended | empty (open!) | Comma-separated list of allowed Telegram user IDs |
| `DEVIN_API_BASE` | no | `https://api.devin.ai` | Override Devin API base URL |
| `POLL_INTERVAL_SECONDS` | no | `4` | How often to poll Devin for new messages |
| `DB_PATH` | no | `./data/bot.db` | SQLite DB file path |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn`, `error` |

> **Security:** if `ALLOWED_TELEGRAM_USER_IDS` is empty, **anyone** who finds your bot can chat with it and spend your Devin credits. Always set it in production.

## Deployment

### Fly.io (recommended free tier)

```bash
fly launch --no-deploy   # uses included fly.toml
fly secrets set \
  TELEGRAM_BOT_TOKEN=... \
  DEVIN_API_KEY=... \
  ALLOWED_TELEGRAM_USER_IDS=123456789
fly volumes create bot_data --size 1 --region sin
fly deploy
```

### Railway

1. Push this repo to GitHub
2. Create a new Railway project from your repo (it auto-detects the `Dockerfile`)
3. Add a volume mounted at `/app/data`
4. Set the same env vars as above
5. Deploy

### Any VPS

```bash
docker compose up -d --build
```

Make sure the bot stays running (systemd unit, Docker restart policy, or your VPS's process manager).

## How it works

- The bot uses **long-polling** to receive Telegram messages (no public URL needed).
- For each authorized user, the bot tracks their Devin sessions in a local SQLite DB.
- A background poller loop hits `GET /v1/sessions/{id}` every `POLL_INTERVAL_SECONDS` for every session marked as "polling".
- New `devin_message` events (compared to the last seen `event_id`) are forwarded to the Telegram user's chat.
- When a session reaches a terminal status (`finished`, `expired`), polling auto-stops and the bot sends a final status message with the PR URL if there is one.

## API endpoints used (v1)

- `POST /v1/sessions` — create a session
- `GET /v1/sessions/{id}` — fetch session state and messages
- `POST /v1/sessions/{id}/message` — send a message to a session
- `POST /v1/attachments` — upload a file, returns a URL

> The Devin v1 API is officially deprecated but still functional and is by far the simplest to use for personal projects (single Personal API Key, no service users required). When v3 PATs become generally available, migrating is a small change to the API client.

## License

MIT
