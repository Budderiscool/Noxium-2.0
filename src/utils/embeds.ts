/**
 * Embed helpers — centralize colors and styling.
 */

import {
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type ColorResolvable,
} from 'discord.js';

const COLORS: Record<string, ColorResolvable> = {
  primary: parseInt(process.env.EMBED_COLOR_PRIMARY || '5865F2', 16),
  success: parseInt(process.env.EMBED_COLOR_SUCCESS || '57F287', 16),
  warning: parseInt(process.env.EMBED_COLOR_WARNING || 'FEE75C', 16),
  danger: parseInt(process.env.EMBED_COLOR_DANGER || 'ED4245', 16),
  info: parseInt(process.env.EMBED_COLOR_INFO || 'EB459E', 16),
};

export function embed(color: keyof typeof COLORS = 'primary'): EmbedBuilder {
  return new EmbedBuilder().setColor(COLORS[color]);
}

export async function reply(
  interaction: ChatInputCommandInteraction,
  content: string,
  type: keyof typeof COLORS = 'primary',
  ephemeral = true,
): Promise<void> {
  const e = embed(type).setDescription(content);
  if (interaction.deferred || interaction.replied) {
    await interaction.followUp({ embeds: [e], ephemeral });
  } else {
    await interaction.reply({ embeds: [e], ephemeral });
  }
}

export async function replyError(
  interaction: ChatInputCommandInteraction,
  content: string,
): Promise<void> {
  await reply(interaction, content, 'danger', true);
}

export async function replySuccess(
  interaction: ChatInputCommandInteraction,
  content: string,
): Promise<void> {
  await reply(interaction, content, 'success', true);
}

export { COLORS };
