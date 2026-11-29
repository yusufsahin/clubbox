/** Pure plan for Agora AI noise suppression (24.7). */

export type AiNoiseAction = 'enable' | 'disable';

/**
 * Music mode always bypasses AI NS (high-fidelity path). Otherwise follow the
 * Settings › Audio preference (off by default).
 */
export function aiNoisePlan(opts: {
  preferred: boolean;
  musicMode: boolean;
}): AiNoiseAction {
  if (opts.musicMode) return 'disable';
  return opts.preferred ? 'enable' : 'disable';
}
