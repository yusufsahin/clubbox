/** Local microphone measurement. No PCM is retained beyond the current window. */
export type VoiceWindow = { rmsDb: number; peakDb: number; nearClip: boolean };
export type VoiceAdvice = 'noVoice' | 'clipping' | 'quiet' | 'noisy' | 'healthy';
export type VoiceCalibration = {
  noiseDb: number; voiceDb: number | null; peakDb: number;
  nearClip: boolean; advice: VoiceAdvice;
};
const db = (amplitude: number) => 20 * Math.log10(Math.max(0.000001, amplitude));

export function measureVoiceWindow(samples: Float32Array): VoiceWindow | null {
  if (!samples.length) return null;
  let sum = 0;
  let peak = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) return null;
    sum += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return { rmsDb: db(Math.sqrt(sum / samples.length)), peakDb: db(peak), nearClip: peak >= 0.98 };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarizeVoiceCalibration(quiet: VoiceWindow[], speech: VoiceWindow[]): VoiceCalibration | null {
  if (quiet.length < 15 || speech.length < 40) return null;
  const noiseDb = median(quiet.map((item) => item.rmsDb));
  const active = speech.filter((item) => item.rmsDb >= Math.max(-55, noiseDb + 8));
  const voiceDb = active.length >= 8 ? median(active.map((item) => item.rmsDb)) : null;
  const peakDb = Math.max(...speech.map((item) => item.peakDb));
  const nearClip = speech.some((item) => item.nearClip);
  const advice: VoiceAdvice = nearClip ? 'clipping'
    : voiceDb === null ? 'noVoice'
    : voiceDb < -32 ? 'quiet'
    : noiseDb > -40 || voiceDb - noiseDb < 15 ? 'noisy' : 'healthy';
  return { noiseDb, voiceDb, peakDb, nearClip, advice };
}
