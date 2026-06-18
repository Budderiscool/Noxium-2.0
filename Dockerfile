# =========================================================
# Multipurpose Discord Bot — Dockerfile
# =========================================================
# Multi-stage build for a smaller final image.
# Uses Debian (not Alpine) because better-sqlite3 ships
# prebuilt binaries for glibc but not musl.

# ---- Stage 1: build ----
FROM node:20-bookworm-slim AS builder

WORKDIR /app

# Install build tools needed for better-sqlite3 native compile
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# ---- Stage 2: runtime ----
FROM node:20-bookworm-slim

WORKDIR /app

# Install only the runtime native deps needed by better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY configs ./configs

# Create data directory for SQLite
RUN mkdir -p /app/data /app/logs

ENV NODE_ENV=production
ENV DB_PATH=/app/data/bot.db
ENV LOG_DIR=/app/logs
ENV DEFAULT_CONFIG_PATH=/app/configs/defaults.yaml
ENV GUILD_CONFIG_DIR=/app/configs/guilds

# Smoke-test: verify the build is loadable
RUN node -e "require('./dist/utils/logger'); require('./dist/db'); console.log('build ok')"

CMD ["node", "dist/bot/index.js"]
