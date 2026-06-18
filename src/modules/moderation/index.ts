/**
 * Moderation module.
 *
 * Provides: ban, kick, mute (timeout), unmute, warn, warnings,
 * clear-warnings, clear (bulk delete), lock, unlock, slowmode,
 * automod (word filter + spam detection), raid protection.
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type User,
  type Message,
  type Client,
  time as fmtTime,
} from 'discord.js';
import { Events } from 'discord.js';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { embed, replyError, replySuccess, COLORS } from '../../utils/embeds';
import { truncate, parseDuration } from '../../utils';
import type { Database } from '../../db';

const MODULE_ID = 'moderation';

// Module-scoped context — set by register() and used by event handlers.
let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;

async function sendModLog(
  guildId: string,
  content: string | EmbedBuilder,
): Promise<void> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;
  const cfg = (await getConfig(guildId)).moderation;
  if (!cfg.modLogChannelId) return;
  const ch = guild.channels.cache.get(cfg.modLogChannelId);
  if (!ch || !(ch as any).isTextBased || !(ch as any).isTextBased()) return;
  try {
    await (ch as any).send(typeof content === 'string' ? { content } : { embeds: [content] });
  } catch {
    // ignore
  }
}

async function dmUser(user: User, message: string): Promise<void> {
  try {
    await user.send(message);
  } catch {
    // DM closed
  }
}

// -----------------------------------------------------------------------
// /ban
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Ban a member from the server.')
      .addUserOption((o) => o.setName('user').setDescription('User to ban').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Reason for the ban').setRequired(false))
      .addIntegerOption((o) =>
        o.setName('delete_days').setDescription('Days of messages to delete (0-7)').setMinValue(0).setMaxValue(7).setRequired(false),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    async execute(interaction) {
      if (!interaction.guild || !interaction.member) return;
      const cfg = (await getConfig(interaction.guild.id)).moderation;
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const days = interaction.options.getInteger('delete_days') ?? 1;
      const mod = interaction.member as GuildMember;

      if (target.id === interaction.user.id) return replyError(interaction, "You can't ban yourself.");
      if (target.id === interaction.guild.ownerId) return replyError(interaction, "You can't ban the server owner.");

      let member: GuildMember | undefined;
      try {
        member = await interaction.guild.members.fetch(target.id);
      } catch {
        // not in guild — direct REST ban
      }
      if (member) {
        if (member.roles.highest.position >= mod.roles.highest.position) {
          return replyError(interaction, "That member has a role equal to or higher than yours.");
        }
        if (!member.bannable) return replyError(interaction, "I don't have permission to ban that member.");
      }

      await interaction.deferReply();
      try {
        if (cfg.dmOnAction) {
          await dmUser(target, `You were **banned** from **${interaction.guild.name}**.\nReason: ${reason}`);
        }
        await interaction.guild.bans.create(target.id, {
          deleteMessageSeconds: days * 86400,
          reason: `${interaction.user.tag}: ${reason}`,
        });

        const e = embed('danger')
          .setTitle('Member Banned')
          .addFields(
            { name: 'User', value: `<@${target.id}> (${target.tag})`, inline: true },
            { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Reason', value: truncate(reason, 1024) },
          )
          .setTimestamp();
        await sendModLog(interaction.guild.id, e);
        await interaction.editReply({ embeds: [e] });
      } catch (err) {
        await interaction.editReply({ content: `Failed to ban: ${(err as Error).message}` });
      }
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /kick
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Kick a member from the server.')
      .addUserOption((o) => o.setName('user').setDescription('User to kick').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Reason for the kick').setRequired(false))
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
    async execute(interaction) {
      if (!interaction.guild || !interaction.member) return;
      const cfg = (await getConfig(interaction.guild.id)).moderation;
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const mod = interaction.member as GuildMember;

      if (target.id === interaction.user.id) return replyError(interaction, "You can't kick yourself.");

      let member: GuildMember;
      try {
        member = await interaction.guild.members.fetch(target.id);
      } catch {
        return replyError(interaction, 'That user is not in this server.');
      }

      if (member.roles.highest.position >= mod.roles.highest.position) {
        return replyError(interaction, "That member has a role equal to or higher than yours.");
      }
      if (!member.kickable) return replyError(interaction, "I don't have permission to kick that member.");

      await interaction.deferReply();
      try {
        if (cfg.dmOnAction) {
          await dmUser(target, `You were **kicked** from **${interaction.guild.name}**.\nReason: ${reason}`);
        }
        await member.kick(`${interaction.user.tag}: ${reason}`);

        const e = embed('warning')
          .setTitle('Member Kicked')
          .addFields(
            { name: 'User', value: `<@${target.id}> (${target.tag})`, inline: true },
            { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Reason', value: truncate(reason, 1024) },
          )
          .setTimestamp();
        await sendModLog(interaction.guild.id, e);
        await interaction.editReply({ embeds: [e] });
      } catch (err) {
        await interaction.editReply({ content: `Failed to kick: ${(err as Error).message}` });
      }
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /mute /unmute
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('mute')
      .setDescription('Timeout a member (Discord timeout).')
      .addUserOption((o) => o.setName('user').setDescription('User to mute').setRequired(true))
      .addStringOption((o) =>
        o.setName('duration').setDescription('Duration (e.g. 10m, 2h, 1d — max 28d)').setRequired(true),
      )
      .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(false))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    async execute(interaction) {
      if (!interaction.guild || !interaction.member) return;
      const target = interaction.options.getUser('user', true);
      const durationStr = interaction.options.getString('duration', true);
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const mod = interaction.member as GuildMember;

      const ms = parseDuration(durationStr);
      if (!ms) return replyError(interaction, 'Invalid duration. Use formats like `10m`, `2h`, `1d`.');
      if (ms > 28 * 86_400_000) return replyError(interaction, 'Discord limits timeouts to 28 days.');

      let member: GuildMember;
      try {
        member = await interaction.guild.members.fetch(target.id);
      } catch {
        return replyError(interaction, 'That user is not in this server.');
      }
      if (member.roles.highest.position >= mod.roles.highest.position) {
        return replyError(interaction, "That member has a role equal to or higher than yours.");
      }
      if (!member.moderatable) return replyError(interaction, "I don't have permission to mute that member.");

      await interaction.deferReply();
      try {
        await member.timeout(ms, `${interaction.user.tag}: ${reason}`);
        const e = embed('warning')
          .setTitle('Member Muted')
          .addFields(
            { name: 'User', value: `<@${target.id}>`, inline: true },
            { name: 'Duration', value: durationStr, inline: true },
            { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
            { name: 'Reason', value: truncate(reason, 1024) },
          )
          .setTimestamp();
        await sendModLog(interaction.guild.id, e);
        await interaction.editReply({ embeds: [e] });
      } catch (err) {
        await interaction.editReply({ content: `Failed to mute: ${(err as Error).message}` });
      }
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('unmute')
      .setDescription('Remove a timeout from a member.')
      .addUserOption((o) => o.setName('user').setDescription('User to unmute').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);

      let member: GuildMember;
      try {
        member = await interaction.guild.members.fetch(target.id);
      } catch {
        return replyError(interaction, 'That user is not in this server.');
      }
      if (!member.isCommunicationDisabled()) {
        return replyError(interaction, 'That member is not muted.');
      }

      await member.timeout(null);
      const e = embed('success')
        .setTitle('Member Unmuted')
        .addFields(
          { name: 'User', value: `<@${target.id}>`, inline: true },
          { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
        )
        .setTimestamp();
      await sendModLog(interaction.guild.id, e);
      await replySuccess(interaction, `<@${target.id}> has been unmuted.`);
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /warn /warnings /clear-warnings
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Warn a member.')
      .addUserOption((o) => o.setName('user').setDescription('User to warn').setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    async execute(interaction) {
      if (!interaction.guild) return;
      const cfg = (await getConfig(interaction.guild.id)).moderation;
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason', true);

      const w = db.addWarning(interaction.guild.id, target.id, interaction.user.id, reason);
      const total = db.getUser(interaction.guild.id, target.id)?.warnings ?? 0;

      const e = embed('warning')
        .setTitle('Member Warned')
        .addFields(
          { name: 'User', value: `<@${target.id}>`, inline: true },
          { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'Reason', value: truncate(reason, 1024) },
          { name: 'Total Warnings', value: `${total}`, inline: true },
        )
        .setFooter({ text: `Warning #${w.id}` })
        .setTimestamp();
      await sendModLog(interaction.guild.id, e);

      if (cfg.dmOnAction) {
        await dmUser(
          target,
          `You were warned in **${interaction.guild.name}**.\nReason: ${reason}\nTotal warnings: ${total}`,
        );
      }

      await replySuccess(interaction, `Warned <@${target.id}>. They now have **${total}** warning(s).`);
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('warnings')
      .setDescription('View warnings for a member.')
      .addUserOption((o) => o.setName('user').setDescription('User to look up').setRequired(true)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      const list = db.getWarnings(interaction.guild.id, target.id);
      const userRow = db.getUser(interaction.guild.id, target.id);

      const e = embed('info')
        .setTitle(`Warnings for ${target.tag}`)
        .setThumbnail(target.displayAvatarURL())
        .setDescription(
          list.length === 0
            ? 'This user has no warnings.'
            : `**Total: ${userRow?.warnings ?? 0}**\n\n` +
              list
                .slice(0, 10)
                .map(
                  (w, i) =>
                    `**${i + 1}.** ${fmtTime(Math.floor(w.createdAt / 1000), 'R')}\n> ${truncate(w.reason, 200)}\n> — by <@${w.moderatorId}>`,
                )
                .join('\n\n'),
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e], ephemeral: true });
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('clear-warnings')
      .setDescription('Clear all warnings for a member.')
      .addUserOption((o) => o.setName('user').setDescription('User to clear').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      const n = db.clearWarnings(interaction.guild.id, target.id);
      await replySuccess(interaction, `Cleared ${n} warning(s) from <@${target.id}>.`);
      const e = embed('success')
        .setTitle('Warnings Cleared')
        .addFields(
          { name: 'User', value: `<@${target.id}>`, inline: true },
          { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'Cleared', value: `${n}`, inline: true },
        )
        .setTimestamp();
      await sendModLog(interaction.guild.id, e);
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /clear
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('clear')
      .setDescription('Bulk delete messages in this channel.')
      .addIntegerOption((o) =>
        o.setName('count').setDescription('How many messages to delete (1-100)').setMinValue(1).setMaxValue(100).setRequired(true),
      )
      .addUserOption((o) => o.setName('user').setDescription('Only delete messages from this user').setRequired(false))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      if (!interaction.channel || !interaction.channel.isTextBased()) {
        return replyError(interaction, 'This command can only be used in a text channel.');
      }
      const count = interaction.options.getInteger('count', true);
      const user = interaction.options.getUser('user');
      await interaction.deferReply({ ephemeral: true });

      const messages = await interaction.channel.messages.fetch({ limit: 100 });
      const toDelete = user
        ? messages.filter((m) => m.author.id === user.id).first(count)
        : messages.first(count);

      if (toDelete.length === 0) {
        return interaction.editReply('No messages matched.');
      }

      try {
        const deleted = await (interaction.channel as any).bulkDelete(toDelete, true);
        await interaction.editReply(
          `Deleted **${deleted.size}** message(s).` +
            (deleted.size < toDelete.length
              ? ' Some messages were older than 14 days and could not be bulk-deleted.'
              : ''),
        );
      } catch (err) {
        await interaction.editReply(`Failed: ${(err as Error).message}`);
      }
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /lock /unlock /slowmode
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('lock')
      .setDescription('Lock the current channel (deny @everyone Send Messages).')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || !interaction.channel.isTextBased()) return;
      const ch = interaction.channel;
      const everyone = interaction.guild.roles.everyone;
      await (ch as any).permissionOverwrites.edit(everyone, {
        SendMessages: false,
        AddReactions: false,
      });
      await replySuccess(interaction, `Locked <#${ch.id}>.`);
      const e = embed('warning')
        .setTitle('Channel Locked')
        .addFields(
          { name: 'Channel', value: `<#${ch.id}>`, inline: true },
          { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
        )
        .setTimestamp();
      await sendModLog(interaction.guild.id, e);
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('unlock')
      .setDescription('Unlock the current channel.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      if (!interaction.guild || !interaction.channel || !interaction.channel.isTextBased()) return;
      const ch = interaction.channel;
      const everyone = interaction.guild.roles.everyone;
      await (ch as any).permissionOverwrites.edit(everyone, {
        SendMessages: null,
        AddReactions: null,
      });
      await replySuccess(interaction, `Unlocked <#${ch.id}>.`);
      const e = embed('success')
        .setTitle('Channel Unlocked')
        .addFields(
          { name: 'Channel', value: `<#${ch.id}>`, inline: true },
          { name: 'Moderator', value: `<@${interaction.user.id}>`, inline: true },
        )
        .setTimestamp();
      await sendModLog(interaction.guild.id, e);
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('slowmode')
      .setDescription('Set slowmode for the current channel.')
      .addIntegerOption((o) =>
        o.setName('seconds').setDescription('Seconds (0 to disable, max 21600)').setMinValue(0).setMaxValue(21600).setRequired(true),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    async execute(interaction) {
      if (!interaction.channel || !interaction.channel.isTextBased()) return;
      const s = interaction.options.getInteger('seconds', true);
      await (interaction.channel as any).setRateLimitPerUser(s);
      await replySuccess(interaction, s === 0 ? 'Slowmode disabled.' : `Slowmode set to **${s}s**.`);
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// Automod (word filter + spam)
// -----------------------------------------------------------------------
const recentMessages = new Map<string, number[]>(); // userId-guildId -> [timestamps]

registerEvent({
  name: Events.MessageCreate,
  async execute(message: Message) {
    if (message.author.bot || !message.guild) return;
    const cfg = (await getConfig(message.guild.id)).moderation;
    if (!cfg.automod.enabled) return;

    const member = message.member;
    if (!member) return;
    if (cfg.automod.bypassRoles.some((r) => member.roles.cache.has(r))) return;
    if (member.permissions.has(PermissionFlagsBits.ManageMessages)) return;

    // --- Word filter ---
    const lower = message.content.toLowerCase();
    const filtered = cfg.automod.wordFilter.some((w) => w && lower.includes(w.toLowerCase()));
    if (filtered) {
      try {
        await message.delete();
      } catch {
        // ignore
      }
      await applyAutomodAction(message, cfg.automod.action, 'Filtered word');
      return;
    }

    // --- Spam check (sliding window) ---
    const threshold = cfg.automod.spamThreshold;
    const windowMs = cfg.automod.spamWindowSeconds * 1000;
    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const arr = (recentMessages.get(key) ?? []).filter((t) => now - t < windowMs);
    arr.push(now);
    recentMessages.set(key, arr);
    if (arr.length > threshold + 5) arr.shift(); // bound size
    if (arr.length >= threshold) {
      try {
        await message.delete();
      } catch {
        // ignore
      }
      recentMessages.delete(key);
      await applyAutomodAction(message, cfg.automod.action, `Spam (${arr.length} in ${cfg.automod.spamWindowSeconds}s)`);
    }
  },
});

async function applyAutomodAction(
  message: Message,
  action: 'warn' | 'mute' | 'kick' | 'ban',
  reason: string,
): Promise<void> {
  const member = message.member;
  if (!member) return;
  try {
    switch (action) {
      case 'warn':
        db.addWarning(message.guild!.id, message.author.id, client.user!.id, `[AutoMod] ${reason}`);
        break;
      case 'mute':
        await member.timeout(10 * 60 * 1000, `[AutoMod] ${reason}`);
        break;
      case 'kick':
        await member.kick(`[AutoMod] ${reason}`);
        break;
      case 'ban':
        await message.guild!.bans.create(member.id, { reason: `[AutoMod] ${reason}` });
        break;
    }
    await sendModLog(
      message.guild!.id,
      embed('danger')
        .setTitle('AutoMod Action')
        .addFields(
          { name: 'User', value: `<@${message.author.id}>`, inline: true },
          { name: 'Action', value: action, inline: true },
          { name: 'Reason', value: truncate(reason, 1024) },
        )
        .setTimestamp(),
    );
  } catch {
    // missing perms
  }
}

// -----------------------------------------------------------------------
// Raid protection (rapid joins)
// -----------------------------------------------------------------------
const recentJoins = new Map<string, number[]>(); // guildId -> [timestamps]

registerEvent({
  name: Events.GuildMemberAdd,
  async execute(member: GuildMember) {
    const cfg = (await getConfig(member.guild.id)).moderation;
    if (!cfg.raidProtection.enabled) return;

    const now = Date.now();
    const window = cfg.raidProtection.joinWindowSeconds * 1000;
    const arr = (recentJoins.get(member.guild.id) ?? []).filter((t) => now - t < window);
    arr.push(now);
    recentJoins.set(member.guild.id, arr);
    if (arr.length > 50) arr.shift();

    if (arr.length >= cfg.raidProtection.joinThreshold) {
      recentJoins.delete(member.guild.id);
      try {
        switch (cfg.raidProtection.action) {
          case 'kick':
            await member.kick('Raid protection');
            break;
          case 'ban':
            await member.ban({ reason: 'Raid protection' });
            break;
          case 'lockdown':
            // Lock all text channels
            for (const [, ch] of member.guild.channels.cache) {
              const textCh = ch as any;
              if (textCh.isTextBased && textCh.isTextBased() && textCh.permissionsFor?.(member.guild.roles.everyone)?.has(PermissionFlagsBits.SendMessages)) {
                await textCh.permissionOverwrites
                  ?.edit(member.guild.roles.everyone, { SendMessages: false })
                  .catch(() => {});
              }
            }
            break;
        }
        await sendModLog(
          member.guild.id,
          embed('danger')
            .setTitle('Raid Protection Triggered')
            .setDescription(
              `**${arr.length}** joins in **${cfg.raidProtection.joinWindowSeconds}s**.\nAction: **${cfg.raidProtection.action}**`,
            )
            .setTimestamp(),
        );
      } catch {
        // ignore
      }
    }
  },
});

// -----------------------------------------------------------------------
// Module export
// -----------------------------------------------------------------------
export const moderationModule: BotModule = {
  id: MODULE_ID,
  name: 'Moderation',
  description: 'Ban, kick, mute, warn, clear, lock, automod, raid protection.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
  },
};
