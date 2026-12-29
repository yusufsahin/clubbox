/** Local monitor processing only. Never switches the Agora publish path. */
export type StudioProfileId = 'flat' | 'natural' | 'clarity' | 'night' | 'custom';
export type StudioDspSettings = {
  enabled: boolean; profile: StudioProfileId; lowDb: number; midDb: number; highDb: number;
  compressor: boolean; threshold: number; ratio: number; spatialWidth: number;
  lowHz: number; midHz: number; highHz: number; midQ: number; attackMs: number; releaseMs: number;
};
export const DEFAULT_STUDIO_DSP: StudioDspSettings = {
  enabled: false, profile: 'flat', lowDb: 0, midDb: 0, highDb: 0,
  compressor: false, threshold: -24, ratio: 3, spatialWidth: 0.85,
  lowHz: 180, midHz: 2300, highHz: 6500, midQ: .8, attackMs: 8, releaseMs: 200,
};
const presets: Record<Exclude<StudioProfileId, 'custom'>, Pick<StudioDspSettings, 'lowDb' | 'midDb' | 'highDb' | 'compressor' | 'threshold' | 'ratio'>> = {
  flat: { lowDb: 0, midDb: 0, highDb: 0, compressor: false, threshold: -24, ratio: 3 },
  natural: { lowDb: -2, midDb: 1, highDb: 1, compressor: true, threshold: -22, ratio: 2 },
  clarity: { lowDb: -4, midDb: 3, highDb: 1, compressor: true, threshold: -24, ratio: 3 },
  night: { lowDb: -2, midDb: 1, highDb: -2, compressor: true, threshold: -30, ratio: 4 },
};
const clamp = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
export function sanitizeStudioDsp(raw: unknown): StudioDspSettings {
  const v = raw && typeof raw === 'object' ? raw as Partial<StudioDspSettings> : {};
  const profile = v.profile === 'natural' || v.profile === 'clarity' || v.profile === 'night' || v.profile === 'custom' ? v.profile : 'flat';
  return { enabled: v.enabled === true, profile, lowDb: clamp(v.lowDb, 0, -12, 6), midDb: clamp(v.midDb, 0, -12, 6),
    highDb: clamp(v.highDb, 0, -12, 6), compressor: v.compressor === true,
    threshold: clamp(v.threshold, -24, -48, -6), ratio: clamp(v.ratio, 3, 1, 8),
    spatialWidth: clamp(v.spatialWidth, .85, 0, 1), lowHz: clamp(v.lowHz, 180, 60, 400),
    midHz: clamp(v.midHz, 2300, 400, 4500), highHz: clamp(v.highHz, 6500, 4500, 10000),
    midQ: clamp(v.midQ, .8, .3, 4), attackMs: clamp(v.attackMs, 8, 2, 50), releaseMs: clamp(v.releaseMs, 200, 50, 600) };
}
export function chooseStudioProfile(current: StudioDspSettings, profile: Exclude<StudioProfileId, 'custom'>): StudioDspSettings {
  return sanitizeStudioDsp({ ...DEFAULT_STUDIO_DSP, spatialWidth: current.spatialWidth, ...presets[profile], profile, enabled: profile !== 'flat' });
}
const key = 'clubbox_studio_dsp_v1';
export function readStudioDsp(): StudioDspSettings {
  try { return sanitizeStudioDsp(JSON.parse(localStorage.getItem(key) || 'null')); }
  catch { return { ...DEFAULT_STUDIO_DSP }; }
}
export function writeStudioDsp(settings: StudioDspSettings): boolean {
  try { localStorage.setItem(key, JSON.stringify(sanitizeStudioDsp(settings))); return true; }
  catch { return false; }
}
export function spatialPan(base: number, width: number): number {
  return clamp(base, 0, -0.85, 0.85) * clamp(width, .85, 0, 1) / .85;
}
export type StudioChain = { input: AudioNode; output: AudioNode; dispose(): void };
export function createStudioChain(ctx: BaseAudioContext, config: StudioDspSettings): StudioChain {
  const s = sanitizeStudioDsp(config);
  const input = ctx.createGain();
  const nodes: AudioNode[] = [input];
  let tail: AudioNode = input;
  const append = (node: AudioNode) => { tail.connect(node); tail = node; nodes.push(node); };
  if (s.enabled) {
    for (const [type, hz, gain] of [['lowshelf', s.lowHz, s.lowDb], ['peaking', s.midHz, s.midDb], ['highshelf', s.highHz, s.highDb]] as const) {
      const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = hz;
      filter.Q.value = type === 'peaking' ? s.midQ : .8; filter.gain.value = gain; append(filter);
    }
    if (s.compressor) {
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = s.threshold;
      comp.ratio.value = s.ratio; comp.knee.value = 12; comp.attack.value = s.attackMs / 1000; comp.release.value = s.releaseMs / 1000; append(comp);
    }
    // Conservative peak protection, not a certified true-peak limiter.
    const limiter = ctx.createDynamicsCompressor(); limiter.threshold.value = -3; limiter.knee.value = 0;
    limiter.ratio.value = 20; limiter.attack.value = .003; limiter.release.value = .1; append(limiter);
    // Web Audio compressors may add automatic makeup gain. Reserve headroom
    // based on the full-scale static curve instead of treating them as pure attenuation.
    const makeupDb = .6 * (3 * (1 - 1 / 20) + (s.compressor ? -s.threshold * (1 - 1 / s.ratio) : 0));
    const headroom = ctx.createGain(); headroom.gain.value = .7 * 10 ** (-makeupDb / 20); append(headroom);
  }
  return { input, output: tail, dispose: () => { for (const node of nodes) node.disconnect(); } };
}
