/**
 * Bot entry point.
 *
 * Wires together:
 *   - Discord client (with all intents the modules need)
 *   - Database
 *   - Config manager
 *   - Modules (each registers its own commands + events)
 *   - Global interaction handler
 */

import 'dotenv/config';
import process from 'process';
import {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { DatabaseManager } from '../db';
import { ConfigManager } from '../config/manager';
import { startConfigServer, publishGuildConfig, publishAllGuilds, stopConfigServer } from '../config/publisher';
import { initLogger, getLogger } from '../utils/logger';
import { registerCommand, getCommand, listCommands } from '../commands/registry';
import { attachToClient, registerEvent } from '../events/registry';
import { registerModule, initAll, destroyAll, listModules } from '../modules/registry';
import type { CommandContext, ModuleContext, SlashCommand } from '../types';
import { parseCsv } from '../utils';

import { moderationModule } from '../modules/moderation';
import { levelingModule, economyModule } from '../modules/leveling';
import { autorolesModule } from '../modules/autoroles';
import { welcomeModule } from '../modules/welcome';
import { utilitiesModule } from '../modules/utilities';
import { configModule } from '../modules/config';

async function main(): Promise<void> {
  initLogger();
  const log = getLogger();

  // ---- Env validation ----------------------------------------------------
  if (!process.env.DISCORD_TOKEN) {
    log.error('DISCORD_TOKEN is required. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }
  if (!process.env.DISCORD_CLIENT_ID) {
    log.error('DISCORD_CLIENT_ID is required.');
    process.exit(1);
  }

  const ownerIds = parseCsv(process.env.OWNER_IDS);

  // ---- Database ----------------------------------------------------------
  const db = new DatabaseManager();
  log.info(`Database opened at ${process.env.DB_PATH || './data/bot.db'}`);

  // ---- Config manager ----------------------------------------------------
  const configManager = new ConfigManager(db);

  // ---- Client ------------------------------------------------------------
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildPresences,
      GatewayIntentBits.GuildBans,
      GatewayIntentBits.GuildInvites,
    ],
    partials: [
      Partials.Channel,
      Partials.Message,
      Partials.Reaction,
      Partials.GuildMember,
      Partials.User,
    ],
  });

  // ---- Module context ----------------------------------------------------
  const moduleCtx: ModuleContext = {
    client,
    db,
    logger: log,
    getConfig: (guildId) => configManager.get(guildId),
    setConfig: async (guildId, key, value) => {
      await configManager.set(guildId, key, value);
    },
    reload: (guildId) => configManager.reload(guildId),
    publishConfig: (guildId) => publishGuildConfig(client, configManager, guildId),
    log: (msg) => log.info(`[module] ${msg}`),
  };

  // ---- Register modules (calls each module's register()) -----------------
  for (const m of [
    moderationModule,
    levelingModule,
    economyModule,
    autorolesModule,
    welcomeModule,
    utilitiesModule,
    configModule,
  ]) {
    registerModule(m);
  }
  initAll(moduleCtx);

  // ---- Build command -> module map ---------------------------------------
  const commandToModule: Record<string, string> = {};
  for (const cmd of listCommands()) {
    const owner = (cmd as any)._module as string | undefined;
    if (owner) commandToModule[cmd.data.name] = owner;
  }
  log.info(`Built command->module map: ${Object.keys(commandToModule).length} commands tracked`);

  // ---- Built-in events (registered BEFORE attachToClient) ----------------
  registerEvent({
    name: Events.ClientReady,
    once: true,
    async execute(c) {
      log.info(`Logged in as ${c.user.tag} (id ${c.user.id})`);
      log.info(
        `Loaded ${listCommands().length} commands, ${listModules().length} modules`,
      );
      log.info(`In ${c.guilds.cache.size} guilds`);
      c.user.setActivity('/help', { type: 3 }); // Watching

      // Start the config API server (for the web dashboard)
      try {
        startConfigServer(c);
        await publishAllGuilds(c, configManager);
        log.info(`Published config for ${c.guilds.cache.size} guild(s)`);
      } catch (err) {
        log.warn(`Failed to start config server: ${(err as Error).message}`);
      }
    },
  });

  // Publish updated config whenever the bot joins/leaves a guild
  registerEvent({
    name: Events.GuildCreate,
    async execute(guild) {
      await publishGuildConfig(client, configManager, guild.id);
      log.info(`Joined guild ${guild.name} (${guild.id}) — published config`);
    },
  });
  registerEvent({
    name: Events.GuildDelete,
    async execute(guild) {
      // Optional: remove the published file
      const file = `${guild.id}.json`;
      try {
        const fs = require('fs');
        const path = require('path');
        const f = path.join(process.cwd(), 'data', 'public', 'config', file);
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    },
  });

  registerEvent({
    name: Events.InteractionCreate,
    async execute(interaction) {
      if (!interaction.isChatInputCommand()) return;

      const cmd = getCommand(interaction.commandName);
      if (!cmd) {
        log.warn(`Unknown slash command: ${interaction.commandName}`);
        return;
      }

      // Owner-only check
      if (cmd.ownerOnly && !ownerIds.includes(interaction.user.id)) {
        await interaction.reply({
          content: 'This command is restricted to the bot owner.',
          ephemeral: true,
        });
        return;
      }

      // Guild-only check
      if (cmd.guildOnly && !interaction.guildId) {
        await interaction.reply({
          content: 'This command can only be used in a server.',
          ephemeral: true,
        });
        return;
      }

      const guildId = interaction.guildId;
      const config = guildId ? await configManager.get(guildId) : (null as any);

      // Module enabled check (skip for /config so admins can re-enable modules)
      if (guildId && config && cmd.data.name !== 'config') {
        const moduleOwner = commandToModule[cmd.data.name];
        if (moduleOwner && config.modules[moduleOwner] === false) {
          await interaction.reply({
            content: `The \`${moduleOwner}\` module is disabled in this server. An admin can enable it with \`/config module enable ${moduleOwner}\`.`,
            ephemeral: true,
          });
          return;
        }
      }

      const ctx: CommandContext = {
        client,
        guild: interaction.guild,
        guildId,
        config,
        db,
        logger: log,
      };

      try {
        await cmd.execute(interaction, ctx);
      } catch (err) {
        log.error(`Command ${cmd.data.name} failed: ${(err as Error).stack}`);
        const msg =
          'Something went wrong running that command. The error has been logged.';
        try {
          if (interaction.deferred || interaction.replied) {
            await interaction.followUp({ content: msg, ephemeral: true });
          } else {
            await interaction.reply({ content: msg, ephemeral: true });
          }
        } catch {
          // ignore
        }
      }
    },
  });

  // ---- Wire events to client (after all events registered) ---------------
  attachToClient(client);

  // ---- Graceful shutdown -------------------------------------------------
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`Received ${signal}, shutting down...`);
    destroyAll();
    stopConfigServer();
    try {
      await client.destroy();
    } catch {
      // ignore
    }
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // ---- Login -------------------------------------------------------------
  await client.login(process.env.DISCORD_TOKEN);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});

// Re-export so the deploy script can import the same SlashCommand type
export type { SlashCommand, ChatInputCommandInteraction };
