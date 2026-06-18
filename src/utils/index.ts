/**
 * Misc utility helpers.
 */

import { PermissionFlagsBits, PermissionsBitField, type GuildMember } from 'discord.js';

/** Safely parse a CSV env var into a string array */
export function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Check if a member has any of the given permission flags */
export function hasPermission(
  member: GuildMember,
  ...perms: bigint[]
): boolean {
  if (member.permissions.has(PermissionsBitField.Flags.Administrator)) return true;
  return member.permissions.has(perms);
}

export function isModerator(member: GuildMember): boolean {
  return hasPermission(
    member,
    PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.ManageMessages,
  );
}

export function isAdmin(member: GuildMember): boolean {
  return hasPermission(
    member,
    PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.Administrator,
  );
}

/** Format a duration in milliseconds as "1h 5m 30s" */
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000) % 60;
  const m = Math.floor(ms / 60000) % 60;
  const h = Math.floor(ms / 3600000) % 24;
  const d = Math.floor(ms / 86400000);
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s || parts.length === 0) parts.push(`${s}s`);
  return parts.join(' ');
}

/** Parse a human duration ("1h", "2d30m", "30s") into milliseconds */
export function parseDuration(input: string): number | null {
  const re = /^(\d+)([smhdw])$/i;
  const m = input.match(re);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit = m[2].toLowerCase();
  switch (unit) {
    case 's': return n * 1000;
    case 'm': return n * 60_000;
    case 'h': return n * 3_600_000;
    case 'd': return n * 86_400_000;
    case 'w': return n * 7 * 86_400_000;
    default: return null;
  }
}

/** Truncate to N chars with ellipsis */
export function truncate(s: string, n = 1000): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + '…';
}

/** Get a nested value by dot path */
export function getByPath<T = unknown>(obj: unknown, path: string): T | undefined {
  const parts = path.split('.');
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur as T;
}

/** Set a nested value by dot path (mutates) */
export function setByPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split('.');
  let cur: any = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (cur[k] == null || typeof cur[k] !== 'object') {
      cur[k] = {};
    }
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

/** Deep merge b into a (b wins) */
export function deepMerge<T>(a: T, b: Partial<T>): T {
  const out: any = Array.isArray(a) ? [...(a as any)] : { ...(a as any) };
  for (const k of Object.keys(b as any)) {
    const bv = (b as any)[k];
    if (bv && typeof bv === 'object' && !Array.isArray(bv)) {
      out[k] = deepMerge((a as any)?.[k] ?? {}, bv);
    } else {
      out[k] = bv;
    }
  }
  return out;
}

/** Sleep helper */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Format a number with thousands separators */
export function fmt(n: number): string {
  return n.toLocaleString('en-US');
}
