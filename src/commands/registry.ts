/**
 * Centralized list of all slash commands.
 *
 * The registry is keyed by command name. Modules register their
 * commands here at startup, and the deploy script reads this map
 * to push commands to Discord.
 */

import type { SlashCommand } from '../types';

const registry = new Map<string, SlashCommand>();

/**
 * Register a command and tag it with the owning module id.
 * The `_module` field is read by the dispatcher to check whether
 * the owning module is enabled for the current guild.
 */
export function registerCommand(cmd: SlashCommand, moduleId: string): void {
  const name = cmd.data.name;
  if (registry.has(name)) {
    throw new Error(`Duplicate slash command name: ${name}`);
  }
  (cmd as any)._module = moduleId;
  registry.set(name, cmd);
}

export function getCommand(name: string): SlashCommand | undefined {
  return registry.get(name);
}

export function listCommands(): SlashCommand[] {
  return Array.from(registry.values());
}

export function clearCommands(): void {
  registry.clear();
}
