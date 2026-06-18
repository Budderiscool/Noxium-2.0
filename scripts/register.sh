#!/usr/bin/env bash
# =========================================================
# Register slash commands with Discord.
# =========================================================
# Reads DISCORD_TOKEN and DISCORD_CLIENT_ID from .env.
# If DEV_GUILD_ID is set, registers to that guild (instant).
# Otherwise, registers globally (takes up to 1 hour).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "ERROR: .env file not found. Run scripts/setup.sh first."
  exit 1
fi

# Make sure we have a fresh build
if [ ! -d dist ]; then
  echo "==> Building TypeScript..."
  npx tsc
fi

node dist/bot/deploy-commands.js
