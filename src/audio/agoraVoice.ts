import type {
  IAgoraRTCClient,
  ILocalAudioTrack,
  IRemoteAudioTrack,
  IAgoraRTCRemoteUser,
} from 'agora-rtc-sdk-ng';

type AgoraSdk = typeof import('agora-rtc-sdk-ng').default;
import { audioEngine } from './audioEngine';
import {
  agoraExtrasProfile,
  agoraMicProfile,
  agoraPublishTracks,
  extrasCaptureModeFor,
  extrasNeedRepublish,
  keepMicMuteOnRepublish,
  PADS_EXTRAS_DEVICE_ID,
  voicePublishPlan,
} from './agoraPublishPlan';
import { SYSTEM_AUDIO_DEVICE_ID } from './externalConstraints';
import { AGORA_APP_ID_FALLBACK, clubhouseClient } from '../api/client';
import { muteFromAgoraEvent } from '../api/remoteMute';
import {
  agoraDebugEnabled,
  classifyAgoraError,
  planConnectionDrop,
  type AgoraErrorKind,
  type ReconnectPolicy,
} from './agoraErrors';
import { planMicrophoneChange, planPlaybackChange } from './agoraDeviceHotSwap';
import { ExclusiveAsync } from './agoraLifecycle';
import {
  diffSpeakingFlags,
  SPEAKING_SAMPLE_MS,
  updateSpeakingHold,
  type SpeakingHoldState,
} from './speakingRings';
import { aiNoisePlan } from './aiNoisePlan';
import type { AIDenoiserExtension, IAIDenoiserProcessor } from 'agora-extension-ai-denoiser';

export interface AgoraJoinOptions {
  isSpeaker: boolean;
  isMusicMode: boolean;
  /** Publish with the mic state the caller already chose instead of clearing mute. */
  keepMute?: boolean;
}

export type RemoteMuteReport = { uid: string | number; muted: boolean };

export type AgoraConnectionProblem = {
  reason: string;
  code: string;
  kind: AgoraErrorKind;
};

export type AgoraJoinResult = {
  ok: boolean;
  kind: AgoraErrorKind | 'joined';
  code: string;
};

export type AgoraSendStat = {
  kind: 'mic' | 'extras';
  sendBitrate: number;
  sendVolumeLevel: number;
  muted: boolean;
};

/**
 * Agora join path matches the last known-good committed shape: plain client.join().
 * Do not add join timeouts that call leave() (that surfaces as WS_ABORT: LEAVE and
 * hides the real gateway result). Do not set CONNECT_GATEWAY_WITHOUT_DOMAIN —
 * that hits CSP when the SDK dials wss://<ip>. See docs/history/agora-voice-dns-fix.md
 * (decided 2026-10, see CURSOR_TASKS re-baseline 2026-11-29).
 */
export class AgoraVoiceEngine {
  private client: IAgoraRTCClient | null = null;
  private localAudioTrack: ILocalAudioTrack | null = null;
  /** Soundboard + VB-Cable / system audio (no mic). */
  private extrasAudioTrack: ILocalAudioTrack | null = null;
  private extrasDeviceId = '';
  private extrasMusicMode = false;
  /** Only used when falling back to createCustomAudioTrack. */
  private publishedClone: MediaStreamTrack | null = null;
  private isJoined: boolean = false;
  private isSpeaker: boolean = false;
  private currentChannel: string | null = null;
  private onSpeakerVolumeCallbacks: ((speakers: { uid: string | number; level: number }[]) => void)[] = [];
  private onSpeakingChangeCallbacks: ((changes: Array<{ uid: string; speaking: boolean }>) => void)[] = [];
  private onRemoteMuteCallbacks: ((report: RemoteMuteReport) => void)[] = [];
  private joinedUid: number | null = null;
  private liveRemoteUids = new Set<string>();
  private speakingTimer: ReturnType<typeof setInterval> | null = null;
  private speakingHold = new Map<string, SpeakingHoldState>();
  private speakingFlags = new Map<string, boolean>();
  /** volume-indicator fallback levels (uid → 0..1) when track.getVolumeLevel is unavailable. */
  private volumeFallback = new Map<string, number>();
  private speakingPaused = false;
  private visibilityHandler: (() => void) | null = null;
  private onConnectionProblemCallbacks: ((info: AgoraConnectionProblem) => void)[] = [];
  private onReconnectingCallbacks: ((reconnecting: boolean) => void)[] = [];
  private onNeedRejoinCallbacks: ((info: { freshToken: boolean; delayMs: number; kind: AgoraErrorKind }) => void)[] = [];
  private sdkPromise: Promise<AgoraSdk> | null = null;
  private nativeMuteSignalling = false;
  private lastJoinResult: AgoraJoinResult | null = null;
  /** G-21: custom MediaStreamDestination tracks observed sending. null = not measured yet. */
  private customTrackSends: boolean | null = null;
  private extrasSendingSeenAt = 0;
  private extrasSilenceTimer: ReturnType<typeof setTimeout> | null = null;
  private extrasStatsLogged = false;
  private processedVoiceTrack: ILocalAudioTrack | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudProxyEnabled = false;
  private gatewayFailCount = 0;
  private networkQuality: { uplink: number; downlink: number } = { uplink: 0, downlink: 0 };
  private joinedAtMs = 0;
  private onTokenWillExpireCallbacks: (() => void)[] = [];
  private onTokenDidExpireCallbacks: (() => void)[] = [];
  private onMicDeviceChangedCallbacks: ((label: string) => void)[] = [];
  /** Device id last used for createMicrophoneAudioTrack / setDevice (24.4). */
  private activeMicDeviceId = '';
  private deviceListenersBound = false;
  /** Serialize join/leave so a second join awaits the previous leave (24.6). */
  private readonly sessionGate = new ExclusiveAsync();
  /**
   * Serializes publish, republish, demote and device switch. Only public entry points and
   * sessionGate work take it; *Exclusive helpers assume it is held and must not take it again.
   */
  private readonly publishGate = new ExclusiveAsync();
  /** Mic tracks whose capture ended. The post-gain track keeps readyState 'live'. */
  private readonly endedMicTracks = new WeakSet<ILocalAudioTrack>();
  private publishedMusicMode = false;
  private leaving = false;
  private lastMicRecoveryAt = 0;
  private micRecoveries = 0;
  private onMicLostCallbacks: (() => void)[] = [];
  /** Settings › Audio preference (24.7); music mode bypasses at sync time. */
  private aiNoisePreferred = false;
  private denoiserExt: AIDenoiserExtension | null = null;
  private denoiserProc: IAIDenoiserProcessor | null = null;
  private denoiserPipedTrack: ILocalAudioTrack | null = null;
  private denoiserSyncChain: Promise<void> = Promise.resolve();

  // Same default as AGORA_APP_ID_FALLBACK. See docs/api/realtime.md.
  public appId: string = AGORA_APP_ID_FALLBACK;

  private async loadSdk(): Promise<AgoraSdk> {
    if (!this.sdkPromise) {
      this.sdkPromise = import('agora-rtc-sdk-ng').then((mod) => mod.default);
    }
    const AgoraRTC = await this.sdkPromise;
    // Verbose (1) in DEV or when Settings › Advanced › Verbose voice log is on; else WARNING (3).
    AgoraRTC.setLogLevel(agoraDebugEnabled() ? 1 : 3);
    this.bindDeviceListeners(AgoraRTC);
    return AgoraRTC;
  }

  private bindDeviceListeners(AgoraRTC: AgoraSdk): void {
    if (this.deviceListenersBound) return;
    this.deviceListenersBound = true;
    try {
      AgoraRTC.onMicrophoneChanged = (info) => {
        void this.handleMicrophoneChanged(info);
      };
    } catch {
      // Older SDK builds may lack the setter.
    }
    try {
      AgoraRTC.onPlaybackDeviceChanged = (info) => {
        void this.handlePlaybackChanged(info);
      };
    } catch {
      // ignore
    }
  }

  private async handleMicrophoneChanged(info: {
    state?: string;
    device?: { deviceId?: string; label?: string };
  }): Promise<void> {
    if (!this.isJoined || !this.isSpeaker || !this.localAudioTrack) return;
    const track = this.localAudioTrack;
    if (this.endedMicTracks.has(track)) return;
    const plan = planMicrophoneChange(
      {
        state: String(info?.state || ''),
        device: { deviceId: String(info?.device?.deviceId || ''), label: info?.device?.label },
      },
      this.activeMicDeviceId || audioEngine.getInputDeviceId() || null,
    );
    if (plan.action !== 'switch-default') return;
    const ok = await this.publishGate.run(async () => {
      if (this.localAudioTrack !== track || this.endedMicTracks.has(track)) return false;
      if (await this.switchMicDeviceExclusive('')) return true;
      this.handleMicEnded(track);
      return false;
    });
    if (ok) await this.reportDefaultMic();
  }

  /** Capture ended (unplugged, revoked). Covers the default mic, whose device event has another id. */
  private handleMicEnded(track: ILocalAudioTrack): void {
    if (this.localAudioTrack !== track || this.endedMicTracks.has(track)) return;
    this.endedMicTracks.add(track);
    void this.publishGate.run(async () => {
      if (this.localAudioTrack !== track || !this.isJoined || !this.isSpeaker) return;
      const now = Date.now();
      this.micRecoveries = now - this.lastMicRecoveryAt < 10_000 ? this.micRecoveries + 1 : 1;
      this.lastMicRecoveryAt = now;
      await this.unpublishLocal();
      audioEngine.stopMicrophone();
      audioEngine.setInputDeviceId('');
      try {
        // A device that keeps dying must not republish forever.
        if (this.micRecoveries > 3) throw new Error('microphone keeps ending');
        await this.publishBroadcastExclusive(this.publishedMusicMode, { alreadyLive: true });
      } catch (err) {
        console.warn('[AgoraRTC] mic recovery failed:', this.formatAgoraError(err));
        audioEngine.setMuted(true);
        this.onMicLostCallbacks.forEach((cb) => cb());
        return;
      }
      await this.syncVoiceEffectExclusive();
      void this.reportDefaultMic();
    });
  }

  public onMicLost(cb: () => void): () => void {
    this.onMicLostCallbacks.push(cb);
    return () => {
      this.onMicLostCallbacks = this.onMicLostCallbacks.filter((entry) => entry !== cb);
    };
  }

  private async reportDefaultMic(): Promise<void> {
    let label = 'default';
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mic = devices.find((d) => d.kind === 'audioinput' && (d.deviceId === 'default' || !d.deviceId));
      const first = devices.find((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'communications');
      label = mic?.label || first?.label || 'default';
    } catch {
      // keep default
    }
    this.onMicDeviceChangedCallbacks.forEach((cb) => cb(label));
  }

  private async handlePlaybackChanged(info: {
    state?: string;
    device?: { deviceId?: string; label?: string };
  }): Promise<void> {
    const plan = planPlaybackChange(
      {
        state: String(info?.state || ''),
        device: { deviceId: String(info?.device?.deviceId || '') },
      },
      audioEngine.getOutputDeviceId() || null,
    );
    if (plan.action === 'fallback-default') {
      audioEngine.setOutputDevice('default');
    }
  }

  /**
   * Switch the published mic without unpublish/republish (24.4).
   * Empty deviceId → OS default.
   */
  public switchMicDevice(deviceId: string): Promise<boolean> {
    return this.publishGate.run(() => this.switchMicDeviceExclusive(deviceId));
  }

  private async switchMicDeviceExclusive(deviceId: string): Promise<boolean> {
    if (!this.localAudioTrack || !this.isJoined || !this.isSpeaker) return false;
    const track = this.localAudioTrack as ILocalAudioTrack & {
      setDevice?: (id: string) => Promise<void>;
    };
    if (typeof track.setDevice !== 'function') return false;
    let ok = true;
    try {
      await track.setDevice(deviceId || 'default');
      this.activeMicDeviceId = deviceId || 'default';
      audioEngine.setInputDeviceId(this.getActiveMicDeviceId());
    } catch (err) {
      ok = false;
      console.warn('[AgoraRTC] setDevice failed:', this.formatAgoraError(err));
    }
    // On failure the SDK reopens the previous device, so the capture may be new either way.
    this.setMicSendVolume(audioEngine.getMicVolume());
    try {
      audioEngine.adoptMicrophoneTrack(track.getMediaStreamTrack());
    } catch {
      // VU/monitor rewire is best-effort
    }
    return ok;
  }

  /** Device the published mic uses; '' is the OS default. */
  public getActiveMicDeviceId(): string {
    return this.activeMicDeviceId === 'default' ? '' : this.activeMicDeviceId;
  }

  public hasMicTrack(): boolean {
    return !!this.localAudioTrack;
  }

  /**
   * Mic level sent to the room (0–1). Only the raw track carries it: the processed
   * voice track is fed from this track's post-gain output.
   */
  public setMicSendVolume(gain: number): void {
    if (!this.localAudioTrack) return;
    const volume = Math.max(0, Math.min(100, Math.round(gain * 100)));
    try {
      this.localAudioTrack.setVolume(volume);
    } catch (err) {
      console.warn('[AgoraRTC] mic volume failed:', this.formatAgoraError(err));
    }
  }

  public onMicDeviceChanged(cb: (label: string) => void): () => void {
    this.onMicDeviceChangedCallbacks.push(cb);
    return () => {
      this.onMicDeviceChangedCallbacks = this.onMicDeviceChangedCallbacks.filter((entry) => entry !== cb);
    };
  }

  public getLastJoinResult(): AgoraJoinResult | null {
    return this.lastJoinResult;
  }

  /** True once getSendStats has seen extras bitrate+volume > 0 (G-21). */
  public getCustomTrackSends(): boolean {
    return this.customTrackSends === true;
  }

  /** Connection status: extras sent within the last 3 s. */
  public extrasSendingRecently(): boolean {
    return this.extrasSendingSeenAt > 0 && Date.now() - this.extrasSendingSeenAt < 3000;
  }

  public getSendStats(): AgoraSendStat[] {
    const out: AgoraSendStat[] = [];
    const push = (kind: 'mic' | 'extras', track: ILocalAudioTrack | null) => {
      if (!track) return;
      let sendBitrate = 0;
      let sendVolumeLevel = 0;
      try {
        const stats = track.getStats() as { sendBitrate?: number; sendVolumeLevel?: number };
        sendBitrate = Number(stats?.sendBitrate ?? 0);
        sendVolumeLevel = Number(stats?.sendVolumeLevel ?? 0);
      } catch {
        // getStats may throw if the track is not published yet.
      }
      let volume = 0;
      try {
        volume = track.getVolumeLevel();
      } catch {
        // ignore
      }
      if (!sendVolumeLevel && volume > 0) {
        sendVolumeLevel = Math.round(volume * 32767);
      }
      let muted = false;
      try {
        const enabled = track.getMediaStreamTrack()?.enabled;
        muted = enabled === false;
      } catch {
        // keep muted = false when the track handle is gone
      }
      out.push({ kind, sendBitrate, sendVolumeLevel, muted });
    };
    push('mic', this.processedVoiceTrack ?? this.localAudioTrack);
    push('extras', this.extrasAudioTrack);
    return out;
  }

  /** Sample send stats; update G-21 flag and extrasSendingRecently. */
  public sampleSendStats(): AgoraSendStat[] {
    const stats = this.getSendStats();
    const extras = stats.find((s) => s.kind === 'extras');
    if (extras && extras.sendBitrate > 0 && extras.sendVolumeLevel > 0) {
      this.extrasSendingSeenAt = Date.now();
      if (this.customTrackSends !== true) {
        this.customTrackSends = true;
        console.log('[AgoraRTC] custom extras track sending', {
          sendBitrate: extras.sendBitrate,
          sendVolumeLevel: extras.sendVolumeLevel,
        });
      }
    }
    return stats;
  }

  private clearExtrasSilenceTimer(): void {
    if (this.extrasSilenceTimer) {
      clearTimeout(this.extrasSilenceTimer);
      this.extrasSilenceTimer = null;
    }
  }

  private armExtrasSilenceTimer(): void {
    this.clearExtrasSilenceTimer();
    // Pad-only extras: drop the second stream after 60 s of silence.
    if (this.extrasDeviceId !== PADS_EXTRAS_DEVICE_ID) return;
    this.extrasSilenceTimer = setTimeout(() => {
      this.extrasSilenceTimer = null;
      if (this.extrasDeviceId === PADS_EXTRAS_DEVICE_ID) {
        void this.unpublishExtrasOnly();
        console.log('[AgoraRTC] pad extras unpublished after 60s silence');
      }
    }, 60_000);
  }

  /**
   * First pad play in a room: lazily publish the extras custom track (G-19).
   * No-op when an external device already drives extras, or when not a speaker.
   */
  public async onPadPlay(): Promise<void> {
    if (!this.client || !this.isJoined || !this.isSpeaker) return;
    this.armExtrasSilenceTimer();
    const deviceId = audioEngine.getExternalDeviceId();
    if (deviceId) {
      await this.ensureExtrasPublished();
      return;
    }
    if (this.extrasAudioTrack && this.extrasDeviceId === PADS_EXTRAS_DEVICE_ID) return;
    await this.ensureExtrasPublished({ forPads: true });
  }

  private currentExtrasMode(forPads = false): ReturnType<typeof extrasCaptureModeFor> {
    const deviceId = audioEngine.getExternalDeviceId();
    return extrasCaptureModeFor({
      deviceId: deviceId || (forPads ? null : deviceId),
      systemId: SYSTEM_AUDIO_DEVICE_ID,
      padsLoaded: audioEngine.soundEffects.length > 0,
      isSpeaker: this.isSpeaker,
    });
  }

  private routeRemoteAudio(user: IAgoraRTCRemoteUser): void {
    const remoteTrack = user.audioTrack as IRemoteAudioTrack | undefined;
    if (!remoteTrack) return;
    void audioEngine.ensureAudioContext();
    audioEngine.addRemoteTrack(user.uid, remoteTrack.getMediaStreamTrack());
    console.log(`[AgoraRTC] Routing remote audio for user: ${user.uid}`);
  }

  private async subscribeRemoteAudio(user: IAgoraRTCRemoteUser): Promise<void> {
    if (!this.client) return;
    try {
      this.emitRemoteMute(user.uid, muteFromAgoraEvent('user-published'));
      await this.client.subscribe(user, 'audio');
      this.routeRemoteAudio(user);
    } catch (err) {
      console.warn(`[AgoraRTC] Subscribe audio failed for ${user.uid}:`, err);
    }
  }

  private async syncRemoteUsers(): Promise<void> {
    if (!this.client) return;
    for (const user of this.client.remoteUsers) {
      if (user.hasAudio) {
        await this.subscribeRemoteAudio(user);
      }
    }
  }

  private formatAgoraError(err: unknown): string {
    if (!err || typeof err !== 'object') return String(err || 'unknown');
    const e = err as { code?: unknown; message?: unknown; data?: unknown; name?: unknown };
    const parts = [
      e.name != null ? String(e.name) : '',
      e.code != null ? `code=${String(e.code)}` : '',
      e.message != null ? String(e.message) : '',
      e.data != null ? `data=${JSON.stringify(e.data)}` : '',
    ].filter(Boolean);
    return parts.join(' ') || String(err);
  }

  private initClient(AgoraRTC: AgoraSdk): IAgoraRTCClient {
    if (!this.client) {
      this.client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });

      // Remote audio is played through the Web Audio graph (and the recorder).
      // Mute badges follow Agora (not PubNub): publish/unpublish + user-info-updated.
      this.client.on('user-published', (user: IAgoraRTCRemoteUser, mediaType: 'audio' | 'video') => {
        if (mediaType === 'audio') {
          void this.subscribeRemoteAudio(user);
        }
      });

      this.client.on('user-unpublished', (user: IAgoraRTCRemoteUser, mediaType: 'audio' | 'video') => {
        if (mediaType === 'audio') {
          this.emitRemoteMute(user.uid, muteFromAgoraEvent('user-unpublished'));
          audioEngine.removeRemoteTrack(user.uid);
        }
      });

      this.client.on('user-info-updated', (uid: string | number, msg: string) => {
        this.emitRemoteMute(uid, muteFromAgoraEvent('user-info-updated', msg));
      });

      this.client.on('user-left', (user: IAgoraRTCRemoteUser) => {
        if (this.liveRemoteUids.has(String(user.uid))) this.emitRemoteMute(user.uid, true);
        audioEngine.removeRemoteTrack(user.uid);
      });

      this.client.on('connection-state-change', (cur, prev, reason) => {
        console.warn(`[AgoraRTC] connection ${prev} → ${cur}${reason ? ` (${reason})` : ''}`);
        const ok = cur === 'CONNECTED';
        const why = String(reason || '');
        const kind = classifyAgoraError(why || undefined, why);
        void this.logAgora(
          'agora_connection',
          ok,
          'conn',
          ok
            ? `${String(prev)}->${String(cur)}`
            : `${String(prev)}->${String(cur)}${why ? `:${why}` : ''};${kind}`,
        );
        if (String(cur) === 'RECONNECTING') {
          this.onReconnectingCallbacks.forEach((cb) => cb(true));
          return;
        }
        if (ok) {
          this.lastJoinResult = { ok: true, kind: 'joined', code: 'CONNECTED' };
          this.reconnectAttempt = 0;
          this.clearReconnectTimer();
          this.onReconnectingCallbacks.forEach((cb) => cb(false));
          return;
        }
        if (!this.isJoined) return;
        if (cur === 'DISCONNECTED' || String(cur) === 'FAILED') {
          const code = why || String(cur);
          const planned = planConnectionDrop(code, why, this.reconnectAttempt);
          if (planned.kind === 'left') return;
          this.lastJoinResult = { ok: false, kind: planned.kind, code };
          this.onConnectionProblemCallbacks.forEach((cb) => cb({
            reason: why || String(cur),
            code,
            kind: planned.kind,
          }));
          this.handleConnectionDrop(planned.kind, planned.policy, code);
        }
      });

      this.client.on('network-quality', (stats: { uplinkNetworkQuality?: number; downlinkNetworkQuality?: number }) => {
        this.networkQuality = {
          uplink: Number(stats?.uplinkNetworkQuality ?? 0),
          downlink: Number(stats?.downlinkNetworkQuality ?? 0),
        };
      });

      this.client.on('token-privilege-will-expire', () => {
        const minutes = this.joinedAtMs
          ? Math.round((Date.now() - this.joinedAtMs) / 60_000)
          : -1;
        void this.logAgora('agora_token_will_expire', true, 'token', `minutesSinceJoin=${minutes}`);
        console.warn(`[AgoraRTC] token-privilege-will-expire minutesSinceJoin=${minutes}`);
        this.onTokenWillExpireCallbacks.forEach((cb) => cb());
      });

      this.client.on('token-privilege-did-expire', () => {
        const minutes = this.joinedAtMs
          ? Math.round((Date.now() - this.joinedAtMs) / 60_000)
          : -1;
        void this.logAgora('agora_token_did_expire', false, 'token', `minutesSinceJoin=${minutes}`);
        console.warn(`[AgoraRTC] token-privilege-did-expire minutesSinceJoin=${minutes}`);
        this.onTokenDidExpireCallbacks.forEach((cb) => cb());
      });

      this.client.on('exception', (e: { code?: number; msg?: string; uid?: string | number }) => {
        console.warn(
          `[AgoraRTC] exception code=${String(e?.code ?? '')} msg=${String(e?.msg ?? '')} uid=${String(e?.uid ?? '')}`,
        );
      });

      // volume-indicator is fallback only (24.5); rings prefer per-track getVolumeLevel sampling.
      this.client.enableAudioVolumeIndicator();
      this.client.on('volume-indicator', (volumes) => {
        this.volumeFallback.clear();
        const mapped = volumes.map((v) => {
          const level = Math.min(1, v.level / 100);
          this.volumeFallback.set(String(v.uid), level);
          return { uid: v.uid, level };
        });
        this.onSpeakerVolumeCallbacks.forEach((cb) => cb(mapped));
      });
    }

    return this.client;
  }

  private startSpeakingSampler(): void {
    this.stopSpeakingSampler();
    this.speakingPaused = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (typeof document !== 'undefined' && !this.visibilityHandler) {
      this.visibilityHandler = () => {
        this.speakingPaused = document.visibilityState === 'hidden';
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
    this.speakingTimer = setInterval(() => this.tickSpeakingRings(), SPEAKING_SAMPLE_MS);
  }

  private stopSpeakingSampler(): void {
    if (this.speakingTimer) {
      clearInterval(this.speakingTimer);
      this.speakingTimer = null;
    }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.speakingHold.clear();
    this.speakingFlags.clear();
    this.volumeFallback.clear();
  }

  private collectSpeakingLevels(): Map<string, number> {
    const levels = new Map<string, number>();
    const local = this.processedVoiceTrack ?? this.localAudioTrack;
    if (local && this.isSpeaker && this.joinedUid != null && !audioEngine.getIsMuted()) {
      try {
        levels.set(String(this.joinedUid), local.getVolumeLevel());
      } catch {
        // track may be closed mid-tick
      }
    }
    if (this.client) {
      for (const user of this.client.remoteUsers) {
        const track = user.audioTrack as IRemoteAudioTrack | undefined;
        if (!track) continue;
        try {
          levels.set(String(user.uid), track.getVolumeLevel());
        } catch {
          // ignore
        }
      }
    }
    // Fallback: uids reported by volume-indicator but missing a live getVolumeLevel.
    for (const [uid, level] of this.volumeFallback) {
      if (uid === String(this.joinedUid) && audioEngine.getIsMuted()) continue;
      if (!levels.has(uid)) levels.set(uid, level);
    }
    return levels;
  }

  private tickSpeakingRings(): void {
    if (!this.isJoined || this.speakingPaused) return;
    const now = Date.now();
    const levels = this.collectSpeakingLevels();
    const nextFlags = new Map<string, boolean>();
    for (const [uid, level] of levels) {
      const hold = updateSpeakingHold(this.speakingHold.get(uid), level, now);
      this.speakingHold.set(uid, hold);
      nextFlags.set(uid, hold.speaking);
    }
    for (const uid of [...this.speakingHold.keys()]) {
      if (!levels.has(uid)) this.speakingHold.delete(uid);
    }
    const changes = diffSpeakingFlags(this.speakingFlags, nextFlags);
    this.speakingFlags = new Map([...nextFlags].filter(([, speaking]) => speaking));
    if (changes.length) {
      this.onSpeakingChangeCallbacks.forEach((cb) => cb(changes));
    }
  }

  public async join(
    channelName: string,
    token: string,
    uid: number,
    options: AgoraJoinOptions,
  ): Promise<boolean> {
    return this.sessionGate.run(() => this.joinExclusive(channelName, token, uid, options));
  }

  private async joinExclusive(
    channelName: string,
    token: string,
    uid: number,
    options: AgoraJoinOptions,
  ): Promise<boolean> {
    try {
      const AgoraRTC = await this.loadSdk();
      const client = this.initClient(AgoraRTC);

      if (this.isJoined) {
        await this.leaveExclusive();
      }

      const configuredAppId = clubhouseClient.getConfig().agoraAppId;
      if (configuredAppId) {
        this.appId = configuredAppId;
      }

      this.isSpeaker = options.isSpeaker;
      console.log(
        `[AgoraRTC] joining channel=${channelName} uid=${uid} tokenLen=${token?.length ?? 0}`
          + ` appIdLen=${this.appId.length} role=${options.isSpeaker ? 'host' : 'audience'}`,
      );
      await client.setClientRole(options.isSpeaker ? 'host' : 'audience');
      await client.join(this.appId, channelName, token, uid);
      this.isJoined = true;
      this.joinedUid = uid;
      this.currentChannel = channelName;
      this.joinedAtMs = Date.now();
      void audioEngine.ensureAudioContext();
      this.startSpeakingSampler();

      await this.syncRemoteUsers();

      if (options.isSpeaker) {
        try {
          await this.publishGate.run(() => this.publishBroadcastExclusive(options.isMusicMode, { alreadyLive: options.keepMute === true }));
        } catch (publishErr) {
          // Stay joined so the host can still hear the room; mic can retry on unmute.
          console.warn('[AgoraRTC] Host join ok but publish failed:', this.formatAgoraError(publishErr));
          void this.logAgora('agora_publish', false, configuredAppId ? 'config' : 'fallback', 'MICROPHONE_UNAVAILABLE');
        }
      }

      console.log(
        `[AgoraRTC] Joined ${channelName} as UID ${uid} (${options.isSpeaker ? 'host' : 'audience'})`,
      );
      this.lastJoinResult = { ok: true, kind: 'joined', code: 'OK' };
      void this.logAgora('agora_join', true, configuredAppId ? 'config' : 'fallback');
      return true;
    } catch (err) {
      // No Agora token-refresh request has been captured. Do not invent one.
      console.warn('[AgoraRTC] Live Agora join failed:', this.formatAgoraError(err));
      const code = err && typeof err === 'object' && 'code' in err
        ? String((err as { code: unknown }).code)
        : 'join_failed';
      const message = err && typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : undefined;
      const kind = classifyAgoraError(code, message);
      this.lastJoinResult = { ok: false, kind, code };
      void this.logAgora(
        'agora_join',
        false,
        clubhouseClient.getConfig().agoraAppId ? 'config' : 'fallback',
        `${kind};${code}`,
      );
      try {
        await this.leaveExclusive();
      } catch {
        // Leave is best-effort after a failed join.
      }
      return false;
    }
  }

  /** Ensure mic is open and published (unmute / retry). */
  public ensurePublished(isMusicMode: boolean): Promise<boolean> {
    return this.publishGate.run(async () => {
      if (!this.client || !this.isJoined || !this.isSpeaker) return false;
      if (this.localAudioTrack && !this.endedMicTracks.has(this.localAudioTrack)) return true;
      try {
        if (this.localAudioTrack) await this.unpublishLocal();
        await this.publishBroadcastExclusive(isMusicMode, { alreadyLive: true });
        return true;
      } catch (err) {
        console.warn('[AgoraRTC] ensurePublished failed:', this.formatAgoraError(err));
        return false;
      }
    });
  }

  private async logAgora(endpoint: string, ok: boolean, source: string, error?: string): Promise<void> {
    try {
      const api = (globalThis as typeof globalThis & {
        electronAPI?: { appendApiLog?: (r: Record<string, unknown>) => Promise<unknown> };
      }).electronAPI;
      // Shape only — never log the Agora app id value.
      await api?.appendApiLog?.({
        endpoint,
        status: ok ? 200 : 0,
        ok,
        error: ok ? `source=${source}` : `${error || 'join_failed'};source=${source}`,
        kind: 'audio',
      });
    } catch {
      // Logging must not break join.
    }
  }

  public promoteToSpeaker(options: { keepMute?: boolean } = {}): Promise<boolean> {
    return this.publishGate.run(async () => {
      if (!this.client || !this.isJoined || this.leaving) return false;
      try {
        await this.client.setClientRole('host');
        this.isSpeaker = true;
        if (!this.localAudioTrack) {
          await this.publishBroadcastExclusive(audioEngine.getIsMusicMode(), { alreadyLive: options.keepMute === true });
        }
        return true;
      } catch (err) {
        console.warn('[AgoraRTC] Promote to speaker failed:', err);
        return false;
      }
    });
  }

  public demoteToAudience(): Promise<void> {
    return this.publishGate.run(async () => {
      if (!this.client || !this.isJoined) return;
      await this.unpublishLocal();
      audioEngine.stopMicrophone();
      audioEngine.releaseExternal();
      await this.client.setClientRole('audience');
      this.isSpeaker = false;
    });
  }

  public republish(isMusicMode: boolean): Promise<void> {
    return this.publishGate.run(() => this.republishExclusive(isMusicMode));
  }

  private async republishExclusive(isMusicMode: boolean): Promise<void> {
    if (!this.client || !this.isJoined || !this.isSpeaker) return;
    await this.unpublishLocal();
    await this.publishBroadcastExclusive(isMusicMode, { alreadyLive: true });
    await this.syncVoiceEffectExclusive();
  }

  private async publishBroadcastExclusive(isMusicMode: boolean, opts: { alreadyLive?: boolean }): Promise<void> {
    if (!this.client) return;
    this.publishedMusicMode = isMusicMode;
    const AgoraRTC = await this.loadSdk();

    const keepMuted = keepMicMuteOnRepublish(opts.alreadyLive === true, audioEngine.getIsMuted());
    // First join while muted left silence on the wire. Republish must keep mute.
    if (audioEngine.getIsMuted() && !keepMuted) {
      audioEngine.setMuted(false);
      console.warn('[AgoraRTC] cleared mute before publish (was muted while connecting)');
    }

    // Release Clubbox's getUserMedia so Windows can hand the device to Agora.
    // Custom/cloned MediaStreamTracks were joining + flipping mute badges but
    // remotes heard nothing (inbound still worked). createMicrophoneAudioTrack
    // is the SDK path native Clubhouse clients expect.
    audioEngine.stopMicrophone();

    const micProfile = agoraMicProfile(isMusicMode);
    const micId = audioEngine.getInputDeviceId() || undefined;
    try {
      this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        microphoneId: micId,
        encoderConfig: micProfile.encoderConfig,
        AEC: micProfile.AEC,
        ANS: micProfile.ANS,
        AGC: micProfile.AGC,
      });
      this.activeMicDeviceId = micId || 'default';
    } catch (firstErr) {
      if (!micId) throw firstErr;
      console.warn('[AgoraRTC] preferred mic failed — retrying default:', firstErr);
      this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        encoderConfig: micProfile.encoderConfig,
        AEC: micProfile.AEC,
        ANS: micProfile.ANS,
        AGC: micProfile.AGC,
      });
      this.activeMicDeviceId = 'default';
    }

    const track = this.localAudioTrack;
    track.on('track-ended', () => this.handleMicEnded(track));
    // setVolume swaps in the SDK's post-gain track, so apply it before adopting.
    this.setMicSendVolume(audioEngine.getMicVolume());
    // Mute before publishing (as the web client does) so no audio leaks while joining the stage.
    const startMuted = audioEngine.getIsMuted();
    if (startMuted) await this.setMuted(true);
    try {
      await this.client.publish([track]);
    } catch (err) {
      // A track that never reached the channel would make later unmutes silently do nothing.
      track.close();
      if (this.localAudioTrack === track) this.localAudioTrack = null;
      throw err;
    }
    // Feed Agora's live track into the local graph for VU / monitor (no second capture).
    audioEngine.adoptMicrophoneTrack(track.getMediaStreamTrack());
    const media = track.getMediaStreamTrack();
    audioEngine.onExternalSendLevel = (gain) => {
      this.setExtrasSendVolume(gain);
    };
    if (audioEngine.getIsMuted() !== startMuted) {
      await this.setMuted(audioEngine.getIsMuted());
    }
    if (audioEngine.getExternalDeviceId()) {
      await this.ensureExtrasPublished();
    }
    console.log(
      '[AgoraRTC] published createMicrophoneAudioTrack',
      `readyState=${media.readyState}`,
      `enabled=${media.enabled}`,
      `music=${isMusicMode ? 'on' : 'off'}`,
      `encoder=${micProfile.encoderConfig}`,
      `AEC=${micProfile.AEC}`,
      `extras=${this.extrasAudioTrack ? 'yes' : 'no'}`,
    );
    await this.syncAiNoiseProcessor();
  }

  /** Settings › Audio "AI noise suppression" (off by default). No republish. */
  public setAiNoiseSuppressionPreferred(enabled: boolean): void {
    this.aiNoisePreferred = enabled === true;
    void this.syncAiNoiseProcessor();
  }

  public getAiNoiseSuppressionPreferred(): boolean {
    return this.aiNoisePreferred;
  }

  private syncAiNoiseProcessor(): Promise<void> {
    this.denoiserSyncChain = this.denoiserSyncChain
      .then(() => this.syncAiNoiseProcessorExclusive())
      .catch((err) => {
        console.warn('[AgoraRTC] AI denoiser sync failed:', this.formatAgoraError(err));
      });
    return this.denoiserSyncChain;
  }

  private async syncAiNoiseProcessorExclusive(): Promise<void> {
    const plan = aiNoisePlan({
      preferred: this.aiNoisePreferred,
      musicMode: audioEngine.getIsMusicMode(),
    });
    const track = this.localAudioTrack;
    // Processed custom mic bypasses the SDK pipe; keep processor disabled.
    if (!track || this.processedVoiceTrack || !this.isJoined || !this.isSpeaker) {
      await this.disableDenoiserOnly();
      return;
    }
    if (plan === 'disable') {
      await this.disableDenoiserOnly();
      return;
    }
    const proc = await this.ensureDenoiserPiped(track);
    if (!proc) return;
    if (!proc.enabled) {
      await proc.enable();
      console.log('[AgoraRTC] AI noise suppression enabled');
    }
  }

  private async ensureDenoiserPiped(track: ILocalAudioTrack): Promise<IAIDenoiserProcessor | null> {
    const AgoraRTC = await this.loadSdk();
    if (!this.denoiserExt) {
      const { AIDenoiserExtension } = await import('agora-extension-ai-denoiser');
      const extension = new AIDenoiserExtension({
        assetsPath: './denoiser',
        fetchOptions: { cache: 'no-cache' },
      });
      if (!extension.checkCompatibility()) {
        console.warn('[AgoraRTC] AI denoiser unsupported in this runtime');
        return null;
      }
      AgoraRTC.registerExtensions([extension]);
      this.denoiserExt = extension;
    }
    if (this.denoiserProc && this.denoiserPipedTrack === track) {
      return this.denoiserProc;
    }
    await this.teardownDenoiserPipe();
    const processor = this.denoiserExt.createProcessor();
    processor.on('pipeerror', (error: Error) => {
      console.warn('[AgoraRTC] AI denoiser pipeerror:', error?.message || error);
      try {
        processor.unpipe();
        track.unpipe();
        track.pipe(track.processorDestination);
      } catch {
        // ignore
      }
    });
    processor.on('overload', () => {
      console.warn('[AgoraRTC] AI denoiser overload');
    });
    track.pipe(processor).pipe(track.processorDestination);
    this.denoiserProc = processor;
    this.denoiserPipedTrack = track;
    return processor;
  }

  private async disableDenoiserOnly(): Promise<void> {
    const proc = this.denoiserProc;
    if (proc?.enabled) {
      try {
        await proc.disable();
        console.log('[AgoraRTC] AI noise suppression disabled');
      } catch (err) {
        console.warn('[AgoraRTC] AI denoiser disable failed:', this.formatAgoraError(err));
      }
    }
  }

  private async teardownDenoiserPipe(): Promise<void> {
    const proc = this.denoiserProc;
    const track = this.denoiserPipedTrack;
    this.denoiserProc = null;
    this.denoiserPipedTrack = null;
    if (!proc) return;
    try {
      if (proc.enabled) await proc.disable();
    } catch {
      // ignore
    }
    try {
      proc.unpipe();
    } catch {
      // ignore
    }
    if (track) {
      try {
        track.unpipe();
        track.pipe(track.processorDestination);
      } catch {
        // ignore
      }
    }
    try {
      await proc.destroy();
    } catch {
      // ignore
    }
  }

  /**
   * Publish extras: VB-Cable (agora-mic), system audio / pads (custom-dest).
   * Pad-only path is lazy — call with forPads after the first pad play (G-19).
   */
  public async ensureExtrasPublished(opts: { forPads?: boolean } = {}): Promise<void> {
    if (!this.client || !this.isJoined || !this.isSpeaker) return;
    const deviceId = audioEngine.getExternalDeviceId();
    const mode = this.currentExtrasMode(opts.forPads === true);
    if (mode === 'none') {
      await this.unpublishExtrasOnly();
      return;
    }
    const publishedId = deviceId || (mode === 'custom-dest' ? PADS_EXTRAS_DEVICE_ID : '');
    const isMusicMode = audioEngine.getIsMusicMode();
    if (!extrasNeedRepublish({
      haveTrack: !!this.extrasAudioTrack,
      deviceId: publishedId,
      publishedDeviceId: this.extrasDeviceId,
      musicMode: isMusicMode,
      publishedMusicMode: this.extrasMusicMode,
    })) {
      this.applyExtrasSendVolume(deviceId);
      return;
    }
    await this.unpublishExtrasOnly();
    const AgoraRTC = await this.loadSdk();
    const extrasProfile = agoraExtrasProfile(isMusicMode);
    try {
      if (mode === 'agora-mic') {
        audioEngine.releaseExternal();
        this.extrasAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
          microphoneId: deviceId,
          encoderConfig: extrasProfile.encoderConfig,
          AEC: extrasProfile.AEC,
          ANS: extrasProfile.ANS,
          AGC: extrasProfile.AGC,
        });
        audioEngine.adoptExternalTrack(this.extrasAudioTrack.getMediaStreamTrack());
      } else {
        const ctx = await audioEngine.ensureAudioContextRunning();
        void this.logAgora(
          'agora_extras_ctx',
          ctx.state === 'running',
          'ctx',
          `state=${ctx.state};sr=${ctx.sampleRate}`,
        );
        audioEngine.refreshExtrasDestination(true);
        const extras = audioEngine.getBroadcastExtrasTrack();
        if (!extras || extras.readyState !== 'live') return;
        this.extrasAudioTrack = AgoraRTC.createCustomAudioTrack({
          mediaStreamTrack: extras,
          encoderConfig: extrasProfile.encoderConfig,
        });
      }
      await this.client.publish([this.extrasAudioTrack]);
      this.extrasDeviceId = publishedId;
      this.extrasMusicMode = isMusicMode;
      this.extrasStatsLogged = false;
      this.applyExtrasSendVolume(deviceId);
      if (publishedId === PADS_EXTRAS_DEVICE_ID) this.armExtrasSilenceTimer();
      console.log('[AgoraRTC] published extras', mode, extrasProfile.encoderConfig, publishedId || '(pads)');
      void this.logExtrasPublishStats();
    } catch (err) {
      console.warn('[AgoraRTC] extras publish failed:', this.formatAgoraError(err));
      this.closeExtrasTrack();
      if (mode === 'agora-mic' && deviceId) {
        await audioEngine.startExternal(deviceId);
      }
    }
  }

  private applyExtrasSendVolume(deviceId: string): void {
    if (!deviceId) {
      this.setExtrasSendVolume(1);
      return;
    }
    this.setExtrasSendVolume(audioEngine.getExternalMuted() ? 0 : audioEngine.getExternalVolume());
  }

  private async logExtrasPublishStats(): Promise<void> {
    if (this.extrasStatsLogged) return;
    this.extrasStatsLogged = true;
    // Give the encoder a moment before sampling.
    await new Promise((r) => setTimeout(r, 400));
    const stats = this.sampleSendStats();
    const extras = stats.find((s) => s.kind === 'extras');
    void this.logAgora(
      'agora_extras_stats',
      !!(extras && extras.sendBitrate > 0),
      'stats',
      extras
        ? `bitrate=${extras.sendBitrate};vol=${extras.sendVolumeLevel};muted=${extras.muted ? 1 : 0}`
        : 'no_extras',
    );
    if (extras && extras.sendBitrate <= 0 && extras.sendVolumeLevel <= 0) {
      // Soft signal — live gate (task step 3) needs owner confirmation via Connection status.
      if (this.customTrackSends == null) this.customTrackSends = false;
    }
  }

  /** Switch mic publish between raw SDK track and processed custom (G-20). */
  public syncVoiceEffectPublish(): Promise<void> {
    return this.publishGate.run(() => this.syncVoiceEffectExclusive());
  }

  private async syncVoiceEffectExclusive(): Promise<void> {
    if (!this.client || !this.isJoined || !this.isSpeaker || !this.localAudioTrack) return;
    const effect = audioEngine.getBroadcastEffect();
    const plan = voicePublishPlan({
      effect,
      musicMode: audioEngine.getIsMusicMode(),
      customTrackSends: this.customTrackSends === true,
    });
    if (plan === 'raw-mic') {
      if (this.processedVoiceTrack) {
        await this.republishExclusive(audioEngine.getIsMusicMode());
      }
      return;
    }
    // processed-custom: effect chain → custom track; keep raw mic object muted for signalling.
    try {
      const AgoraRTC = await this.loadSdk();
      const ctx = await audioEngine.ensureAudioContextRunning();
      const processed = audioEngine.getProcessedVoiceTrack();
      if (!processed || processed.readyState !== 'live') return;
      if (this.processedVoiceTrack) {
        try {
          await this.client.unpublish([this.processedVoiceTrack]);
        } catch {
          // ignore
        }
        try {
          this.processedVoiceTrack.stop();
          this.processedVoiceTrack.close();
        } catch {
          // ignore
        }
        this.processedVoiceTrack = null;
      }
      const profile = agoraMicProfile(audioEngine.getIsMusicMode());
      this.processedVoiceTrack = AgoraRTC.createCustomAudioTrack({
        mediaStreamTrack: processed,
        encoderConfig: profile.encoderConfig,
      });
      await this.localAudioTrack.setEnabled(false);
      if (audioEngine.getIsMuted()) await this.processedVoiceTrack.setMuted(true);
      await this.client.publish([this.processedVoiceTrack]);
      console.log('[AgoraRTC] published processed voice', effect, `ctx=${ctx.state}`);
      await this.syncAiNoiseProcessor();
    } catch (err) {
      console.warn('[AgoraRTC] processed voice publish failed:', this.formatAgoraError(err));
      try {
        await this.localAudioTrack.setEnabled(true);
      } catch {
        // ignore
      }
    }
  }

  public extrasIsLive(): boolean {
    return !!this.extrasAudioTrack;
  }

  public setExtrasSendVolume(gain: number): void {
    if (!this.extrasAudioTrack) return;
    const volume = Math.max(0, Math.min(100, Math.round(gain * 100)));
    try {
      this.extrasAudioTrack.setVolume(volume);
    } catch {
      // older SDK
    }
    try {
      void this.extrasAudioTrack.setMuted(volume <= 0);
    } catch {
      // ignore
    }
  }

  private async unpublishExtrasOnly(): Promise<void> {
    if (this.client && this.extrasAudioTrack) {
      try {
        await this.client.unpublish([this.extrasAudioTrack]);
      } catch {
        // never published
      }
    }
    this.closeExtrasTrack();
  }

  private closeExtrasTrack(): void {
    this.clearExtrasSilenceTimer();
    if (this.extrasAudioTrack) {
      try {
        this.extrasAudioTrack.stop();
        this.extrasAudioTrack.close();
      } catch {
        // ignore
      }
      this.extrasAudioTrack = null;
    }
    this.extrasDeviceId = '';
    this.extrasMusicMode = false;
  }

  private closeProcessedVoiceTrack(): void {
    if (this.processedVoiceTrack) {
      try {
        this.processedVoiceTrack.stop();
        this.processedVoiceTrack.close();
      } catch {
        // ignore
      }
      this.processedVoiceTrack = null;
    }
  }

  private async unpublishLocal(): Promise<void> {
    const voice = this.processedVoiceTrack ?? this.localAudioTrack;
    const tracks = agoraPublishTracks(voice, this.extrasAudioTrack);
    if (this.client && tracks.length > 0) {
      try {
        await this.client.unpublish(tracks);
      } catch {
        // Track was never published.
      }
    }
    this.closeProcessedVoiceTrack();
    await this.teardownDenoiserPipe();
    if (this.localAudioTrack) {
      this.localAudioTrack.stop();
      this.localAudioTrack.close();
      this.localAudioTrack = null;
    }
    this.closeExtrasTrack();
    if (this.publishedClone) {
      this.publishedClone.stop();
      this.publishedClone = null;
    }
  }

  public async leave(): Promise<void> {
    return this.sessionGate.run(() => this.leaveExclusive());
  }

  private async leaveExclusive(): Promise<void> {
    try {
      // Queued publish work must not reopen the mic while leaving.
      this.leaving = true;
      await this.publishGate.run(async () => {
        this.isSpeaker = false;
        await this.unpublishLocal();
      });
    } catch (err) {
      console.warn('[AgoraRTC] Unpublish on leave failed:', err);
    }
    // Drop adopted Agora mic from the local graph (track already closed above).
    audioEngine.stopMicrophone();
    audioEngine.clearRemoteTracks();
    this.liveRemoteUids.clear();

    if (this.client && this.isJoined) {
      try {
        await this.client.leave();
      } catch (err) {
        console.warn('[AgoraRTC] Channel leave failed:', err);
      }
    }
    this.stopSpeakingSampler();
    this.leaving = false;
    this.micRecoveries = 0;
    this.lastMicRecoveryAt = 0;
    this.isJoined = false;
    this.isSpeaker = false;
    this.joinedUid = null;
    this.currentChannel = null;
    this.nativeMuteSignalling = false;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.joinedAtMs = 0;
    this.onReconnectingCallbacks.forEach((cb) => cb(false));
    audioEngine.onExternalSendLevel = null;
  }

  public isInChannel(): boolean {
    return this.isJoined && this.isSpeaker;
  }

  public setNativeMuteSignalling(enabled: boolean): void {
    this.nativeMuteSignalling = enabled;
  }

  public async setMuted(muted: boolean): Promise<void> {
    const track = this.processedVoiceTrack ?? this.localAudioTrack;
    if (!track) return;
    try {
      // Mute the published voice track (raw or processed). Keep raw object for signalling.
      await track.setMuted(muted);
      if (this.processedVoiceTrack && this.localAudioTrack) {
        try {
          await this.localAudioTrack.setMuted(muted);
        } catch {
          // signalling best-effort
        }
      }
      console.log(
        `[AgoraRTC] local track muted=${muted}`,
        `nativeSignalling=${this.nativeMuteSignalling}`,
        `processed=${this.processedVoiceTrack ? 'yes' : 'no'}`,
        `enabled=${track.getMediaStreamTrack().enabled}`,
      );
    } catch (err) {
      console.warn('[AgoraRTC] Track mute failed:', err);
    }
  }

  private emitRemoteMute(uid: string | number, muted: boolean | null): void {
    if (muted == null) return;
    if (muted) this.liveRemoteUids.delete(String(uid));
    else this.liveRemoteUids.add(String(uid));
    const report: RemoteMuteReport = { uid, muted };
    this.onRemoteMuteCallbacks.forEach((cb) => cb(report));
  }

  public onVolumeLevels(cb: (speakers: { uid: string | number; level: number }[]) => void): () => void {
    this.onSpeakerVolumeCallbacks.push(cb);
    return () => {
      this.onSpeakerVolumeCallbacks = this.onSpeakerVolumeCallbacks.filter((c) => c !== cb);
    };
  }

  /** Diff-only speaking ring updates (24.5). */
  public onSpeakingChanges(cb: (changes: Array<{ uid: string; speaking: boolean }>) => void): () => void {
    this.onSpeakingChangeCallbacks.push(cb);
    return () => {
      this.onSpeakingChangeCallbacks = this.onSpeakingChangeCallbacks.filter((c) => c !== cb);
    };
  }

  public onRemoteMute(cb: (report: RemoteMuteReport) => void): () => void {
    this.onRemoteMuteCallbacks.push(cb);
    return () => {
      this.onRemoteMuteCallbacks = this.onRemoteMuteCallbacks.filter((c) => c !== cb);
    };
  }

  public onConnectionProblem(cb: (info: AgoraConnectionProblem) => void): () => void {
    this.onConnectionProblemCallbacks.push(cb);
    return () => {
      this.onConnectionProblemCallbacks = this.onConnectionProblemCallbacks.filter((c) => c !== cb);
    };
  }

  public onReconnecting(cb: (reconnecting: boolean) => void): () => void {
    this.onReconnectingCallbacks.push(cb);
    return () => {
      this.onReconnectingCallbacks = this.onReconnectingCallbacks.filter((c) => c !== cb);
    };
  }

  public onNeedRejoin(cb: (info: { freshToken: boolean; delayMs: number; kind: AgoraErrorKind }) => void): () => void {
    this.onNeedRejoinCallbacks.push(cb);
    return () => {
      this.onNeedRejoinCallbacks = this.onNeedRejoinCallbacks.filter((c) => c !== cb);
    };
  }

  public onTokenWillExpire(cb: () => void): () => void {
    this.onTokenWillExpireCallbacks.push(cb);
    return () => {
      this.onTokenWillExpireCallbacks = this.onTokenWillExpireCallbacks.filter((c) => c !== cb);
    };
  }

  public onTokenDidExpire(cb: () => void): () => void {
    this.onTokenDidExpireCallbacks.push(cb);
    return () => {
      this.onTokenDidExpireCallbacks = this.onTokenDidExpireCallbacks.filter((c) => c !== cb);
    };
  }

  /** Renew the Agora RTC token in-place (24.3). */
  public async renewToken(token: string): Promise<boolean> {
    if (!this.client || !this.isJoined || !token) return false;
    try {
      await this.client.renewToken(token);
      void this.logAgora('agora_token_renew', true, 'token', `tokenLen=${token.length}`);
      return true;
    } catch (err) {
      console.warn('[AgoraRTC] renewToken failed:', this.formatAgoraError(err));
      void this.logAgora('agora_token_renew', false, 'token', 'renew_failed');
      return false;
    }
  }

  public getNetworkQuality(): { uplink: number; downlink: number } {
    return { ...this.networkQuality };
  }

  /** Snapshot for Settings › Connection status (numbers only). */
  public getRtcSnapshot(): {
    rtt: number;
    sendBitrate: number;
    recvBitrate: number;
    duration: number;
    remotes: Array<{ uid: string; packetLoss: number; delay: number }>;
  } | null {
    if (!this.client || !this.isJoined) return null;
    let rtt = 0;
    let sendBitrate = 0;
    let recvBitrate = 0;
    let duration = 0;
    try {
      const rtc = this.client.getRTCStats() as {
        RTT?: number;
        OutgoingAvailableBandwidth?: number;
        Duration?: number;
      };
      rtt = Number(rtc?.RTT ?? 0);
      duration = Number(rtc?.Duration ?? 0);
    } catch {
      // ignore
    }
    try {
      const local = this.client.getLocalAudioStats() as { sendBitrate?: number };
      sendBitrate = Number(local?.sendBitrate ?? 0);
    } catch {
      // ignore
    }
    const remotes: Array<{ uid: string; packetLoss: number; delay: number }> = [];
    try {
      const remoteStats = this.client.getRemoteAudioStats() as Record<string, {
        packetLossRate?: number;
        end2EndDelay?: number;
        receiveBitrate?: number;
      }>;
      for (const [uid, s] of Object.entries(remoteStats || {})) {
        recvBitrate += Number(s?.receiveBitrate ?? 0);
        remotes.push({
          uid: String(uid),
          packetLoss: Number(s?.packetLossRate ?? 0),
          delay: Number(s?.end2EndDelay ?? 0),
        });
      }
    } catch {
      // ignore
    }
    return { rtt, sendBitrate, recvBitrate, duration, remotes };
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleConnectionDrop(
    kind: AgoraErrorKind,
    policy: ReconnectPolicy,
    code: string,
  ): void {
    if (policy.action === 'none' || policy.action === 'stop') {
      this.clearReconnectTimer();
      if (kind === 'network-block' && /CAN_NOT_GET_GATEWAY_SERVER|WS_ERR|WS_ABORT/i.test(code)) {
        this.gatewayFailCount += 1;
      }
      return;
    }
    this.onReconnectingCallbacks.forEach((cb) => cb(true));
    const freshToken = policy.action === 'fresh-token-rejoin';
    const attempt = this.reconnectAttempt;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectAttempt = attempt + 1;
      this.onNeedRejoinCallbacks.forEach((cb) => cb({
        freshToken,
        delayMs: policy.delayMs,
        kind,
      }));
    }, policy.delayMs);
  }

  /** Enable Agora cloud proxy after gateway failures (24.2). */
  public enableCloudProxyIfNeeded(code?: string): boolean {
    const gateway = code ? /CAN_NOT_GET_GATEWAY_SERVER/i.test(code) : false;
    if (!gateway && this.gatewayFailCount < 2) return false;
    if (this.cloudProxyEnabled || !this.client) return this.cloudProxyEnabled;
    try {
      // Mode 3 = Force UDP and TCP (Agora cloud proxy).
      this.client.startProxyServer(3);
      this.cloudProxyEnabled = true;
      void this.logAgora('agora_cloud_proxy', true, 'proxy', 'is-using-cloud-proxy=1');
      console.warn('[AgoraRTC] cloud proxy enabled');
      return true;
    } catch (err) {
      console.warn('[AgoraRTC] cloud proxy failed:', this.formatAgoraError(err));
      return false;
    }
  }

  /** Remote uids currently sending audio; null while not connected. */
  public getLiveRemoteUids(): ReadonlySet<string> | null {
    return this.isJoined ? this.liveRemoteUids : null;
  }

  public getIsJoined(): boolean {
    return this.isJoined;
  }

  public getCurrentChannel(): string | null {
    return this.currentChannel;
  }

  public getIsSpeaker(): boolean {
    return this.isSpeaker;
  }
}

export const agoraVoice = new AgoraVoiceEngine();
