/**
 * Module loader.
 *
 * Each module exports a default BotModule object. We collect them all
 * here, call register() once on boot, and track them for cleanup.
 */

import type { BotModule, ModuleContext } from '../types';

const modules: BotModule[] = [];

export function registerModule(module: BotModule): void {
  if (modules.some((m) => m.id === module.id)) {
    throw new Error(`Duplicate module id: ${module.id}`);
  }
  modules.push(module);
}

export function listModules(): BotModule[] {
  return [...modules];
}

export function getModule(id: string): BotModule | undefined {
  return modules.find((m) => m.id === id);
}

export function initAll(ctx: ModuleContext): void {
  for (const m of modules) {
    try {
      m.register(ctx);
      ctx.log(`Loaded module: ${m.id}`);
    } catch (err) {
      ctx.log(`Failed to load module ${m.id}: ${(err as Error).message}`);
      throw err;
    }
  }
}

export function destroyAll(): void {
  for (const m of modules) {
    try {
      m.destroy?.();
    } catch {
      // ignore
    }
  }
}
