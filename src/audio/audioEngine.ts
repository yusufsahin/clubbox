import type { SoundEffectItem } from '../api/types';
import { createVoiceEffectChain, panForUid, type EffectChain } from './effectChain';
import { externalInputConstraints, SYSTEM_AUDIO_DEVICE_ID } from './externalConstraints';
import {
  DEFAULT_DUCK_DB,
  initialDuckState,
  stepDuckEnvelope,
  systemAudioAllowedFor,
  VOICE_DUCK_THRESHOLD,
  type DuckEnvelopeState,
} from './externalDuck';
import { planExternalRouting } from './externalRouting';
import { deleteStoredSound, PAD_HOTKEYS, readStoredSounds, writeStoredSound, type StoredSound } from './soundLibrary';
import {
  applyEffect,
  defaultVoiceEffectState,
  monitorUsesEffect,
  pickEffect,
  startPreview,
  type VoiceEffectId,
  type VoiceEffectState,
} from './voiceEffects';
import { encodeStereoWav } from './wav';
import { nextListeningGain } from './adaptiveListening';
import { createStudioChain, readStudioDsp, sanitizeStudioDsp, spatialPan, type StudioChain, type StudioDspSettings } from './studioDsp';
import { RecordingQueue, MAX_MEMORY_RECORD } from './recordingQueue';
import { advanceDuckHold, createProNode, proEnabled, readPro, sanitizePro, type ProSettings, type DuckHold } from './studioPro';
import { StemCapture, MAX_STEMS } from './stemCapture';
import { electronAPI } from '../app/electronApi';

type RemoteAudioNodes = {
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  focusGain: GainNode;
  listeningMeter?: { analyser: AnalyserNode; samples: Float32Array<ArrayBuffer>; gain: number };
  panner: StereoPannerNode | null;
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private soundpadGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private broadcastDest: MediaStreamAudioDestinationNode | null = null;
  /** Soundpad only — published as its own Agora track. */
  private extrasDest: MediaStreamAudioDestinationNode | null = null;
  /** Mic (+ voice effect) only — for Agora processed-custom publish (G-20). */
  private voiceDest: MediaStreamAudioDestinationNode | null = null;
  private recorderDest: MediaStreamAudioDestinationNode | null = null;
  private recordMix: GainNode | null = null;
  private externalStream: MediaStream | null = null;
  private externalSource: MediaStreamAudioSourceNode | null = null;
  private externalGain: GainNode | null = null;
  private externalAnalyser: AnalyserNode | null = null;
  private externalDeviceId = '';
  private externalCapturedId = '';
  private externalVolume = 0.8;
  private externalMuted = false;
  private externalMonitor = false;
  private externalDuckEnabled = true;
  private externalDuckDb = DEFAULT_DUCK_DB;
  private externalDuckState: DuckEnvelopeState = initialDuckState();
  private externalLevel = 0;
  private externalOwnedExternally = false;
  /** Agora extras send (0–1). Set by AgoraVoiceEngine. */
  public onExternalSendLevel: ((gain: number) => void) | null = null;
  /** True when the first sound starts, false when the last one ends. */
  public onSoundsActive: ((active: boolean) => void) | null = null;
  /** Last constraints / capture mode used for the external channel (tests / diagnostics). */
  public lastExternalConstraints: MediaTrackConstraints | null = null;
  public lastExternalCapture: 'device' | 'system' | null = null;
  private broadcastEffect: EffectChain | null = null;
  private monitorEffect: EffectChain | null = null;
  private studioChain: StudioChain | null = null;
  private studioSettings = readStudioDsp();
  private proSettings = readPro();
  private proNode: AudioWorkletNode | null = null;
  private proWireGeneration = 0;
  private proStatus: 'off'|'loading'|'active'|'unavailable' = 'off';
  private duckHold: DuckHold = { speaking:false, until:0 };
  private stemCapture: StemCapture | null = null;
  private clipNode: AudioWorkletNode | null = null;
  private clipReady: Promise<boolean> | null = null;
  private clipArmed = false;
  private mediaRecorder: MediaRecorder | null = null;
  private recordingPhase: 'idle' | 'starting' | 'recording' | 'stopping' = 'idle';
  private recordingGeneration = 0;
  private recordingDone: Promise<void> = Promise.resolve();
  private remoteNodes = new Map<string, RemoteAudioNodes>();
  private roomHeard = true;
  private focusedRemoteUid: string | null = null;
  private adaptiveListening = false;
  private listeningTimer: ReturnType<typeof setInterval> | null = null;
  private voiceNote: AudioBufferSourceNode | null = null;
  private voiceEffects: VoiceEffectState = defaultVoiceEffectState();
  private spatialAudioEnabled = false;

  private inputDeviceId = '';
  /** When true, mic MediaStreamTrack is owned by Agora — do not stop() it on release. */
  private micOwnedExternally = false;
  private outputDeviceId = '';
  private remoteVolumes = new Map<string, number>();
  private isMuted: boolean = true;
  private isMusicMode: boolean = false;
  private monitorEnabled: boolean = false;
  private isRecording: boolean = false;
  private simulateMeterOnFailure = false;
  private soundpadVolume: number = 0.8;
  private soundpadVolumeBeforeDuck: number | null = null;
  private micVolume: number = 1.0;
  /** Last getUserMedia audio constraints applied when opening the mic (for tests / diagnostics). */
  public lastMicConstraints: MediaTrackConstraints | null = null;

  private onVolumeChangeCallbacks: ((level: number) => void)[] = [];
  private onRecordingStateCallbacks: ((isRecording: boolean, blobUrl?: string, result?: { savedName?: string; error?: boolean }) => void)[] = [];
  private animationFrameId: number | null = null;
  private micStartPromise: Promise<boolean> | null = null;
  private activeVoices = new Set<AudioScheduledSourceNode>();

  public soundEffects: SoundEffectItem[] = [
    { id: 'fx-applause', name: 'Applause', hotkey: '1', icon: '👏', type: 'synth', synthType: 'applause' },
    { id: 'fx-airhorn', name: 'Airhorn', hotkey: '2', icon: '📢', type: 'synth', synthType: 'airhorn' },
    { id: 'fx-rimshot', name: 'Rimshot', hotkey: '3', icon: '🥁', type: 'synth', synthType: 'rimshot' },
    { id: 'fx-bell', name: 'Bell Ding', hotkey: '4', icon: '🔔', type: 'synth', synthType: 'bell' },
    { id: 'fx-laugh', name: 'Laugh Track', hotkey: '5', icon: '😂', type: 'synth', synthType: 'laugh' },
    { id: 'fx-laser', name: 'Sci-Fi Zap', hotkey: '6', icon: '⚡', type: 'synth', synthType: 'laser' },
  ];

  constructor() {
    // AudioContext will be initialized on user interaction
  }

  private initContextIfNeeded(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });
      } catch {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;

      this.soundpadGain = this.ctx.createGain();
      this.soundpadGain.gain.value = this.soundpadVolume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.4;

      this.broadcastDest = this.ctx.createMediaStreamDestination();
      this.extrasDest = this.ctx.createMediaStreamDestination();
      this.recorderDest = this.ctx.createMediaStreamDestination();
      this.recordMix = this.ctx.createGain();
      this.recordMix.gain.value = 1;
      this.recordMix.connect(this.recorderDest);

      // Local speakers hear the soundpad. The send bus is what Agora publishes.
      this.soundpadGain.connect(this.masterGain);
      this.soundpadGain.connect(this.broadcastDest);
      this.soundpadGain.connect(this.extrasDest);
      this.soundpadGain.connect(this.recordMix);
      this.masterGain.connect(this.ctx.destination);
      this.startClipBuffer();
      if (this.outputDeviceId) void this.applyOutputSink();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch((err) => {
        console.warn('[Clubbox] AudioContext.resume failed:', err);
      });
    }

    return this.ctx;
  }

  /** Ensure the Web Audio graph exists and is running (room hear / publish). */
  public ensureAudioContext(): AudioContext {
    return this.initContextIfNeeded();
  }

  /** Resume if suspended; used before createCustomAudioTrack (G-21). */
  public async ensureAudioContextRunning(): Promise<AudioContext> {
    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (err) {
        console.warn('[Clubbox] AudioContext.resume failed:', err);
      }
    }
    return ctx;
  }

  public startMicrophone(): Promise<boolean> {
    if (this.micStartPromise) return this.micStartPromise;
    return this.trackMicrophoneStart(this.openMicrophone());
  }

  public restartMicrophone(): Promise<boolean> {
    const previous = this.micStartPromise ?? Promise.resolve(false);
    return this.trackMicrophoneStart(previous.then(() => this.openMicrophone(), () => this.openMicrophone()));
  }

  public ensureMicrophone(): Promise<boolean> {
    if (this.isMicrophoneLive()) return Promise.resolve(true);
    return this.startMicrophone();
  }

  public isMicrophoneLive(): boolean {
    return this.micStream?.getAudioTracks().some((track) => track.readyState === 'live') ?? false;
  }

  private trackMicrophoneStart(run: Promise<boolean>): Promise<boolean> {
    const tracked = run.finally(() => {
      if (this.micStartPromise === tracked) this.micStartPromise = null;
    });
    this.micStartPromise = tracked;
    return tracked;
  }

  private micConstraintBase(): MediaTrackConstraints {
    return this.isMusicMode
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 48000,
        }
      : {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
  }

  /** Last mic open failure — 'system' = OS privacy block (Windows/macOS). */
  public lastMicError: 'system' | 'device' | 'unknown' | null = null;

  private classifyMicError(err: unknown): 'system' | 'device' | 'unknown' {
    const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
    const message = err instanceof Error ? err.message : String(err || '');
    if (/Permission denied by system|NotAllowedError|Permission denied/i.test(`${name} ${message}`)) {
      if (/by system/i.test(message) || /denied by system/i.test(message)) return 'system';
      // Chromium often uses NotAllowedError for both prompt dismiss and OS block.
      if (/system/i.test(message)) return 'system';
      return 'system';
    }
    if (/OverconstrainedError|NotFoundError|DevicesNotFound|Could not start audio/i.test(`${name} ${message}`)) {
      return 'device';
    }
    return 'unknown';
  }

  private async openMicrophone(): Promise<boolean> {
    this.lastMicError = null;
    try {
      const ctx = this.initContextIfNeeded();
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // User-gesture may still be required on some paths.
        }
      }

      const tryConstraints = async (audio: MediaTrackConstraints): Promise<MediaStream> => {
        this.lastMicConstraints = { ...audio };
        this.releaseMicrophoneGraph();
        return navigator.mediaDevices.getUserMedia({ audio });
      };

      const preferred = this.micConstraintBase();
      if (this.inputDeviceId) preferred.deviceId = { ideal: this.inputDeviceId };

      try {
        this.micStream = await tryConstraints(preferred);
      } catch (firstErr: unknown) {
        const kind = this.classifyMicError(firstErr);
        // OS privacy denial will fail again without a deviceId — do not double-prompt.
        if (kind === 'system' || !this.inputDeviceId) {
          throw firstErr;
        }
        // Stale / exclusive device — retry with the OS default input.
        console.warn(
          '[Clubbox] mic open failed with preferred device — retrying default:',
          firstErr instanceof Error ? firstErr.message : firstErr,
        );
        this.micStream = await tryConstraints(this.micConstraintBase());
      }

      this.micSource = ctx.createMediaStreamSource(this.micStream);

      this.micGain = ctx.createGain();
      this.micGain.gain.value = this.localMicGain();
      this.micSource.connect(this.micGain);

      this.monitorGain = ctx.createGain();
      this.monitorGain.gain.value = 1;
      this.wireMicEffects();

      this.startMeterLoop();
      const liveTracks = this.micStream?.getAudioTracks().filter((track) => track.readyState === 'live').length ?? 0;
      console.log('[Clubbox] mic tracks', liveTracks, 'muted=', this.isMuted);
      return true;
    } catch (err: unknown) {
      this.lastMicError = this.classifyMicError(err);
      console.warn(
        '[Clubbox] Microphone access not granted or unavailable:',
        err instanceof Error ? err.message : err,
        `kind=${this.lastMicError}`,
      );
      if (this.simulateMeterOnFailure) {
        this.startSimulatedMeterLoop();
      } else {
        if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
        this.animationFrameId = null;
        this.onVolumeChangeCallbacks.forEach((cb) => cb(0));
      }
      return false;
    }
  }

  public toggleMute(): boolean {
    this.isMuted = !this.isMuted;
    if (this.micGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.micGain.gain.cancelScheduledValues(now);
      this.micGain.gain.setValueAtTime(this.micGain.gain.value, now);
      this.micGain.gain.setTargetAtTime(this.localMicGain(), now, 0.015);
    }
    return this.isMuted;
  }

  public setSimulateMeterOnFailure(enabled: boolean): void {
    this.simulateMeterOnFailure = enabled;
  }

  public stopMicrophone(): void {
    this.releaseMicrophoneGraph();
    if (!this.externalStream) {
      if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
      this.onVolumeChangeCallbacks.forEach((cb) => cb(0));
    }
  }

  /**
   * Wire an externally owned mic track (Agora createMicrophoneAudioTrack) into
   * the local VU/monitor graph without a second getUserMedia capture.
   */
  public adoptMicrophoneTrack(track: MediaStreamTrack): void {
    const ctx = this.initContextIfNeeded();
    this.releaseMicrophoneGraph();
    this.micOwnedExternally = true;
    this.micStream = new MediaStream([track]);
    this.micSource = ctx.createMediaStreamSource(this.micStream);
    this.micGain = ctx.createGain();
    this.micGain.gain.value = this.localMicGain();
    this.micSource.connect(this.micGain);
    this.monitorGain = ctx.createGain();
    this.monitorGain.gain.value = 1;
    this.wireMicEffects();
    this.startMeterLoop();
    console.log('[Clubbox] adopted Agora mic track muted=', this.isMuted);
  }

  public setMuted(muted: boolean): void {
    if (this.isMuted !== muted) {
      this.toggleMute();
    }
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public async setMusicMode(enabled: boolean): Promise<boolean> {
    if (this.isMusicMode === enabled) return this.isMusicMode;
    this.isMusicMode = enabled;
    this.wireStudioMonitor();
    // Agora owns the live mic — republish applies the new encoder/AEC. A second
    // getUserMedia here steals the device and leaves speech processing on the wire.
    if (!this.micOwnedExternally && (this.isMicrophoneLive() || this.micStartPromise)) {
      await this.restartMicrophone();
    }
    return this.isMusicMode;
  }

  public async toggleMusicMode(): Promise<boolean> {
    return this.setMusicMode(!this.isMusicMode);
  }

  public getIsMusicMode(): boolean {
    return this.isMusicMode;
  }

  public setMonitorEnabled(enabled: boolean): void {
    this.monitorEnabled = enabled;
    if (!this.monitorGain || !this.masterGain) return;

    this.safeDisconnect(this.monitorGain);
    if (enabled) {
      this.monitorGain.connect(this.masterGain);
    }
  }

  public getMonitorEnabled(): boolean {
    return this.monitorEnabled;
  }

  /**
   * Live mix of mic + soundpad (local record / future mix publish).
   * Do not send MediaStreamAudioDestinationNode tracks to Agora — Chromium
   * often delivers them silent or with enabled=false after setMuted.
   */
  public getBroadcastTrack(): MediaStreamTrack | null {
    if (!this.broadcastDest) {
      this.initContextIfNeeded();
    }
    const track = this.broadcastDest?.stream.getAudioTracks()[0] ?? null;
    if (track && !track.enabled) track.enabled = true;
    return track;
  }

  /** Soundboard only. Agora publishes this beside the mic and external tracks. */
  public getBroadcastExtrasTrack(): MediaStreamTrack | null {
    this.initContextIfNeeded();
    this.refreshExtrasDestination();
    const track = this.extrasDest?.stream.getAudioTracks()[0] ?? null;
    if (track && !track.enabled) track.enabled = true;
    return track;
  }

  /** Processed mic (voice effect applied) for Agora custom-track publish. */
  public getProcessedVoiceTrack(): MediaStreamTrack | null {
    this.initContextIfNeeded();
    if (!this.voiceDestIsLive() && this.ctx) {
      this.voiceDest = this.ctx.createMediaStreamDestination();
      if (this.micGain) this.wireMicEffects();
    }
    const track = this.voiceDest?.stream.getAudioTracks()[0] ?? null;
    if (track && !track.enabled) track.enabled = true;
    return track;
  }

  /** The SDK stops this track when it closes the custom track built on it. */
  private voiceDestIsLive(): boolean {
    return this.voiceDest?.stream.getAudioTracks().some((track) => track.readyState === 'live') ?? false;
  }

  /** Raw getUserMedia mic track for Agora publish (clone before handing to SDK). */
  public getMicrophoneMediaTrack(): MediaStreamTrack | null {
    const track = this.micStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
    if (track && !track.enabled) track.enabled = true;
    return track;
  }

  /**
   * Agora may stop the destination track on close(). Rebuild the send bus and
   * rewire mic/soundpad/external so the next publish has a live track.
   */
  public refreshBroadcastDestination(): void {
    if (!this.ctx) return;
    const ended = !this.broadcastDest?.stream.getAudioTracks().some((t) => t.readyState === 'live');
    if (!ended && this.broadcastDest) return;

    try {
      this.soundpadGain?.disconnect(this.broadcastDest!);
    } catch {
      // not connected
    }
    this.broadcastDest = this.ctx.createMediaStreamDestination();
    if (this.soundpadGain) {
      this.soundpadGain.connect(this.broadcastDest);
    }
    this.refreshExtrasDestination();
    if (this.micGain) this.wireMicEffects();
    if (this.externalSource) this.wireExternalGraph();
    console.log('[Clubbox] broadcast destination refreshed');
  }

  public refreshExtrasDestination(force = false): void {
    if (!this.ctx) return;
    const ended = !this.extrasDest?.stream.getAudioTracks().some((t) => t.readyState === 'live');
    if (!force && !ended && this.extrasDest) return;
    try {
      this.soundpadGain?.disconnect(this.extrasDest!);
    } catch {
      // not connected
    }
    this.extrasDest = this.ctx.createMediaStreamDestination();
    this.soundpadGain?.connect(this.extrasDest);
  }

  public addRemoteTrack(uid: string | number, track: MediaStreamTrack): void {
    const key = String(uid);
    this.stopProStems(true);
    this.removeRemoteTrack(key);

    const ctx = this.initContextIfNeeded();
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const gain = ctx.createGain();
    gain.gain.value = this.heardGain(key);
    source.connect(gain);
    // Preserve the existing volume/recording semantics; focus is monitor-only.
    gain.connect(this.recordMix!);
    const focusGain = ctx.createGain();
    gain.connect(focusGain);
    let panner: StereoPannerNode | null = null;
    if (this.spatialAudioEnabled && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = spatialPan(panForUid(key), this.studioSettings.spatialWidth);
      focusGain.connect(panner);
      panner.connect(this.masterGain!);
    } else {
      focusGain.connect(this.masterGain!);
    }
    this.remoteNodes.set(key, { source, gain, focusGain, panner });
    focusGain.gain.value = this.focusMultiplier(key);
    if (this.adaptiveListening) {
      this.attachListeningMeter(this.remoteNodes.get(key)!);
      this.syncListeningTimer();
    }
    if (key === this.focusedRemoteUid) this.refreshFocusGains();
  }

  public removeRemoteTrack(uid: string | number): void {
    const key = String(uid);
    const nodes = this.remoteNodes.get(key);
    if (!nodes) return;
    this.stopProStems(true);
    this.detachListeningMeter(nodes);
    this.safeDisconnect(nodes.source);
    this.safeDisconnect(nodes.gain);
    this.safeDisconnect(nodes.focusGain);
    this.safeDisconnect(nodes.panner);
    this.remoteNodes.delete(key);
    this.syncListeningTimer();
    if (key === this.focusedRemoteUid) this.refreshFocusGains();
  }

  public clearRemoteTracks(): void {
    for (const uid of [...this.remoteNodes.keys()]) {
      this.removeRemoteTrack(uid);
    }
  }

  public setMicVolume(volume: number): void {
    this.micVolume = Math.max(0, Math.min(1, volume));
    if (!this.micGain || !this.ctx || this.isMuted) return;
    const now = this.ctx.currentTime;
    this.micGain.gain.cancelScheduledValues(now);
    this.micGain.gain.setValueAtTime(this.micGain.gain.value, now);
    this.micGain.gain.setTargetAtTime(this.localMicGain(), now, 0.015);
  }

  /** An adopted Agora track already carries the mic volume (ILocalAudioTrack.setVolume). */
  private localMicGain(): number {
    if (this.isMuted) return 0;
    return this.micOwnedExternally ? 1 : this.micVolume;
  }

  public getMicVolume(): number {
    return this.micVolume;
  }

  public getInputDeviceId(): string {
    return this.inputDeviceId;
  }

  public setInputDeviceId(deviceId: string): void {
    this.inputDeviceId = deviceId;
    // Agora owns the live track — switch via localAudioTrack.setDevice (24.4), not a second capture.
    if (this.micOwnedExternally) return;
    const live = this.micStream?.getAudioTracks().some((track) => track.readyState === 'live') ?? false;
    if (live) void this.restartMicrophone();
  }

  public canSelectOutput(): boolean {
    return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  }

  public getOutputDeviceId(): string {
    return this.outputDeviceId;
  }

  public setOutputDevice(deviceId: string): void {
    this.outputDeviceId = deviceId;
    if (this.ctx) void this.applyOutputSink();
  }

  private async applyOutputSink(): Promise<void> {
    if (!this.ctx || !this.canSelectOutput()) return;
    const sink = (this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId;
    if (!sink) return;
    try {
      await sink.call(this.ctx, this.outputDeviceId);
    } catch {
      // The chosen output can disappear between the list and the switch — fall back to default (24.4).
      if (this.outputDeviceId && this.outputDeviceId !== 'default') {
        this.outputDeviceId = 'default';
        try {
          await sink.call(this.ctx, 'default');
        } catch {
          // ignore
        }
      }
    }
  }

  public getRemoteVolume(uid: string | number): number {
    return this.remoteVolumes.get(String(uid)) ?? 1;
  }

  public setRemoteVolume(uid: string | number, volume: number): void {
    const vol = Math.max(0, Math.min(1, volume));
    const key = String(uid);
    this.remoteVolumes.set(key, vol);
    const nodes = this.remoteNodes.get(key);
    if (!nodes || !this.ctx) return;
    nodes.gain.gain.setTargetAtTime(this.heardGain(key), this.ctx.currentTime, 0.02);
    if (key === this.focusedRemoteUid) this.refreshFocusGains();
  }

  /** Session-scoped listening preference. Does not change other users or recording. */
  public setFocusedRemote(uid: string | number | null): void {
    const next = uid === null ? null : String(uid);
    if (this.focusedRemoteUid === next) return;
    this.focusedRemoteUid = next;
    this.refreshFocusGains();
  }

  public getFocusedRemote(): string | null {
    return this.focusedRemoteUid;
  }

  private focusMultiplier(key: string): number {
    const target = this.focusedRemoteUid;
    // Fail open while the selected track is unavailable or manually turned down to zero.
    if (target === null || !this.remoteNodes.has(target) || this.getRemoteVolume(target) === 0) return 1;
    return key === target ? 1 : 0.125; // approx. -18 dB; never boosts or overrides mute.
  }

  private refreshFocusGains(): void {
    if (!this.ctx) return;
    for (const [key, nodes] of this.remoteNodes) {
      nodes.focusGain.gain.setTargetAtTime(this.focusMultiplier(key) * (nodes.listeningMeter?.gain ?? 1), this.ctx.currentTime, 0.04);
    }
  }

  /** Opt-in per room. Only the monitor branch changes; recording remains untouched. */
  public setAdaptiveListening(enabled: boolean): void {
    if (this.adaptiveListening === enabled) return;
    this.adaptiveListening = enabled;
    for (const nodes of this.remoteNodes.values()) {
      if (enabled) this.attachListeningMeter(nodes);
      else this.detachListeningMeter(nodes);
    }
    this.syncListeningTimer();
    this.refreshFocusGains();
  }

  public getAdaptiveListening(): boolean {
    return this.adaptiveListening;
  }

  private attachListeningMeter(nodes: RemoteAudioNodes): void {
    if (!this.ctx || nodes.listeningMeter) return;
    // Analysis tap reads the original remote signal, never the mic or recording bus.
    let analyser: AnalyserNode | null = null;
    try {
      analyser = this.ctx.createAnalyser();
      analyser.fftSize = 2048;
      const samples = new Float32Array(analyser.fftSize);
      nodes.source.connect(analyser);
      nodes.listeningMeter = { analyser, samples, gain: 1 };
    } catch {
      this.safeDisconnect(analyser);
    }
  }

  private detachListeningMeter(nodes: RemoteAudioNodes): void {
    const meter = nodes.listeningMeter;
    if (!meter) return;
    try { nodes.source.disconnect(meter.analyser); } catch { /* already disconnected */ }
    this.safeDisconnect(meter.analyser);
    delete nodes.listeningMeter;
  }

  private syncListeningTimer(): void {
    const active = this.adaptiveListening && [...this.remoteNodes.values()].some((node) => node.listeningMeter);
    if (active && this.listeningTimer === null) {
      this.listeningTimer = setInterval(() => this.updateListeningLevels(), 125);
    } else if (!active && this.listeningTimer !== null) {
      clearInterval(this.listeningTimer);
      this.listeningTimer = null;
    }
  }

  private updateListeningLevels(): void {
    if (!this.adaptiveListening || this.ctx?.state !== 'running') return;
    for (const nodes of this.remoteNodes.values()) {
      const meter = nodes.listeningMeter;
      if (!meter) continue;
      try {
        meter.analyser.getFloatTimeDomainData(meter.samples);
        meter.gain = nextListeningGain(meter.samples, meter.gain);
      } catch {
        // Measurement errors must not affect the underlying audio graph.
        meter.gain = 1;
      }
    }
    this.refreshFocusGains();
  }

  public setRoomHeard(heard: boolean): void {
    this.roomHeard = heard;
    if (!this.ctx) return;
    for (const [key, nodes] of this.remoteNodes) {
      nodes.gain.gain.setTargetAtTime(this.heardGain(key), this.ctx.currentTime, 0.02);
    }
  }

  public isRoomHeard(): boolean {
    return this.roomHeard;
  }

  public playVoiceNote(rate: number): void {
    this.stopVoiceNote();
    const ctx = this.initContextIfNeeded();
    const seconds = 0.7;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      const time = i / ctx.sampleRate;
      data[i] = Math.sin(2 * Math.PI * 220 * time) * Math.exp(-2.2 * time) * 0.35;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate === 1.5 || rate === 2 ? rate : 1;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    source.connect(gain);
    gain.connect(this.masterGain!);
    source.start();
    this.voiceNote = source;
    source.onended = () => {
      if (this.voiceNote === source) this.voiceNote = null;
    };
  }

  public stopVoiceNote(): void {
    const note = this.voiceNote;
    this.voiceNote = null;
    if (!note) return;
    try {
      note.stop();
    } catch {
      // Already stopped.
    }
  }

  private heardGain(key: string): number {
    return this.roomHeard ? this.getRemoteVolume(key) : 0;
  }

  private releaseMicrophoneGraph(): void {
    if (this.micStream) {
      if (!this.micOwnedExternally) {
        this.micStream.getTracks().forEach((track) => track.stop());
      }
      this.micStream = null;
    }
    this.micOwnedExternally = false;
    this.disposeMicEffects();
    this.safeDisconnect(this.micSource);
    this.safeDisconnect(this.micGain);
    this.safeDisconnect(this.monitorGain);
    this.micSource = null;
    this.micGain = null;
    this.monitorGain = null;
  }

  private disposeMicEffects(): void {
    this.disposeProMonitor();
    this.broadcastEffect?.dispose();
    this.monitorEffect?.dispose();
    this.studioChain?.dispose();
    this.studioChain = null;
    this.broadcastEffect = null;
    this.monitorEffect = null;
  }

  /** Mic → applied effect → send/record/meter; mic → monitor effect → headphones when enabled. */
  private wireMicEffects(): void {
    if (!this.ctx || !this.micGain || !this.monitorGain || !this.analyser || !this.broadcastDest || !this.recordMix) return;
    this.disposeMicEffects();
    this.safeDisconnect(this.micGain);
    this.safeDisconnect(this.monitorGain);

    const broadcastId = this.voiceEffects.applied;
    const monitorId = monitorUsesEffect(this.voiceEffects);
    this.broadcastEffect = createVoiceEffectChain(this.ctx, broadcastId);
    this.monitorEffect = createVoiceEffectChain(this.ctx, monitorId);

    this.micGain.connect(this.broadcastEffect.input);
    this.broadcastEffect.output.connect(this.analyser);
    this.broadcastEffect.output.connect(this.broadcastDest);
    this.broadcastEffect.output.connect(this.recordMix);
    if (!this.voiceDest || !this.voiceDestIsLive()) this.voiceDest = this.ctx.createMediaStreamDestination();
    this.broadcastEffect.output.connect(this.voiceDest);

    this.micGain.connect(this.monitorEffect.input);
    this.wireStudioMonitor();
    if (this.monitorEnabled && this.masterGain) this.monitorGain.connect(this.masterGain);
  }

  private disposeProMonitor(): void {
    this.proWireGeneration++;
    this.proNode?.disconnect(); this.proNode = null; this.proStatus = 'off';
  }

  private wireStudioMonitor(): void {
    this.disposeProMonitor();
    if (!this.ctx || !this.monitorEffect || !this.monitorGain) return;
    // These additions never modify the publish or recording branches.
    this.safeDisconnect(this.monitorEffect.output);
    this.studioChain?.dispose(); this.studioChain = null;
    const ctx = this.ctx, monitor = this.monitorGain;
    let tail = this.monitorEffect.output;
    if (this.studioSettings.enabled && !this.isMusicMode) {
      this.studioChain = createStudioChain(ctx, this.studioSettings);
      tail.connect(this.studioChain.input); tail = this.studioChain.output;
    }
    tail.connect(monitor);
    if (!proEnabled(this.proSettings) || this.isMusicMode) return;
    const generation = this.proWireGeneration, source = tail;
    this.proStatus = 'loading';
    void createProNode(ctx,this.proSettings).then(node=>{
      if(generation!==this.proWireGeneration){node.disconnect();return;}
      // Keep dry path until a valid worklet is ready; restore on processor failure.
      try {
        source.connect(node); node.connect(monitor); source.disconnect(monitor);
        this.proNode=node; this.proStatus='active';
        node.onprocessorerror=()=>{
          if(this.proNode!==node)return;
          try{source.disconnect(node);}catch{/* disconnected */}
          node.disconnect();this.proNode=null;source.connect(monitor);this.proStatus='unavailable';
        };
      }catch{
        try{source.disconnect(node);}catch{/* disconnected */}
        node.disconnect();this.proStatus='unavailable';
      }
    }).catch(()=>{if(generation===this.proWireGeneration)this.proStatus='unavailable';});
  }

  public getProSettings(): ProSettings { return {...this.proSettings}; }
  public getProStatus(): string { return this.proStatus; }
  public setProSettings(settings:ProSettings):void {
    this.proSettings=sanitizePro(settings);this.duckHold={speaking:false,until:0};
    if(this.micGain)this.wireStudioMonitor();
  }

  /** Audio graph inspection only; do not expose device IDs or enable capture. */
  public getProRouting() {
    return {mic:this.getDoctorState().mic, monitor:this.monitorEnabled, external:this.isExternalActive(), externalMonitor:this.externalMonitor,
      externalMuted:this.externalMuted, externalVolume:this.externalVolume, duck:this.externalDuckEnabled, duckDb:this.externalDuckDb,
      remoteCount:this.remoteNodes.size, roomHeard:this.roomHeard, recording:this.recordingPhase, stems:!!this.stemCapture};
  }

  public getProStemKeys():string[] { return [...this.remoteNodes.keys()].sort(); }
  public startProStems(speakers: {key:string;label:string}[], allowed:()=>boolean): StemCapture|null {
    if(!this.ctx || this.ctx.state!=='running' || this.recordingPhase!=='idle' || this.stemCapture || !allowed() || speakers.length<1 || speakers.length>MAX_STEMS)return null;
    const keys=speakers.map(s=>s.key).sort();
    if(new Set(keys).size!==keys.length || JSON.stringify(keys)!==JSON.stringify(this.getProStemKeys()))return null;
    const graph=speakers.map(s=>({key:s.key,label:s.label,node:this.remoteNodes.get(s.key)!.gain}));
    const valid=()=>allowed() && graph.every(s=>this.remoteNodes.get(s.key)?.gain===s.node) && JSON.stringify(keys)===JSON.stringify(this.getProStemKeys());
    const capture=new StemCapture(valid);this.stemCapture=capture;
    void capture.done.then(()=>{if(this.stemCapture===capture)this.stemCapture=null;});
    return capture.start(this.ctx,graph)?capture:null;
  }
  public hasProStems():boolean { return !!this.stemCapture; }
  public stopProStems(revoked=false):void { this.stemCapture?.stop(revoked?'revoked':'complete'); }

  public pickVoiceEffect(effect: VoiceEffectId): void {
    this.voiceEffects = pickEffect(this.voiceEffects, effect);
    if (this.micGain) this.wireMicEffects();
  }

  public previewVoiceEffect(): void {
    this.voiceEffects = startPreview(this.voiceEffects);
    if (this.micGain) this.wireMicEffects();
  }

  public applyVoiceEffect(): void {
    this.voiceEffects = applyEffect(this.voiceEffects);
    if (this.micGain) this.wireMicEffects();
  }

  /** Restore a previously applied effect (e.g. from audioPrefs) without preview. */
  public restoreAppliedVoiceEffect(effect: VoiceEffectId): void {
    this.voiceEffects = { selected: effect, applied: effect, previewActive: false };
    if (this.micGain) this.wireMicEffects();
  }

  public getVoiceEffectState(): VoiceEffectState {
    return { ...this.voiceEffects };
  }

  public getMonitorEffect(): VoiceEffectId {
    return monitorUsesEffect(this.voiceEffects);
  }

  public getBroadcastEffect(): VoiceEffectId {
    return this.voiceEffects.applied;
  }

  public getStudioSettings(): StudioDspSettings { return { ...this.studioSettings }; }

  public setStudioSettings(settings: StudioDspSettings): void {
    const previous = this.studioSettings;
    this.studioSettings = sanitizeStudioDsp(settings);
    if (this.micGain && Object.keys(previous).some(key => key !== 'spatialWidth'
      && previous[key as keyof StudioDspSettings] !== this.studioSettings[key as keyof StudioDspSettings])) {
      this.wireStudioMonitor();
    }
    for (const [uid, nodes] of this.remoteNodes) {
      if (nodes.panner && this.ctx) nodes.panner.pan.setTargetAtTime(spatialPan(panForUid(uid), this.studioSettings.spatialWidth), this.ctx.currentTime, .03);
    }
  }

  public getDoctorState(): { mic: 'live' | 'missing' | 'muted'; context: 'running' | 'suspended' | 'closed' | 'unknown' } {
    // Reading status must not call getMicrophoneMediaTrack(), which enables a disabled track.
    const track = this.micStream?.getAudioTracks().find(t => t.readyState === 'live');
    const state = this.ctx?.state;
    return { mic: !track ? 'missing' : track.muted || !track.enabled ? 'muted' : 'live',
      context: state === 'running' || state === 'suspended' || state === 'closed' ? state : 'unknown' };
  }

  public setSpatialAudioEnabled(enabled: boolean): void {
    if (this.spatialAudioEnabled === enabled) return;
    this.spatialAudioEnabled = enabled;
    const snapshot = [...this.remoteNodes.entries()].map(([uid, nodes]) => {
      const tracks = nodes.source.mediaStream.getAudioTracks();
      return { uid, track: tracks[0] };
    });
    for (const { uid, track } of snapshot) {
      if (track) this.addRemoteTrack(uid, track);
    }
  }

  public getSpatialAudioEnabled(): boolean {
    return this.spatialAudioEnabled;
  }

  private safeDisconnect(node: AudioNode | null): void {
    if (!node) return;
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  public setSoundpadVolume(vol: number): void {
    this.soundpadVolume = Math.max(0, Math.min(1, vol));
    if (this.soundpadVolumeBeforeDuck == null && this.soundpadGain && this.ctx) {
      this.soundpadGain.gain.setTargetAtTime(this.soundpadVolume, this.ctx.currentTime, 0.02);
    }
  }

  public getSoundpadVolume(): number {
    if (this.soundpadVolumeBeforeDuck != null) return 0;
    return this.soundpadVolume;
  }

  /** Hold to mute the soundboard bus; release restores the previous level. */
  public setDuckHeld(held: boolean): void {
    if (held) {
      if (this.soundpadVolumeBeforeDuck == null) this.soundpadVolumeBeforeDuck = this.soundpadVolume;
      if (this.soundpadGain && this.ctx) {
        this.soundpadGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      return;
    }
    if (this.soundpadVolumeBeforeDuck == null) return;
    const restored = this.soundpadVolumeBeforeDuck;
    this.soundpadVolumeBeforeDuck = null;
    this.soundpadVolume = restored;
    if (this.soundpadGain && this.ctx) {
      this.soundpadGain.gain.setTargetAtTime(restored, this.ctx.currentTime, 0.02);
    }
  }

  public onVolumeLevel(cb: (level: number) => void): () => void {
    this.onVolumeChangeCallbacks.push(cb);
    return () => {
      this.onVolumeChangeCallbacks = this.onVolumeChangeCallbacks.filter((c) => c !== cb);
    };
  }

  private startMeterLoop(): void {
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);

    const dataArray = new Uint8Array(this.analyser?.frequencyBinCount || 128);
    const externalData = new Uint8Array(this.externalAnalyser?.frequencyBinCount || 128);

    const update = () => {
      let micLevel = 0;
      if (this.analyser && !this.isMuted) {
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        micLevel = Math.min(1, avg / 128);
        this.onVolumeChangeCallbacks.forEach((cb) => cb(micLevel));
      } else {
        this.onVolumeChangeCallbacks.forEach((cb) => cb(0));
      }
      if (this.externalAnalyser) {
        this.externalAnalyser.getByteFrequencyData(externalData);
        let sum = 0;
        for (let i = 0; i < externalData.length; i++) sum += externalData[i];
        this.externalLevel = Math.min(1, (sum / externalData.length) / 128);
      } else {
        this.externalLevel = 0;
      }
      this.tickExternalDuck(micLevel);
      this.animationFrameId = requestAnimationFrame(update);
    };

    this.animationFrameId = requestAnimationFrame(update);
  }

  private startSimulatedMeterLoop(): void {
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);

    let simVol = 0;
    const update = () => {
      let micLevel = 0;
      if (!this.isMuted) {
        // Natural speech modulation simulation
        const target = Math.random() > 0.3 ? 0.3 + Math.random() * 0.6 : 0.05;
        simVol += (target - simVol) * 0.2;
        micLevel = simVol;
        this.onVolumeChangeCallbacks.forEach((cb) => cb(simVol));
      } else {
        this.onVolumeChangeCallbacks.forEach((cb) => cb(0));
      }
      this.tickExternalDuck(micLevel);
      this.animationFrameId = requestAnimationFrame(update);
    };

    this.animationFrameId = requestAnimationFrame(update);
  }

  private tickExternalDuck(micLevel: number): void {
    if (!this.externalStream && !this.externalSource) return;
    const now = performance.now();
    this.duckHold = advanceDuckHold(this.duckHold,now,micLevel,this.isMuted || !this.externalDuckEnabled,this.proSettings);
    const speaking = this.externalDuckEnabled && !this.isMuted && (this.proSettings.duckPro ? this.duckHold.speaking : micLevel >= VOICE_DUCK_THRESHOLD);
    this.externalDuckState = stepDuckEnvelope(
      this.externalDuckState,
      performance.now(),
      speaking,
      this.externalDuckDb,
    );
    this.applyExternalGain();
  }

  /** External level after mute and ducking. */
  public getExternalSendLevel(): number {
    const plan = planExternalRouting({
      active: !!this.externalStream || !!this.externalSource,
      muted: this.externalMuted,
      monitor: this.externalMonitor,
      volume: this.externalVolume,
    });
    return plan.openGain * this.externalDuckState.multiplier;
  }

  private applyExternalGain(): void {
    const gain = this.getExternalSendLevel();
    if (this.externalGain && this.ctx) {
      // An adopted Agora track is already post-gain.
      const local = this.externalOwnedExternally ? (gain > 0 ? 1 : 0) : gain;
      const now = this.ctx.currentTime;
      this.externalGain.gain.cancelScheduledValues(now);
      this.externalGain.gain.setValueAtTime(this.externalGain.gain.value, now);
      this.externalGain.gain.setTargetAtTime(local, now, 0.01);
    }
    this.onExternalSendLevel?.(gain);
  }

  private wireExternalGraph(): void {
    if (!this.ctx || !this.externalSource || !this.broadcastDest || !this.recordMix || !this.masterGain) return;
    this.safeDisconnect(this.externalGain);
    this.safeDisconnect(this.externalAnalyser);
    this.externalGain = this.ctx.createGain();
    this.externalAnalyser = this.ctx.createAnalyser();
    this.externalAnalyser.fftSize = 256;
    this.externalAnalyser.smoothingTimeConstant = 0.4;
    this.externalSource.connect(this.externalGain);
    this.externalGain.connect(this.externalAnalyser);
    const plan = planExternalRouting({
      active: true,
      muted: this.externalMuted,
      monitor: this.externalMonitor,
      volume: this.externalVolume,
    });
    if (plan.toBroadcast) {
      this.externalGain.connect(this.broadcastDest);
    }
    if (plan.toRecord) this.externalGain.connect(this.recordMix);
    if (plan.toMonitor) this.externalGain.connect(this.masterGain);
    this.externalDuckState = initialDuckState(performance.now());
    this.applyExternalGain();
    if (!this.animationFrameId) this.startMeterLoop();
  }

  /**
   * Wire an Agora-owned VB-Cable track into the local meter / record graph
   * without a second getUserMedia (Windows exclusive mode would steal the device).
   */
  public adoptExternalTrack(track: MediaStreamTrack): void {
    const ctx = this.initContextIfNeeded();
    this.releaseExternal();
    this.externalOwnedExternally = true;
    this.externalStream = new MediaStream([track]);
    this.externalSource = ctx.createMediaStreamSource(this.externalStream);
    this.lastExternalCapture = 'device';
    this.wireExternalGraph();
  }

  public releaseExternal(): void {
    if (this.externalStream) {
      if (!this.externalOwnedExternally) {
        this.externalStream.getTracks().forEach((track) => track.stop());
      }
      this.externalStream = null;
    }
    this.externalOwnedExternally = false;
    this.safeDisconnect(this.externalSource);
    this.safeDisconnect(this.externalGain);
    this.safeDisconnect(this.externalAnalyser);
    this.externalSource = null;
    this.externalGain = null;
    this.externalAnalyser = null;
    this.externalLevel = 0;
    this.lastExternalConstraints = null;
    this.lastExternalCapture = null;
    this.externalDuckState = initialDuckState();
  }

  public getExternalDeviceId(): string {
    return this.externalDeviceId;
  }

  public getExternalVolume(): number {
    return this.externalVolume;
  }

  public getExternalMuted(): boolean {
    return this.externalMuted;
  }

  public getExternalMonitor(): boolean {
    return this.externalMonitor;
  }

  public getExternalDuckEnabled(): boolean {
    return this.externalDuckEnabled;
  }

  public getExternalDuckDb(): number {
    return this.externalDuckDb;
  }

  public getExternalLevel(): number {
    return this.externalLevel;
  }

  /** The live capture of `deviceId`, if this engine opened it. */
  public getLiveCaptureTrack(deviceId: string, kind: 'mic' | 'external'): MediaStreamTrack | null {
    if (kind === 'external') {
      return this.externalCapturedId === deviceId && !this.externalOwnedExternally ? this.getExternalMediaTrack() : null;
    }
    if (this.micOwnedExternally || this.inputDeviceId !== deviceId) return null;
    return this.micStream?.getAudioTracks().find((track) => track.readyState === 'live') ?? null;
  }

  /** Peak RMS of a track over `ms`, independent of gain, mute and rendering. */
  public async measureTrackLevel(track: MediaStreamTrack, ms: number): Promise<number> {
    const ctx = await this.ensureAudioContextRunning();
    // A muted SDK track is disabled; an enabled clone still hears the device.
    const probe = track.clone();
    probe.enabled = true;
    const source = ctx.createMediaStreamSource(new MediaStream([probe]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    try {
      for (let elapsed = 0; elapsed < ms; elapsed += 50) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (const sample of data) sum += sample * sample;
        peak = Math.max(peak, Math.sqrt(sum / data.length));
      }
    } finally {
      this.safeDisconnect(source);
      probe.stop();
    }
    return peak;
  }

  /** Echo guard for the current output device. */
  public async canCaptureSystemAudio(): Promise<boolean> {
    try {
      return systemAudioAllowedFor(this.outputDeviceId, await navigator.mediaDevices.enumerateDevices());
    } catch {
      return false;
    }
  }

  public getExternalMediaTrack(): MediaStreamTrack | null {
    return this.externalStream?.getAudioTracks().find((track) => track.readyState === 'live') ?? null;
  }

  public isExternalActive(): boolean {
    return !!this.externalStream?.getAudioTracks().some((track) => track.readyState === 'live');
  }

  /** Routing snapshot for tests — independent of mic mute. */
  public getExternalRoutePlan() {
    return planExternalRouting({
      active: this.isExternalActive() || !!this.externalSource,
      muted: this.externalMuted,
      monitor: this.externalMonitor,
      volume: this.externalVolume,
    });
  }

  public setExternalVolume(volume: number): void {
    this.externalVolume = Math.max(0, Math.min(1, volume));
    this.applyExternalGain();
  }

  public setExternalMuted(muted: boolean): void {
    this.externalMuted = muted;
    this.applyExternalGain();
  }

  public setExternalMonitor(enabled: boolean): void {
    this.externalMonitor = enabled;
    if (this.externalSource) this.wireExternalGraph();
  }

  public setExternalDuckEnabled(enabled: boolean): void {
    this.externalDuckEnabled = enabled;
    if (!enabled) {
      this.externalDuckState = initialDuckState(performance.now());
      this.applyExternalGain();
    }
  }

  public setExternalDuckDb(db: number): void {
    this.externalDuckDb = Math.max(-24, Math.min(0, db));
  }

  public setExternalDeviceId(deviceId: string): void {
    this.externalDeviceId = deviceId;
  }

  /**
   * Open an external input (device) or system loopback and mix into broadcast + record.
   * Does not touch mic mute. Returns false if getUserMedia / getDisplayMedia fails.
   */
  public async startExternal(deviceId: string): Promise<boolean> {
    this.externalDeviceId = deviceId;
    this.releaseExternal();
    try {
      const ctx = this.initContextIfNeeded();
      let stream: MediaStream;
      if (deviceId === SYSTEM_AUDIO_DEVICE_ID) {
        this.lastExternalConstraints = null;
        this.lastExternalCapture = 'system';
        // Chromium turns voice processing on for loopback unless told otherwise.
        stream = await navigator.mediaDevices.getDisplayMedia({
          audio: externalInputConstraints(''),
          video: true,
        });
        // Electron requires a video source; only the loopback audio is kept.
        for (const track of stream.getVideoTracks()) {
          track.stop();
          stream.removeTrack(track);
        }
        if (stream.getAudioTracks().length === 0) throw new Error('no loopback audio track');
      } else {
        const audio = externalInputConstraints(deviceId);
        this.lastExternalConstraints = { ...audio };
        this.lastExternalCapture = 'device';
        stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
      }
      this.externalStream = stream;
      this.externalCapturedId = deviceId;
      this.externalSource = ctx.createMediaStreamSource(stream);
      this.wireExternalGraph();
      return true;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      console.warn('[Clubbox] external audio unavailable:', detail);
      this.releaseExternal();
      return false;
    }
  }

  /** Test helper: attach a synthetic stream as the external channel without getUserMedia. */
  public attachExternalForTest(stream: MediaStream): void {
    const ctx = this.initContextIfNeeded();
    this.releaseExternal();
    this.externalStream = stream;
    this.externalSource = ctx.createMediaStreamSource(stream);
    this.lastExternalConstraints = externalInputConstraints(this.externalDeviceId || 'test');
    this.lastExternalCapture = 'device';
    this.wireExternalGraph();
  }

  // --- Soundboard Synthesizers & Sampler ---

  public playSoundEffect(effectId: string, opts?: { localOnly?: boolean }): void {
    const fx = this.soundEffects.find((s) => s.id === effectId);
    if (!fx) return;

    const ctx = this.initContextIfNeeded();
    const padGain = ctx.createGain();
    padGain.gain.value = Math.max(0, Math.min(1, fx.volume ?? 1));
    if (opts?.localOnly) {
      padGain.connect(ctx.destination);
    } else {
      padGain.connect(this.soundpadGain!);
    }

    if (fx.audioBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = fx.audioBuffer;
      src.loop = fx.loop === true;
      src.connect(padGain);
      this.trackVoice(src);
      src.start();
      return;
    }

    if (fx.type === 'synth' && fx.synthType) {
      switch (fx.synthType) {
        case 'applause':
          this.synthApplause(ctx, padGain);
          break;
        case 'airhorn':
          this.synthAirhorn(ctx, padGain);
          break;
        case 'rimshot':
          this.synthRimshot(ctx, padGain);
          break;
        case 'bell':
          this.synthBell(ctx, padGain);
          break;
        case 'laugh':
          this.synthLaugh(ctx, padGain);
          break;
        case 'laser':
          this.synthLaser(ctx, padGain);
          break;
      }
    }
  }

  public stopAllSounds(): void {
    for (const voice of this.activeVoices) {
      try {
        voice.stop();
      } catch {
        // The voice already ended.
      }
      this.safeDisconnect(voice);
    }
    const wasActive = this.activeVoices.size > 0;
    this.activeVoices.clear();
    if (wasActive) this.onSoundsActive?.(false);
  }

  public hasActiveSounds(): boolean {
    return this.activeVoices.size > 0;
  }

  private trackVoice(node: AudioScheduledSourceNode): void {
    this.activeVoices.add(node);
    if (this.activeVoices.size === 1) this.onSoundsActive?.(true);
    node.addEventListener('ended', () => {
      if (this.activeVoices.delete(node) && this.activeVoices.size === 0) this.onSoundsActive?.(false);
    }, { once: true });
  }

  private synthAirhorn(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const freqs = [466.16, 554.37, 622.25]; // Bb4, Db5, Eb5 brass chord

    freqs.forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      // Pitch drop bend
      osc.frequency.setValueAtTime(freq * 1.05, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.06);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);

      osc.connect(gain);
      gain.connect(dest);
      this.trackVoice(osc);

      osc.start(now);
      osc.stop(now + 0.7);
    });
  }

  private synthApplause(ctx: AudioContext, dest: AudioNode): void {
    const bufferSize = ctx.sampleRate * 2.5; // 2.5 seconds
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02; // Pink-ish noise
      lastOut = data[i];
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.4, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    this.trackVoice(noise);

    noise.start(now);
    noise.stop(now + 2.5);
  }

  private synthRimshot(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    // Transient click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(400, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);

    gain.gain.setValueAtTime(0.8, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(dest);
    this.trackVoice(osc);
    osc.start(now);
    osc.stop(now + 0.15);

    // Rim metallic ring
    const ring = ctx.createOscillator();
    const ringGain = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(1150, now);

    ringGain.gain.setValueAtTime(0.5, now);
    ringGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    ring.connect(ringGain);
    ringGain.connect(dest);
    this.trackVoice(ring);
    ring.start(now);
    ring.stop(now + 0.25);
  }

  private synthBell(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1760, now); // A6 ding

    gain.gain.setValueAtTime(0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

    osc.connect(gain);
    gain.connect(dest);
    this.trackVoice(osc);
    osc.start(now);
    osc.stop(now + 1.2);
  }

  private synthLaugh(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    // Series of 4 cheerful bursts
    for (let i = 0; i < 4; i++) {
      const burstTime = now + i * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 + i * 30, burstTime);
      osc.frequency.linearRampToValueAtTime(320, burstTime + 0.14);

      gain.gain.setValueAtTime(0.3, burstTime);
      gain.gain.exponentialRampToValueAtTime(0.001, burstTime + 0.15);

      osc.connect(gain);
      gain.connect(dest);
      this.trackVoice(osc);
      osc.start(burstTime);
      osc.stop(burstTime + 0.16);
    }
  }

  private synthLaser(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.25);

    gain.gain.setValueAtTime(0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(gain);
    gain.connect(dest);
    this.trackVoice(osc);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public async loadCustomAudioFile(file: File, name: string): Promise<string> {
    const ctx = this.initContextIfNeeded();
    const original = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(original.slice(0));
    const label = (name || file.name).trim().slice(0, 40) || 'Sound';

    const newItem: SoundEffectItem = {
      id: 'fx-custom-' + Date.now(),
      name: label,
      hotkey: this.claimHotkey(''),
      icon: '🎵',
      type: 'custom',
      audioBuffer,
      sourceBytes: original,
      volume: 1,
      loop: false,
    };

    await this.persistPad(newItem);
    this.soundEffects.push(newItem);
    return newItem.id;
  }

  public async loadStoredPads(): Promise<void> {
    const rows = await readStoredSounds();
    const deleted = new Set(rows.filter((row) => row.deleted).map((row) => row.id));
    this.soundEffects = this.soundEffects.filter((fx) => !deleted.has(fx.id));

    const custom: StoredSound[] = [];
    for (const row of rows) {
      if (row.deleted) continue;
      const existing = this.soundEffects.find((fx) => fx.id === row.id);
      if (existing) {
        this.applyStoredPad(existing, row);
        continue;
      }
      if (row.audio) custom.push(row);
    }

    if (custom.length > 0) {
      const ctx = new AudioContext();
      try {
        for (const row of custom) {
          if (!row.audio) continue;
          try {
            const audioBuffer = await ctx.decodeAudioData(row.audio.slice(0));
            const item: SoundEffectItem = {
              id: row.id,
              name: row.name || 'Sound',
              hotkey: row.hotkey,
              icon: row.icon || '🎵',
              type: 'custom',
              audioBuffer,
              sourceBytes: row.audio,
              volume: this.clampPadVolume(row.volume),
              loop: row.loop === true,
            };
            this.soundEffects.push(item);
          } catch {
            // A corrupt file stays out of the rack.
          }
        }
      } finally {
        await ctx.close();
      }
    }

    const repaired = this.repairHotkeys();
    for (const id of repaired) {
      const fx = this.soundEffects.find((item) => item.id === id);
      if (fx) await this.persistPad(fx);
    }
  }

  public async updateSound(id: string, patch: { name?: string; icon?: string; hotkey?: string; volume?: number; loop?: boolean }): Promise<void> {
    const fx = this.soundEffects.find((item) => item.id === id);
    if (!fx) return;

    if (patch.hotkey != null && patch.hotkey !== fx.hotkey && (PAD_HOTKEYS as readonly string[]).includes(patch.hotkey)) {
      const other = this.soundEffects.find((item) => item.id !== id && item.hotkey === patch.hotkey);
      if (other) {
        other.hotkey = fx.hotkey;
        await this.persistPad(other);
      }
      fx.hotkey = patch.hotkey;
    }
    if (patch.name != null) {
      const name = patch.name.trim().slice(0, 40);
      if (name) fx.name = name;
    }
    if (patch.icon != null) {
      const icon = patch.icon.trim().slice(0, 8);
      if (icon) fx.icon = icon;
    }
    if (patch.volume != null) fx.volume = this.clampPadVolume(patch.volume);
    if (patch.loop != null) fx.loop = patch.loop;
    await this.persistPad(fx);
  }

  public async deleteSound(id: string): Promise<void> {
    const fx = this.soundEffects.find((item) => item.id === id);
    if (!fx) return;
    this.soundEffects = this.soundEffects.filter((item) => item.id !== id);
    if (fx.type === 'custom') {
      await deleteStoredSound(id);
      return;
    }
    await writeStoredSound({
      id: fx.id,
      name: fx.name,
      icon: fx.icon,
      hotkey: '',
      volume: fx.volume ?? 1,
      loop: false,
      deleted: true,
    });
  }

  private applyStoredPad(fx: SoundEffectItem, row: StoredSound): void {
    if (row.name) fx.name = row.name;
    if (row.icon) fx.icon = row.icon;
    if (row.hotkey) fx.hotkey = row.hotkey;
    fx.volume = this.clampPadVolume(row.volume);
    fx.loop = row.loop === true;
  }

  private clampPadVolume(volume: number): number {
    return Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  }

  private claimHotkey(preferred: string): string {
    const used = new Set(this.soundEffects.map((fx) => fx.hotkey));
    if ((PAD_HOTKEYS as readonly string[]).includes(preferred) && !used.has(preferred)) return preferred;
    return PAD_HOTKEYS.find((key) => !used.has(key)) ?? '';
  }

  private repairHotkeys(): string[] {
    const changed: string[] = [];
    const used = new Set<string>();
    for (const fx of this.soundEffects) {
      const before = fx.hotkey;
      if (!(PAD_HOTKEYS as readonly string[]).includes(fx.hotkey) || used.has(fx.hotkey)) {
        fx.hotkey = PAD_HOTKEYS.find((key) => !used.has(key)) ?? '';
      }
      if (fx.hotkey) used.add(fx.hotkey);
      if (fx.hotkey !== before) changed.push(fx.id);
    }
    return changed;
  }

  private async persistPad(fx: SoundEffectItem): Promise<void> {
    await writeStoredSound({
      id: fx.id,
      name: fx.name,
      icon: fx.icon,
      hotkey: fx.hotkey,
      volume: fx.volume ?? 1,
      loop: fx.loop === true,
      ...(fx.type === 'custom' && fx.sourceBytes ? { audio: fx.sourceBytes } : {}),
    });
  }

  // Share-to-Clubhouse stays hidden until a capture shows a clip upload.
  private startClipBuffer(): void {
    if (this.clipReady || !this.ctx || !this.recordMix) return;
    const ctx = this.ctx;
    const mix = this.recordMix;
    const workletUrl = new URL('clip-processor.js', document.baseURI).href;
    this.clipReady = ctx.audioWorklet.addModule(workletUrl).then(() => {
      const node = new AudioWorkletNode(ctx, 'clubbox-clip', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
      });
      const silent = ctx.createGain();
      silent.gain.value = 0;
      mix.connect(node);
      node.connect(silent);
      silent.connect(ctx.destination);
      node.port.start();
      this.clipNode = node;
      return true;
    }).catch(() => false);
  }

  public isClipArmed(): boolean {
    return this.clipArmed;
  }

  public armClip(armed: boolean): void {
    this.clipArmed = armed;
    if (!armed && !this.ctx) return;
    this.initContextIfNeeded();
    void this.clipReady?.then((ready) => {
      if (!ready) return;
      this.clipNode?.port.postMessage(armed ? 'arm' : 'disarm');
    });
  }

  public saveClip(): Promise<Blob | null> {
    this.initContextIfNeeded();
    const ready = this.clipReady ?? Promise.resolve(false);
    return ready.then((ok) => {
      const node = this.clipNode;
      if (!ok || !node) return null;
      return new Promise<Blob | null>((resolve) => {
        const finish = (blob: Blob | null) => {
          node.port.removeEventListener('message', onMessage);
          resolve(blob);
        };
        const onMessage = (event: MessageEvent<{ type?: string; sampleRate?: number; left?: Float32Array; right?: Float32Array }>) => {
          if (event.data?.type !== 'clip' || !event.data.left || !event.data.right || !event.data.sampleRate) return;
          if (event.data.left.length < event.data.sampleRate / 5) {
            finish(null);
            return;
          }
          finish(encodeStereoWav(event.data.left, event.data.right, event.data.sampleRate));
        };
        node.port.addEventListener('message', onMessage);
        node.port.postMessage('dump');
        window.setTimeout(() => finish(null), 2000);
      });
    });
  }

  // --- Stage Recording ---

  public getRecordingPhase(): 'idle' | 'starting' | 'recording' | 'stopping' { return this.recordingPhase; }

  public async startRecording(canRecord: () => boolean = () => false, suggestedName = 'clubbox-recording.webm'): Promise<boolean> {
    if (this.recordingPhase !== 'idle' || this.stemCapture || !canRecord()) return false;
    const generation = ++this.recordingGeneration;
    this.recordingPhase = 'starting';
    const api = typeof window === 'undefined' ? null : electronAPI();
    let native = false;
    let nativeId: string | undefined;
    const chunks: Blob[] = [];
    let bytes = 0;
    let failed = false;
    let resolveDone: () => void = () => undefined;
    try {
      if (!this.recorderDest) this.initContextIfNeeded();
      if (!this.recorderDest) throw new Error('recording unavailable');
      if (api?.isElectron) {
        if (!api.recordingOpen || !api.recordingAppend || !api.recordingFinish) throw new Error('recording bridge unavailable');
        const opened = await api.recordingOpen(suggestedName);
        if (!opened.ok || !opened.id) {
          if (opened.cancelled) return false;
          throw new Error('recording open failed');
        }
        native = true; nativeId = opened.id;
      }
      if (generation !== this.recordingGeneration || !canRecord()) {
        if (nativeId) await api?.recordingFinish?.(nativeId, false);
        return false;
      }
      const recorder = new MediaRecorder(this.recorderDest.stream, { mimeType: 'audio/webm;codecs=opus' });
      this.mediaRecorder = recorder;
      const queue = new RecordingQueue(async blob => {
        if (native && nativeId) {
          const result = await api!.recordingAppend!(nativeId, await blob.arrayBuffer());
          if (!result.ok) throw new Error('recording write failed');
        } else {
          if (bytes + blob.size > MAX_MEMORY_RECORD) throw new Error('recording memory limit');
          bytes += blob.size; chunks.push(blob);
        }
      });
      this.recordingDone = new Promise<void>(resolve => { resolveDone = resolve; });
      let finalized = false;
      const finish = async () => {
        if (finalized) return;
        finalized = true;
        this.recordingPhase = 'stopping';
        let blobUrl: string | undefined;
        let savedName: string | undefined;
        try {
          const clean = await queue.finish() && !failed;
          if (native && nativeId) {
            const result = await api!.recordingFinish!(nativeId, clean);
            if (clean && result.ok) savedName = result.savedName;
            else failed = true;
          } else if (clean && chunks.length) blobUrl = URL.createObjectURL(new Blob(chunks, { type: 'audio/webm' }));
          else failed = true;
        } catch { failed = true; }
        finally {
          chunks.length = 0; this.mediaRecorder = null;
          this.recordingPhase = 'idle'; this.isRecording = false; resolveDone();
          this.notifyRecordingState(false, blobUrl, { savedName, error: failed });
          if (blobUrl) window.setTimeout(() => URL.revokeObjectURL(blobUrl!), 60_000);
        }
      };
      recorder.ondataavailable = e => {
        // Drop uncertain boundary data rather than record beyond a revoked permission.
        if (!canRecord()) { failed = true; this.stopRecording(); return; }
        if (!queue.enqueue(e.data) || queue.hasFailed()) { failed = true; this.stopRecording(); }
      };
      recorder.onerror = () => { failed = true; this.stopRecording(); };
      recorder.onstop = () => { void finish(); };
      recorder.start(1000);
      this.recordingPhase = 'recording'; this.isRecording = true;
      this.notifyRecordingState(true);
      return true;
    } catch {
      if (nativeId) await api?.recordingFinish?.(nativeId, false).catch(() => undefined);
      this.mediaRecorder = null; this.isRecording = false;
      this.recordingPhase = 'idle';
      resolveDone();
      this.notifyRecordingState(false, undefined, { error: true });
      return false;
    } finally {
      if (this.recordingPhase === 'starting') this.recordingPhase = 'idle';
    }
  }

  public stopRecording(): void {
    if (this.recordingPhase === 'starting') { ++this.recordingGeneration; return; }
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== 'inactive' && this.recordingPhase !== 'stopping') {
      this.recordingPhase = 'stopping';
      try { recorder.stop(); } catch { /* An inactive recorder should already have queued its stop event. */ }
    }
  }

  public async waitForRecording(): Promise<void> { await this.recordingDone; }

  private notifyRecordingState(active: boolean, url?: string, result?: { savedName?: string; error?: boolean }): void {
    for (const cb of this.onRecordingStateCallbacks) {
      try { cb(active, url, result); } catch { /* UI listeners must not affect recording finalization. */ }
    }
  }

  public onRecordingState(cb: (isRecording: boolean, blobUrl?: string, result?: { savedName?: string; error?: boolean }) => void): () => void {
    this.onRecordingStateCallbacks.push(cb);
    return () => { this.onRecordingStateCallbacks = this.onRecordingStateCallbacks.filter(c => c !== cb); };
  }

  public getIsRecording(): boolean {
    return this.isRecording;
  }
}

export const audioEngine = new AudioEngine();
