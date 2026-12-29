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
  PAD_PUBLISH_WAIT_MS,
  PADS_IDLE_MS,
  padsTrackAllowed,
  sendLevelChanges,
  sendLevelFor,
  stepVoiceProbe,
  VOICE_PROBE_SAMPLE_MS,
  voicePublishPlan,
  type SendLevel,
  type VoiceProbe,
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
import { ExclusiveAsync, raceWithTimeout } from './agoraLifecycle';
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

export type SystemAudioProblem = 'echo' | 'failed';

export type AgoraSendStat = {
  kind: 'mic' | 'external' | 'pads';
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
  /** VB-Cable / system audio. The SDK mixes it with the mic and pads tracks. */
  private externalTrack: ILocalAudioTrack | null = null;
  private externalDeviceId = '';
  private externalMusicMode = false;
  private externalIsCustom = false;
  /** Pre-gain capture, which still reports the device's real settings. */
  private externalCapture: MediaStreamTrack | null = null;
  private micCapture: MediaStreamTrack | null = null;
  private externalSendLevel: SendLevel | null = null;
  /** Soundboard only. */
  private padsTrack: ILocalAudioTrack | null = null;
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
  private padsIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private processedVoiceTrack: ILocalAudioTrack | null = null;
  private voiceProbeTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudProxyEnabled = false;
  private gatewayFailCount = 0;
  private networkQualityAt = 0;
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
  private onSystemAudioProblemCallbacks: ((reason: SystemAudioProblem) => void)[] = [];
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
      await this.unpublishLocal({ keepPads: true });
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
    await this.recheckSystemAudio();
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

  /** True once custom tracks were measured sending nothing. */
  public customTracksFailed(): boolean {
    return this.customTrackSends === false;
  }

  /** Connection status: extras sent within the last 3 s. */
  public extrasSendingRecently(): boolean {
    return this.extrasSendingSeenAt > 0 && Date.now() - this.extrasSendingSeenAt < 3000;
  }

  public getSendStats(): AgoraSendStat[] {
    const out: AgoraSendStat[] = [];
    const push = (kind: AgoraSendStat['kind'], track: ILocalAudioTrack | null) => {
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
      out.push({ kind, sendBitrate, sendVolumeLevel, muted: track.muted === true });
    };
    push('mic', this.processedVoiceTrack ?? this.localAudioTrack);
    push('external', this.externalTrack);
    push('pads', this.padsTrack);
    return out;
  }

  /** Sample send stats; update G-21 flag and extrasSendingRecently. */
  public sampleSendStats(): AgoraSendStat[] {
    const stats = this.getSendStats();
    for (const stat of stats) {
      if (stat.kind === 'mic' || stat.sendBitrate <= 0 || stat.sendVolumeLevel <= 0) continue;
      this.extrasSendingSeenAt = Date.now();
      const custom = stat.kind === 'pads' ? this.padsTrack : this.externalIsCustom ? this.externalTrack : null;
      // Mixed tracks share one set of SDK stats, so this track must carry audio itself.
      if (custom && this.customTrackSends !== true && this.trackLevel(custom) > 0) {
        this.markCustomTrackSends(stat);
      }
    }
    return stats;
  }

  private markCustomTrackSends(stat: { sendBitrate: number; sendVolumeLevel: number }): void {
    this.customTrackSends = true;
    console.log('[AgoraRTC] custom track sending', {
      sendBitrate: stat.sendBitrate,
      sendVolumeLevel: stat.sendVolumeLevel,
    });
  }

  private trackLevel(track: ILocalAudioTrack): number {
    try {
      return track.getVolumeLevel();
    } catch {
      return 0;
    }
  }

  private clearPadsIdleTimer(): void {
    if (this.padsIdleTimer) {
      clearTimeout(this.padsIdleTimer);
      this.padsIdleTimer = null;
    }
  }

  /** Drop the pads track after 60 s without any playing sound. */
  private armPadsIdleTimer(): void {
    this.clearPadsIdleTimer();
    if (!this.padsTrack || audioEngine.hasActiveSounds()) return;
    this.padsIdleTimer = setTimeout(() => {
      this.padsIdleTimer = null;
      void this.publishGate.run(async () => {
        if (audioEngine.hasActiveSounds() || this.padsIdleTimer) return;
        await this.unpublishPads();
        console.log('[AgoraRTC] pads track unpublished after 60s silence');
      });
    }, PADS_IDLE_MS);
  }

  /**
   * Lazily publish the pads track before a pad plays (G-19). Resolves false when
   * the track is unavailable or slower than PAD_PUBLISH_WAIT_MS; never rejects.
   */
  public preparePadPlay(): Promise<boolean> {
    if (!this.client || !this.isJoined || !this.isSpeaker) return Promise.resolve(false);
    this.clearPadsIdleTimer();
    const ready = this.publishGate.run(() => this.ensurePadsPublishedExclusive()).catch((err) => {
      console.warn('[AgoraRTC] pads publish failed:', this.formatAgoraError(err));
      return false;
    });
    return raceWithTimeout(ready, PAD_PUBLISH_WAIT_MS, false);
  }

  private async ensurePadsPublishedExclusive(): Promise<boolean> {
    if (!this.client || !this.isJoined) return false;
    if (!padsTrackAllowed({ isSpeaker: this.isSpeaker, padsLoaded: audioEngine.soundEffects.length > 0 })) return false;
    if (this.padsTrack) {
      this.armPadsIdleTimer();
      return true;
    }
    const AgoraRTC = await this.loadSdk();
    await this.ensureRunningContext();
    const media = audioEngine.getBroadcastExtrasTrack();
    if (!media || media.readyState !== 'live') return false;
    const track = AgoraRTC.createCustomAudioTrack({
      mediaStreamTrack: media,
      encoderConfig: agoraExtrasProfile(audioEngine.getIsMusicMode()).encoderConfig,
    });
    try {
      await this.client.publish([track]);
    } catch (err) {
      this.closeTrack(track);
      throw err;
    }
    this.padsTrack = track;
    audioEngine.onSoundsActive = (active) => {
      if (active) this.clearPadsIdleTimer();
      else this.armPadsIdleTimer();
    };
    // Covers a publish that finished after its pad already ended.
    this.armPadsIdleTimer();
    console.log('[AgoraRTC] published pads track');
    void this.logPublishStats('pads');
    return true;
  }

  private async unpublishPads(): Promise<void> {
    this.clearPadsIdleTimer();
    const track = this.padsTrack;
    this.padsTrack = null;
    if (track) await this.dropTrack(track);
  }

  private async ensureRunningContext(): Promise<void> {
    const ctx = await audioEngine.ensureAudioContextRunning();
    void this.logAgora('agora_extras_ctx', ctx.state === 'running', 'ctx', `state=${ctx.state};sr=${ctx.sampleRate}`);
  }

  private async dropTrack(track: ILocalAudioTrack): Promise<void> {
    try {
      await this.client?.unpublish([track]);
    } catch {
      // never published
    }
    this.closeTrack(track);
  }

  private closeTrack(track: ILocalAudioTrack): void {
    try {
      track.stop();
      track.close();
    } catch {
      // already closed
    }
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
        this.networkQualityAt = Date.now();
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
        if (this.localAudioTrack) await this.unpublishLocal({ keepPads: true });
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
    // A playing pad keeps its track across the profile change.
    await this.unpublishLocal({ keepPads: true });
    await this.publishBroadcastExclusive(isMusicMode, { alreadyLive: true });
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
    this.micCapture = track.getMediaStreamTrack();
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
    if (audioEngine.getIsMuted() !== startMuted) {
      await this.setMuted(audioEngine.getIsMuted());
    }
    if (audioEngine.getExternalDeviceId()) {
      await this.ensureExternalPublishedExclusive(true);
    }
    console.log(
      '[AgoraRTC] published createMicrophoneAudioTrack',
      `readyState=${media.readyState}`,
      `enabled=${media.enabled}`,
      `music=${isMusicMode ? 'on' : 'off'}`,
      `encoder=${micProfile.encoderConfig}`,
      `AEC=${micProfile.AEC}`,
      `external=${this.externalTrack ? 'yes' : 'no'}`,
    );
    await this.syncVoiceEffectExclusive();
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

  /** Publish the external source: VB-Cable (SDK capture) or system audio (custom track). */
  public ensureExternalPublished(): Promise<boolean> {
    return this.publishGate.run(() => this.ensureExternalPublishedExclusive());
  }

  /** `report` tells the app about a system audio failure the caller will not handle. */
  private async ensureExternalPublishedExclusive(report = false): Promise<boolean> {
    if (!this.client || !this.isJoined || !this.isSpeaker) return false;
    const deviceId = audioEngine.getExternalDeviceId();
    const mode = extrasCaptureModeFor({
      deviceId,
      systemId: SYSTEM_AUDIO_DEVICE_ID,
      padsLoaded: false,
      isSpeaker: this.isSpeaker,
    });
    if (mode === 'none') {
      await this.unpublishExternal();
      return false;
    }
    const isMusicMode = audioEngine.getIsMusicMode();
    if (!extrasNeedRepublish({
      haveTrack: !!this.externalTrack,
      deviceId,
      publishedDeviceId: this.externalDeviceId,
      musicMode: isMusicMode,
      publishedMusicMode: this.externalMusicMode,
    })) {
      this.setExternalSendVolume(audioEngine.getExternalSendLevel());
      return true;
    }
    await this.unpublishExternal();
    const AgoraRTC = await this.loadSdk();
    const profile = agoraExtrasProfile(isMusicMode);
    audioEngine.onExternalSendLevel = (gain) => {
      this.setExternalSendVolume(gain);
    };
    try {
      if (mode === 'agora-mic') {
        audioEngine.releaseExternal();
        const track = await AgoraRTC.createMicrophoneAudioTrack({
          microphoneId: deviceId,
          encoderConfig: profile.encoderConfig,
          AEC: profile.AEC,
          ANS: profile.ANS,
          AGC: profile.AGC,
        });
        this.externalTrack = track;
        this.externalCapture = track.getMediaStreamTrack();
        // Apply gain first so the adopted track is the post-gain one.
        this.setExternalSendVolume(audioEngine.getExternalMuted() ? 0 : audioEngine.getExternalVolume());
        audioEngine.adoptExternalTrack(track.getMediaStreamTrack());
      } else {
        if (!await audioEngine.canCaptureSystemAudio()) {
          this.failSystemAudio('echo', report);
          return false;
        }
        await this.ensureRunningContext();
        if (audioEngine.lastExternalCapture !== 'system' || !audioEngine.isExternalActive()) {
          if (!await audioEngine.startExternal(deviceId)) {
            this.failSystemAudio('failed', report);
            return false;
          }
        }
        const media = audioEngine.getExternalMediaTrack();
        if (!media) {
          this.failSystemAudio('failed', report);
          return false;
        }
        // The SDK mutes and stops what it is given; a clone keeps the capture intact.
        this.externalTrack = AgoraRTC.createCustomAudioTrack({
          mediaStreamTrack: media.clone(),
          encoderConfig: profile.encoderConfig,
        });
        this.externalCapture = media;
        this.externalIsCustom = true;
        this.setExternalSendVolume(audioEngine.getExternalSendLevel());
      }
      await this.client.publish([this.externalTrack]);
      this.externalDeviceId = deviceId;
      this.externalMusicMode = isMusicMode;
      console.log('[AgoraRTC] published external', mode, profile.encoderConfig);
      void this.logPublishStats('external');
      return true;
    } catch (err) {
      console.warn('[AgoraRTC] external publish failed:', this.formatAgoraError(err));
      this.closeExternalTrack();
      if (mode === 'agora-mic') {
        await audioEngine.startExternal(deviceId);
      } else {
        this.failSystemAudio('failed', report);
      }
      return false;
    }
  }

  private failSystemAudio(reason: SystemAudioProblem, report: boolean): void {
    audioEngine.releaseExternal();
    audioEngine.setExternalDeviceId('');
    if (report) this.onSystemAudioProblemCallbacks.forEach((cb) => cb(reason));
  }

  public onSystemAudioProblem(cb: (reason: SystemAudioProblem) => void): () => void {
    this.onSystemAudioProblemCallbacks.push(cb);
    return () => {
      this.onSystemAudioProblemCallbacks = this.onSystemAudioProblemCallbacks.filter((entry) => entry !== cb);
    };
  }

  /** Re-check the echo guard after the output device changed. */
  public recheckSystemAudio(): Promise<void> {
    return this.publishGate.run(async () => {
      if (audioEngine.getExternalDeviceId() !== SYSTEM_AUDIO_DEVICE_ID) return;
      if (!this.externalTrack && !audioEngine.isExternalActive()) return;
      if (await audioEngine.canCaptureSystemAudio()) return;
      await this.unpublishExternal();
      this.failSystemAudio('echo', true);
    });
  }

  private async logPublishStats(kind: 'external' | 'pads'): Promise<void> {
    // The SDK computes bitrate from two samples about 1 s apart.
    await new Promise((r) => {
      const timer = setTimeout(r, 2500);
      (timer as { unref?: () => void }).unref?.();
    });
    const stat = this.sampleSendStats().find((s) => s.kind === kind);
    if (!stat) return;
    void this.logAgora(
      'agora_extras_stats',
      stat.sendBitrate > 0,
      'stats',
      `${kind};bitrate=${stat.sendBitrate};vol=${stat.sendVolumeLevel};muted=${stat.muted ? 1 : 0}`,
    );
  }

  /** Switch mic publish between raw SDK track and processed custom (G-20). */
  public syncVoiceEffectPublish(): Promise<void> {
    return this.publishGate.run(() => this.syncVoiceEffectExclusive());
  }

  private async syncVoiceEffectExclusive(): Promise<void> {
    const client = this.client;
    const raw = this.localAudioTrack;
    if (!client || !this.isJoined || !this.isSpeaker || !raw) return;
    const effect = audioEngine.getBroadcastEffect();
    const plan = voicePublishPlan({
      effect,
      musicMode: audioEngine.getIsMusicMode(),
      customTrackSends: this.customTrackSends,
    });
    if (plan === 'raw-mic') {
      if (this.processedVoiceTrack) await this.restoreRawVoice(client, raw);
      return;
    }
    // The effect chain feeds the same destination, so a published track just carries on.
    if (this.processedVoiceTrack) return;
    try {
      const AgoraRTC = await this.loadSdk();
      const ctx = await audioEngine.ensureAudioContextRunning();
      const media = audioEngine.getProcessedVoiceTrack();
      if (!media || media.readyState !== 'live') return;
      const track = AgoraRTC.createCustomAudioTrack({
        mediaStreamTrack: media,
        encoderConfig: agoraMicProfile(this.publishedMusicMode).encoderConfig,
      });
      this.processedVoiceTrack = track;
      // setEnabled(false) would stop capture; unpublishing keeps the raw mic feeding the effect.
      await client.unpublish([raw]);
      await this.applyVoiceMute();
      await client.publish([track]);
      await this.applyVoiceMute();
      console.log('[AgoraRTC] published processed voice', effect, `ctx=${ctx.state}`);
      if (this.customTrackSends === null) this.startVoiceProbe(raw, track);
      await this.syncAiNoiseProcessor();
    } catch (err) {
      console.warn('[AgoraRTC] processed voice publish failed:', this.formatAgoraError(err));
      await this.restoreRawVoice(client, raw);
    }
  }

  private async applyVoiceMute(): Promise<void> {
    const muted = audioEngine.getIsMuted();
    for (const track of [this.processedVoiceTrack, this.localAudioTrack]) {
      if (track && track.muted !== muted) await track.setMuted(muted);
    }
  }

  private async restoreRawVoice(client: IAgoraRTCClient, raw: ILocalAudioTrack): Promise<void> {
    const processed = this.processedVoiceTrack;
    this.stopVoiceProbe();
    this.processedVoiceTrack = null;
    if (processed) await this.dropTrack(processed);
    try {
      await this.applyVoiceMute();
      await client.publish([raw]);
      await this.applyVoiceMute();
    } catch (err) {
      console.warn('[AgoraRTC] raw voice restore failed:', this.formatAgoraError(err));
      // Drop the track so the next unmute publishes a fresh one.
      await this.teardownDenoiserPipe();
      this.localAudioTrack = null;
      this.closeTrack(raw);
      audioEngine.stopMicrophone();
      audioEngine.setMuted(true);
      this.onMicLostCallbacks.forEach((cb) => cb());
      return;
    }
    await this.syncAiNoiseProcessor();
  }

  /** Measure whether the processed track sends, counting only unmuted speech. */
  private startVoiceProbe(raw: ILocalAudioTrack, track: ILocalAudioTrack): void {
    this.stopVoiceProbe();
    let probe: VoiceProbe = { misses: 0, verdict: null };
    this.voiceProbeTimer = setInterval(() => {
      if (this.customTrackSends !== null) {
        this.stopVoiceProbe();
        return;
      }
      let sendBitrate = 0;
      let sendVolumeLevel = 0;
      try {
        // Raw SDK values: getSendStats fills a missing send level from the local level.
        const stats = track.getStats() as { sendBitrate?: number; sendVolumeLevel?: number };
        sendBitrate = Number(stats?.sendBitrate ?? 0);
        sendVolumeLevel = Number(stats?.sendVolumeLevel ?? 0);
      } catch {
        // Counted as a miss while speaking.
      }
      probe = stepVoiceProbe(probe, {
        muted: audioEngine.getIsMuted() || track.muted,
        micLevel: this.trackLevel(raw),
        processedLevel: this.trackLevel(track),
        sendBitrate,
        sendVolumeLevel,
      });
      if (probe.verdict === null) return;
      this.stopVoiceProbe();
      void this.logAgora('agora_voice_fx_stats', probe.verdict, 'stats', `bitrate=${sendBitrate};vol=${sendVolumeLevel}`);
      if (probe.verdict) {
        this.markCustomTrackSends({ sendBitrate, sendVolumeLevel });
        return;
      }
      this.customTrackSends = false;
      console.warn('[AgoraRTC] processed voice sends nothing — back to the raw mic');
      void this.syncVoiceEffectPublish();
    }, VOICE_PROBE_SAMPLE_MS);
  }

  private stopVoiceProbe(): void {
    if (this.voiceProbeTimer) {
      clearInterval(this.voiceProbeTimer);
      this.voiceProbeTimer = null;
    }
  }

  public getExternalCaptureTrack(deviceId: string): MediaStreamTrack | null {
    if (!this.externalTrack || this.externalDeviceId !== deviceId) return null;
    return this.externalCapture?.readyState === 'live' ? this.externalCapture : null;
  }

  public getMicCaptureTrack(deviceId: string): MediaStreamTrack | null {
    if (!this.localAudioTrack || this.getActiveMicDeviceId() !== (deviceId === 'default' ? '' : deviceId)) return null;
    if (this.micCapture?.readyState === 'live') return this.micCapture;
    // After setDevice the SDK hides the new capture behind its post-gain track.
    const origin = (this.localAudioTrack as ILocalAudioTrack & { _originMediaStreamTrack?: MediaStreamTrack })
      ._originMediaStreamTrack;
    return origin?.readyState === 'live' ? origin : this.localAudioTrack.getMediaStreamTrack();
  }

  public externalIsLive(): boolean {
    return !!this.externalTrack;
  }

  public setExternalSendVolume(gain: number): void {
    const track = this.externalTrack;
    if (!track) return;
    const next = sendLevelFor(gain);
    const changes = sendLevelChanges(this.externalSendLevel, next);
    this.externalSendLevel = next;
    try {
      if (changes.volume !== undefined) track.setVolume(changes.volume);
      if (changes.muted !== undefined) {
        void track.setMuted(changes.muted).catch((err) => {
          console.warn('[AgoraRTC] external mute failed:', this.formatAgoraError(err));
        });
      }
    } catch (err) {
      console.warn('[AgoraRTC] external volume failed:', this.formatAgoraError(err));
    }
  }

  private async unpublishExternal(): Promise<void> {
    if (this.client && this.externalTrack) {
      try {
        await this.client.unpublish([this.externalTrack]);
      } catch {
        // never published
      }
    }
    this.closeExternalTrack();
  }

  private closeExternalTrack(): void {
    if (this.externalTrack) {
      this.closeTrack(this.externalTrack);
      this.externalTrack = null;
    }
    this.externalCapture = null;
    this.externalDeviceId = '';
    this.externalMusicMode = false;
    this.externalIsCustom = false;
    this.externalSendLevel = null;
  }

  private closeProcessedVoiceTrack(): void {
    this.stopVoiceProbe();
    if (this.processedVoiceTrack) {
      this.closeTrack(this.processedVoiceTrack);
      this.processedVoiceTrack = null;
    }
  }

  private async unpublishLocal(opts: { keepPads?: boolean } = {}): Promise<void> {
    const voice = this.processedVoiceTrack ?? this.localAudioTrack;
    const tracks = agoraPublishTracks(voice, this.externalTrack, opts.keepPads ? null : this.padsTrack);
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
    this.closeExternalTrack();
    if (!opts.keepPads) {
      this.clearPadsIdleTimer();
      if (this.padsTrack) this.closeTrack(this.padsTrack);
      this.padsTrack = null;
    }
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
    this.networkQualityAt = 0;
    this.isSpeaker = false;
    this.joinedUid = null;
    this.currentChannel = null;
    this.nativeMuteSignalling = false;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.joinedAtMs = 0;
    this.onReconnectingCallbacks.forEach((cb) => cb(false));
    audioEngine.onExternalSendLevel = null;
    audioEngine.onSoundsActive = null;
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
      // Mute the published voice track (raw or processed) and the raw capture behind it.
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

  /** Read-only diagnostic metrics: missing data is not a real zero. */
  public getDoctorMetrics(): { rtt: number | null; sendBitrate: number | null; uplink: number | null } {
    let rtt: number | null = null, sendBitrate: number | null = null;
    const valid = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    if (this.client && this.isJoined) {
      try { rtt = valid(this.client.getRTCStats()?.RTT); } catch { /* unavailable */ }
      try { sendBitrate = valid((this.processedVoiceTrack ?? this.localAudioTrack)?.getStats()?.sendBitrate); } catch { /* unavailable */ }
    }
    return { rtt, sendBitrate, uplink: this.isJoined && Date.now() - this.networkQualityAt < 10000 && this.networkQuality.uplink > 0 ? valid(this.networkQuality.uplink) : null };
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
