/**
 * Fakes for the Agora SDK and the Web Audio graph, so tests drive the real
 * AgoraVoiceEngine and AudioEngine. Behaviour mirrors agora-rtc-sdk-ng 4.24.
 */

let seq = 0;

export class FakeMediaTrack {
  id = `media-${++seq}`;
  kind: 'audio' | 'video' = 'audio';
  readyState: 'live' | 'ended' = 'live';
  enabled = true;
  label = 'Fake mic';
  settings: MediaTrackSettings = { channelCount: 2, sampleRate: 48000 };
  /** Destination node that feeds this track (Web Audio output). */
  dest: FakeNode | null = null;
  private listeners = new Map<string, Array<() => void>>();

  stop() { this.readyState = 'ended'; }
  getSettings() { return { ...this.settings }; }
  clone() {
    const copy = new FakeMediaTrack();
    copy.kind = this.kind;
    copy.label = this.label;
    copy.settings = { ...this.settings };
    copy.dest = this.dest;
    return copy;
  }
  addEventListener(type: string, cb: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), cb]);
  }
  removeEventListener(type: string, cb: () => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((entry) => entry !== cb));
  }
  end() {
    this.readyState = 'ended';
    for (const cb of this.listeners.get('ended') ?? []) cb();
  }
}

export class FakeMediaStream {
  tracks: FakeMediaTrack[];
  constructor(tracks: FakeMediaTrack[] = []) { this.tracks = [...tracks]; }
  getTracks() { return [...this.tracks]; }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
  removeTrack(track: FakeMediaTrack) { this.tracks = this.tracks.filter((t) => t !== track); }
}

function param(value = 1) {
  const p = {
    value,
    cancelScheduledValues() {},
    setValueAtTime(v: number) { p.value = v; },
    setTargetAtTime(v: number) { p.value = v; },
    linearRampToValueAtTime(v: number) { p.value = v; },
    exponentialRampToValueAtTime(v: number) { p.value = v; },
  };
  return p;
}

export class FakeNode {
  outputs = new Set<unknown>();
  inputs = new Set<FakeNode>();
  gain = param(1);
  frequency = param(440);
  Q = param(1);
  pan = param(0);
  delayTime = param(0);
  playbackRate = param(1);
  fftSize = 256;
  frequencyBinCount = 128;
  smoothingTimeConstant = 0;
  type = '';
  mediaStream?: FakeMediaStream;
  stream?: FakeMediaStream;
  private ended: Array<() => void> = [];

  constructor(public kind: string) {}

  connect(target: unknown) {
    this.outputs.add(target);
    if (target instanceof FakeNode) target.inputs.add(this);
    return target;
  }
  disconnect(target?: unknown) {
    for (const out of [...this.outputs]) {
      if (target !== undefined && out !== target) continue;
      this.outputs.delete(out);
      if (out instanceof FakeNode) out.inputs.delete(this);
    }
  }
  getByteFrequencyData(data: Uint8Array) { data.fill(audioWorld.meterByte); }
  getFloatTimeDomainData(data: Float32Array) { data.fill(audioWorld.meterByte / 255); }
  getByteTimeDomainData(data: Uint8Array) { data.fill(128 + Math.min(127, audioWorld.meterByte)); }
  start() { audioWorld.sources.push(this); }
  stop() {}
  addEventListener(type: string, cb: () => void) { if (type === 'ended') this.ended.push(cb); }
  finish() { for (const cb of this.ended.splice(0)) cb(); }
}

/** True when `from` feeds `to` through the graph. */
export function reaches(from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.outputs].some((out) => out instanceof FakeNode && reaches(out, to, seen));
}

export class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 48000;
  destination = new FakeNode('destination');
  audioWorklet = { addModule: async () => { throw new Error('no worklet'); } };
  async resume() {}
  async close() {}
  createGain() { return new FakeNode('gain'); }
  createAnalyser() { return new FakeNode('analyser'); }
  createBiquadFilter() { return new FakeNode('filter'); }
  createWaveShaper() { return new FakeNode('shaper'); }
  createDelay() { return new FakeNode('delay'); }
  createStereoPanner() { return new FakeNode('panner'); }
  createOscillator() { return new FakeNode('osc'); }
  createBufferSource() { return new FakeNode('buffer'); }
  createBuffer(_c: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
  createMediaStreamSource(stream: FakeMediaStream) {
    const node = new FakeNode('source');
    node.mediaStream = stream;
    return node;
  }
  createMediaStreamDestination() {
    const node = new FakeNode('dest');
    const track = new FakeMediaTrack();
    track.label = 'MediaStreamAudioDestinationNode';
    track.settings = {};
    track.dest = node;
    node.stream = new FakeMediaStream([track]);
    return node;
  }
}

export type FakeDevice = { kind: string; deviceId: string; label: string; groupId: string };

export const audioWorld = {
  meterByte: 0,
  sources: [] as FakeNode[],
  frames: new Map<number, () => void>(),
  devices: [] as FakeDevice[],
  userMedia: [] as MediaStreamConstraints[],
  displayMedia: [] as DisplayMediaStreamOptions[],
  opened: [] as FakeMediaTrack[],
  failUserMedia: false,
  failDisplayMedia: false,
};

export function runFrame() {
  const pending = [...audioWorld.frames.values()];
  audioWorld.frames.clear();
  for (const cb of pending) cb();
}

export function resetAudioWorld() {
  Object.assign(audioWorld, {
    meterByte: 0,
    sources: [],
    devices: [],
    userMedia: [],
    displayMedia: [],
    opened: [],
    failUserMedia: false,
    failDisplayMedia: false,
  });
}

/** Install the browser globals AudioEngine needs. */
export function installFakeAudio() {
  const g = globalThis as Record<string, any>;
  g.window.AudioContext = FakeAudioContext;
  g.AudioContext = FakeAudioContext;
  g.MediaStream = FakeMediaStream;
  g.requestAnimationFrame = (cb: () => void) => {
    const id = ++seq;
    audioWorld.frames.set(id, cb);
    return id;
  };
  g.cancelAnimationFrame = (id: number) => { audioWorld.frames.delete(id); };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      userAgent: 'node',
      mediaDevices: {
        enumerateDevices: async () => audioWorld.devices,
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          audioWorld.userMedia.push(constraints);
          if (audioWorld.failUserMedia) throw new Error('NotReadableError');
          const track = new FakeMediaTrack();
          audioWorld.opened.push(track);
          return new FakeMediaStream([track]);
        },
        getDisplayMedia: async (constraints: DisplayMediaStreamOptions) => {
          audioWorld.displayMedia.push(constraints);
          if (audioWorld.failDisplayMedia) throw new Error('NotAllowedError');
          const video = new FakeMediaTrack();
          video.kind = 'video';
          const audio = new FakeMediaTrack();
          audio.label = 'System Audio';
          audioWorld.opened.push(video, audio);
          return new FakeMediaStream([video, audio]);
        },
      },
    },
  });
}

export type FakeTrackConfig = { microphoneId?: string; encoderConfig?: string; AEC?: boolean };

export class FakeAgoraTrack {
  muted = false;
  enabled = true;
  closed = false;
  volume = 100;
  volumeCalls: number[] = [];
  muteCalls: boolean[] = [];
  deviceCalls: string[] = [];
  level = 0.5;
  stats = { sendBitrate: 0, sendVolumeLevel: 0 };
  origin: FakeMediaTrack;
  output: FakeMediaTrack | null = null;
  private handlers = new Map<string, Array<(arg?: unknown) => void>>();

  constructor(public sdk: FakeAgora, public kind: 'mic' | 'custom', public config: FakeTrackConfig, origin?: FakeMediaTrack) {
    this.origin = origin ?? new FakeMediaTrack();
    if (!origin) this.origin.settings = { ...this.origin.settings, deviceId: config.microphoneId ?? 'default' };
    this.origin.addEventListener('ended', () => this.emit('track-ended'));
  }

  on(event: string, cb: (arg?: unknown) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]);
  }
  off(event: string, cb: (arg?: unknown) => void) {
    this.handlers.set(event, (this.handlers.get(event) ?? []).filter((entry) => entry !== cb));
  }
  emit(event: string, arg?: unknown) {
    for (const cb of this.handlers.get(event) ?? []) cb(arg);
  }
  /** Device unplugged: capture ends, the post-gain output still looks live. */
  unplug() { this.origin.end(); }

  async setMuted(muted: boolean) {
    this.muteCalls.push(muted);
    this.muted = muted;
    this.origin.enabled = !muted;
  }
  async setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled && this.kind === 'mic') this.origin.stop();
    if (enabled && this.origin.readyState === 'ended') this.origin = new FakeMediaTrack();
  }
  setVolume(volume: number) {
    this.volumeCalls.push(volume);
    this.volume = volume;
    if (!this.output) {
      this.output = new FakeMediaTrack();
      this.output.label = 'MediaStreamAudioDestinationNode';
      this.output.settings = {};
      this.emit('track-updated', this.output);
    }
  }
  async setDevice(id: string) {
    this.deviceCalls.push(id);
    this.origin.stop();
    this.origin = new FakeMediaTrack();
    this.origin.enabled = !this.muted;
    this.origin.addEventListener('ended', () => this.emit('track-ended'));
    if (!this.output) this.emit('track-updated', this.origin);
    if (this.sdk.failSetDevice) throw new Error('setDevice failed');
    this.config = { ...this.config, microphoneId: id };
  }
  getMediaStreamTrack() { return this.output ?? this.origin; }
  getTrackLabel() { return this.origin.label; }
  getVolumeLevel() {
    if (this.muted || this.origin.readyState === 'ended') return 0;
    return this.level;
  }
  getStats() { return { ...this.stats }; }
  stop() {}
  close() {
    this.closed = true;
    this.origin.stop();
    this.output?.stop();
  }
}

export class FakeAgora {
  tracks: FakeAgoraTrack[] = [];
  published = new Set<FakeAgoraTrack>();
  log: string[] = [];
  failCreate: (config: FakeTrackConfig) => boolean = () => false;
  failCustom = false;
  failSetDevice = false;
  /** Runs before each publish; throw to fail, await to hold it open. */
  beforePublish: (track: FakeAgoraTrack) => Promise<void> | void = () => {};
  onPublish: (track: FakeAgoraTrack) => void = () => {};
  onCall: (call: string) => void = () => {};
  sdk: any;

  constructor() {
    const client = {
      remoteUsers: [],
      on() {},
      enableAudioVolumeIndicator() {},
      setClientRole: async (role: string) => { this.onCall(`role:${role}`); },
      join: async (_app: string, _channel: string, token: string) => { this.onCall(`agora.join:${token}`); },
      leave: async () => { this.onCall('agora.leave'); this.published.clear(); },
      publish: async (list: FakeAgoraTrack[]) => {
        this.onPublish(list[0]);
        this.onCall('publish');
        await this.beforePublish(list[0]);
        for (const track of list) {
          if (track.closed) throw new Error('publish of a closed track');
          this.published.add(track);
          this.log.push(`publish:${this.tracks.indexOf(track)}`);
        }
      },
      unpublish: async (list: FakeAgoraTrack[]) => {
        for (const track of list) {
          this.published.delete(track);
          this.log.push(`unpublish:${this.tracks.indexOf(track)}`);
        }
      },
      getLocalAudioStats: () => [...this.published][0]?.getStats() ?? { sendBitrate: 0, sendVolumeLevel: 0 },
      renewToken: async () => {},
    };
    this.sdk = {
      setLogLevel() {},
      createClient: () => client,
      createMicrophoneAudioTrack: async (config: FakeTrackConfig) => {
        if (this.failCreate(config)) throw new Error('create failed');
        const track = new FakeAgoraTrack(this, 'mic', config);
        this.tracks.push(track);
        return track;
      },
      createCustomAudioTrack: (config: FakeTrackConfig & { mediaStreamTrack: FakeMediaTrack }) => {
        if (this.failCustom) throw new Error('custom failed');
        const track = new FakeAgoraTrack(this, 'custom', config, config.mediaStreamTrack);
        this.tracks.push(track);
        return track;
      },
    };
  }

  live() { return [...this.published]; }
}

/** Private fields of an engine instance, for assertions. */
export function internals(target: object): Record<string, any> {
  return target as Record<string, any>;
}
