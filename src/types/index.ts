/**
 * Shared type definitions.
 */

import type {
  ChatInputCommandInteraction,
  ClientEvents,
  Client,
  Guild,
  SlashCommandBuilder,
} from 'discord.js';

/** A registered slash command. */
export interface SlashCommand {
  /** Slash command builder data */
  data: any;
  /** Handler invoked when the command is run */
  execute: (
    interaction: ChatInputCommandInteraction,
    ctx: CommandContext,
  ) => Promise<unknown> | unknown;
  /** Whether this command is owner-only */
  ownerOnly?: boolean;
  /** Whether this command requires guild context */
  guildOnly?: boolean;
  /** Internal: owning module id (set by registerCommand) */
  _module?: string;
}

/** Event listener definition */
export interface BotEvent<K extends keyof ClientEvents = keyof ClientEvents> {
  name: K;
  once?: boolean;
  execute: (...args: ClientEvents[K]) => Promise<unknown> | unknown;
}

/** A feature module that can register commands, events, and provide services */
export interface BotModule {
  /** Module id (used as key in config) */
  id: string;
  /** Human-readable name */
  name: string;
  /** Short description shown in /config module list */
  description: string;
  /** Whether module is enabled by default in fresh configs */
  defaultEnabled: boolean;
  /** Called once at startup to register commands/events */
  register: (ctx: ModuleContext) => void;
  /** Called once at shutdown (optional) */
  destroy?: () => void;
}

/** Per-guild configuration shape (full bot config) */
export interface GuildConfig {
  guildId: string;
  prefix?: string;
  modules: Record<string, boolean>;
  moderation: ModerationConfig;
  leveling: LevelingConfig;
  economy: EconomyConfig;
  autoroles: AutorolesConfig;
  welcome: WelcomeConfig;
  logging: LoggingConfig;
  starboard: StarboardConfig;
  autovoice: AutoVoiceConfig;
}

export interface ModerationConfig {
  muteRoleId: string | null;
  modLogChannelId: string | null;
  dmOnAction: boolean;
  automod: {
    enabled: boolean;
    wordFilter: string[];
    bypassRoles: string[];
    spamThreshold: number;
    spamWindowSeconds: number;
    action: 'warn' | 'mute' | 'kick' | 'ban';
  };
  raidProtection: {
    enabled: boolean;
    joinThreshold: number;
    joinWindowSeconds: number;
    action: 'kick' | 'ban' | 'lockdown';
  };
}

export interface LevelingConfig {
  xpPerMessageMin: number;
  xpPerMessageMax: number;
  xpCooldownSeconds: number;
  levelUpChannelId: string | null;
  levelUpMessage: string;
  /** Level -> role ID */
  levelRoles: Record<number, string>;
  /** Whether to announce level-ups */
  announceLevelUp: boolean;
  /** Stack level roles (false = replace previous) */
  stackRoles: boolean;
}

export interface EconomyConfig {
  currencyName: string;
  currencySymbol: string;
  dailyAmount: number;
  dailyCooldownHours: number;
  messageRewardMin: number;
  messageRewardMax: number;
  messageRewardCooldownSeconds: number;
  startingBalance: number;
  shop: ShopItem[];
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
  /** Role to grant, if any */
  roleId?: string;
}

export interface AutorolesConfig {
  /** Role IDs assigned on join */
  onJoinRoles: string[];
  /** Reaction role configs */
  reactionRoles: ReactionRoleConfig[];
}

export interface ReactionRoleConfig {
  messageId: string;
  channelId: string;
  emoji: string;
  roleId: string;
}

export interface WelcomeConfig {
  welcomeChannelId: string | null;
  leaveChannelId: string | null;
  welcomeMessage: string;
  leaveMessage: string;
  welcomeEmbed: boolean;
}

export interface LoggingConfig {
  channelId: string | null;
  logMemberJoin: boolean;
  logMemberLeave: boolean;
  logMessageDelete: boolean;
  logMessageEdit: boolean;
  logVoice: boolean;
  logRoleChanges: boolean;
  logChannelChanges: boolean;
}

export interface StarboardConfig {
  enabled: boolean;
  channelId: string | null;
  threshold: number;
  emoji: string;
  selfStar: boolean;
}

export interface AutoVoiceConfig {
  enabled: boolean;
  creatorChannelId: string | null;
  categoryChannelId: string | null;
  nameTemplate: string;
}

/** Per-module configuration schema (used to drive /config command UI) */
export interface ConfigSchemaEntry {
  key: string;
  label: string;
  type: 'boolean' | 'string' | 'number' | 'channel' | 'role' | 'user' | 'string[]' | 'role[]' | 'channel[]';
  default: unknown;
  description: string;
}

export interface ConfigSchemaSection {
  module: string;
  label: string;
  entries: ConfigSchemaEntry[];
}

/** Runtime context passed to commands */
export interface CommandContext {
  client: Client;
  guild: Guild | null;
  guildId: string | null;
  config: GuildConfig;
  db: import('../db').Database;
  logger: import('../utils/logger').Logger;
}

/** Runtime context passed to modules */
export interface ModuleContext {
  client: Client;
  db: import('../db').Database;
  logger: import('../utils/logger').Logger;
  /** Helper: get the live config for a guild */
  getConfig: (guildId: string) => Promise<GuildConfig>;
  /** Helper: update a config field for a guild */
  setConfig: (guildId: string, path: string, value: unknown) => Promise<void>;
  /** Helper: force-reload config from disk for a guild */
  reload: (guildId: string) => Promise<GuildConfig>;
  /** Helper: publish updated config to the dashboard JSON files */
  publishConfig?: (guildId: string) => Promise<void>;
  /** Helper: emit module log */
  log: (msg: string) => void;
}

/** Shared database row shapes */
export interface UserRow {
  guildId: string;
  userId: string;
  xp: number;
  level: number;
  coins: number;
  lastDaily: number | null;
  lastMessageReward: number | null;
  warnings: number;
  createdAt: number;
}

export interface WarningRow {
  id: number;
  guildId: string;
  userId: string;
  moderatorId: string;
  reason: string;
  createdAt: number;
}

export interface ReminderRow {
  id: number;
  guildId: string | null;
  channelId: string | null;
  userId: string;
  remindAt: number;
  message: string;
  createdAt: number;
}

export interface GiveawayRow {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  prize: string;
  endsAt: number;
  hostId: string;
  winnerCount: number;
  ended: number;
}

export interface PollRow {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  question: string;
  options: string;
  endsAt: number | null;
  hostId: string;
}

export interface StarboardRow {
  id: number;
  guildId: string;
  sourceMessageId: string;
  sourceChannelId: string;
  starboardMessageId: string;
  stars: number;
}
