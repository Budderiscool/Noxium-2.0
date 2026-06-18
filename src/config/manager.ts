/**
 * Config manager.
 *
 * Loading precedence (lowest to highest):
 *   1. Built-in defaults.yaml
 *   2. Per-guild YAML file: configs/guilds/<guildId>.yaml
 *   3. Per-guild SQLite overrides (set via /config command)
 *
 * Results are cached in-memory and invalidated on writes.
 */

import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import type { GuildConfig } from '../types';
import { deepMerge } from '../utils';
import { getLogger } from '../utils/logger';
import type { Database } from '../db';

const DEFAULT_CONFIG_PATH =
  process.env.DEFAULT_CONFIG_PATH || path.resolve(process.cwd(), 'configs/defaults.yaml');
const GUILD_CONFIG_DIR =
  process.env.GUILD_CONFIG_DIR || path.resolve(process.cwd(), 'configs/guilds');

const cache = new Map<string, GuildConfig>();

let defaultConfig: GuildConfig | null = null;

function loadDefaultConfig(): GuildConfig {
  if (defaultConfig) return defaultConfig;

  if (!fs.existsSync(DEFAULT_CONFIG_PATH)) {
    throw new Error(`Default config not found at ${DEFAULT_CONFIG_PATH}`);
  }
  const text = fs.readFileSync(DEFAULT_CONFIG_PATH, 'utf8');
  const parsed = yaml.load(text) as GuildConfig;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Default config is invalid YAML');
  }
  defaultConfig = parsed as GuildConfig;
  return defaultConfig;
}

function loadGuildYaml(guildId: string): Partial<GuildConfig> | null {
  const filePath = path.join(GUILD_CONFIG_DIR, `${guildId}.yaml`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const parsed = yaml.load(text) as Partial<GuildConfig>;
    return parsed ?? null;
  } catch (err) {
    getLogger().error(`Failed to parse guild YAML for ${guildId}: ${(err as Error).message}`);
    return null;
  }
}

export class ConfigManager {
  constructor(private db: Database) {}

  /** Get the merged config for a guild (cached) */
  async get(guildId: string): Promise<GuildConfig> {
    const cached = cache.get(guildId);
    if (cached) return cached;

    const base = loadDefaultConfig();
    const yamlOverride = loadGuildYaml(guildId) ?? {};
    const dbOverrides = this.db.getGuildConfigOverrides(guildId);

    const merged = deepMerge(
      deepMerge({ ...base }, yamlOverride),
      dbOverrides,
    ) as GuildConfig;
    merged.guildId = guildId;

    cache.set(guildId, merged);
    return merged;
  }

  /** Sync get (cache only — returns default if not cached) */
  getSync(guildId: string): GuildConfig {
    const cached = cache.get(guildId);
    if (cached) return cached;
    return { ...loadDefaultConfig(), guildId };
  }

  /** Update a single dotted-path value, persisting to SQLite */
  async set(guildId: string, key: string, value: unknown): Promise<void> {
    this.db.setGuildConfigOverride(guildId, key, value);
    // Invalidate cache so next get() merges fresh
    cache.delete(guildId);
    getLogger().debug(`Config updated for ${guildId}: ${key}`);
  }

  /** Bulk set multiple dotted-path values */
  async setMany(guildId: string, entries: Array<{ key: string; value: unknown }>): Promise<void> {
    this.db.transaction(() => {
      for (const { key, value } of entries) {
        this.db.setGuildConfigOverride(guildId, key, value);
      }
    });
    cache.delete(guildId);
  }

  /** Force reload from disk for a guild (admin tool) */
  async reload(guildId: string): Promise<GuildConfig> {
    cache.delete(guildId);
    return this.get(guildId);
  }

  /** Force reload for ALL guilds */
  async reloadAll(): Promise<void> {
    cache.clear();
  }
}
