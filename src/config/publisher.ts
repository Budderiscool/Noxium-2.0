/**
 * Config publisher — writes live per-guild config to a JSON file
 * that the static web dashboard (GitHub Pages) can fetch.
 *
 * Files are written to:  data/public/config/<guildId>.json
 * Each file contains:
 *   {
 *     "guildId": "...",
 *     "name": "Server Name",
 *     "icon": "https://cdn.discordapp.com/...",
 *     "config": { ...full GuildConfig... },
 *     "modules": { ...enabled/disabled status per module... },
 *     "stats": { ...member count, channel count, etc... },
 *     "updatedAt": 1234567890
 *   }
 *
 * The bot also exposes a tiny HTTP server (port 8799 by default)
 * serving these JSON files at:
 *   GET /api/guilds                 → list of guild metadata
 *   GET /api/guilds/<id>            → single guild config
 *   GET /health                     → health check
 *
 * For GitHub Pages, the dashboard fetches these via JSONP or via
 * a public tunnel (ngrok, Cloudflare Tunnel). If you don't expose
 * the port, the dashboard falls back to "view defaults + build commands"
 * mode.
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import type { Client } from 'discord.js';
import type { ConfigManager } from '../config/manager';
import type { GuildConfig } from '../types';
import { getLogger } from '../utils/logger';

const PUBLIC_DIR = path.resolve(process.cwd(), 'data', 'public');
const CONFIG_DIR = path.join(PUBLIC_DIR, 'config');
const HTTP_PORT = parseInt(process.env.BOT_API_PORT || '8799', 10);

let server: http.Server | null = null;

/** Write the current config + guild metadata to a JSON file */
export async function publishGuildConfig(
  client: Client,
  configManager: ConfigManager,
  guildId: string,
): Promise<void> {
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return; // bot not in guild anymore
    const config = await configManager.get(guildId);

    const payload = {
      guildId,
      name: guild.name,
      icon: guild.iconURL({ size: 128 }),
      banner: guild.bannerURL({ size: 512 }),
      memberCount: guild.memberCount,
      config,
      modules: config.modules,
      stats: {
        channels: guild.channels.cache.size,
        roles: guild.roles.cache.size,
        premiumTier: guild.premiumTier,
        createdAt: guild.createdTimestamp,
      },
      updatedAt: Date.now(),
    };

    const file = path.join(CONFIG_DIR, `${guildId}.json`);
    fs.writeFileSync(file, JSON.stringify(payload, null, 2));
  } catch (err) {
    getLogger().warn(`publishGuildConfig failed for ${guildId}: ${(err as Error).message}`);
  }
}

/** Publish all guilds the bot is in */
export async function publishAllGuilds(
  client: Client,
  configManager: ConfigManager,
): Promise<void> {
  for (const [gid] of client.guilds.cache) {
    await publishGuildConfig(client, configManager, gid);
  }
}

/** Start a tiny HTTP server that exposes the published configs */
export function startConfigServer(client: Client): http.Server {
  if (server) return server;

  const log = getLogger();

  server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://localhost:${HTTP_PORT}`);
    const pathname = url.pathname;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // Health check
      if (pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          uptime: process.uptime(),
          guilds: client.guilds.cache.size,
          user: client.user?.tag,
        }));
        return;
      }

      // List all guilds (metadata only — no config in this endpoint)
      if (pathname === '/api/guilds') {
        const list: any[] = [];
        if (fs.existsSync(CONFIG_DIR)) {
          for (const f of fs.readdirSync(CONFIG_DIR)) {
            if (!f.endsWith('.json')) continue;
            try {
              const data = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'));
              list.push({
                guildId: data.guildId,
                name: data.name,
                icon: data.icon,
                memberCount: data.memberCount,
                updatedAt: data.updatedAt,
              });
            } catch {
              // skip
            }
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ guilds: list }));
        return;
      }

      // Single guild config: /api/guilds/<id>
      const m = pathname.match(/^\/api\/guilds\/(\d+)$/);
      if (m) {
        const gid = m[1];
        const file = path.join(CONFIG_DIR, `${gid}.json`);
        if (!fs.existsSync(file)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Guild not found. Make sure the bot is in this guild and has published its config.' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(fs.readFileSync(file));
        return;
      }

      // Unknown route
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found', path: pathname }));
    } catch (err) {
      log.error(`Config server error: ${(err as Error).message}`);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  });

  server.listen(HTTP_PORT, () => {
    log.info(`Config API server listening on http://0.0.0.0:${HTTP_PORT}`);
    log.info(`  GET  /health                 — health check`);
    log.info(`  GET  /api/guilds             — list of guilds`);
    log.info(`  GET  /api/guilds/<guildId>   — single guild config`);
  });

  return server;
}

export function stopConfigServer(): void {
  if (server) {
    server.close();
    server = null;
  }
}
