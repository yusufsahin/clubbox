export type DoctorSample = {
  mode: 'sandbox' | 'live'; inRoom: boolean; joined: boolean; speaker: boolean; muted: boolean;
  mic: 'live' | 'missing' | 'muted'; context: 'running' | 'suspended' | 'closed' | 'unknown';
  music: boolean; rtt: number | null; sendBitrate: number | null; uplink: number | null;
};
export type DoctorCode = 'sandbox' | 'outside' | 'connecting' | 'listener' | 'muted' | 'micMissing' | 'contextSuspended' | 'network' | 'sendUnknown' | 'sendZero' | 'sending';
export function finiteMetric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
export function diagnoseAudio(s: DoctorSample): DoctorCode {
  if (s.mode === 'sandbox') return 'sandbox';
  if (!s.inRoom) return 'outside';
  if (!s.joined) return 'connecting';
  if (!s.speaker) return 'listener';
  if (s.muted) return 'muted';
  if (s.mic !== 'live') return 'micMissing';
  if (s.context === 'suspended' || s.context === 'closed') return 'contextSuspended';
  if (s.uplink !== null && s.uplink >= 4 && s.uplink <= 6) return 'network';
  if (s.sendBitrate === null) return 'sendUnknown';
  return s.sendBitrate === 0 ? 'sendZero' : 'sending';
}
export type FlightEvent = { time: string; code: DoctorCode; rtt: number | null; sendBitrate: number | null; uplink: number | null };
/** Numeric/enum allowlist, bounded to at most 15 min at 2s sampling. No room/user identifiers or audio. */
export class FlightRecorder {
  private entries: FlightEvent[] = [];
  private limit: number;
  constructor(limit = 450) { this.limit = Number.isInteger(limit) ? Math.max(1, Math.min(450, limit)) : 450; }
  add(sample: DoctorSample, at = Date.now()): void {
    const time = Number.isFinite(at) ? new Date(at) : new Date();
    this.entries.push({ time: Number.isFinite(time.getTime()) ? time.toISOString() : new Date().toISOString(), code: diagnoseAudio(sample),
      rtt: finiteMetric(sample.rtt), sendBitrate: finiteMetric(sample.sendBitrate), uplink: finiteMetric(sample.uplink) });
    if (this.entries.length > this.limit) this.entries.shift();
  }
  snapshot(): FlightEvent[] { return this.entries.map(e => ({ ...e })); }
  clear(): void { this.entries = []; }
}
export const flightRecorder = new FlightRecorder();
