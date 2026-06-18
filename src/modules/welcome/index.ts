/**
 * Welcome & Auto module.
 *
 * Features:
 *   - Welcome / leave messages
 *   - Server logging (join/leave/msg delete/msg edit/voice/role changes)
 *   - Starboard
 *   - Auto voice channels (creates a temp channel when a user joins the "creator" channel)
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ChannelType,
  type Client,
  type GuildMember,
  type Message,
  type PartialMessage,
  type MessageReaction,
  type PartialMessageReaction,
  type User,
  type PartialUser,
  type VoiceState,
} from 'discord.js';
import { Events } from 'discord.js';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { embed, replyError, replySuccess } from '../../utils/embeds';
import { truncate } from '../../utils';
import type { Database } from '../../db';

const MODULE_ID = 'welcome';

let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;
let setConfig: (guildId: string, key: string, value: unknown) => Promise<void>;

// =====================================================================
// Welcome / Leave
// =====================================================================
registerEvent({
  name: Events.GuildMemberAdd,
  async execute(member: GuildMember) {
    const cfg = (await getConfig(member.guild.id)).welcome;
    if (!cfg.welcomeChannelId) return;
    const ch = member.guild.channels.cache.get(cfg.welcomeChannelId);
    if (!ch || !(ch as any).isTextBased || !(ch as any).isTextBased()) return;
    const memberCount = member.guild.memberCount;

    const text = (cfg.welcomeMessage || 'Welcome to {server}, {user}!')
      .replace('{user}', `<@${member.id}>`)
      .replace('{username}', member.user.username)
      .replace('{server}', member.guild.name)
      .replace('{count}', String(memberCount));

    try {
      if (cfg.welcomeEmbed) {
        const e = embed('success')
          .setTitle(`Welcome to ${member.guild.name}!`)
          .setThumbnail(member.user.displayAvatarURL())
          .setDescription(text)
          .setFooter({ text: `Member #${memberCount}` })
          .setTimestamp();
        await (ch as any).send({ embeds: [e] });
      } else {
        await (ch as any).send(text);
      }
    } catch {
      // ignore
    }
  },
});

registerEvent({
  name: Events.GuildMemberRemove,
  async execute(member: GuildMember | import('discord.js').PartialGuildMember) {
    const cfg = (await getConfig(member.guild.id)).welcome;
    if (!cfg.leaveChannelId) return;
    const ch = member.guild.channels.cache.get(cfg.leaveChannelId);
    if (!ch || !(ch as any).isTextBased || !(ch as any).isTextBased()) return;

    const text = (cfg.leaveMessage || '{user} has left.')
      .replace('{user}', member.user ? `<@${member.id}>` : member.id)
      .replace('{username}', member.user?.username ?? 'Unknown')
      .replace('{server}', member.guild.name);

    try {
      await (ch as any).send(text);
    } catch {
      // ignore
    }
  },
});

// =====================================================================
// Logging
// =====================================================================
async function sendLog(guildId: string, content: string | EmbedBuilder): Promise<void> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;
  const cfg = (await getConfig(guildId)).logging;
  if (!cfg.channelId) return;
  const ch = guild.channels.cache.get(cfg.channelId);
  if (!ch || !(ch as any).isTextBased || !(ch as any).isTextBased()) return;
  try {
    await (ch as any).send(typeof content === 'string' ? { content } : { embeds: [content] });
  } catch {
    // ignore
  }
}

registerEvent({
  name: Events.GuildMemberAdd,
  async execute(member) {
    const cfg = (await getConfig(member.guild.id)).logging;
    if (!cfg.logMemberJoin) return;
    await sendLog(
      member.guild.id,
      embed('success')
        .setTitle('Member Joined')
        .addFields(
          { name: 'User', value: `<@${member.id}> (${member.user.tag})`, inline: true },
          { name: 'Account Created', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`, inline: true },
        )
        .setThumbnail(member.user.displayAvatarURL())
        .setTimestamp(),
    );
  },
});

registerEvent({
  name: Events.GuildMemberRemove,
  async execute(member) {
    const cfg = (await getConfig(member.guild.id)).logging;
    if (!cfg.logMemberLeave) return;
    await sendLog(
      member.guild.id,
      embed('warning')
        .setTitle('Member Left')
        .addFields(
          { name: 'User', value: `<@${member.id}> (${member.user?.tag ?? 'Unknown'})`, inline: true },
          { name: 'Joined', value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'Unknown', inline: true },
        )
        .setThumbnail(member.user?.displayAvatarURL() ?? null)
        .setTimestamp(),
    );
  },
});

registerEvent({
  name: Events.MessageDelete,
  async execute(message: Message | PartialMessage) {
    if (!message.guild || message.author?.bot) return;
    const cfg = (await getConfig(message.guild.id)).logging;
    if (!cfg.logMessageDelete) return;
    await sendLog(
      message.guild.id,
      embed('danger')
        .setTitle('Message Deleted')
        .addFields(
          { name: 'Author', value: `<@${message.author?.id ?? '?'}>`, inline: true },
          { name: 'Channel', value: `<#${message.channelId}>`, inline: true },
          { name: 'Content', value: truncate(message.content || '(no text / embeds)', 1024) },
        )
        .setTimestamp(),
    );
  },
});

registerEvent({
  name: Events.MessageUpdate,
  async execute(oldMsg: Message | PartialMessage, newMsg: Message | PartialMessage) {
    if (!oldMsg.guild || oldMsg.author?.bot) return;
    const cfg = (await getConfig(oldMsg.guild.id)).logging;
    if (!cfg.logMessageEdit) return;
    if (oldMsg.content === newMsg.content) return;
    await sendLog(
      oldMsg.guild.id,
      embed('warning')
        .setTitle('Message Edited')
        .addFields(
          { name: 'Author', value: `<@${oldMsg.author?.id ?? '?'}>`, inline: true },
          { name: 'Channel', value: `<#${oldMsg.channelId}>`, inline: true },
          { name: 'Before', value: truncate(oldMsg.content || '(empty)', 500) },
          { name: 'After', value: truncate(newMsg.content || '(empty)', 500) },
          { name: 'Jump', value: newMsg.url },
        )
        .setTimestamp(),
    );
  },
});

registerEvent({
  name: Events.GuildMemberUpdate,
  async execute(oldMember, newMember) {
    if (oldMember.roles.cache.size === newMember.roles.cache.size) return;
    const cfg = (await getConfig(newMember.guild.id)).logging;
    if (!cfg.logRoleChanges) return;

    const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
    const removed = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id));

    const parts: string[] = [];
    if (added.size) parts.push(`Added: ${added.map((r) => `<@&${r.id}>`).join(', ')}`);
    if (removed.size) parts.push(`Removed: ${removed.map((r) => `<@&${r.id}>`).join(', ')}`);

    await sendLog(
      newMember.guild.id,
      embed('info')
        .setTitle('Member Roles Updated')
        .setDescription(`<@${newMember.id}>\n${parts.join('\n')}`)
        .setTimestamp(),
    );
  },
});

registerEvent({
  name: Events.VoiceStateUpdate,
  async execute(oldState: VoiceState, newState: VoiceState) {
    const cfg = (await getConfig(newState.guild.id)).logging;
    if (!cfg.logVoice) return;
    if (oldState.channelId === newState.channelId) return;

    let desc = '';
    if (!oldState.channelId && newState.channelId) {
      desc = `<@${newState.id}> joined <#${newState.channelId}>`;
    } else if (oldState.channelId && !newState.channelId) {
      desc = `<@${newState.id}> left <#${oldState.channelId}>`;
    } else {
      desc = `<@${newState.id}> moved from <#${oldState.channelId}> to <#${newState.channelId}>`;
    }
    await sendLog(
      newState.guild.id,
      embed('info').setTitle('Voice Update').setDescription(desc).setTimestamp(),
    );
  },
});

// =====================================================================
// Starboard
// =====================================================================
registerEvent({
  name: Events.MessageReactionAdd,
  async execute(reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
    if (reaction.partial) {
      try {
        await reaction.fetch();
      } catch {
        return;
      }
    }
    if (reaction.message.partial) {
      try {
        await reaction.message.fetch();
      } catch {
        return;
      }
    }
    const msg = reaction.message;
    if (!msg.guild || msg.author?.bot) return;

    const cfg = (await getConfig(msg.guild.id)).starboard;
    if (!cfg.enabled || !cfg.channelId) return;

    const emojiKey = reaction.emoji.id ?? reaction.emoji.name;
    if (emojiKey !== cfg.emoji && reaction.emoji.toString() !== cfg.emoji) return;

    if (!cfg.selfStar && user.id === (msg.author?.id ?? '__nobody__')) return;

    const count: number = reaction.count ?? 0;
    if (count < cfg.threshold) return;

    const entry = db.getStarboardEntry(msg.guild.id, msg.id);
    const starboardCh = msg.guild.channels.cache.get(cfg.channelId);
    if (!starboardCh || !(starboardCh as any).isTextBased || !(starboardCh as any).isTextBased()) return;

    const starEmbed = embed('warning')
      .setTitle(`Starboard — ${count} ${cfg.emoji}`)
      .setAuthor({ name: msg.author?.tag ?? 'Unknown', iconURL: msg.author?.displayAvatarURL() })
      .setDescription(truncate(msg.content || '(no content)', 1500))
      .addFields(
        { name: 'Source', value: `[Jump](${msg.url})` },
        { name: 'Channel', value: `<#${msg.channelId}>` },
      )
      .setTimestamp(msg.createdTimestamp);

    if (entry) {
      try {
        const sbMsg = await (starboardCh as any).messages.fetch(entry.starboardMessageId);
        await sbMsg.edit({ embeds: [starEmbed] });
      } catch {
        // ignore
      }
      db.upsertStarboardEntry({
        guildId: msg.guild.id,
        sourceMessageId: msg.id,
        sourceChannelId: msg.channelId,
        starboardMessageId: entry.starboardMessageId,
        stars: count,
      });
    } else {
      const sbMsg = await (starboardCh as any).send({ embeds: [starEmbed] });
      db.upsertStarboardEntry({
        guildId: msg.guild.id,
        sourceMessageId: msg.id,
        sourceChannelId: msg.channelId,
        starboardMessageId: sbMsg.id,
        stars: count,
      });
    }
  },
});

// =====================================================================
// Auto voice channels
// =====================================================================
registerEvent({
  name: Events.VoiceStateUpdate,
  async execute(oldState: VoiceState, newState: VoiceState) {
    const cfg = (await getConfig(newState.guild.id)).autovoice;
    if (!cfg.enabled || !cfg.creatorChannelId) return;

    // User joined the creator channel
    if (newState.channelId === cfg.creatorChannelId) {
      const name = cfg.nameTemplate
        .replace('{user}', newState.member?.displayName ?? 'User')
        .replace('{username}', newState.member?.user.username ?? 'User');
      try {
        const channel = await newState.guild.channels.create({
          name,
          type: ChannelType.GuildVoice,
          parent: cfg.categoryChannelId ?? undefined,
          permissionOverwrites: [
            {
              id: newState.id,
              allow: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers],
            },
          ],
        });
        await newState.setChannel(channel);

        // Schedule cleanup when empty
        const checkEmpty = async () => {
          const ch = newState.guild.channels.cache.get(channel.id);
          if (!ch) return;
          const members = (ch as any).members;
          if (members && typeof members.size === 'number' && members.size === 0) {
            await ch.delete().catch(() => {});
          }
        };
        setTimeout(checkEmpty, 60_000);
      } catch {
        // ignore
      }
    }

    // User left an auto-voice channel (now empty?) — clean up
    if (oldState.channelId && oldState.channelId !== cfg.creatorChannelId) {
      const ch = oldState.guild.channels.cache.get(oldState.channelId) as any;
      if (ch && ch.type === ChannelType.GuildVoice && ch.members?.size === 0) {
        // Only delete if name matches template or is in the auto-voice category
        if (cfg.categoryChannelId && ch.parentId === cfg.categoryChannelId) {
          await ch.delete().catch(() => {});
        }
      }
    }
  },
});

// =====================================================================
// Module export
// =====================================================================
export const welcomeModule: BotModule = {
  id: MODULE_ID,
  name: 'Welcome & Auto',
  description: 'Welcome/leave messages, server logging, starboard, auto voice channels.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
    setConfig = ctx.setConfig;
  },
};
