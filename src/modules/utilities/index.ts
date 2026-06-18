/**
 * Utilities module.
 *
 * Commands:
 *   /remind           — Set a reminder
 *   /reminders        — List your active reminders
 *   /poll             — Create a poll
 *   /giveaway create  — Create a giveaway
 *   /serverinfo       — Server info
 *   /userinfo         — User info
 *   /avatar           — Show a user's avatar
 *   /ping             — Bot latency
 *   /help             — List commands
 *
 * Background tasks: reminder dispatcher, giveaway ender.
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  type Client,
} from 'discord.js';
import { Events } from 'discord.js';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { embed, replyError, replySuccess, COLORS } from '../../utils/embeds';
import { fmt, parseDuration, truncate, sleep } from '../../utils';
import type { Database } from '../../db';

const MODULE_ID = 'utilities';

let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;

// =====================================================================
// /ping
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder().setName('ping').setDescription('Check the bot latency.'),
    async execute(interaction) {
      const sent = await interaction.reply({ content: 'Pinging...', fetchReply: true });
      const latency = sent.createdTimestamp - interaction.createdTimestamp;
      const ws = interaction.client.ws.status === 0 ? interaction.client.ws.ping : -1;
      await interaction.editReply(`Pong! Latency: **${latency}ms** | WebSocket: **${ws}ms**`);
    },
  },
  MODULE_ID,
);

// =====================================================================
// /serverinfo
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder().setName('serverinfo').setDescription('Show info about this server.'),
    async execute(interaction) {
      if (!interaction.guild) return;
      const g = interaction.guild;
      const owner = await g.fetchOwner().catch(() => null);
      const e = embed('info')
        .setTitle(g.name)
        .setThumbnail(g.iconURL() ?? null)
        .addFields(
          { name: 'ID', value: g.id, inline: true },
          { name: 'Owner', value: owner ? `<@${owner.id}>` : 'Unknown', inline: true },
          { name: 'Members', value: fmt(g.memberCount), inline: true },
          { name: 'Channels', value: fmt(g.channels.cache.size), inline: true },
          { name: 'Roles', value: fmt(g.roles.cache.size), inline: true },
          { name: 'Created', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:R>`, inline: true },
          { name: 'Boosts', value: `${g.premiumSubscriptionCount ?? 0} (Tier ${g.premiumTier})`, inline: true },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  MODULE_ID,
);

// =====================================================================
// /userinfo
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('userinfo')
      .setDescription('Show info about a user.')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(false)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user') ?? interaction.user;
      let member;
      try {
        member = await interaction.guild.members.fetch(target.id);
      } catch {
        return replyError(interaction, 'User not in this server.');
      }
      const userRow = db.getUser(interaction.guild.id, target.id);
      const e = embed('info')
        .setTitle(`${target.tag}`)
        .setThumbnail(target.displayAvatarURL())
        .addFields(
          { name: 'ID', value: target.id, inline: true },
          { name: 'Nickname', value: member.nickname || '(none)', inline: true },
          { name: 'Bot', value: target.bot ? 'Yes' : 'No', inline: true },
          { name: 'Account Created', value: `<t:${Math.floor(target.createdTimestamp / 1000)}:R>`, inline: true },
          { name: 'Joined Server', value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'Unknown', inline: true },
          { name: 'Roles', value: member.roles.cache.size > 1 ? member.roles.cache.filter((r) => r.id !== interaction.guild!.id).map((r) => `<@&${r.id}>`).join(', ') : '(none)' },
          { name: 'Level / XP', value: userRow ? `Lv **${userRow.level}** — ${fmt(userRow.xp)} XP` : 'No XP yet', inline: true },
          { name: 'Coins', value: userRow ? fmt(userRow.coins) : '0', inline: true },
          { name: 'Warnings', value: String(userRow?.warnings ?? 0), inline: true },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  MODULE_ID,
);

// =====================================================================
// /avatar
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('avatar')
      .setDescription('Show a user\'s avatar.')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(false)),
    async execute(interaction) {
      const target = interaction.options.getUser('user') ?? interaction.user;
      const e = embed('info')
        .setTitle(`${target.tag}'s avatar`)
        .setImage(target.displayAvatarURL({ size: 512 }))
        .setDescription(`[PNG](${target.displayAvatarURL({ extension: 'png', size: 1024 })}) • [WebP](${target.displayAvatarURL({ size: 1024 })})`);
      await interaction.reply({ embeds: [e] });
    },
  },
  MODULE_ID,
);

// =====================================================================
// /help
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder().setName('help').setDescription('List all commands and modules.'),
    async execute(interaction) {
      const cmds = Array.from((await import('../../commands/registry')).listCommands());
      const grouped: Record<string, typeof cmds> = {};
      for (const c of cmds) {
        const mod = (c as any)._module || 'core';
        (grouped[mod] ??= []).push(c);
      }
      const e = embed('primary')
        .setTitle('Help — All Commands')
        .setDescription('Here are the available commands grouped by module.')
        .addFields(
          Object.entries(grouped).map(([mod, list]) => ({
            name: `/${mod}`,
            value: list.map((c) => `\`/${c.data.name}\` — ${c.data.description}`).join('\n'),
          })),
        )
        .setFooter({ text: 'Use /config to enable or disable modules.' })
        .setTimestamp();
      await interaction.reply({ embeds: [e], ephemeral: true });
    },
  },
  MODULE_ID,
);

// =====================================================================
// /remind /reminders
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('remind')
      .setDescription('Set a reminder.')
      .addStringOption((o) => o.setName('duration').setDescription('When to remind (e.g. 10m, 2h, 1d)').setRequired(true))
      .addStringOption((o) => o.setName('message').setDescription('What to remind you about').setRequired(true)),
    async execute(interaction) {
      const dur = parseDuration(interaction.options.getString('duration', true));
      if (!dur) return replyError(interaction, 'Invalid duration. Use formats like `10m`, `2h`, `1d`.');
      const msg = interaction.options.getString('message', true);
      const remindAt = Date.now() + dur;
      const id = db.addReminder({
        guildId: interaction.guildId,
        channelId: interaction.channelId,
        userId: interaction.user.id,
        remindAt,
        message: msg,
      });
      const e = embed('success')
        .setTitle('Reminder Set')
        .addFields(
          { name: 'When', value: `<t:${Math.floor(remindAt / 1000)}:F> (<t:${Math.floor(remindAt / 1000)}:R>)`, inline: true },
          { name: 'Message', value: truncate(msg, 1024) },
        )
        .setFooter({ text: `Reminder #${id}` });
      await interaction.reply({ embeds: [e], ephemeral: false });
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('reminders')
      .setDescription('List your active reminders.'),
    async execute(interaction) {
      const list = db.raw
        .prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY remind_at ASC')
        .all(interaction.user.id) as Array<{ id: number; remind_at: number; message: string }>;
      if (list.length === 0) return replyError(interaction, 'You have no active reminders.');
      const e = embed('info')
        .setTitle('Your Reminders')
        .setDescription(
          list
            .slice(0, 15)
            .map((r) => `**#${r.id}** — <t:${Math.floor(r.remind_at / 1000)}:R>\n> ${truncate(r.message, 100)}`)
            .join('\n\n'),
        )
        .setFooter({ text: `${list.length} reminder(s) total` });
      await interaction.reply({ embeds: [e], ephemeral: true });
    },
  },
  MODULE_ID,
);

// =====================================================================
// /poll
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('poll')
      .setDescription('Create a poll with up to 9 options.')
      .addStringOption((o) => o.setName('question').setDescription('The poll question').setRequired(true))
      .addStringOption((o) => o.setName('option1').setDescription('Option 1').setRequired(true))
      .addStringOption((o) => o.setName('option2').setDescription('Option 2').setRequired(true))
      .addStringOption((o) => o.setName('option3').setDescription('Option 3').setRequired(false))
      .addStringOption((o) => o.setName('option4').setDescription('Option 4').setRequired(false))
      .addStringOption((o) => o.setName('option5').setDescription('Option 5').setRequired(false))
      .addStringOption((o) => o.setName('option6').setDescription('Option 6').setRequired(false))
      .addStringOption((o) => o.setName('option7').setDescription('Option 7').setRequired(false))
      .addStringOption((o) => o.setName('option8').setDescription('Option 8').setRequired(false))
      .addStringOption((o) => o.setName('option9').setDescription('Option 9').setRequired(false)),
    async execute(interaction) {
      const question = interaction.options.getString('question', true);
      const options: string[] = [];
      for (let i = 1; i <= 9; i++) {
        const v = interaction.options.getString(`option${i}`);
        if (v) options.push(v);
      }
      if (options.length < 2) return replyError(interaction, 'Provide at least 2 options.');

      const letters = ['🇦', '🇧', '🇨', '🇩', '🇪', '🇫', '🇬', '🇭', '🇮'];
      const e = embed('info')
        .setTitle('📊 Poll')
        .setDescription(`**${question}**\n\n${options.map((o, i) => `${letters[i]} ${o}`).join('\n')}`)
        .setFooter({ text: `Poll by ${interaction.user.tag}` })
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
      const msg = await interaction.fetchReply();
      for (let i = 0; i < options.length; i++) {
        try {
          await msg.react(letters[i]);
        } catch {
          // ignore
        }
      }
      if (interaction.guildId) {
        db.createPoll({
          guildId: interaction.guildId,
          channelId: interaction.channelId!,
          messageId: msg.id,
          question,
          options: JSON.stringify(options),
          endsAt: null,
          hostId: interaction.user.id,
        });
      }
    },
  },
  MODULE_ID,
);

// =====================================================================
// /giveaway create
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('Manage giveaways.')
      .addSubcommand((s) =>
        s.setName('create').setDescription('Start a new giveaway.')
          .addStringOption((o) => o.setName('duration').setDescription('How long (e.g. 1h, 1d)').setRequired(true))
          .addIntegerOption((o) => o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(20).setRequired(true))
          .addStringOption((o) => o.setName('prize').setDescription('Prize name').setRequired(true))
          .addChannelOption((o) => o.setName('channel').setDescription('Channel (defaults to current)').setRequired(false)),
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    async execute(interaction) {
      if (!interaction.guild) return;
      const sub = interaction.options.getSubcommand();
      if (sub === 'create') {
        const dur = parseDuration(interaction.options.getString('duration', true));
        if (!dur) return replyError(interaction, 'Invalid duration.');
        const winners = interaction.options.getInteger('winners', true);
        const prize = interaction.options.getString('prize', true);
        const ch = interaction.options.getChannel('channel') ?? interaction.channel;
        if (!ch || !(ch as any).isTextBased || !(ch as any).isTextBased()) return replyError(interaction, 'Invalid channel.');

        const endsAt = Date.now() + dur;
        const e = embed('warning')
          .setTitle('🎉 Giveaway!')
          .setDescription(`**Prize:** ${prize}\n**Winners:** ${winners}\n**Ends:** <t:${Math.floor(endsAt / 1000)}:R>\n**Hosted by:** <@${interaction.user.id}>`)
          .setFooter({ text: 'React with 🎉 to enter' })
          .setTimestamp(endsAt);
        await interaction.deferReply({ ephemeral: true });
        const msg = await (ch as any).send({ embeds: [e] });
        await msg.react('🎉');
        const id = db.createGiveaway({
          guildId: interaction.guild.id,
          channelId: ch.id,
          messageId: msg.id,
          prize,
          endsAt,
          hostId: interaction.user.id,
          winnerCount: winners,
        });
        await interaction.editReply(`Giveaway #${id} started in <#${ch.id}>.`);
      }
    },
  },
  MODULE_ID,
);

// =====================================================================
// Background tasks: reminder + giveaway dispatchers
// =====================================================================
registerEvent({
  name: Events.ClientReady,
  once: true,
  async execute(c: Client) {
    // Reminder loop
    void (async () => {
      while (true) {
        try {
          const due = db.dueReminders();
          for (const r of due) {
            try {
              const ch = r.channelId ? await c.channels.fetch(r.channelId).catch(() => null) : null;
              if (ch && (ch as any).isTextBased && (ch as any).isTextBased()) {
                await (ch as any).send(`<@${r.userId}> Reminder: **${truncate(r.message, 500)}**`);
              } else {
                const user = await c.users.fetch(r.userId).catch(() => null);
                if (user) await user.send(`⏰ Reminder: **${truncate(r.message, 500)}**`).catch(() => {});
              }
            } catch {
              // ignore
            }
            db.deleteReminder(r.id);
          }
        } catch {
          // ignore
        }
        await sleep(15_000);
      }
    })();

    // Giveaway loop
    void (async () => {
      while (true) {
        try {
          const due = db.activeGiveaways();
          for (const g of due) {
            try {
              const guild = c.guilds.cache.get(g.guildId);
              if (!guild) continue;
              const ch = guild.channels.cache.get(g.channelId) as any;
              if (!ch || !ch.isTextBased || !ch.isTextBased()) continue;
              const msg = await ch.messages.fetch(g.messageId).catch(() => null);
              if (!msg) {
                db.endGiveaway(g.id);
                continue;
              }
              const reaction = msg.reactions.cache.get('🎉');
              if (!reaction) {
                db.endGiveaway(g.id);
                continue;
              }
              const users = await reaction.users.fetch();
              const eligible = users.filter((u: any) => !u.bot);
              const winners: string[] = [];
              const pool: any[] = Array.from(eligible.values());
              for (let i = 0; i < g.winnerCount && pool.length > 0; i++) {
                const idx = Math.floor(Math.random() * pool.length);
                winners.push(pool[idx].id);
                pool.splice(idx, 1);
              }
              const winnerText = winners.length > 0 ? winners.map((id) => `<@${id}>`).join(', ') : 'No winners (no entries)';
              await (ch as any).send({
                embeds: [
                  embed('success')
                    .setTitle('🎉 Giveaway Ended!')
                    .setDescription(`**Prize:** ${g.prize}\n**Winners:** ${winnerText}\n**Host:** <@${g.hostId}>`)
                    .setTimestamp(),
                ],
              });
              db.endGiveaway(g.id);
            } catch {
              // ignore
            }
          }
        } catch {
          // ignore
        }
        await sleep(30_000);
      }
    })();
  },
});

// =====================================================================
// Module export
// =====================================================================
export const utilitiesModule: BotModule = {
  id: MODULE_ID,
  name: 'Utilities',
  description: 'Reminders, polls, giveaways, server/user info, ping, help.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
  },
};
