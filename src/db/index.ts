/**
 * SQLite database wrapper.
 *
 * Uses better-sqlite3 (synchronous) — the most reliable Node SQLite driver.
 * Schema migrations are run on boot.
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type {
  UserRow,
  WarningRow,
  ReminderRow,
  GiveawayRow,
  PollRow,
  StarboardRow,
} from '../types';
import { getLogger } from '../utils/logger';

const DB_PATH = process.env.DB_PATH || './data/bot.db';

export type DB = Database.Database;

export class DatabaseManager {
  private db: DB;

  constructor() {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    this.db = new Database(DB_PATH);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
  }

  get raw(): DB {
    return this.db;
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY
      );

      CREATE TABLE IF NOT EXISTS guild_config_overrides (
        guild_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (guild_id, key)
      );

      CREATE TABLE IF NOT EXISTS users (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 0,
        coins INTEGER NOT NULL DEFAULT 0,
        last_daily INTEGER,
        last_message_reward INTEGER,
        warnings INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS warnings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        moderator_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_warnings_guild_user
        ON warnings(guild_id, user_id);

      CREATE TABLE IF NOT EXISTS reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT,
        channel_id TEXT,
        user_id TEXT NOT NULL,
        remind_at INTEGER NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reminders_at ON reminders(remind_at);

      CREATE TABLE IF NOT EXISTS giveaways (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        prize TEXT NOT NULL,
        ends_at INTEGER NOT NULL,
        host_id TEXT NOT NULL,
        winner_count INTEGER NOT NULL,
        ended INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_giveaways_ends ON giveaways(ends_at) WHERE ended = 0;

      CREATE TABLE IF NOT EXISTS polls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        question TEXT NOT NULL,
        options TEXT NOT NULL,
        ends_at INTEGER,
        host_id TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS starboard (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        source_message_id TEXT NOT NULL,
        source_channel_id TEXT NOT NULL,
        starboard_message_id TEXT NOT NULL,
        stars INTEGER NOT NULL,
        UNIQUE(guild_id, source_message_id)
      );

      CREATE TABLE IF NOT EXISTS mute_state (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        roles TEXT NOT NULL,
        muted_until INTEGER,
        PRIMARY KEY (guild_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS reaction_roles (
        guild_id TEXT NOT NULL,
        channel_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        role_id TEXT NOT NULL,
        PRIMARY KEY (guild_id, message_id, emoji)
      );
    `);
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  // -----------------------------------------------------------------
  // Guild config overrides (per-guild key-value store)
  // -----------------------------------------------------------------

  getGuildConfigOverrides(guildId: string): Record<string, unknown> {
    const rows = this.db
      .prepare('SELECT key, value FROM guild_config_overrides WHERE guild_id = ?')
      .all(guildId) as Array<{ key: string; value: string }>;

    const out: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        out[row.key] = row.value;
      }
    }
    return out;
  }

  setGuildConfigOverride(guildId: string, key: string, value: unknown): void {
    const json = typeof value === 'string' ? value : JSON.stringify(value);
    this.db
      .prepare(
        `INSERT INTO guild_config_overrides (guild_id, key, value) VALUES (?, ?, ?)
         ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value`,
      )
      .run(guildId, key, json);
  }

  deleteGuildConfigOverride(guildId: string, key: string): void {
    this.db
      .prepare('DELETE FROM guild_config_overrides WHERE guild_id = ? AND key = ?')
      .run(guildId, key);
  }

  // -----------------------------------------------------------------
  // Users (XP / Economy / warnings count)
  // -----------------------------------------------------------------

  getUser(guildId: string, userId: string): UserRow | undefined {
    return this.db
      .prepare('SELECT * FROM users WHERE guild_id = ? AND user_id = ?')
      .get(guildId, userId) as UserRow | undefined;
  }

  upsertUser(guildId: string, userId: string, patch: Partial<UserRow>): UserRow {
    const existing = this.getUser(guildId, userId);
    const next: UserRow = {
      guildId,
      userId,
      xp: existing?.xp ?? 0,
      level: existing?.level ?? 0,
      coins: existing?.coins ?? 0,
      lastDaily: existing?.lastDaily ?? null,
      lastMessageReward: existing?.lastMessageReward ?? null,
      warnings: existing?.warnings ?? 0,
      createdAt: existing?.createdAt ?? Date.now(),
      ...patch,
    } as UserRow;
    this.db
      .prepare(
        `INSERT INTO users (guild_id, user_id, xp, level, coins, last_daily, last_message_reward, warnings, created_at)
         VALUES (@guildId, @userId, @xp, @level, @coins, @lastDaily, @lastMessageReward, @warnings, @createdAt)
         ON CONFLICT(guild_id, user_id) DO UPDATE SET
           xp = excluded.xp,
           level = excluded.level,
           coins = excluded.coins,
           last_daily = excluded.last_daily,
           last_message_reward = excluded.last_message_reward,
           warnings = excluded.warnings`,
      )
      .run({
        guildId: next.guildId,
        userId: next.userId,
        xp: next.xp,
        level: next.level,
        coins: next.coins,
        lastDaily: next.lastDaily,
        lastMessageReward: next.lastMessageReward,
        warnings: next.warnings,
        createdAt: next.createdAt,
      });
    return next;
  }

  /** Add coins, returning the new balance */
  addCoins(guildId: string, userId: string, amount: number): number {
    const u = this.getUser(guildId, userId);
    const newBal = (u?.coins ?? 0) + amount;
    this.upsertUser(guildId, userId, { coins: newBal });
    return newBal;
  }

  /** Add XP, returning {newXp, newLevel, leveledUp} */
  addXp(guildId: string, userId: string, amount: number): {
    newXp: number;
    newLevel: number;
    leveledUp: boolean;
  } {
    const u = this.getUser(guildId, userId);
    const newXp = (u?.xp ?? 0) + amount;
    let newLevel = u?.level ?? 0;
    let leveledUp = false;
    while (newXp >= xpForLevel(newLevel + 1)) {
      newLevel++;
      leveledUp = true;
    }
    this.upsertUser(guildId, userId, { xp: newXp, level: newLevel });
    return { newXp, newLevel, leveledUp };
  }

  leaderboard(guildId: string, limit = 10): UserRow[] {
    return this.db
      .prepare(
        'SELECT * FROM users WHERE guild_id = ? ORDER BY xp DESC LIMIT ?',
      )
      .all(guildId, limit) as UserRow[];
  }

  // -----------------------------------------------------------------
  // Warnings
  // -----------------------------------------------------------------

  addWarning(
    guildId: string,
    userId: string,
    moderatorId: string,
    reason: string,
  ): WarningRow {
    const createdAt = Date.now();
    const res = this.db
      .prepare(
        `INSERT INTO warnings (guild_id, user_id, moderator_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(guildId, userId, moderatorId, reason, createdAt);
    const id = Number(res.lastInsertRowid);
    const u = this.getUser(guildId, userId);
    this.upsertUser(guildId, userId, { warnings: (u?.warnings ?? 0) + 1 });
    return {
      id,
      guildId,
      userId,
      moderatorId,
      reason,
      createdAt,
    };
  }

  getWarnings(guildId: string, userId: string): WarningRow[] {
    return this.db
      .prepare('SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC')
      .all(guildId, userId) as WarningRow[];
  }

  clearWarnings(guildId: string, userId: string): number {
    const res = this.db
      .prepare('DELETE FROM warnings WHERE guild_id = ? AND user_id = ?')
      .run(guildId, userId);
    this.upsertUser(guildId, userId, { warnings: 0 });
    return res.changes;
  }

  // -----------------------------------------------------------------
  // Reminders
  // -----------------------------------------------------------------

  addReminder(r: Omit<ReminderRow, 'id' | 'createdAt'>): number {
    const createdAt = Date.now();
    const res = this.db
      .prepare(
        `INSERT INTO reminders (guild_id, channel_id, user_id, remind_at, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(r.guildId, r.channelId, r.userId, r.remindAt, r.message, createdAt);
    return Number(res.lastInsertRowid);
  }

  dueReminders(now = Date.now()): ReminderRow[] {
    return this.db
      .prepare('SELECT * FROM reminders WHERE remind_at <= ?')
      .all(now) as ReminderRow[];
  }

  deleteReminder(id: number): void {
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
  }

  // -----------------------------------------------------------------
  // Giveaways
  // -----------------------------------------------------------------

  createGiveaway(g: Omit<GiveawayRow, 'id' | 'ended'>): number {
    const res = this.db
      .prepare(
        `INSERT INTO giveaways (guild_id, channel_id, message_id, prize, ends_at, host_id, winner_count, ended)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(g.guildId, g.channelId, g.messageId, g.prize, g.endsAt, g.hostId, g.winnerCount);
    return Number(res.lastInsertRowid);
  }

  getGiveaway(id: number): GiveawayRow | undefined {
    return this.db.prepare('SELECT * FROM giveaways WHERE id = ?').get(id) as GiveawayRow | undefined;
  }

  endGiveaway(id: number): void {
    this.db.prepare('UPDATE giveaways SET ended = 1 WHERE id = ?').run(id);
  }

  activeGiveaways(now = Date.now()): GiveawayRow[] {
    return this.db
      .prepare('SELECT * FROM giveaways WHERE ended = 0 AND ends_at <= ?')
      .all(now) as GiveawayRow[];
  }

  // -----------------------------------------------------------------
  // Polls
  // -----------------------------------------------------------------

  createPoll(p: Omit<PollRow, 'id'>): number {
    const res = this.db
      .prepare(
        `INSERT INTO polls (guild_id, channel_id, message_id, question, options, ends_at, host_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        p.guildId,
        p.channelId,
        p.messageId,
        p.question,
        p.options,
        p.endsAt,
        p.hostId,
      );
    return Number(res.lastInsertRowid);
  }

  getPoll(id: number): PollRow | undefined {
    return this.db.prepare('SELECT * FROM polls WHERE id = ?').get(id) as PollRow | undefined;
  }

  // -----------------------------------------------------------------
  // Starboard
  // -----------------------------------------------------------------

  getStarboardEntry(guildId: string, sourceMessageId: string): StarboardRow | undefined {
    return this.db
      .prepare('SELECT * FROM starboard WHERE guild_id = ? AND source_message_id = ?')
      .get(guildId, sourceMessageId) as StarboardRow | undefined;
  }

  upsertStarboardEntry(row: Omit<StarboardRow, 'id'>): number {
    const existing = this.getStarboardEntry(row.guildId, row.sourceMessageId);
    if (existing) {
      this.db
        .prepare('UPDATE starboard SET stars = ?, starboard_message_id = ? WHERE id = ?')
        .run(row.stars, row.starboardMessageId, existing.id);
      return existing.id;
    }
    const res = this.db
      .prepare(
        `INSERT INTO starboard (guild_id, source_message_id, source_channel_id, starboard_message_id, stars)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        row.guildId,
        row.sourceMessageId,
        row.sourceChannelId,
        row.starboardMessageId,
        row.stars,
      );
    return Number(res.lastInsertRowid);
  }

  // -----------------------------------------------------------------
  // Mute state
  // -----------------------------------------------------------------

  setMuteState(
    guildId: string,
    userId: string,
    rolesJson: string,
    mutedUntil: number | null,
  ): void {
    this.db
      .prepare(
        `INSERT INTO mute_state (guild_id, user_id, roles, muted_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(guild_id, user_id) DO UPDATE SET roles = excluded.roles, muted_until = excluded.muted_until`,
      )
      .run(guildId, userId, rolesJson, mutedUntil);
  }

  getMuteState(guildId: string, userId: string): { roles: string; mutedUntil: number | null } | undefined {
    return this.db
      .prepare('SELECT roles, muted_until AS mutedUntil FROM mute_state WHERE guild_id = ? AND user_id = ?')
      .get(guildId, userId) as { roles: string; mutedUntil: number | null } | undefined;
  }

  deleteMuteState(guildId: string, userId: string): void {
    this.db
      .prepare('DELETE FROM mute_state WHERE guild_id = ? AND user_id = ?')
      .run(guildId, userId);
  }

  // -----------------------------------------------------------------
  // Reaction roles
  // -----------------------------------------------------------------

  addReactionRole(
    guildId: string,
    channelId: string,
    messageId: string,
    emoji: string,
    roleId: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO reaction_roles (guild_id, channel_id, message_id, emoji, role_id)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(guild_id, message_id, emoji) DO UPDATE SET role_id = excluded.role_id`,
      )
      .run(guildId, channelId, messageId, emoji, roleId);
  }

  removeReactionRole(guildId: string, messageId: string, emoji: string): number {
    return this.db
      .prepare('DELETE FROM reaction_roles WHERE guild_id = ? AND message_id = ? AND emoji = ?')
      .run(guildId, messageId, emoji).changes;
  }

  getReactionRoles(guildId: string, messageId: string): Array<{
    emoji: string;
    roleId: string;
    channelId: string;
  }> {
    return this.db
      .prepare('SELECT emoji, role_id AS roleId, channel_id AS channelId FROM reaction_roles WHERE guild_id = ? AND message_id = ?')
      .all(guildId, messageId) as Array<{ emoji: string; roleId: string; channelId: string }>;
  }

  close(): void {
    this.db.close();
  }
}

/** XP needed to advance from `level` to `level+1` */
export function xpForLevel(level: number): number {
  // Standard formula: 5 * level^2 + 50 * level + 100
  return 5 * level * level + 50 * level + 100;
}

export type Database = DatabaseManager;
