// Original, dependency-free real-time DSP. Runs inside AudioWorklet, no I/O.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const amp = db => 10 ** (db / 20);
const finite = (v, d) => typeof v === 'number' && Number.isFinite(v) ? v : d;
export function normalizeDynamics(raw = {}) {
  return { gate: raw.gate === true, gateDb: clamp(finite(raw.gateDb, -48), -65, -25),
    deEss: raw.deEss === true, deEssDb: clamp(finite(raw.deEssDb, 5), 0, 10),
    ceilingDb: clamp(finite(raw.ceilingDb, -3), -12, -1), limiter: raw.limiter === true };
}
// Four-phase cubic interpolation; a conservative inter-sample estimate, not ITU BS.1770 certification.
export function estimatedPeak(samples, before = 0, after = 0) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = i > 0 ? samples[i - 1] : before;
    const b = samples[i], c = i + 1 < samples.length ? samples[i + 1] : after;
    const d = i + 2 < samples.length ? samples[i + 2] : after;
    peak = Math.max(peak, Math.abs(b), Math.abs(c));
    for (let phase = 1; phase < 4; phase++) {
      const t = phase / 4;
      const y = .5 * ((2*b) + (-a+c)*t + (2*a-5*b+4*c-d)*t*t + (-a+3*b-3*c+d)*t*t*t);
      peak = Math.max(peak, Math.abs(y));
    }
  }
  return peak;
}
export class DynamicsChannel {
  constructor(rate, raw) {
    this.settings = normalizeDynamics(raw); this.rate = rate;
    this.gain = 1; this.gateGain = 0; this.envelope = 0; this.hold = 0;
    this.low = 0; this.highPower = 0; this.fullPower = 0; this.essGain = 1;
    this.previous = null; this.scratch = null; this.prevBefore = 0;
    this.gateAttack = Math.exp(-1 / (.008 * rate)); this.gateRelease = Math.exp(-1 / (.15 * rate));
    this.powerSmooth = Math.exp(-1 / (.012 * rate)); this.split = 1 - Math.exp(-2 * Math.PI * Math.min(5000, rate / 5) / rate);
    this.essAttack = Math.exp(-1 / (.004 * rate)); this.essRelease = Math.exp(-1 / (.08 * rate));
    this.limitRelease = Math.exp(-1 / (.09 * rate));
  }
  process(input, output) {
    const n = output.length, s = this.settings;
    if (!this.scratch || this.scratch.length !== n) {
      this.scratch = new Float32Array(n); this.previous = new Float32Array(n); this.prevBefore = 0;
    }
    const next = this.scratch;
    const threshold = amp(s.gateDb), floor = amp(-24), ceiling = amp(s.ceilingDb);
    for (let i = 0; i < n; i++) {
      const v = clamp(finite(input?.[i], 0), -8, 8);
      this.envelope = this.powerSmooth * this.envelope + (1-this.powerSmooth)*v*v;
      if (this.envelope >= threshold*threshold) this.hold = Math.round(.12*this.rate);
      else if (this.hold > 0 && this.envelope < threshold*threshold*.5) this.hold--;
      const gateTarget = !s.gate || this.hold > 0 ? 1 : floor;
      const gateTime = gateTarget > this.gateGain ? this.gateAttack : this.gateRelease;
      this.gateGain = gateTarget + gateTime * (this.gateGain-gateTarget);
      this.low += this.split*(v-this.low);
      const high = v-this.low;
      this.highPower = this.powerSmooth*this.highPower+(1-this.powerSmooth)*high*high;
      this.fullPower = this.powerSmooth*this.fullPower+(1-this.powerSmooth)*v*v;
      const ess = s.deEss && this.fullPower > 0.0001 ? clamp((this.highPower/(this.fullPower+1e-12)-.12)/.48,0,1) : 0;
      const essTarget = amp(-s.deEssDb*ess), essTime = essTarget < this.essGain ? this.essAttack : this.essRelease;
      this.essGain = essTarget + essTime*(this.essGain-essTarget);
      next[i] = (s.deEss ? this.low + high*this.essGain : v)*(s.gate ? this.gateGain : 1);
    }
    // One quantum of lookahead, plus the next quantum's estimated peak. Extra 1 dB safety margin.
    const prev = this.previous;
    const peak = s.limiter ? Math.max(estimatedPeak(prev, this.prevBefore, next[0]), estimatedPeak(next, prev[n-1], next[n-1])) : 0;
    const target = s.limiter ? Math.min(1, ceiling*amp(-1)/Math.max(peak, 1e-9)) : 1;
    this.gain = Math.min(this.gain, target);
    for (let i = 0; i < n; i++) {
      this.gain = Math.min(target, 1 + this.limitRelease*(this.gain-1));
      const value = prev[i]*this.gain;
      output[i] = s.limiter ? clamp(value, -ceiling, ceiling) : value;
    }
    this.prevBefore = prev[n-1]; this.previous = next; this.scratch = prev;
  }
}
if (typeof globalThis.AudioWorkletProcessor === 'function') {
  class StudioProProcessor extends globalThis.AudioWorkletProcessor {
    constructor(options) { super(); this.config = normalizeDynamics(options.processorOptions); this.channels = []; }
    process(inputs, outputs) {
      const input = inputs[0] || [], output = outputs[0] || [];
      for (let c=0;c<output.length;c++) {
        this.channels[c] ||= new DynamicsChannel(globalThis.sampleRate, this.config);
        this.channels[c].process(input[c], output[c]);
      }
      return true;
    }
  }
  globalThis.registerProcessor('clubbox-studio-pro-v1', StudioProProcessor);
}
