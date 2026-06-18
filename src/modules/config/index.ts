/**
 * Config Dashboard module — FULL version with flattened subcommand groups.
 *
 * Discord only allows ONE level of subcommand groups, so nested groups like
 * "moderation > word-filter > add" are flattened to top-level groups like
 * "word-filter > add". The command list:
 *
 *   /config overview | view | export | reload | set | reset
 *   /config module list|enable|disable
 *
 *   /config moderation log-channel|mute-role|dm-on-action
 *   /config word-filter add|remove|list
 *   /config bypass-role add|remove|list
 *   /config automod enable|action|spam-threshold|spam-window
 *   /config raid-protection enable|action|threshold|window
 *
 *   /config leveling channel|message|announce|stack|xp-range|cooldown
 *   /config level-role add|remove|list
 *
 *   /config economy currency|daily|starting-balance|message-reward
 *   /config shop add|remove|list
 *
 *   /config join-role add|remove|list
 *
 *   /config welcome channel|leave-channel|message|leave-message|embed
 *   /config logging channel|toggle
 *   /config starboard enable|channel|threshold|emoji
 *   /config autovoice enable|creator|category|template
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  Events,
  type Client,
  type ChatInputCommandInteraction,
  type SlashCommandSubcommandBuilder,
  type SlashCommandSubcommandGroupBuilder,
} from 'discord.js';
import yaml from 'js-yaml';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { listModules } from '../registry';
import { embed, replyError, replySuccess } from '../../utils/embeds';
import { truncate, getByPath, fmt } from '../../utils';
import type { Database } from '../../db';

const MODULE_ID = 'config';

let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;
let setConfig: (guildId: string, key: string, value: unknown) => Promise<void>;
let reload: (guildId: string) => Promise<GuildConfig>;
let publishConfig: ((guildId: string) => Promise<void>) | null = null;

// =====================================================================
// Helpers
// =====================================================================
async function publish(gid: string): Promise<void> {
  try {
    if (publishConfig) await publishConfig(gid);
  } catch {
    // ignore
  }
}
async function setAndPublish(gid: string, key: string, value: unknown): Promise<void> {
  await setConfig(gid, key, value);
  await publish(gid);
}

// =====================================================================
// /config command builder
// =====================================================================
const b = new SlashCommandBuilder()
  .setName('config')
  .setDescription('Configure the bot for this server.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

// --- Top-level subcommands ---
b.addSubcommand((s: SlashCommandSubcommandBuilder) => s.setName('overview').setDescription('Show an overview of modules and key settings.'))
  .addSubcommand((s) => s.setName('view').setDescription('Show the full current config as YAML.'))
  .addSubcommand((s) => s.setName('export').setDescription('Export config as YAML for saving to a file.'))
  .addSubcommand((s) => s.setName('reload').setDescription('Force-reload config from disk.'))
  .addSubcommand((s) =>
    s.setName('set').setDescription('Set any config value by dotted path.')
      .addStringOption((o) => o.setName('key').setDescription('Config key (e.g. moderation.automod.enabled)').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('value').setDescription('Value (string/number/boolean/JSON)').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('reset').setDescription('Reset a config key to its default.')
      .addStringOption((o) => o.setName('key').setDescription('Config key').setRequired(true).setAutocomplete(true)),
  );

// --- /config module ---
b.addSubcommandGroup((g: SlashCommandSubcommandGroupBuilder) =>
  g.setName('module').setDescription('Enable or disable modules.')
    .addSubcommand((s) => s.setName('list').setDescription('List all modules and their status.'))
    .addSubcommand((s) => s.setName('enable').setDescription('Enable a module.')
      .addStringOption((o) => o.setName('module').setDescription('Module id').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('disable').setDescription('Disable a module.')
      .addStringOption((o) => o.setName('module').setDescription('Module id').setRequired(true).setAutocomplete(true))),
);

// --- /config moderation (single subs only, no nested groups) ---
b.addSubcommandGroup((g) =>
  g.setName('moderation').setDescription('Configure moderation basics.')
    .addSubcommand((s) => s.setName('log-channel').setDescription('Set the mod log channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (omit to clear)').setRequired(false)))
    .addSubcommand((s) => s.setName('mute-role').setDescription('Set the mute role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role (omit to clear)').setRequired(false)))
    .addSubcommand((s) => s.setName('dm-on-action').setDescription('Toggle DMing users on mod action.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true))),
);

// --- /config word-filter (flattened from moderation.word-filter) ---
b.addSubcommandGroup((g) =>
  g.setName('word-filter').setDescription('Manage the automod word filter.')
    .addSubcommand((s) => s.setName('add').setDescription('Add a word to the filter.')
      .addStringOption((o) => o.setName('word').setDescription('Word to filter').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a word.')
      .addStringOption((o) => o.setName('word').setDescription('Word to remove').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List filtered words.'))
    .addSubcommand((s) => s.setName('clear').setDescription('Clear all filtered words.')),
);

// --- /config bypass-role ---
b.addSubcommandGroup((g) =>
  g.setName('bypass-role').setDescription('Manage automod bypass roles.')
    .addSubcommand((s) => s.setName('add').setDescription('Add a bypass role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a bypass role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List bypass roles.')),
);

// --- /config automod ---
b.addSubcommandGroup((g) =>
  g.setName('automod').setDescription('Configure automod.')
    .addSubcommand((s) => s.setName('enable').setDescription('Enable or disable automod.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true)))
    .addSubcommand((s) => s.setName('action').setDescription('Action when automod triggers.')
      .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true)
        .addChoices(
          { name: 'Warn', value: 'warn' },
          { name: 'Mute (10m)', value: 'mute' },
          { name: 'Kick', value: 'kick' },
          { name: 'Ban', value: 'ban' },
        )))
    .addSubcommand((s) => s.setName('spam-threshold').setDescription('How many messages in the window = spam.')
      .addIntegerOption((o) => o.setName('count').setDescription('Message count').setMinValue(2).setMaxValue(50).setRequired(true)))
    .addSubcommand((s) => s.setName('spam-window').setDescription('Spam detection window in seconds.')
      .addIntegerOption((o) => o.setName('seconds').setDescription('Seconds').setMinValue(1).setMaxValue(60).setRequired(true))),
);

// --- /config raid-protection ---
b.addSubcommandGroup((g) =>
  g.setName('raid-protection').setDescription('Configure raid protection.')
    .addSubcommand((s) => s.setName('enable').setDescription('Enable or disable raid protection.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true)))
    .addSubcommand((s) => s.setName('action').setDescription('Action on raid.')
      .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true)
        .addChoices(
          { name: 'Kick', value: 'kick' },
          { name: 'Ban', value: 'ban' },
          { name: 'Lockdown', value: 'lockdown' },
        )))
    .addSubcommand((s) => s.setName('threshold').setDescription('Joins in window to trigger.')
      .addIntegerOption((o) => o.setName('count').setDescription('Join count').setMinValue(3).setMaxValue(100).setRequired(true)))
    .addSubcommand((s) => s.setName('window').setDescription('Raid window in seconds.')
      .addIntegerOption((o) => o.setName('seconds').setDescription('Seconds').setMinValue(5).setMaxValue(300).setRequired(true))),
);

// --- /config leveling ---
b.addSubcommandGroup((g) =>
  g.setName('leveling').setDescription('Configure leveling.')
    .addSubcommand((s) => s.setName('channel').setDescription('Level-up announcement channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (omit to use current channel)').setRequired(false)))
    .addSubcommand((s) => s.setName('message').setDescription('Set level-up message. Vars: {user},{username},{level},{server}')
      .addStringOption((o) => o.setName('message').setDescription('Message template').setRequired(true)))
    .addSubcommand((s) => s.setName('announce').setDescription('Toggle announcing level-ups.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true)))
    .addSubcommand((s) => s.setName('stack').setDescription('Stack level roles vs. replace.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True = keep all, False = only highest').setRequired(true)))
    .addSubcommand((s) => s.setName('xp-range').setDescription('XP-per-message range.')
      .addIntegerOption((o) => o.setName('min').setDescription('Min XP').setMinValue(1).setMaxValue(1000).setRequired(true))
      .addIntegerOption((o) => o.setName('max').setDescription('Max XP').setMinValue(1).setMaxValue(1000).setRequired(true)))
    .addSubcommand((s) => s.setName('cooldown').setDescription('XP cooldown in seconds.')
      .addIntegerOption((o) => o.setName('seconds').setDescription('Seconds').setMinValue(0).setMaxValue(3600).setRequired(true))),
);

// --- /config level-role (flattened from leveling.level-role) ---
b.addSubcommandGroup((g) =>
  g.setName('level-role').setDescription('Manage level-up roles.')
    .addSubcommand((s) => s.setName('add').setDescription('Add a role to grant at a level.')
      .addIntegerOption((o) => o.setName('level').setDescription('Level').setMinValue(1).setMaxValue(500).setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Role to grant').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a level-role entry.')
      .addIntegerOption((o) => o.setName('level').setDescription('Level').setMinValue(1).setMaxValue(500).setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List level-role entries.')),
);

// --- /config economy ---
b.addSubcommandGroup((g) =>
  g.setName('economy').setDescription('Configure economy basics.')
    .addSubcommand((s) => s.setName('currency').setDescription('Set currency name & symbol.')
      .addStringOption((o) => o.setName('name').setDescription('Currency name (e.g. Coins)').setRequired(true))
      .addStringOption((o) => o.setName('symbol').setDescription('Symbol (e.g. :coin: or $)').setRequired(true)))
    .addSubcommand((s) => s.setName('daily').setDescription('Set daily reward.')
      .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setMinValue(0).setMaxValue(1000000).setRequired(true))
      .addIntegerOption((o) => o.setName('cooldown_hours').setDescription('Cooldown hours (default 24)').setMinValue(1).setMaxValue(168).setRequired(false)))
    .addSubcommand((s) => s.setName('starting-balance').setDescription('Starting balance for new users.')
      .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setMinValue(0).setMaxValue(1000000).setRequired(true)))
    .addSubcommand((s) => s.setName('message-reward').setDescription('Coins-per-message range.')
      .addIntegerOption((o) => o.setName('min').setDescription('Min').setMinValue(0).setMaxValue(1000).setRequired(true))
      .addIntegerOption((o) => o.setName('max').setDescription('Max').setMinValue(0).setMaxValue(1000).setRequired(true))
      .addIntegerOption((o) => o.setName('cooldown_seconds').setDescription('Cooldown seconds').setMinValue(0).setMaxValue(3600).setRequired(false))),
);

// --- /config shop (flattened from economy.shop) ---
b.addSubcommandGroup((g) =>
  g.setName('shop').setDescription('Manage the shop.')
    .addSubcommand((s) => s.setName('add').setDescription('Add an item.')
      .addStringOption((o) => o.setName('name').setDescription('Item name').setRequired(true))
      .addIntegerOption((o) => o.setName('price').setDescription('Price').setMinValue(1).setMaxValue(1000000000).setRequired(true))
      .addStringOption((o) => o.setName('description').setDescription('Item description').setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Role to grant on purchase (optional)').setRequired(false)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove an item.')
      .addStringOption((o) => o.setName('item').setDescription('Item name').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List all shop items.')),
);

// --- /config join-role (flattened from autoroles.join-role) ---
b.addSubcommandGroup((g) =>
  g.setName('join-role').setDescription('Manage roles auto-assigned on join.')
    .addSubcommand((s) => s.setName('add').setDescription('Add a join role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('remove').setDescription('Remove a join role.')
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('List join roles.')),
);

// --- /config welcome ---
b.addSubcommandGroup((g) =>
  g.setName('welcome').setDescription('Configure welcome & leave messages.')
    .addSubcommand((s) => s.setName('channel').setDescription('Set the welcome channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (omit to clear)').setRequired(false)))
    .addSubcommand((s) => s.setName('leave-channel').setDescription('Set the leave channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (omit to clear)').setRequired(false)))
    .addSubcommand((s) => s.setName('message').setDescription('Welcome message. Vars: {user},{username},{server},{count}')
      .addStringOption((o) => o.setName('message').setDescription('Message').setRequired(true)))
    .addSubcommand((s) => s.setName('leave-message').setDescription('Leave message.')
      .addStringOption((o) => o.setName('message').setDescription('Message').setRequired(true)))
    .addSubcommand((s) => s.setName('embed').setDescription('Toggle embed welcome messages.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true))),
);

// --- /config logging ---
b.addSubcommandGroup((g) =>
  g.setName('logging').setDescription('Configure server logging.')
    .addSubcommand((s) => s.setName('channel').setDescription('Set the logging channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel (omit to clear)').setRequired(false)))
    .addSubcommand((s) => s.setName('toggle').setDescription('Toggle a specific log type.')
      .addStringOption((o) => o.setName('type').setDescription('Log type').setRequired(true)
        .addChoices(
          { name: 'Member Join', value: 'logMemberJoin' },
          { name: 'Member Leave', value: 'logMemberLeave' },
          { name: 'Message Delete', value: 'logMessageDelete' },
          { name: 'Message Edit', value: 'logMessageEdit' },
          { name: 'Voice Activity', value: 'logVoice' },
          { name: 'Role Changes', value: 'logRoleChanges' },
          { name: 'Channel Changes', value: 'logChannelChanges' },
        ))
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true))),
);

// --- /config starboard ---
b.addSubcommandGroup((g) =>
  g.setName('starboard').setDescription('Configure the starboard.')
    .addSubcommand((s) => s.setName('enable').setDescription('Enable/disable starboard.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true)))
    .addSubcommand((s) => s.setName('channel').setDescription('Set the starboard channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Channel').setRequired(false)))
    .addSubcommand((s) => s.setName('threshold').setDescription('Stars required.')
      .addIntegerOption((o) => o.setName('count').setDescription('Star count').setMinValue(1).setMaxValue(100).setRequired(true)))
    .addSubcommand((s) => s.setName('emoji').setDescription('Set the starboard emoji.')
      .addStringOption((o) => o.setName('emoji').setDescription('Emoji (e.g. ⭐)').setRequired(true))),
);

// --- /config autovoice ---
b.addSubcommandGroup((g) =>
  g.setName('autovoice').setDescription('Configure auto voice channels.')
    .addSubcommand((s) => s.setName('enable').setDescription('Enable/disable auto voice.')
      .addBooleanOption((o) => o.setName('enabled').setDescription('True/False').setRequired(true)))
    .addSubcommand((s) => s.setName('creator').setDescription('Set the creator voice channel.')
      .addChannelOption((o) => o.setName('channel').setDescription('Voice channel').setRequired(false)))
    .addSubcommand((s) => s.setName('category').setDescription('Set the category for new channels.')
      .addChannelOption((o) => o.setName('channel').setDescription('Category channel').setRequired(false)))
    .addSubcommand((s) => s.setName('template').setDescription('Name template. Vars: {user},{username}')
      .addStringOption((o) => o.setName('template').setDescription('Template').setRequired(true))),
);

registerCommand({ data: b, execute: handleConfig }, MODULE_ID);

// =====================================================================
// Main dispatcher
// =====================================================================
async function handleConfig(interaction: ChatInputCommandInteraction): Promise<unknown> {
  if (!interaction.guild) return replyError(interaction, 'Config commands only work in servers.');
  const gid = interaction.guild.id;
  const sub = interaction.options.getSubcommand();
  const group = interaction.options.getSubcommandGroup();
  const cfg = await getConfig(gid);

  if (!group) return handleTopLevel(interaction, gid, cfg, sub);
  switch (group) {
    case 'module':           return handleModule(interaction, gid, cfg, sub);
    case 'moderation':       return handleModeration(interaction, gid, cfg, sub);
    case 'word-filter':      return handleWordFilter(interaction, gid, cfg, sub);
    case 'bypass-role':      return handleBypassRole(interaction, gid, cfg, sub);
    case 'automod':          return handleAutomod(interaction, gid, cfg, sub);
    case 'raid-protection':  return handleRaidProtection(interaction, gid, cfg, sub);
    case 'leveling':         return handleLeveling(interaction, gid, cfg, sub);
    case 'level-role':       return handleLevelRole(interaction, gid, cfg, sub);
    case 'economy':          return handleEconomy(interaction, gid, cfg, sub);
    case 'shop':             return handleShop(interaction, gid, cfg, sub);
    case 'join-role':        return handleJoinRole(interaction, gid, cfg, sub);
    case 'welcome':          return handleWelcome(interaction, gid, cfg, sub);
    case 'logging':          return handleLogging(interaction, gid, cfg, sub);
    case 'starboard':        return handleStarboard(interaction, gid, cfg, sub);
    case 'autovoice':        return handleAutovoice(interaction, gid, cfg, sub);
    default:                 return replyError(interaction, `Unknown config group: \`${group}\``);
  }
}

// =====================================================================
// Handlers — top-level
// =====================================================================
async function handleTopLevel(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'overview') {
    const mods = listModules().map((m) => {
      const enabled = cfg.modules[m.id] !== false;
      return `${enabled ? '🟢' : '🔴'} **${m.name}** (\`${m.id}\`) — ${truncate(m.description, 80)}`;
    });
    const e = embed('primary')
      .setTitle(`Bot Overview — ${interaction.guild!.name}`)
      .addFields(
        { name: 'Modules', value: mods.join('\n') || '(none)' },
        { name: 'Key Channels', value: [
          `Welcome: ${cfg.welcome.welcomeChannelId ? `<#${cfg.welcome.welcomeChannelId}>` : '(unset)'}`,
          `Mod log: ${cfg.moderation.modLogChannelId ? `<#${cfg.moderation.modLogChannelId}>` : '(unset)'}`,
          `Logging: ${cfg.logging.channelId ? `<#${cfg.logging.channelId}>` : '(unset)'}`,
          `Starboard: ${cfg.starboard.channelId ? `<#${cfg.starboard.channelId}>` : '(unset)'}`,
          `Level-up: ${cfg.leveling.levelUpChannelId ? `<#${cfg.leveling.levelUpChannelId}>` : '(current channel)'}`,
        ].join('\n') },
        { name: 'Leveling', value: `XP/msg: ${cfg.leveling.xpPerMessageMin}-${cfg.leveling.xpPerMessageMax} • Level roles: ${Object.keys(cfg.leveling.levelRoles).length} • Cooldown: ${cfg.leveling.xpCooldownSeconds}s` },
        { name: 'Economy', value: `${cfg.economy.currencyName} ${cfg.economy.currencySymbol} • Daily: ${fmt(cfg.economy.dailyAmount)} • Starting: ${fmt(cfg.economy.startingBalance)} • Shop: ${cfg.economy.shop.length} items` },
        { name: 'Moderation', value: `Automod: ${cfg.moderation.automod.enabled ? 'ON' : 'OFF'} • Words: ${cfg.moderation.automod.wordFilter.length} • Raid protection: ${cfg.moderation.raidProtection.enabled ? 'ON' : 'OFF'}` },
      )
      .setTimestamp();
    return interaction.reply({ embeds: [e], ephemeral: true });
  }

  if (sub === 'view' || sub === 'export') {
    const fresh = sub === 'export' ? await reload(gid) : cfg;
    const e = embed('info')
      .setTitle(`Config ${sub === 'export' ? 'Export' : 'View'} — ${interaction.guild!.name}`)
      .setDescription(`\`\`\`yaml\n${truncate(yaml.dump(fresh), 4000)}\n\`\`\``)
      .setFooter({ text: sub === 'export' ? 'Save this as configs/guilds/<guildId>.yaml' : '' });
    return interaction.reply({ embeds: [e], ephemeral: true });
  }

  if (sub === 'reload') {
    await reload(gid);
    await publish(gid);
    return replySuccess(interaction, 'Config reloaded from disk.');
  }

  if (sub === 'set') {
    const key = interaction.options.getString('key', true);
    const raw = interaction.options.getString('value', true);
    const current = getByPath(cfg, key);
    if (current === undefined) return replyError(interaction, `Unknown config key: \`${key}\``);
    let value: unknown;
    if (typeof current === 'boolean') value = raw === 'true';
    else if (typeof current === 'number') {
      value = Number(raw);
      if (Number.isNaN(value)) return replyError(interaction, 'Expected a number.');
    } else if (Array.isArray(current)) {
      try { value = JSON.parse(raw); if (!Array.isArray(value)) return replyError(interaction, 'Expected a JSON array.'); }
      catch { value = raw.split(',').map((s) => s.trim()); }
    } else if (typeof current === 'object' && current !== null) {
      try { value = JSON.parse(raw); }
      catch { return replyError(interaction, 'Expected valid JSON for this object key.'); }
    } else { value = raw; }
    await setAndPublish(gid, key, value);
    return replySuccess(interaction, `Set \`${key}\` = \`${truncate(JSON.stringify(value), 200)}\``);
  }

  if (sub === 'reset') {
    const key = interaction.options.getString('key', true);
    db.deleteGuildConfigOverride(gid, key);
    await reload(gid);
    await publish(gid);
    return replySuccess(interaction, `Reset \`${key}\` to default.`);
  }
}

// =====================================================================
// Handlers — groups
// =====================================================================
async function handleModule(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'list') {
    const e = embed('info').setTitle('Modules').setDescription(
      listModules().map((m) => {
        const enabled = cfg.modules[m.id] !== false;
        return `${enabled ? '🟢' : '🔴'} \`${m.id}\` — ${m.name}: ${truncate(m.description, 60)}`;
      }).join('\n'),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
  const moduleId = interaction.options.getString('module', true);
  if (!listModules().some((m) => m.id === moduleId)) return replyError(interaction, `Unknown module: \`${moduleId}\``);
  const next = sub === 'enable';
  await setAndPublish(gid, `modules.${moduleId}`, next);
  return replySuccess(interaction, `**${next ? 'Enabled' : 'Disabled'}** the \`${moduleId}\` module.${!next ? ' Commands from this module are now blocked.' : ''}`);
}

async function handleModeration(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'log-channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'moderation.modLogChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Mod log channel set to <#${ch.id}>.` : 'Mod log channel cleared.');
  }
  if (sub === 'mute-role') {
    const r = interaction.options.getRole('role');
    await setAndPublish(gid, 'moderation.muteRoleId', r?.id ?? null);
    return replySuccess(interaction, r ? `Mute role set to <@&${r.id}>.` : 'Mute role cleared.');
  }
  if (sub === 'dm-on-action') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'moderation.dmOnAction', v);
    return replySuccess(interaction, `DM on action: **${v ? 'ON' : 'OFF'}**.`);
  }
}

async function handleWordFilter(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  const words = [...cfg.moderation.automod.wordFilter];
  if (sub === 'add') {
    const w = interaction.options.getString('word', true).toLowerCase();
    if (words.includes(w)) return replyError(interaction, `\`${w}\` is already in the filter.`);
    words.push(w);
    await setAndPublish(gid, 'moderation.automod.wordFilter', words);
    return replySuccess(interaction, `Added \`${w}\` to the word filter (${words.length} total).`);
  }
  if (sub === 'remove') {
    const w = interaction.options.getString('word', true).toLowerCase();
    if (!words.includes(w)) return replyError(interaction, `\`${w}\` is not in the filter.`);
    const next = words.filter((x) => x !== w);
    await setAndPublish(gid, 'moderation.automod.wordFilter', next);
    return replySuccess(interaction, `Removed \`${w}\` from the filter (${next.length} remaining).`);
  }
  if (sub === 'clear') {
    await setAndPublish(gid, 'moderation.automod.wordFilter', []);
    return replySuccess(interaction, 'Cleared all filtered words.');
  }
  if (sub === 'list') {
    const e = embed('info').setTitle(`Word Filter (${words.length})`).setDescription(
      words.length === 0 ? '(empty)' : words.map((w) => `\`${w}\``).join(', '),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
}

async function handleBypassRole(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  const roles = [...cfg.moderation.automod.bypassRoles];
  if (sub === 'add') {
    const r = interaction.options.getRole('role', true);
    if (roles.includes(r.id)) return replyError(interaction, 'That role is already a bypass role.');
    roles.push(r.id);
    await setAndPublish(gid, 'moderation.automod.bypassRoles', roles);
    return replySuccess(interaction, `Added <@&${r.id}> as a bypass role (${roles.length} total).`);
  }
  if (sub === 'remove') {
    const r = interaction.options.getRole('role', true);
    if (!roles.includes(r.id)) return replyError(interaction, 'That role is not a bypass role.');
    const next = roles.filter((x) => x !== r.id);
    await setAndPublish(gid, 'moderation.automod.bypassRoles', next);
    return replySuccess(interaction, `Removed <@&${r.id}> from bypass roles (${next.length} remaining).`);
  }
  if (sub === 'list') {
    const e = embed('info').setTitle(`Bypass Roles (${roles.length})`).setDescription(
      roles.length === 0 ? '(none)' : roles.map((id) => `<@&${id}>`).join(', '),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
}

async function handleAutomod(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'enable') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'moderation.automod.enabled', v);
    return replySuccess(interaction, `Automod: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'action') {
    const a = interaction.options.getString('action', true) as 'warn'|'mute'|'kick'|'ban';
    await setAndPublish(gid, 'moderation.automod.action', a);
    return replySuccess(interaction, `Automod action: **${a}**.`);
  }
  if (sub === 'spam-threshold') {
    const n = interaction.options.getInteger('count', true);
    await setAndPublish(gid, 'moderation.automod.spamThreshold', n);
    return replySuccess(interaction, `Spam threshold: **${n}** messages.`);
  }
  if (sub === 'spam-window') {
    const n = interaction.options.getInteger('seconds', true);
    await setAndPublish(gid, 'moderation.automod.spamWindowSeconds', n);
    return replySuccess(interaction, `Spam window: **${n}s**.`);
  }
}

async function handleRaidProtection(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'enable') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'moderation.raidProtection.enabled', v);
    return replySuccess(interaction, `Raid protection: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'action') {
    const a = interaction.options.getString('action', true) as 'kick'|'ban'|'lockdown';
    await setAndPublish(gid, 'moderation.raidProtection.action', a);
    return replySuccess(interaction, `Raid action: **${a}**.`);
  }
  if (sub === 'threshold') {
    const n = interaction.options.getInteger('count', true);
    await setAndPublish(gid, 'moderation.raidProtection.joinThreshold', n);
    return replySuccess(interaction, `Raid threshold: **${n}** joins.`);
  }
  if (sub === 'window') {
    const n = interaction.options.getInteger('seconds', true);
    await setAndPublish(gid, 'moderation.raidProtection.joinWindowSeconds', n);
    return replySuccess(interaction, `Raid window: **${n}s**.`);
  }
}

async function handleLeveling(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'leveling.levelUpChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Level-up channel set to <#${ch.id}>.` : 'Level-up channel cleared (will use current channel).');
  }
  if (sub === 'message') {
    const m = interaction.options.getString('message', true);
    await setAndPublish(gid, 'leveling.levelUpMessage', m);
    return replySuccess(interaction, `Level-up message set to:\n> ${truncate(m, 500)}`);
  }
  if (sub === 'announce') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'leveling.announceLevelUp', v);
    return replySuccess(interaction, `Level-up announcements: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'stack') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'leveling.stackRoles', v);
    return replySuccess(interaction, `Level role stacking: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'xp-range') {
    const min = interaction.options.getInteger('min', true);
    const max = interaction.options.getInteger('max', true);
    if (min > max) return replyError(interaction, 'Min cannot be greater than max.');
    await setAndPublish(gid, 'leveling.xpPerMessageMin', min);
    await setAndPublish(gid, 'leveling.xpPerMessageMax', max);
    return replySuccess(interaction, `XP per message: **${min}-${max}**.`);
  }
  if (sub === 'cooldown') {
    const s = interaction.options.getInteger('seconds', true);
    await setAndPublish(gid, 'leveling.xpCooldownSeconds', s);
    return replySuccess(interaction, `XP cooldown: **${s}s**.`);
  }
}

async function handleLevelRole(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  const roles = { ...cfg.leveling.levelRoles };
  if (sub === 'add') {
    const lvl = interaction.options.getInteger('level', true);
    const role = interaction.options.getRole('role', true);
    roles[lvl] = role.id;
    await setAndPublish(gid, 'leveling.levelRoles', roles);
    return replySuccess(interaction, `At level **${lvl}**, members will receive <@&${role.id}>.`);
  }
  if (sub === 'remove') {
    const lvl = interaction.options.getInteger('level', true);
    if (!(lvl in roles)) return replyError(interaction, `No role set for level ${lvl}.`);
    delete roles[lvl];
    await setAndPublish(gid, 'leveling.levelRoles', roles);
    return replySuccess(interaction, `Removed level-role entry for level **${lvl}**.`);
  }
  if (sub === 'list') {
    const entries = Object.entries(roles).sort((a, b) => Number(a[0]) - Number(b[0]));
    const e = embed('info').setTitle(`Level Roles (${entries.length})`).setDescription(
      entries.length === 0 ? '(none)' : entries.map(([lvl, rid]) => `Level **${lvl}** → <@&${rid}>`).join('\n'),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
}

async function handleEconomy(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'currency') {
    const name = interaction.options.getString('name', true);
    const symbol = interaction.options.getString('symbol', true);
    await setAndPublish(gid, 'economy.currencyName', name);
    await setAndPublish(gid, 'economy.currencySymbol', symbol);
    return replySuccess(interaction, `Currency: **${name}** (${symbol}).`);
  }
  if (sub === 'daily') {
    const amount = interaction.options.getInteger('amount', true);
    const cooldown = interaction.options.getInteger('cooldown_hours') ?? 24;
    await setAndPublish(gid, 'economy.dailyAmount', amount);
    await setAndPublish(gid, 'economy.dailyCooldownHours', cooldown);
    return replySuccess(interaction, `Daily reward: **${fmt(amount)}** every **${cooldown}h**.`);
  }
  if (sub === 'starting-balance') {
    const amount = interaction.options.getInteger('amount', true);
    await setAndPublish(gid, 'economy.startingBalance', amount);
    return replySuccess(interaction, `Starting balance: **${fmt(amount)}**.`);
  }
  if (sub === 'message-reward') {
    const min = interaction.options.getInteger('min', true);
    const max = interaction.options.getInteger('max', true);
    const cooldown = interaction.options.getInteger('cooldown_seconds') ?? cfg.economy.messageRewardCooldownSeconds;
    if (min > max) return replyError(interaction, 'Min cannot be greater than max.');
    await setAndPublish(gid, 'economy.messageRewardMin', min);
    await setAndPublish(gid, 'economy.messageRewardMax', max);
    await setAndPublish(gid, 'economy.messageRewardCooldownSeconds', cooldown);
    return replySuccess(interaction, `Message reward: **${min}-${max}** every **${cooldown}s**.`);
  }
}

async function handleShop(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  const shop = [...cfg.economy.shop];
  if (sub === 'add') {
    const name = interaction.options.getString('name', true);
    const price = interaction.options.getInteger('price', true);
    const description = interaction.options.getString('description', true);
    const role = interaction.options.getRole('role');
    const id = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    if (shop.some((i) => i.id === id)) return replyError(interaction, `An item with id \`${id}\` already exists.`);
    shop.push({ id, name, price, description, roleId: role?.id });
    await setAndPublish(gid, 'economy.shop', shop);
    return replySuccess(interaction, `Added **${name}** to the shop for **${fmt(price)}** ${cfg.economy.currencySymbol}.${role ? ` Grants <@&${role.id}>.` : ''}`);
  }
  if (sub === 'remove') {
    const name = interaction.options.getString('item', true);
    const item = shop.find((i) => i.name.toLowerCase() === name.toLowerCase() || i.id === name.toLowerCase());
    if (!item) return replyError(interaction, 'Item not found.');
    const next = shop.filter((i) => i.id !== item.id);
    await setAndPublish(gid, 'economy.shop', next);
    return replySuccess(interaction, `Removed **${item.name}** from the shop.`);
  }
  if (sub === 'list') {
    const e = embed('info').setTitle(`Shop — ${interaction.guild!.name} (${shop.length} items)`).setDescription(
      shop.length === 0 ? '(empty)' : shop.map((i) => `**${i.name}** — ${fmt(i.price)} ${cfg.economy.currencySymbol}\n> ${truncate(i.description, 200)}${i.roleId ? `\n> Grants <@&${i.roleId}>` : ''}`).join('\n\n'),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
}

async function handleJoinRole(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  const roles = [...cfg.autoroles.onJoinRoles];
  if (sub === 'add') {
    const r = interaction.options.getRole('role', true);
    if (roles.includes(r.id)) return replyError(interaction, 'That role is already a join role.');
    roles.push(r.id);
    await setAndPublish(gid, 'autoroles.onJoinRoles', roles);
    return replySuccess(interaction, `Added <@&${r.id}> to join roles (${roles.length} total).`);
  }
  if (sub === 'remove') {
    const r = interaction.options.getRole('role', true);
    if (!roles.includes(r.id)) return replyError(interaction, 'That role is not a join role.');
    const next = roles.filter((x) => x !== r.id);
    await setAndPublish(gid, 'autoroles.onJoinRoles', next);
    return replySuccess(interaction, `Removed <@&${r.id}> from join roles (${next.length} remaining).`);
  }
  if (sub === 'list') {
    const e = embed('info').setTitle(`Join Roles (${roles.length})`).setDescription(
      roles.length === 0 ? '(none)' : roles.map((id) => `<@&${id}>`).join(', '),
    );
    return interaction.reply({ embeds: [e], ephemeral: true });
  }
}

async function handleWelcome(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'welcome.welcomeChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Welcome channel: <#${ch.id}>.` : 'Welcome channel cleared.');
  }
  if (sub === 'leave-channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'welcome.leaveChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Leave channel: <#${ch.id}>.` : 'Leave channel cleared.');
  }
  if (sub === 'message') {
    const m = interaction.options.getString('message', true);
    await setAndPublish(gid, 'welcome.welcomeMessage', m);
    return replySuccess(interaction, `Welcome message set:\n> ${truncate(m, 500)}`);
  }
  if (sub === 'leave-message') {
    const m = interaction.options.getString('message', true);
    await setAndPublish(gid, 'welcome.leaveMessage', m);
    return replySuccess(interaction, `Leave message set:\n> ${truncate(m, 500)}`);
  }
  if (sub === 'embed') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'welcome.welcomeEmbed', v);
    return replySuccess(interaction, `Welcome embed: **${v ? 'ON' : 'OFF'}**.`);
  }
}

async function handleLogging(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'logging.channelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Logging channel: <#${ch.id}>.` : 'Logging channel cleared.');
  }
  if (sub === 'toggle') {
    const type = interaction.options.getString('type', true);
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, `logging.${type}`, v);
    return replySuccess(interaction, `\`${type}\`: **${v ? 'ON' : 'OFF'}**.`);
  }
}

async function handleStarboard(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'enable') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'starboard.enabled', v);
    return replySuccess(interaction, `Starboard: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'channel') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'starboard.channelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Starboard channel: <#${ch.id}>.` : 'Starboard channel cleared.');
  }
  if (sub === 'threshold') {
    const n = interaction.options.getInteger('count', true);
    await setAndPublish(gid, 'starboard.threshold', n);
    return replySuccess(interaction, `Starboard threshold: **${n}** stars.`);
  }
  if (sub === 'emoji') {
    const e = interaction.options.getString('emoji', true);
    await setAndPublish(gid, 'starboard.emoji', e);
    return replySuccess(interaction, `Starboard emoji: ${e}`);
  }
}

async function handleAutovoice(interaction: ChatInputCommandInteraction, gid: string, cfg: GuildConfig, sub: string): Promise<unknown> {
  if (sub === 'enable') {
    const v = interaction.options.getBoolean('enabled', true);
    await setAndPublish(gid, 'autovoice.enabled', v);
    return replySuccess(interaction, `Auto voice: **${v ? 'ON' : 'OFF'}**.`);
  }
  if (sub === 'creator') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'autovoice.creatorChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Creator channel: <#${ch.id}>.` : 'Creator channel cleared.');
  }
  if (sub === 'category') {
    const ch = interaction.options.getChannel('channel');
    await setAndPublish(gid, 'autovoice.categoryChannelId', ch?.id ?? null);
    return replySuccess(interaction, ch ? `Category: <#${ch.id}>.` : 'Category cleared.');
  }
  if (sub === 'template') {
    const t = interaction.options.getString('template', true);
    await setAndPublish(gid, 'autovoice.nameTemplate', t);
    return replySuccess(interaction, `Auto voice template: **${t}**`);
  }
}

// =====================================================================
// Autocomplete
// =====================================================================
registerEvent({
  name: Events.InteractionCreate,
  async execute(interaction: import('discord.js').Interaction) {
    if (!interaction.isAutocomplete()) return;
    if (interaction.commandName !== 'config') return;
    const gid = interaction.guildId;
    if (!gid) return interaction.respond([]);

    const sub = interaction.options.getSubcommand();
    const group = interaction.options.getSubcommandGroup();
    const focused = interaction.options.getFocused();
    const cfg = await getConfig(gid);

    if ((sub === 'set' || sub === 'reset') && !group) {
      const keys = getConfigKeys();
      return interaction.respond(keys.filter((k) => k.toLowerCase().includes(focused.toLowerCase())).slice(0, 25).map((k) => ({ name: k, value: k })));
    }

    if (group === 'module' && (sub === 'enable' || sub === 'disable')) {
      const mods = listModules().filter((m) => m.id.includes(focused.toLowerCase()) || m.name.toLowerCase().includes(focused.toLowerCase())).slice(0, 25);
      return interaction.respond(mods.map((m) => ({ name: `${m.name} (${m.id})`, value: m.id })));
    }

    if (group === 'shop' && sub === 'remove') {
      const items = cfg.economy.shop.filter((i) => i.name.toLowerCase().includes(focused.toLowerCase()) || i.id.includes(focused.toLowerCase())).slice(0, 25);
      return interaction.respond(items.map((i) => ({ name: `${i.name} (${fmt(i.price)} ${cfg.economy.currencySymbol})`, value: i.name })));
    }

    if (group === 'word-filter' && sub === 'remove') {
      const words = cfg.moderation.automod.wordFilter.filter((w) => w.toLowerCase().includes(focused.toLowerCase())).slice(0, 25);
      return interaction.respond(words.map((w) => ({ name: w, value: w })));
    }

    return interaction.respond([]);
  },
});

const CONFIG_KEYS: string[] = [
  'modules.moderation', 'modules.leveling', 'modules.economy', 'modules.autoroles', 'modules.welcome', 'modules.utilities', 'modules.config',
  'moderation.muteRoleId', 'moderation.modLogChannelId', 'moderation.dmOnAction',
  'moderation.automod.enabled', 'moderation.automod.wordFilter', 'moderation.automod.bypassRoles',
  'moderation.automod.spamThreshold', 'moderation.automod.spamWindowSeconds', 'moderation.automod.action',
  'moderation.raidProtection.enabled', 'moderation.raidProtection.joinThreshold',
  'moderation.raidProtection.joinWindowSeconds', 'moderation.raidProtection.action',
  'leveling.xpPerMessageMin', 'leveling.xpPerMessageMax', 'leveling.xpCooldownSeconds',
  'leveling.levelUpChannelId', 'leveling.levelUpMessage', 'leveling.announceLevelUp', 'leveling.stackRoles',
  'economy.currencyName', 'economy.currencySymbol', 'economy.dailyAmount', 'economy.dailyCooldownHours',
  'economy.messageRewardMin', 'economy.messageRewardMax', 'economy.messageRewardCooldownSeconds',
  'economy.startingBalance', 'economy.shop',
  'autoroles.onJoinRoles', 'autoroles.reactionRoles',
  'welcome.welcomeChannelId', 'welcome.leaveChannelId', 'welcome.welcomeMessage',
  'welcome.leaveMessage', 'welcome.welcomeEmbed',
  'logging.channelId', 'logging.logMemberJoin', 'logging.logMemberLeave',
  'logging.logMessageDelete', 'logging.logMessageEdit', 'logging.logVoice',
  'logging.logRoleChanges', 'logging.logChannelChanges',
  'starboard.enabled', 'starboard.channelId', 'starboard.threshold', 'starboard.emoji', 'starboard.selfStar',
  'autovoice.enabled', 'autovoice.creatorChannelId', 'autovoice.categoryChannelId', 'autovoice.nameTemplate',
];
function getConfigKeys(): string[] { return CONFIG_KEYS; }

// =====================================================================
// Module export
// =====================================================================
export const configModule: BotModule = {
  id: MODULE_ID,
  name: 'Config Dashboard',
  description: 'Per-guild configuration via /config command with subcommand groups.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
    setConfig = ctx.setConfig;
    reload = ctx.reload;
    publishConfig = (ctx as any).publishConfig ?? null;
  },
};
