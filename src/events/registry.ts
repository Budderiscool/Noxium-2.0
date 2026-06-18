/**
 * Event dispatcher — modules register handlers here, and the bot
 * subscribes once to each Discord.js event.
 */

import { Client } from 'discord.js';
import type { BotEvent } from '../types';

const handlers = new Map<string, Array<BotEvent<any>>>();

export function registerEvent<K extends keyof import('discord.js').ClientEvents>(
  event: BotEvent<K>,
): void {
  const arr = handlers.get(event.name as string) ?? [];
  arr.push(event as BotEvent<any>);
  handlers.set(event.name as string, arr);
}

export function getHandlers<K extends keyof import('discord.js').ClientEvents>(
  name: K,
): Array<BotEvent<K>> {
  return (handlers.get(name as string) ?? []) as unknown as Array<BotEvent<K>>;
}

export function clearEvents(): void {
  handlers.clear();
}

/** Wire all registered handlers to a client */
export function attachToClient(client: Client): void {
  for (const eventName of handlers.keys()) {
    const arr = handlers.get(eventName)!;
    // Attach once per event name — we fan out internally
    client.on(eventName as any, async (...args: any[]) => {
      for (const handler of arr) {
        try {
          await (handler.execute as any)(...args);
        } catch (err) {
          // Avoid swallowing — log but continue
          // eslint-disable-next-line no-console
          console.error(
            `[event:${eventName}] handler "${handler.name}" threw:`,
            err,
          );
        }
      }
    });
  }
}
