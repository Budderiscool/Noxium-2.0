/**
 * Auto Roles module.
 *
 * Features:
 *   - Assign roles automatically when a member joins.
 *   - Reaction roles (single message, multiple emoji -> role mappings).
 *
 * Commands:
 *   /autoroles add-join-role, remove-join-role, list
 *   /reactionrole create, list, delete
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  type Client,
  type GuildMember,
  type MessageReaction,
  type User,
  type PartialMessageReaction,
  type PartialUser,
} from 'discord.js';
import { Events } from 'discord.js';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { embed, replyError, replySuccess } from '../../utils/embeds';
import type { Database } from '../../db';

const MODULE_ID = 'autoroles';

let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;
let setConfig: (guildId: string, key: string, value: unknown) => Promise<void>;

// -----------------------------------------------------------------------
// Auto-assign on join
// -----------------------------------------------------------------------
registerEvent({
  name: Events.GuildMemberAdd,
  async execute(member: GuildMember) {
    const cfg = (await getConfig(member.guild.id)).autoroles;
    if (cfg.onJoinRoles.length === 0) return;
    try {
      await member.roles.add(cfg.onJoinRoles);
    } catch {
      // missing perms or invalid role
    }
  },
});

// -----------------------------------------------------------------------
// Reaction roles
// -----------------------------------------------------------------------
registerEvent({
  name: Events.MessageReactionAdd,
  async execute(
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ) {
    if (user.bot) return;
    // Resolve partial
    if (reaction.partial) {
      try {
        await reaction.fetch();
      } catch {
        return;
      }
    }
    if (!reaction.message.guild) return;

    const rows = db.getReactionRoles(reaction.message.guild.id, reaction.message.id);
    if (rows.length === 0) return;

    // Match emoji: either the custom id or unicode char
    const emojiKey = reaction.emoji.id ?? reaction.emoji.name;
    const match = rows.find((r) => r.emoji === emojiKey || r.emoji === reaction.emoji.toString());
    if (!match) return;

    try {
      const member = await reaction.message.guild.members.fetch(user.id);
      await member.roles.add(match.roleId);
    } catch {
      // ignore
    }
  },
});

registerEvent({
  name: Events.MessageReactionRemove,
  async execute(
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ) {
    if (user.bot) return;
    if (reaction.partial) {
      try {
        await reaction.fetch();
      } catch {
        return;
      }
    }
    if (!reaction.message.guild) return;

    const rows = db.getReactionRoles(reaction.message.guild.id, reaction.message.id);
    if (rows.length === 0) return;

    const emojiKey = reaction.emoji.id ?? reaction.emoji.name;
    const match = rows.find((r) => r.emoji === emojiKey || r.emoji === reaction.emoji.toString());
    if (!match) return;

    try {
      const member = await reaction.message.guild.members.fetch(user.id);
      await member.roles.remove(match.roleId);
    } catch {
      // ignore
    }
  },
});

// -----------------------------------------------------------------------
// /autoroles join-role add / remove / list
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('autoroles')
      .setDescription('Manage auto-assigned roles on join.')
      .addSubcommand((s) =>
        s.setName('add-join-role').setDescription('Add a role to assign on join.')
          .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)),
      )
      .addSubcommand((s) =>
        s.setName('remove-join-role').setDescription('Remove a role from the join list.')
          .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)),
      )
      .addSubcommand((s) => s.setName('list').setDescription('List current join roles.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();
      const cfg = (await getConfig(interaction.guild.id)).autoroles;

      if (sub === 'add-join-role') {
        const role = interaction.options.getRole('role', true);
        if (cfg.onJoinRoles.includes(role.id)) {
          return replyError(interaction, 'That role is already in the join list.');
        }
        const next = [...cfg.onJoinRoles, role.id];
        await setConfig(interaction.guild.id, 'autoroles.onJoinRoles', next);
        return replySuccess(interaction, `Added **${role.name}** to the join list.`);
      }

      if (sub === 'remove-join-role') {
        const role = interaction.options.getRole('role', true);
        if (!cfg.onJoinRoles.includes(role.id)) {
          return replyError(interaction, 'That role is not in the join list.');
        }
        const next = cfg.onJoinRoles.filter((r) => r !== role.id);
        await setConfig(interaction.guild.id, 'autoroles.onJoinRoles', next);
        return replySuccess(interaction, `Removed **${role.name}** from the join list.`);
      }

      // list
      const e = embed('info')
        .setTitle('Auto Join Roles')
        .setDescription(
          cfg.onJoinRoles.length === 0
            ? 'No roles are assigned automatically on join.'
            : cfg.onJoinRoles.map((id) => `<@&${id}>`).join('\n'),
        );
      await interaction.reply({ embeds: [e], ephemeral: true });
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// /reactionrole create / list / delete
// -----------------------------------------------------------------------
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('reactionrole')
      .setDescription('Manage reaction roles.')
      .addSubcommand((s) =>
        s.setName('create').setDescription('Create a reaction-role entry on an existing message.')
          .addStringOption((o) => o.setName('message_id').setDescription('Message ID').setRequired(true))
          .addStringOption((o) => o.setName('emoji').setDescription('Emoji (custom id or unicode)').setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription('Role to grant').setRequired(true)),
      )
      .addSubcommand((s) => s.setName('list').setDescription('List reaction-role entries.'))
      .addSubcommand((s) =>
        s.setName('delete').setDescription('Delete a reaction-role entry.')
          .addStringOption((o) => o.setName('message_id').setDescription('Message ID').setRequired(true))
          .addStringOption((o) => o.setName('emoji').setDescription('Emoji').setRequired(true)),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();

      if (sub === 'create') {
        const messageId = interaction.options.getString('message_id', true);
        const emojiStr = interaction.options.getString('emoji', true);
        const role = interaction.options.getRole('role', true);

        // Find the message in the current channel
        if (!interaction.channel || !interaction.channel.isTextBased()) {
          return replyError(interaction, 'Run this command in the channel that contains the target message.');
        }
        let message;
        try {
          message = await interaction.channel.messages.fetch(messageId);
        } catch {
          return replyError(interaction, 'Could not find that message in this channel.');
        }

        db.addReactionRole(interaction.guild.id, interaction.channel.id, messageId, emojiStr, role.id);
        // Also store in config (for export/visibility)
        const cfg = (await getConfig(interaction.guild.id)).autoroles;
        const next = [...cfg.reactionRoles, { messageId, channelId: interaction.channel.id, emoji: emojiStr, roleId: role.id }];
        await setConfig(interaction.guild.id, 'autoroles.reactionRoles', next);

        try {
          await message.react(emojiStr);
        } catch {
          // ignore
        }

        return replySuccess(interaction, `Reaction role created: ${emojiStr} -> **${role.name}**.`);
      }

      if (sub === 'list') {
        const cfg = (await getConfig(interaction.guild.id)).autoroles;
        if (cfg.reactionRoles.length === 0) {
          return replyError(interaction, 'No reaction roles configured.');
        }
        const e = embed('info')
          .setTitle('Reaction Roles')
          .setDescription(
            cfg.reactionRoles
              .map((r, i) => `**${i + 1}.** ${r.emoji} → <@&${r.roleId}> in <#${r.channelId}> (msg \`${r.messageId}\`)`)
              .join('\n'),
          );
        return interaction.reply({ embeds: [e], ephemeral: true });
      }

      if (sub === 'delete') {
        const messageId = interaction.options.getString('message_id', true);
        const emojiStr = interaction.options.getString('emoji', true);
        const n = db.removeReactionRole(interaction.guild.id, messageId, emojiStr);
        const cfg = (await getConfig(interaction.guild.id)).autoroles;
        const next = cfg.reactionRoles.filter(
          (r) => !(r.messageId === messageId && r.emoji === emojiStr),
        );
        await setConfig(interaction.guild.id, 'autoroles.reactionRoles', next);
        return replySuccess(interaction, `${n} reaction-role entry(ies) removed.`);
      }
    },
  },
  MODULE_ID,
);

// -----------------------------------------------------------------------
// Module export
// -----------------------------------------------------------------------
export const autorolesModule: BotModule = {
  id: MODULE_ID,
  name: 'Auto Roles',
  description: 'Auto-assign roles on join and reaction-role menus.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
    setConfig = ctx.setConfig;
  },
};
