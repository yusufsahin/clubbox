import { chooseStudioProfile, sanitizeStudioDsp, type StudioDspSettings } from './studioDsp';
import type { VoiceCalibration } from './voiceCalibration';
import type { DoctorSample } from './audioDoctor';
export type ProPreset = 'speech' | 'broadcast' | 'quiet' | 'custom' | 'off';
export type ProSettings = { preset: ProPreset; gate: boolean; gateDb: number; deEss: boolean; deEssDb: number; limiter: boolean; ceilingDb: number; duckPro: boolean; duckThreshold: number; duckHoldMs: number };
export const DEFAULT_PRO: ProSettings = { preset:'off', gate:false, gateDb:-48, deEss:false, deEssDb:5, limiter:false, ceilingDb:-3, duckPro:false, duckThreshold:.12, duckHoldMs:250 };
const number = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(lo,Math.min(hi,v)) : d;
export function sanitizePro(raw: unknown): ProSettings {
  const v = raw && typeof raw === 'object' ? raw as Partial<ProSettings> : {};
  return { preset: v.preset === 'speech' || v.preset === 'broadcast' || v.preset === 'quiet' || v.preset === 'custom' ? v.preset : 'off', gate:v.gate===true, gateDb:number(v.gateDb,-48,-65,-25), deEss:v.deEss===true, deEssDb:number(v.deEssDb,5,0,10), limiter:v.limiter===true, ceilingDb:number(v.ceilingDb,-3,-12,-1), duckPro:v.duckPro===true, duckThreshold:number(v.duckThreshold,.12,.03,.5), duckHoldMs:number(v.duckHoldMs,250,0,1500) };
}
export function choosePro(preset: ProPreset): ProSettings {
  if (preset === 'off' || preset === 'custom') return { ...DEFAULT_PRO, preset };
  return sanitizePro({ ...DEFAULT_PRO, preset, gate:true, gateDb:preset==='quiet'?-55:-46, deEss:true, deEssDb:preset==='broadcast'?6:4, limiter:true, ceilingDb:preset==='quiet'?-6:-3, duckPro:true, duckHoldMs:preset==='broadcast'?350:250 });
}
export function optimizeVoice(summary: VoiceCalibration, current: StudioDspSettings): { studio: StudioDspSettings; pro: ProSettings } | null {
  if (summary.voiceDb === null || summary.nearClip || summary.advice === 'clipping' || summary.advice === 'noVoice' || summary.advice === 'quiet' || ![summary.noiseDb,summary.voiceDb,summary.peakDb].every(Number.isFinite)) return null;
  const separation = summary.voiceDb-summary.noiseDb;
  const pro = choosePro('speech');
  // Avoid trying to gate out noise inseparable from speech. Never add input gain.
  pro.gate = separation >= 18 && summary.noiseDb <= -35;
  pro.gateDb = number(Math.min(summary.voiceDb-12,summary.noiseDb+8),-48,-65,-25);
  pro.deEss = false; // broadband calibration cannot diagnose sibilance.
  pro.duckPro = false;
  return { studio: sanitizeStudioDsp({ ...chooseStudioProfile(current,'natural'), profile:'custom', threshold: number(summary.voiceDb+3,-24,-48,-6), ratio:2 }), pro:{...pro,preset:'custom'} };
}
const KEY = 'clubbox_studio_pro_v1';
export function readPro(): ProSettings { try { return sanitizePro(JSON.parse(localStorage.getItem(KEY)||'null')); } catch { return {...DEFAULT_PRO}; } }
export function writePro(s: ProSettings): boolean { try { localStorage.setItem(KEY, JSON.stringify(sanitizePro(s))); return true; } catch { return false; } }
export function proEnabled(s: ProSettings): boolean { return s.gate || s.deEss || s.limiter; }
export type AudioStage = 'worklet-source' | 'worklet-module' | 'worklet-node' | 'offline-render' | 'processor-error' | 'silent-output';
export class AudioStageError extends Error {
  constructor(stage: AudioStage, reason: 'timeout' | 'failed' = 'failed') {
    super(`${stage}: ${reason}`);
    this.name = 'AudioStageError';
    this.stage = stage;
    this.reason = reason;
  }
  readonly stage: AudioStage;
  readonly reason: 'timeout' | 'failed';
}
/** Bound asynchronous audio operations without treating a timeout as success. */
export async function withAudioDeadline<T>(stage: AudioStage, operation: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AudioStageError(stage, 'timeout')), ms);
  });
  try { return await Promise.race([operation, timeout]); }
  catch (err) { throw err instanceof AudioStageError ? err : new AudioStageError(stage); }
  finally { clearTimeout(timer); }
}
/** Packaged source is bundled by Vite. No file:// worklet fetch, remote code or CSP changes. */
export async function loadProWorkletSource(ctx: BaseAudioContext, source: string, ms = 8000): Promise<void> {
  if (!ctx.audioWorklet) throw new AudioStageError('worklet-module');
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try { await withAudioDeadline('worklet-module', ctx.audioWorklet.addModule(url), ms); }
  finally { URL.revokeObjectURL(url); }
}
const modules = new WeakMap<BaseAudioContext, Promise<void>>();
export async function createProNode(ctx: BaseAudioContext, settings: ProSettings): Promise<AudioWorkletNode> {
  if (!ctx.audioWorklet) throw new AudioStageError('worklet-module');
  let loaded = modules.get(ctx);
  if (!loaded) {
    loaded = (async () => {
      const source = await withAudioDeadline('worklet-source', import('./worklets/studio-pro-dynamics.js?raw'), 4000);
      await loadProWorkletSource(ctx, source.default);
    })();
    // A timed-out registration may still settle later. Do not register twice in the same context.
    modules.set(ctx, loaded);
  }
  await loaded;
  try { return new AudioWorkletNode(ctx, 'clubbox-studio-pro-v1', { numberOfInputs: 1, numberOfOutputs: 1, processorOptions: sanitizePro(settings) }); }
  catch { throw new AudioStageError('worklet-node'); }
}
export type DuckHold = { speaking: boolean; until: number };
export function advanceDuckHold(old: DuckHold, now: number, level: number, muted: boolean, s: ProSettings): DuckHold {
  if (muted || !s.duckPro || !Number.isFinite(now)) return {speaking:false,until:0};
  const loud = Number.isFinite(level) && level >= s.duckThreshold*(old.speaking?.72:1);
  const until = loud ? now+s.duckHoldMs : old.until;
  return {speaking:loud || now<until,until};
}
export type LiveDspReadiness = 'sandbox'|'outside'|'connection'|'listener'|'muted'|'music'|'noMic'|'needsPeerTest';
export function liveDspReadiness(s: DoctorSample): LiveDspReadiness {
  if(s.mode==='sandbox') return 'sandbox'; if(!s.inRoom) return 'outside'; if(!s.joined || s.context!=='running') return 'connection';
  if(!s.speaker) return 'listener'; if(s.music) return 'music'; if(s.muted) return 'muted'; if(s.mic!=='live') return 'noMic'; return 'needsPeerTest';
}
