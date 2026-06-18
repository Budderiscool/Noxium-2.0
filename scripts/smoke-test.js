/**
 * Smoke test — load all modules and verify commands are registered.
 * Doesn't connect to Discord.
 */

// Set fake env vars so dotenv doesn't fail
process.env.DISCORD_TOKEN = 'fake-token-for-smoke-test';
process.env.DISCORD_CLIENT_ID = '000000000000000000';
process.env.LOG_LEVEL = 'error';

const { initLogger, getLogger } = require('../dist/utils/logger');
const { registerModule, initAll, listModules } = require('../dist/modules/registry');
const { listCommands } = require('../dist/commands/registry');

const { moderationModule } = require('../dist/modules/moderation');
const { levelingModule, economyModule } = require('../dist/modules/leveling');
const { autorolesModule } = require('../dist/modules/autoroles');
const { welcomeModule } = require('../dist/modules/welcome');
const { utilitiesModule } = require('../dist/modules/utilities');
const { configModule } = require('../dist/modules/config');

initLogger();
const log = getLogger();

const ctx = {
  client: null,
  db: null,
  logger: log,
  getConfig: async () => null,
  setConfig: async () => {},
  reload: async () => null,
  log: () => {},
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
  try {
    registerModule(m);
  } catch (e) {
    log.warn(`Module ${m.id} already registered (expected on rerun)`);
  }
}

initAll(ctx);

const cmds = listCommands();
const mods = listModules();

console.log(`Loaded ${cmds.length} commands across ${mods.length} modules:`);
for (const m of mods) {
  const owned = cmds.filter((c) => c._module === m.id);
  console.log(`  [${m.id}] ${owned.length} commands: ${owned.map((c) => c.data.name).join(', ')}`);
}

if (cmds.length === 0) {
  console.error('FAIL: no commands registered');
  process.exit(1);
}

console.log('PASS: smoke test');
process.exit(0);
