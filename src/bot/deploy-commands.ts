/**
 * Slash command registration script.
 *
 * Usage:
 *   npm run register
 *
 * - If DEV_GUILD_ID is set in .env, commands are registered to that guild
 *   (instant propagation — good for development).
 * - Otherwise, commands are registered globally (can take up to 1 hour).
 */

import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { listCommands } from '../commands/registry';
import { initLogger, getLogger } from '../utils/logger';
import { registerModule, initAll } from '../modules/registry';
import type { ModuleContext } from '../types';

import { moderationModule } from '../modules/moderation';
import { levelingModule, economyModule } from '../modules/leveling';
import { autorolesModule } from '../modules/autoroles';
import { welcomeModule } from '../modules/welcome';
import { utilitiesModule } from '../modules/utilities';
import { configModule } from '../modules/config';

async function main(): Promise<void> {
  initLogger();
  const log = getLogger();

  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const guildId = process.env.DEV_GUILD_ID;

  if (!token || !clientId) {
    log.error('DISCORD_TOKEN and DISCORD_CLIENT_ID are required in .env');
    process.exit(1);
  }

  // Modules need a no-op context to register their commands.
  const ctx: ModuleContext = {
    client: null as any,
    db: null as any,
    logger: log,
    getConfig: async () => null as any,
    setConfig: async () => {},
    reload: async () => null as any,
    log: (m) => log.info(`[module] ${m}`),
  };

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
  initAll(ctx);

  const commands = listCommands().map((c) => (c.data as any).toJSON());
  log.info(`Registering ${commands.length} slash commands...`);

  const rest = new REST({ version: '10' }).setToken(token);
  try {
    if (guildId) {
      log.info(`Targeting guild ${guildId} (dev mode)`);
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), {
        body: commands,
      });
    } else {
      log.info('Targeting global (may take up to 1 hour to propagate)');
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
    }
    log.info('Done.');
  } catch (err) {
    log.error(`Failed to register commands: ${(err as Error).message}`);
    process.exit(1);
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
