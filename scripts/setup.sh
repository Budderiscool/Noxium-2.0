#!/usr/bin/env bash
# =========================================================
# First-time setup script for the Multipurpose Discord Bot.
# =========================================================
# Run this once after cloning to:
#   - install Node dependencies
#   - build the TypeScript
#   - create the data/logs/configs/guilds directories
#   - copy .env.example to .env (if missing)
#
# Usage:  bash scripts/setup.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> Installing Node dependencies (this may take a minute)..."
npm install

echo "==> Building TypeScript..."
npx tsc

echo "==> Creating data directories..."
mkdir -p data logs configs/guilds
touch configs/guilds/.gitkeep

echo "==> Checking for .env file..."
if [ ! -f .env ]; then
  cp .env.example .env
  echo "    Created .env from .env.example"
  echo "    >>> Open .env and fill in DISCORD_TOKEN and DISCORD_CLIENT_ID <<<"
else
  echo "    .env already exists — leaving it alone."
fi

echo ""
echo "==> Setup complete!"
echo ""
echo "Next steps:"
echo "  1. Edit .env and fill in DISCORD_TOKEN and DISCORD_CLIENT_ID"
echo "     (Get these from https://discord.com/developers/applications)"
echo "  2. Register slash commands:"
echo "       npm run register"
echo "  3. Start the bot:"
echo "       npm start"
echo ""
echo "Or, for Docker:"
echo "  docker compose up -d --build"
