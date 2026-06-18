/**
 * Leveling + Economy module.
 *
 * Leveling commands: rank, leaderboard, set-xp, reset-xp
 * Economy commands: balance, daily, pay, leaderboard-economy, shop, buy, add-coins
 *
 * XP is awarded on message; coins on message + daily claim.
 * Level-up roles auto-granted when reaching thresholds.
 */

import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  type Client,
  type Message,
} from 'discord.js';
import { Events } from 'discord.js';
import type { BotModule, ModuleContext, GuildConfig } from '../../types';
import { registerCommand } from '../../commands/registry';
import { registerEvent } from '../../events/registry';
import { embed, replyError, replySuccess } from '../../utils/embeds';
import { fmt, truncate } from '../../utils';
import { xpForLevel } from '../../db';
import type { Database } from '../../db';

const MODULE_ID = 'leveling'; // for routing; economy uses the same id

let db: Database;
let client: Client;
let getConfig: (guildId: string) => Promise<GuildConfig>;

// =====================================================================
// Leveling — XP on message
// =====================================================================
registerEvent({
  name: Events.MessageCreate,
  async execute(message: Message) {
    if (message.author.bot || !message.guild || message.content.length < 3) return;
    const cfg = (await getConfig(message.guild.id)).leveling;
    if (!cfg) return;

    const now = Date.now();
    const user = db.getUser(message.guild.id, message.author.id);
    const lastReward = user?.lastMessageReward ?? 0;
    if (now - lastReward < cfg.xpCooldownSeconds * 1000) return;

    const xp =
      cfg.xpPerMessageMin +
      Math.floor(Math.random() * (cfg.xpPerMessageMax - cfg.xpPerMessageMin + 1));
    const result = db.addXp(message.guild.id, message.author.id, xp);

    db.upsertUser(message.guild.id, message.author.id, { lastMessageReward: now });

    if (result.leveledUp) {
      // Award level role if configured
      const roleId = cfg.levelRoles[result.newLevel];
      if (roleId && message.member) {
        try {
          if (!message.member.roles.cache.has(roleId)) {
            await message.member.roles.add(roleId);
            if (!cfg.stackRoles) {
              // Remove previous level roles
              for (const [lvl, rid] of Object.entries(cfg.levelRoles)) {
                if (Number(lvl) < result.newLevel && rid !== roleId) {
                  await message.member.roles.remove(rid as string).catch(() => {});
                }
              }
            }
          }
        } catch {
          // ignore perms
        }
      }

      if (cfg.announceLevelUp) {
        const ch = cfg.levelUpChannelId
          ? message.guild.channels.cache.get(cfg.levelUpChannelId)
          : message.channel;
        const text = (cfg.levelUpMessage || 'GG {user}, you reached level **{level}**!')
          .replace('{user}', `<@${message.author.id}>`)
          .replace('{username}', message.author.username)
          .replace('{level}', String(result.newLevel))
          .replace('{server}', message.guild.name);
        try {
          if (ch && (ch as any).isTextBased && (ch as any).isTextBased()) {
            await (ch as any).send(text);
          }
        } catch {
          // ignore
        }
      }
    }

    // Also award coins on message
    const econCfg = (await getConfig(message.guild.id)).economy;
    if (econCfg && econCfg.messageRewardMax > 0) {
      const coins =
        econCfg.messageRewardMin +
        Math.floor(Math.random() * (econCfg.messageRewardMax - econCfg.messageRewardMin + 1));
      db.addCoins(message.guild.id, message.author.id, coins);
    }
  },
});

// =====================================================================
// /rank
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('rank')
      .setDescription('Show your XP, level, and rank in this server.')
      .addUserOption((o) => o.setName('user').setDescription('Whose rank to show (defaults to you)').setRequired(false)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user') ?? interaction.user;
      const user = db.getUser(interaction.guild.id, target.id);

      if (!user) {
        return replyError(interaction, `${target.id === interaction.user.id ? 'You have' : 'That user has'} no XP yet. Send some messages!`);
      }

      const leaderboard = db.leaderboard(interaction.guild.id, 9999);
      const rank = leaderboard.findIndex((u) => u.userId === target.id) + 1;
      const xpForNext = xpForLevel(user.level + 1);
      const progress = Math.min(100, Math.floor((user.xp / xpForNext) * 100));

      const e = embed('primary')
        .setTitle(`${target.username}'s Rank`)
        .setThumbnail(target.displayAvatarURL())
        .addFields(
          { name: 'Level', value: `**${user.level}**`, inline: true },
          { name: 'XP', value: `${fmt(user.xp)} / ${fmt(xpForNext)}`, inline: true },
          { name: 'Rank', value: `#${rank || '?'}`, inline: true },
          { name: 'Progress', value: `\`${'█'.repeat(Math.floor(progress / 5))}${'░'.repeat(20 - Math.floor(progress / 5))}\` ${progress}%` },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription('Top 10 members by XP in this server.'),
    async execute(interaction) {
      if (!interaction.guild) return;
      const list = db.leaderboard(interaction.guild.id, 10);
      if (list.length === 0) return replyError(interaction, 'No data yet — start chatting!');

      const e = embed('info')
        .setTitle(`Leaderboard — ${interaction.guild.name}`)
        .setDescription(
          list
            .map((u, i) => {
              const medal = i === 0 ? ':first_place:' : i === 1 ? ':second_place:' : i === 2 ? ':third_place:' : `**${i + 1}.**`;
              return `${medal} <@${u.userId}> — Lv **${u.level}** • ${fmt(u.xp)} XP`;
            })
            .join('\n'),
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('set-xp')
      .setDescription('Set a user\'s XP (admin only).')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
      .addIntegerOption((o) => o.setName('xp').setDescription('New XP value').setMinValue(0).setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      const xp = interaction.options.getInteger('xp', true);
      const u = db.getUser(interaction.guild.id, target.id);
      // Recompute level
      let lvl = 0;
      while (xp >= xpForLevel(lvl + 1)) lvl++;
      db.upsertUser(interaction.guild.id, target.id, { xp, level: lvl });
      await replySuccess(interaction, `Set <@${target.id}>'s XP to **${fmt(xp)}** (level ${lvl}).${u ? '' : ' (new row)'}`);
    },
  },
  MODULE_ID,
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('reset-xp')
      .setDescription('Reset a user\'s XP to 0 (admin only).')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      db.upsertUser(interaction.guild.id, target.id, { xp: 0, level: 0 });
      await replySuccess(interaction, `Reset <@${target.id}>'s XP to 0.`);
    },
  },
  MODULE_ID,
);

// =====================================================================
// Economy
// =====================================================================
registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('balance')
      .setDescription('Check your (or someone else\'s) coin balance.')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(false)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user') ?? interaction.user;
      const cfg = (await getConfig(interaction.guild.id)).economy;
      const u = db.getUser(interaction.guild.id, target.id);
      const bal = u?.coins ?? cfg.startingBalance;
      const e = embed('success')
        .setTitle(`${target.username}'s Balance`)
        .setDescription(`**${fmt(bal)}** ${cfg.currencySymbol}`)
        .setThumbnail(target.displayAvatarURL());
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('daily')
      .setDescription('Claim your daily coin reward.'),
    async execute(interaction) {
      if (!interaction.guild) return;
      const cfg = (await getConfig(interaction.guild.id)).economy;
      const now = Date.now();
      const cooldownMs = cfg.dailyCooldownHours * 3600_000;
      const u = db.getUser(interaction.guild.id, interaction.user.id);
      if (u?.lastDaily && now - u.lastDaily < cooldownMs) {
        const remaining = cooldownMs - (now - u.lastDaily);
        const hrs = Math.floor(remaining / 3600_000);
        const mins = Math.floor((remaining % 3600_000) / 60_000);
        return replyError(interaction, `You already claimed your daily. Try again in **${hrs}h ${mins}m**.`);
      }
      const newBal = db.addCoins(interaction.guild.id, interaction.user.id, cfg.dailyAmount);
      db.upsertUser(interaction.guild.id, interaction.user.id, { lastDaily: now });
      // Ensure starting balance applied if user was new
      if (!u) db.addCoins(interaction.guild.id, interaction.user.id, cfg.startingBalance);

      const e = embed('success')
        .setTitle('Daily Reward Claimed')
        .setDescription(`You received **${cfg.dailyAmount}** ${cfg.currencySymbol}!\nNew balance: **${fmt(newBal + cfg.startingBalance)}** ${cfg.currencySymbol}`)
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('pay')
      .setDescription('Send coins to another member.')
      .addUserOption((o) => o.setName('user').setDescription('Recipient').setRequired(true))
      .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setMinValue(1).setRequired(true)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('amount', true);
      const cfg = (await getConfig(interaction.guild.id)).economy;

      if (target.id === interaction.user.id) return replyError(interaction, "You can't pay yourself.");
      if (target.bot) return replyError(interaction, "You can't pay a bot.");

      const sender = db.getUser(interaction.guild.id, interaction.user.id);
      const senderBal = sender?.coins ?? cfg.startingBalance;
      if (senderBal < amount) return replyError(interaction, `You only have **${fmt(senderBal)}** ${cfg.currencySymbol}.`);

      db.addCoins(interaction.guild.id, interaction.user.id, -amount);
      const newTargetBal = db.addCoins(interaction.guild.id, target.id, amount);

      const e = embed('success')
        .setTitle('Payment Sent')
        .addFields(
          { name: 'From', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'To', value: `<@${target.id}>`, inline: true },
          { name: 'Amount', value: `${fmt(amount)} ${cfg.currencySymbol}`, inline: true },
          { name: 'Your New Balance', value: `${fmt(senderBal - amount)} ${cfg.currencySymbol}`, inline: true },
          { name: 'Their New Balance', value: `${fmt(newTargetBal)} ${cfg.currencySymbol}`, inline: true },
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('leaderboard-economy')
      .setDescription('Top 10 richest members.'),
    async execute(interaction) {
      if (!interaction.guild) return;
      const list = db.raw
        .prepare('SELECT * FROM users WHERE guild_id = ? ORDER BY coins DESC LIMIT 10')
        .all(interaction.guild.id) as Array<{ userId: string; coins: number }>;
      if (list.length === 0) return replyError(interaction, 'No data yet.');
      const cfg = (await getConfig(interaction.guild.id)).economy;

      const e = embed('info')
        .setTitle(`Richest — ${interaction.guild.name}`)
        .setDescription(
          list
            .map((u, i) => `**${i + 1}.** <@${u.userId}> — ${fmt(u.coins)} ${cfg.currencySymbol}`)
            .join('\n'),
        )
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('shop')
      .setDescription('View the server shop.'),
    async execute(interaction) {
      if (!interaction.guild) return;
      const cfg = (await getConfig(interaction.guild.id)).economy;
      if (cfg.shop.length === 0) {
        return replyError(interaction, 'The shop is empty. An admin can add items via `/config economy shop add`.');
      }
      const e = embed('info')
        .setTitle(`Shop — ${interaction.guild.name}`)
        .setDescription(cfg.shop.map((i) => `**${i.name}** — ${fmt(i.price)} ${cfg.currencySymbol}\n> ${truncate(i.description, 200)}`).join('\n\n'))
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('buy')
      .setDescription('Buy an item from the shop.')
      .addStringOption((o) => o.setName('item').setDescription('Item name').setRequired(true).setAutocomplete(true)),
    async execute(interaction) {
      if (!interaction.guild) return;
      const cfg = (await getConfig(interaction.guild.id)).economy;
      const itemName = interaction.options.getString('item', true).toLowerCase();
      const item = cfg.shop.find((i) => i.name.toLowerCase() === itemName || i.id === itemName);
      if (!item) return replyError(interaction, 'Item not found in shop.');

      const u = db.getUser(interaction.guild.id, interaction.user.id);
      const bal = u?.coins ?? cfg.startingBalance;
      if (bal < item.price) return replyError(interaction, `You need **${fmt(item.price)}** ${cfg.currencySymbol} but only have **${fmt(bal)}**.`);

      db.addCoins(interaction.guild.id, interaction.user.id, -item.price);

      if (item.roleId && interaction.member) {
        try {
          await (interaction.member as any).roles.add(item.roleId);
        } catch {
          // ignore
        }
      }

      const e = embed('success')
        .setTitle('Purchase Successful')
        .setDescription(`You bought **${item.name}** for **${fmt(item.price)}** ${cfg.currencySymbol}.\nNew balance: **${fmt(bal - item.price)}** ${cfg.currencySymbol}`)
        .setTimestamp();
      await interaction.reply({ embeds: [e] });
    },
  },
  'economy',
);

registerCommand(
  {
    data: new SlashCommandBuilder()
      .setName('add-coins')
      .setDescription('Give coins to a member (admin only).')
      .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
      .addIntegerOption((o) => o.setName('amount').setDescription('Amount (negative to remove)').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
      if (!interaction.guild) return;
      const target = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('amount', true);
      const newBal = db.addCoins(interaction.guild.id, target.id, amount);
      await replySuccess(interaction, `Set <@${target.id}>'s balance to **${fmt(newBal)}** coins (delta ${amount >= 0 ? '+' : ''}${amount}).`);
    },
  },
  'economy',
);

// Autocomplete for /buy item
registerEvent({
  name: Events.InteractionCreate,
  async execute(interaction) {
    if (!interaction.isAutocomplete()) return;
    if (interaction.commandName !== 'buy') return;
    if (!interaction.guild) return;
    const cfg = (await getConfig(interaction.guild.id)).economy;
    const q = (interaction.options.getFocused() || '').toLowerCase();
    const filtered = cfg.shop
      .filter((i) => i.name.toLowerCase().includes(q) || i.id.includes(q))
      .slice(0, 25);
    await interaction.respond(
      filtered.map((i) => ({ name: `${i.name} (${fmt(i.price)} ${cfg.currencySymbol})`, value: i.id })),
    );
  },
});

// =====================================================================
// Module exports
// =====================================================================
export const levelingModule: BotModule = {
  id: 'leveling',
  name: 'Leveling',
  description: 'XP, levels, leaderboards, level-up roles.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    db = ctx.db;
    client = ctx.client;
    getConfig = ctx.getConfig;
  },
};

export const economyModule: BotModule = {
  id: 'economy',
  name: 'Economy',
  description: 'Coins, daily rewards, payments, shop.',
  defaultEnabled: true,
  register(ctx: ModuleContext) {
    // Economy shares state with leveling (same db/config refs).
    // If leveling was registered first, the module-scoped vars are already set.
    if (!db) {
      db = ctx.db;
      client = ctx.client;
      getConfig = ctx.getConfig;
    }
  },
};
