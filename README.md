# Multipurpose Discord Bot

An all-in-one, modular Discord bot written in TypeScript using **discord.js v14**. Six feature-rich modules ship out of the box — moderation, leveling, economy, auto roles, welcome/auto, and utilities — and everything is configurable per-guild through YAML files, SQLite overrides, or in-Discord slash commands.

> "Like every bot in one."

---

## Table of Contents

- [Features](#features)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Commands Reference](#commands-reference)
- [Module Reference](#module-reference)
- [Deploying](#deploying)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Project Structure](#project-structure)

---

## Features

- ✅ **Slash commands only** — modern Discord interface, autocomplete, ephemeral replies
- ✅ **6 modules** that can be toggled per-guild:
  - **Moderation** — ban, kick, mute (timeout), warn, clear, lock, slowmode, automod (word filter + spam), raid protection
  - **Leveling** — XP per message, level-up roles, leaderboards, rank cards
  - **Economy** — coins, daily rewards, payments, shop with role rewards
  - **Auto Roles** — auto-assign on join, reaction-role menus
  - **Welcome & Auto** — welcome/leave messages, server logging, starboard, auto-voice channels
  - **Utilities** — reminders, polls, giveaways, server/user info, avatar, ping, help
  - **Config Dashboard** — `/config` command to manage everything in-Discord
- ✅ **3-layer configuration**:
  1. `configs/defaults.yaml` (built-in defaults)
  2. `configs/guilds/<guildId>.yaml` (per-guild file overrides)
  3. SQLite per-guild overrides set via `/config` (highest precedence)
- ✅ **SQLite** database (zero-config, single file) — easy backup
- ✅ **Both** local systemd and Docker deployment supported
- ✅ **TypeScript** — strict mode, full type safety
- ✅ **Modular architecture** — drop in a new module file and it auto-loads

---

## Quick Start

### Prerequisites

- **Node.js 18+** (Node 20 LTS recommended)
- A Discord application with a bot token — get one at <https://discord.com/developers/applications>

### 1. Get the code

```bash
git clone <your-repo-url> multipurpose-discord-bot
cd multipurpose-discord-bot
```

### 2. Run the setup script

```bash
bash scripts/setup.sh
```

This will:
- Install npm dependencies
- Compile TypeScript to `dist/`
- Create `data/`, `logs/`, and `configs/guilds/` directories
- Copy `.env.example` to `.env` (if it doesn't exist)

### 3. Create your Discord application

1. Go to <https://discord.com/developers/applications>
2. Click **New Application** → give it a name
3. Open the **Bot** tab → click **Add Bot** → copy the **Token**
4. Open the **OAuth2 → General** tab → copy the **Client ID**
5. Open the **OAuth2 → URL Generator** tab:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: at minimum — `Manage Roles`, `Kick Members`, `Ban Members`, `Manage Messages`, `Manage Channels`, `Read Message History`, `Send Messages`, `Embed Links`, `Add Reactions`, `Moderate Members`, `View Audit Log`, `Connect`, `Speak`
6. Open the generated URL in your browser to invite the bot to your server

### 4. Configure environment

Edit `.env`:

```bash
DISCORD_TOKEN=your-bot-token-here
DISCORD_CLIENT_ID=your-application-id-here

# Optional: register slash commands instantly to a single guild for testing
DEV_GUILD_ID=your-test-guild-id

# Optional: comma-separated list of owner user IDs
OWNER_IDS=111111111111111111,222222222222222222
```

### 5. **Enable Privileged Intents**

In the Discord Developer Portal → Bot tab, enable:
- **Server Members Intent** (required for welcome/leave events and autoroles)
- **Message Content Intent** (required for XP gain on message, automod word filter)
- **Presence Intent** (optional)

### 6. Register slash commands

```bash
npm run register
# or: bash scripts/register.sh
```

If `DEV_GUILD_ID` is set, commands register instantly to that guild. Otherwise they register globally (can take up to 1 hour).

### 7. Start the bot

```bash
npm start
# or: node dist/bot/index.js
```

You should see:

```
[info] Database opened at ./data/bot.db
[info] Loaded 34 commands, 7 modules
[info] Logged in as YourBot#1234 (id 123456789012345678)
[info] In 1 guilds
```

---

## Configuration

The bot has three layers of configuration, each overriding the previous:

### Layer 1: Built-in defaults

File: `configs/defaults.yaml`

This ships with sensible defaults. Don't edit this file directly — instead, override per-guild using one of the two methods below.

### Layer 2: Per-guild YAML file

File: `configs/guilds/<guildId>.yaml`

Copy `configs/guilds/SAMPLE.yaml` to `configs/guilds/<your-guild-id>.yaml` and edit. The bot reads this file on startup and whenever you run `/config reload`. Anything you omit falls back to defaults.

**Tip:** Use `/config export` in Discord to dump your current live config as YAML, then paste it into this file.

### Layer 3: SQLite per-guild overrides (highest precedence)

Set via the `/config set` slash command. These persist in the SQLite database and override both the YAML file and the built-in defaults.

### Configuration commands

| Command | Description |
|---|---|
| `/config view` | Show the full current config as YAML |
| `/config overview` | Show a friendly summary (modules, channels, key settings) |
| `/config module list` | List all modules and their enable/disable status |
| `/config module enable <module>` | Enable a module |
| `/config module disable <module>` | Disable a module |
| `/config set <key> <value>` | Set any config value (with autocomplete) |
| `/config reset <key>` | Reset a key to its default |
| `/config welcome-channel [channel]` | Quick-set the welcome channel |
| `/config log-channel [channel]` | Quick-set the mod log channel |
| `/config mute-role [role]` | Quick-set the mute role |
| `/config export` | Export current config as YAML (for saving to a file) |
| `/config reload` | Force-reload config from disk |

### Common config keys (for `/config set`)

```
modules.moderation                    (true/false)
modules.leveling                      (true/false)
modules.economy                       (true/false)
moderation.modLogChannelId            (channel id or null)
moderation.automod.enabled            (true/false)
moderation.automod.wordFilter         (JSON array or comma-separated)
moderation.automod.action             (warn|mute|kick|ban)
moderation.raidProtection.enabled     (true/false)
leveling.xpPerMessageMin              (number)
leveling.xpPerMessageMax              (number)
leveling.levelUpChannelId             (channel id or null)
leveling.levelRoles                   (JSON object: {"5":"roleid","10":"roleid"})
economy.currencyName                  (string)
economy.dailyAmount                   (number)
economy.startingBalance               (number)
welcome.welcomeChannelId              (channel id or null)
welcome.welcomeMessage                (string, supports {user},{username},{server},{count})
logging.channelId                     (channel id or null)
logging.logMessageDelete              (true/false)
starboard.enabled                     (true/false)
starboard.channelId                   (channel id)
starboard.threshold                   (number)
autovoice.enabled                     (true/false)
autovoice.creatorChannelId            (channel id)
```

See `/config set` autocomplete for the full list.

---

## Commands Reference

### Moderation (11 commands)

| Command | Permission | Description |
|---|---|---|
| `/ban user reason? delete_days?` | Ban Members | Ban a member |
| `/kick user reason?` | Kick Members | Kick a member |
| `/mute user duration reason?` | Moderate Members | Timeout a member (max 28d) |
| `/unmute user` | Moderate Members | Remove a timeout |
| `/warn user reason` | Moderate Members | Issue a warning |
| `/warnings user` | — | View a user's warnings |
| `/clear-warnings user` | Manage Messages | Clear all warnings |
| `/clear count user?` | Manage Messages | Bulk delete messages |
| `/lock` | Manage Channels | Lock the current channel |
| `/unlock` | Manage Channels | Unlock the current channel |
| `/slowmode seconds` | Manage Channels | Set slowmode |

### Leveling (4 commands)

| Command | Permission | Description |
|---|---|---|
| `/rank user?` | — | Show rank card |
| `/leaderboard` | — | Top 10 by XP |
| `/set-xp user xp` | Manage Guild | Set a user's XP |
| `/reset-xp user` | Manage Guild | Reset XP to 0 |

### Economy (7 commands)

| Command | Permission | Description |
|---|---|---|
| `/balance user?` | — | Check coin balance |
| `/daily` | — | Claim daily reward |
| `/pay user amount` | — | Send coins to another member |
| `/leaderboard-economy` | — | Top 10 richest |
| `/shop` | — | View shop |
| `/buy item` | — | Buy an item |
| `/add-coins user amount` | Manage Guild | Give/remove coins |

### Auto Roles (2 commands)

| Command | Permission | Description |
|---|---|---|
| `/autoroles add-join-role role` | Manage Roles | Add role to assign on join |
| `/autoroles remove-join-role role` | Manage Roles | Remove role from join list |
| `/autoroles list` | Manage Roles | List join roles |
| `/reactionrole create message_id emoji role` | Manage Roles | Create a reaction-role |
| `/reactionrole list` | Manage Roles | List reaction-roles |
| `/reactionrole delete message_id emoji` | Manage Roles | Delete a reaction-role |

### Welcome & Auto (0 commands, all event-driven)

- Welcome/leave messages (configurable channel + template)
- Server logging (join/leave/msg delete/msg edit/voice/role changes)
- Starboard (configurable threshold + emoji)
- Auto voice channels (creates a temp channel when a user joins a "creator" channel)

### Utilities (9 commands)

| Command | Permission | Description |
|---|---|---|
| `/ping` | — | Bot latency |
| `/serverinfo` | — | Server info |
| `/userinfo user?` | — | User info |
| `/avatar user?` | — | Show avatar |
| `/help` | — | List all commands grouped by module |
| `/remind duration message` | — | Set a reminder |
| `/reminders` | — | List your reminders |
| `/poll question option1 option2 ...option9` | — | Create a poll |
| `/giveaway create duration winners prize channel?` | Manage Messages | Start a giveaway |

### Config Dashboard (1 command, many subcommands)

See [Configuration](#configuration) above.

**Total: 34 commands across 7 modules.**

---

## Module Reference

Each module is a single file in `src/modules/<name>/index.ts`. A module:

1. Exports a `BotModule` object with `id`, `name`, `description`, `defaultEnabled`, and a `register(ctx)` function
2. Inside `register()`, stores the `ctx` (client, db, getConfig, setConfig, reload) at module scope
3. Calls `registerCommand(cmd, moduleId)` and `registerEvent(event)` at the top level (these run once when the file is first imported)

### Adding a new module

1. Create `src/modules/my-module/index.ts`:

```typescript
import { SlashCommandBuilder } from 'discord.js';
import type { BotModule, ModuleContext } from '../../types';
import { registerCommand } from '../../commands/registry';

const MODULE_ID = 'my-module';

let db: import('../../db').Database;
let getConfig: (gid: string) => Promise<any>;

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('hello')
      .setDescription('Say hello'),
    async execute(interaction) {
      await interaction.reply('Hello!');
    },
  },
  MODULE_ID,
);

export const myModule: BotModule = {
  id: MODULE_ID,
  name: 'My Module',
  description: 'A custom module.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    getConfig = ctx.getConfig;
  },
};
```

2. Add it to `src/bot/index.ts`:

```typescript
import { myModule } from '../modules/my-module';
// ...
for (const m of [
  // ...existing modules
  myModule,
]) {
  registerModule(m);
}
```

3. Do the same in `src/bot/deploy-commands.ts`.

4. Add it to `configs/defaults.yaml`:

```yaml
modules:
  my-module: true
```

5. Rebuild and re-register: `npm run build && npm run register`.

---

## Deploying

### Option A: Local with systemd (Linux VPS)

```bash
# 1. Set up as a non-root user
sudo useradd -r -s /bin/false -d /opt/multipurpose-discord-bot discordbot
sudo mkdir -p /opt/multipurpose-discord-bot
sudo chown discordbot:discordbot /opt/multipurpose-discord-bot

# 2. Copy the project
sudo -u discordbot cp -r . /opt/multipurpose-discord-bot/
cd /opt/multipurpose-discord-bot

# 3. Install + build
sudo -u discordbot bash scripts/setup.sh

# 4. Fill in .env
sudo -u discordbot nano .env

# 5. Register commands
sudo -u discordbot npm run register

# 6. Install systemd unit
sudo cp deploy/discord-bot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now discord-bot

# 7. Check logs
sudo journalctl -u discord-bot -f
```

### Option B: Docker

```bash
# 1. Fill in .env
cp .env.example .env
nano .env

# 2. Build and start
docker compose up -d --build

# 3. Register commands (run once)
docker compose exec discord-bot node dist/bot/deploy-commands.js

# 4. View logs
docker compose logs -f
```

### Updating

```bash
# Local systemd
cd /opt/multipurpose-discord-bot
git pull
npm ci
npx tsc
sudo systemctl restart discord-bot

# Docker
docker compose up -d --build
```

---

## Development

### Watch mode

```bash
npm run watch
# in another terminal
npm run dev   # runs via ts-node
```

### Type-check only

```bash
npm run lint  # actually tsc --noEmit
```

### Smoke test

Verifies that all modules load and commands register without connecting to Discord:

```bash
node scripts/smoke-test.js
```

### Project layout

```
discord-bot/
├── configs/
│   ├── defaults.yaml           # built-in default config
│   └── guilds/                 # per-guild YAML overrides (gitignored)
│       ├── SAMPLE.yaml         # example to copy
│       └── <guildId>.yaml      # real per-guild configs
├── deploy/
│   └── discord-bot.service     # systemd unit
├── scripts/
│   ├── setup.sh                # first-time setup
│   ├── register.sh             # register slash commands
│   └── smoke-test.js           # verify build loads
├── src/
│   ├── bot/
│   │   ├── index.ts            # main entry point
│   │   └── deploy-commands.ts  # slash registration script
│   ├── commands/
│   │   └── registry.ts         # central command registry
│   ├── config/
│   │   └── manager.ts          # 3-layer config loader
│   ├── db/
│   │   └── index.ts            # SQLite schema + repositories
│   ├── events/
│   │   └── registry.ts         # central event dispatcher
│   ├── modules/
│   │   ├── registry.ts         # module loader
│   │   ├── moderation/
│   │   ├── leveling/           # also has economy
│   │   ├── autoroles/
│   │   ├── welcome/            # also has logging, starboard, auto-voice
│   │   ├── utilities/
│   │   └── config/
│   ├── types/
│   │   └── index.ts            # shared TypeScript interfaces
│   └── utils/
│       ├── index.ts            # misc helpers
│       ├── logger.ts           # winston logger
│       └── embeds.ts           # embed helpers
├── data/                       # SQLite DB lives here (gitignored)
├── logs/                       # log files (gitignored)
├── package.json
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## Troubleshooting

### Bot doesn't respond to slash commands

1. Run `npm run register` and check the output for errors.
2. If using `DEV_GUILD_ID`, make sure it's set; otherwise global registration can take up to an hour.
3. Restart Discord (Ctrl+R) — sometimes the client caches old command lists.

### "Missing Access" or "Missing Permissions" errors

Make sure the bot's role is **higher than** any role it needs to manage, and that it has the permissions listed in [Quick Start step 3](#3-create-your-discord-application).

### Welcome / autoroles / leveling not working

Enable **Server Members Intent** and **Message Content Intent** in the Discord Developer Portal → Bot tab.

### `Cannot find module 'better-sqlite3'` or native build errors

Make sure you have build tools installed:
- **Linux:** `sudo apt install python3 make g++`
- **macOS:** `xcode-select --install`
- **Windows:** run from an Administrator PowerShell with `npm install --global windows-build-tools` (deprecated but may work) or use the Docker deployment instead.

### Database is locked / corrupt

Stop the bot, then:

```bash
cd /path/to/bot
rm data/bot.db data/bot.db-shm data/bot.db-wal
npm start  # recreates a fresh DB
```

(You will lose all XP/coins/warnings — restore from backup if you have one.)

### Want to reset a guild's config to defaults?

Run `/config reload` after deleting `configs/guilds/<guildId>.yaml`, or run:

```sql
-- in the SQLite CLI
DELETE FROM guild_config_overrides WHERE guild_id = '<your-guild-id>';
```

---

## License

MIT. See `package.json`.
