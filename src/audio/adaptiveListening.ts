/** Local monitor-only level control. No samples are retained or exported. */
export const LISTENING_TARGET_DBFS = -24;
const SILENCE_RMS = 10 ** (-50 / 20);
const TARGET_RMS = 10 ** (LISTENING_TARGET_DBFS / 20);
const MIN_GAIN = 0.25;

/** Downward-only leveling: quiet signals and silence are never amplified. */
export function nextListeningGain(samples: Float32Array, previous: number): number {
  const prior = Number.isFinite(previous) ? Math.max(MIN_GAIN, Math.min(1, previous)) : 1;
  if (!samples.length) return 1;
  let sum = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) return 1;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / samples.length);
  // Hold through pauses rather than pumping gain between words.
  if (rms < SILENCE_RMS) return prior;
  const target = Math.max(MIN_GAIN, Math.min(1, TARGET_RMS / rms));
  const rate = target < prior ? 0.45 : 0.12;
  return prior + (target - prior) * rate;
}
