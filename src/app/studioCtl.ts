import { listenerCanSpeak } from '../api/speakerInvite.ts';
import { audioEngine } from '../audio/audioEngine.ts';
import { DiskSink } from '../audio/diskSink.ts';
import type { RecordingEvent, RecordingProblem } from '../audio/recorder.ts';
import { writeAudioPrefs } from '../audio/audioPrefs.ts';
import { eventToAccelerator, normalizeShortcuts, writeShortcuts, type ShortcutAction, type ShortcutMap } from '../shortcuts.ts';
import { adjustZoomPercent, readAppPrefs, writeAppPrefs, zoomFactorFromPercent } from './appPrefs.ts';
import { agoraVoice, type SystemAudioProblem } from '../audio/agoraVoice.ts';
import { t } from '../i18n/index.ts';
import { html } from '../ui/html.ts';
import { cancelTextPrompt, isTextPromptOpen, textPrompt } from '../ui/components/textPrompt.ts';
import { soundboardView } from '../ui/views/soundboard.ts';
import { buildChapterFileContent, chapterFilename, type RecordingChapter } from '../studio/recordingChapters.ts';
import type { ClubboxApp } from './clubboxApp.ts';
import { electronAPI } from './electronApi.ts';
import { recordingFilename } from './recordingFilename.ts';



export function setupHotkeys(this: ClubboxApp) {
    window.addEventListener('keydown', (event) => {
      if (!this.recordingShortcut || event.repeat) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
      if (event.key === 'Escape') {
        this.recordingShortcut = null;
        this.render();
        return;
      }
      const accelerator = eventToAccelerator(event);
      if (!accelerator) {
        this.showToast(t('shortcutNeedsModifier'), '⌨️');
        return;
      }
      void this.assignShortcut(this.recordingShortcut, accelerator);
    }, true);
    window.addEventListener('keydown', (e) => {
      if (this.recordingShortcut || isTextPromptOpen() || document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      if (target?.id === 'chat-input' && e.key === 'Enter') {
        e.preventDefault();
        this.sendChatMessage();
        return;
      }
      if (target?.id === 'discover-query' && e.key === 'Enter') {
        e.preventDefault();
        void this.runDiscoverSearch();
        return;
      }
      if (target?.id === 'hallway-keyword-input' && e.key === 'Enter') {
        e.preventDefault();
        this.addHallwayKeyword();
        return;
      }
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        this.openCreateModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const prefs = readAppPrefs();
        const next = adjustZoomPercent(prefs.zoomPercent, 1);
        writeAppPrefs({ ...prefs, zoomPercent: next });
        void electronAPI()?.setZoomFactor?.(zoomFactorFromPercent(next));
        if (this.currentTab === 'settings') this.render();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        const prefs = readAppPrefs();
        const next = adjustZoomPercent(prefs.zoomPercent, -1);
        writeAppPrefs({ ...prefs, zoomPercent: next });
        void electronAPI()?.setZoomFactor?.(zoomFactorFromPercent(next));
        if (this.currentTab === 'settings') this.render();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        const prefs = readAppPrefs();
        writeAppPrefs({ ...prefs, zoomPercent: 100 });
        void electronAPI()?.setZoomFactor?.(1);
        if (this.currentTab === 'settings') this.render();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat) return;
        if (!this.isMeSpeaker()) {
          this.showToast(t('inAudience'), '🎙️');
          return;
        }
        this.toggleMute();
      } else if ((e.key === 'h' || e.key === 'H') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) void this.toggleHandRaise();
      } else if ((e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        audioEngine.stopAllSounds();
        this.showToast(t('soundsStopped'), '⏹');
      } else if ((e.key === 't' || e.key === 'T') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void addChapter(this);
      } else if ((e.key === 's' || e.key === 'S') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!this.currentChannel) return;
        const field = document.getElementById('audience-search') as HTMLInputElement | null;
        if (field) {
          field.focus();
          field.select();
        }
      } else if (e.key === 'r' || e.key === 'R') {
        this.toggleRecording();
      } else if (e.key === 'c' || e.key === 'C') {
        void this.saveClip();
      } else if ((e.key === 'p' || e.key === 'P') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.refreshStageManual();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const fx = audioEngine.soundEffects.find((item) => item.hotkey === e.key);
        if (fx) {
          if (!this.currentChannel || !this.isMeSpeaker()) return;
          e.preventDefault();
          void playPad(this, fx.id);
        }
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        this.goBack();
      }
    });
  }

export function handleGlobalShortcut(this: ClubboxApp, action: string) : void {
    if (action === 'mute') {
      this.toggleMute();
      return;
    }
    if (action === 'clip') {
      void this.saveClip();
      return;
    }
    if (action === 'raiseHand') {
      void this.toggleHandRaise();
      return;
    }
    if (action === 'acceptInvite') {
      void this.acceptSpeakerInvite();
      return;
    }
    if (action === 'declineInvite') {
      void this.declineSpeakerInvite();
      return;
    }
    const pad = /^pad([1-9])$/.exec(action);
    if (!pad) return;
    const fx = audioEngine.soundEffects.find((item) => item.hotkey === pad[1]);
    if (!fx) return;
    void playPad(this, fx.id);
  }

export function updateVuMeter(this: ClubboxApp, vol: number) {
    const fill = document.getElementById('vu-meter-fill');
    if (fill) {
      const level = audioEngine.getIsMuted() ? 0 : Math.max(0, Math.min(1, vol));
      fill.style.width = `${Math.round(level * 100)}%`;
    }

    const mySpeakerCard = document.querySelector('.speaker-card.me-speaker');
    if (mySpeakerCard) {
      if (vol > 0.12 && !audioEngine.getIsMuted()) {
        mySpeakerCard.classList.add('speaking');
      } else {
        mySpeakerCard.classList.remove('speaking');
      }
    }
  }

const CHAPTER_PROMPT = 'chapter';

async function addChapter(app: ClubboxApp): Promise<void> {
  if (audioEngine.getRecorderState() !== 'recording') return;
  const chapters = app.recordingChapters as RecordingChapter[];
  const atSec = audioEngine.getRecordingSeconds();
  const title = (await textPrompt({ title: t('chapterTitlePrompt'), owner: CHAPTER_PROMPT }))?.trim();
  if (!title || audioEngine.getRecorderState() !== 'recording' || app.recordingChapters !== chapters) return;
  chapters.push({ atSec, title });
  audioEngine.saveRecordingChapters(buildChapterFileContent(chapters));
}

/** The desktop app streams recordings to disk; the browser build keeps downloading them. */
export function setupDiskRecording(app: ClubboxApp): void {
  const api = electronAPI();
  if (!api?.recordingStart || !api.recordingAppend || !api.recordingChapters || !api.recordingFinish) return;
  const disk = {
    recordingStart: api.recordingStart,
    recordingAppend: api.recordingAppend,
    recordingChapters: api.recordingChapters,
    recordingFinish: api.recordingFinish,
  };
  audioEngine.setRecordingSink((onFailure) => new DiskSink(disk, onFailure));
  void api.recordingRecovered?.().then((reply) => {
    const count = reply?.names?.length ?? 0;
    if (count > 0) app.showToast(t('recordingsRecovered', { count }), '💾');
  }).catch(() => undefined);
}

export async function openRecordingsFolder(app: ClubboxApp): Promise<void> {
  const reply = await electronAPI()?.openRecordingsFolder?.().catch(() => null);
  if (reply?.ok) return;
  app.showToast(t(reply?.reason === 'missing' ? 'recordingsFolderEmpty' : 'somethingWrong'), '📁');
}

function recordingProblemText(problem: RecordingProblem): string {
  switch (problem) {
    case 'start':
      return t('recordingStartFailed');
    case 'storage':
      return t('recordingStorageFailed');
    case 'write':
      return t('recordingWriteFailed');
    case 'recorder':
      return t('recordingInterrupted');
    case 'timeout':
      return t('recordingStopTimeout');
    default: {
      const unreachable: never = problem;
      return unreachable;
    }
  }
}

function download(href: string, name: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
}

export function handleRecordingEvent(this: ClubboxApp, event: RecordingEvent): void {
  switch (event.type) {
    case 'error':
      this.showToast(recordingProblemText(event.problem), '⚠️');
      return;
    case 'started':
      this.recordingChapters = [];
      audioEngine.saveRecordingChapters(buildChapterFileContent([]));
      this.recordTimerInterval = window.setInterval(() => {
        const total = audioEngine.getRecordingSeconds();
        const mins = Math.floor(total / 60).toString().padStart(2, '0');
        const secs = (total % 60).toString().padStart(2, '0');
        const live = document.getElementById('record-timer');
        if (live) {
          live.hidden = false;
          live.textContent = `${mins}:${secs}`;
        }
      }, 1000);
      this.showToast(t('recordingStarted'), '🔴');
      document.getElementById('recording-badge')?.removeAttribute('hidden');
      this.syncRecBanner();
      this.renderCockpit();
      return;
    case 'stopped': {
      cancelTextPrompt(CHAPTER_PROMPT);
      if (this.recordTimerInterval) {
        clearInterval(this.recordTimerInterval);
        this.recordTimerInterval = null;
      }
      document.getElementById('recording-badge')?.setAttribute('hidden', '');
      this.syncRecBanner();
      this.renderCockpit();

      if (event.output.savedName) this.showToast(t('recordingSavedToDisk'), '💾');
      if (event.output.blobUrl) {
        this.showToast(t('recordingReady'), '💾');
        const recName = event.name || recordingFilename(this.currentChannel?.topic);
        download(event.output.blobUrl, recName);
        const chapterBody = buildChapterFileContent(this.recordingChapters as RecordingChapter[]);
        const chapterUrl = URL.createObjectURL(new Blob([chapterBody], { type: 'text/plain;charset=utf-8' }));
        download(chapterUrl, chapterFilename(recName));
        window.setTimeout(() => URL.revokeObjectURL(chapterUrl), 60_000);
      }
      return;
    }
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

export function toggleMute(this: ClubboxApp, options: { fromButton?: boolean } = {}) {
    // The mic state chosen on join or promotion is applied when publishing — wait until joined.
    if (this.acceptingInvite
      || (this.currentChannel && !agoraVoice.getIsJoined() && (this.joinInFlight || this.audioConnected === false))) {
      this.showToast(t('waitForAudioConnect'), '🎙️');
      return;
    }

    if (this.currentChannel && !this.isMeSpeaker()) {
      // Only a deliberate click takes a listener on stage; a stray shortcut must not.
      if (options.fromButton && listenerCanSpeak(this.currentChannel, this.me?.user_id)) {
        void this.acceptSpeakerInvite({ live: true });
      } else {
        this.showToast(t('inAudience'), '🎙️');
      }
      return;
    }

    const isMuted = audioEngine.toggleMute();
    void agoraVoice.setMuted(isMuted).then(() => {
      console.log(`[Clubbox] mute toggled muted=${isMuted} agoraJoined=${agoraVoice.getIsJoined()}`);
    });
    this.renderCockpit();
    this.renderStage();

    if (isMuted) {
      this.showToast(t('micMuted'), '🔇');
      return;
    }

    // Join may have failed to open the mic — open + publish on first unmute.
    if (agoraVoice.getIsJoined() && agoraVoice.getIsSpeaker()) {
      void agoraVoice.ensurePublished(audioEngine.getIsMusicMode()).then((ok) => {
        if (!ok) {
          audioEngine.setMuted(true);
          this.renderStage();
          if (audioEngine.lastMicError === 'system') {
            this.showToast(t('micPermissionDenied'), '🔇');
            void electronAPI()?.openMicrophoneSettings?.();
          } else {
            this.showToast(t('micStageFailed'), '🔇');
          }
          this.renderCockpit();
        } else if (!audioEngine.getIsMuted()) {
          this.showToast(t('micLive'), '🎙️');
        }
      });
      return;
    }
    if (agoraVoice.getIsJoined()) {
      // On stage in the room but Agora is still audience — retry the promotion.
      this.agoraPromoteFailures = 0;
      this.syncAgoraRole();
      return;
    }
    this.showToast(t('micLive'), '🎙️');
  }

export function toggleMusicMode(this: ClubboxApp) : void {
    this.queueMusicMode(!audioEngine.getIsMusicMode());
  }

export function queueMusicMode(this: ClubboxApp, enabled: boolean): void {
    this.musicModeChain = this.musicModeChain.then(async () => {
      if (audioEngine.getIsMusicMode() === enabled) {
        this.renderCockpit();
        this.renderRoomDetails();
        return;
      }
      await this.applyMusicMode();
    }).catch((err) => {
      this.reportApiError(err);
    });
  }

/** Republish with the new profile; on failure go back to the previous one once. */
async function switchMusicProfile(app: ClubboxApp, enabled: boolean): Promise<boolean> {
    await audioEngine.setMusicMode(enabled);
    if (!agoraVoice.getIsJoined() || !agoraVoice.getIsSpeaker()) return true;
    try {
      await agoraVoice.republish(enabled);
      return true;
    } catch (err) {
      console.warn('[Clubbox] music mode republish failed:', err);
    }
    await audioEngine.setMusicMode(!enabled);
    try {
      await agoraVoice.republish(!enabled);
      app.showToast(t('musicModeSwitchFailed'), '🎙️');
    } catch (err) {
      console.warn('[Clubbox] previous profile republish failed:', err);
      reportMicLost(app);
    }
    app.renderCockpit();
    app.renderRoomDetails();
    return false;
  }

export function reportMicLost(app: ClubboxApp): void {
    audioEngine.setMuted(true);
    app.showToast(t('micStageFailed'), '🔇');
    app.renderCockpit();
    app.renderStage();
  }

/** Turn a failed system audio selection off so it is never shown as live. */
export function reportSystemAudioProblem(app: ClubboxApp, reason: SystemAudioProblem): void {
    app.audioPrefs.externalDeviceId = '';
    app.saveAudioPrefs();
    app.showToast(t(reason === 'echo' ? 'externalSystemAudioEchoGuard' : 'externalSystemAudioFailed'), '🔊');
    app.renderCockpit();
    app.renderRoomDetails();
  }

export function watchSystemAudio(app: ClubboxApp): () => void {
    return agoraVoice.onSystemAudioProblem((reason) => reportSystemAudioProblem(app, reason));
  }

export function setMicLevel(app: ClubboxApp, value: number): void {
    audioEngine.setMicVolume(value);
    agoraVoice.setMicSendVolume(value);
    app.audioPrefs.micVolume = value;
    app.saveAudioPrefs();
  }

/** Settings mic picker. The preference changes only after the switch worked. */
export async function selectMicDevice(app: ClubboxApp, select: HTMLSelectElement): Promise<void> {
    const deviceId = select.value;
    const label = select.selectedOptions[0]?.textContent || deviceId;
    const inRoom = agoraVoice.getIsJoined() && agoraVoice.getIsSpeaker() && agoraVoice.hasMicTrack();
    if (inRoom) {
      const previous = agoraVoice.getActiveMicDeviceId();
      // In-room: setDevice on the live Agora track — no unpublish/republish (24.4).
      if (!await agoraVoice.switchMicDevice(deviceId)) {
        audioEngine.setInputDeviceId(previous);
        app.audioPrefs.inputDeviceId = previous;
        app.saveAudioPrefs();
        select.value = previous;
        const current = document.getElementById('cfg-input-device') as HTMLSelectElement | null;
        if (current) current.value = previous;
        app.showToast(t('microphoneSwitchFailed'), '🔇');
        return;
      }
      app.showToast(t('microphoneChangedTo', { label }), '🎙️');
    }
    audioEngine.setInputDeviceId(deviceId);
    app.audioPrefs.inputDeviceId = deviceId;
    app.saveAudioPrefs();
  }

export async function applyMusicMode(this: ClubboxApp) : Promise<void> {
    if (!await switchMusicProfile(this, !audioEngine.getIsMusicMode())) return;
    const isMusic = audioEngine.getIsMusicMode();
    this.audioPrefs.musicMode = isMusic;
    this.saveAudioPrefs();
    const btn = document.getElementById('music-mode-btn');
    if (btn) btn.classList.toggle('active', isMusic);
    this.showToast(
      isMusic ? t('musicOn') : t('musicOff'),
      isMusic ? '🎵' : '🎙️',
    );
    warnMusicHeadphones(this);
    this.renderCockpit();
    this.renderRoomDetails();
  }

export function warnMusicHeadphones(app: ClubboxApp): void {
    if (audioEngine.getIsMusicMode()) app.showToast(t('musicHeadphones'), '🎧');
  }

export function setSoundpadLevel(app: ClubboxApp, value: number): void {
    audioEngine.setSoundpadVolume(value);
    app.audioPrefs.soundpadVolume = Math.max(0, Math.min(1, value));
    app.saveAudioPrefs();
  }

export async function uploadSound(app: ClubboxApp, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    if (!file) return;
    // Clearing the input lets the same file fire change again.
    input.value = '';
    try {
      await audioEngine.loadCustomAudioFile(file, file.name.split('.')[0]);
    } catch (err) {
      console.warn('[Clubbox] sound upload failed:', err);
      app.showToast(t('uploadSoundFailed', { name: file.name }), '⚠️');
      return;
    }
    app.showToast(t('uploadedSound', { name: file.name }), '🎵');
    app.render();
  }

export function applyAudioPrefs(this: ClubboxApp) : void {
    // setMusicMode only restarts a mic that is already live.
    void audioEngine.setMusicMode(this.audioPrefs.musicMode === true);
    audioEngine.setSoundpadVolume(this.audioPrefs.soundpadVolume ?? 0.8);
    audioEngine.setMicVolume(this.audioPrefs.micVolume);
    audioEngine.setMonitorEnabled(this.audioPrefs.monitorEnabled);
    audioEngine.setSpatialAudioEnabled(this.audioPrefs.spatialAudioEnabled === true);
    audioEngine.restoreAppliedVoiceEffect(this.audioPrefs.voiceEffectApplied || 'none');
    audioEngine.setInputDeviceId(this.audioPrefs.inputDeviceId);
    audioEngine.setOutputDevice(this.audioPrefs.outputDeviceId);
    audioEngine.setExternalDeviceId(this.audioPrefs.externalDeviceId || '');
    audioEngine.setExternalVolume(this.audioPrefs.externalVolume ?? 0.8);
    audioEngine.setExternalMonitor(this.audioPrefs.externalMonitor === true);
    audioEngine.setExternalDuckEnabled(this.audioPrefs.externalDuck !== false);
    audioEngine.setExternalDuckDb(this.audioPrefs.externalDuckDb ?? -12);
    agoraVoice.setAiNoiseSuppressionPreferred(this.audioPrefs.aiNoiseSuppression === true);
    for (const [uid, volume] of Object.entries(this.audioPrefs.remoteVolumes)) {
      audioEngine.setRemoteVolume(uid, volume);
    }
  }

export function saveAudioPrefs(this: ClubboxApp) : void {
    writeAudioPrefs(this.audioPrefs);
  }

export async function fillAudioDevices(this: ClubboxApp) : Promise<void> {
    let devices: MediaDeviceInfo[];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      return;
    }
    if (this.currentTab !== 'settings') return;
    this.fillDeviceSelect('cfg-input-device', devices.filter((device) => device.kind === 'audioinput'), audioEngine.getInputDeviceId());
    const output = document.getElementById('cfg-output-device') as HTMLSelectElement | null;
    const supported = audioEngine.canSelectOutput();
    if (output) output.disabled = !supported;
    this.fillDeviceSelect('cfg-output-device', devices.filter((device) => device.kind === 'audiooutput'), audioEngine.getOutputDeviceId());
    const note = document.getElementById('output-device-note');
    if (note) note.hidden = supported;
  }

export function fillDeviceSelect(this: ClubboxApp, id: string, devices: MediaDeviceInfo[], selected: string) : void {
    const select = document.getElementById(id) as HTMLSelectElement | null;
    if (!select) return;
    select.replaceChildren();
    const fallback = document.createElement('option');
    fallback.value = '';
    fallback.textContent = t('systemDefault');
    select.append(fallback);
    devices.forEach((device, index) => {
      const option = document.createElement('option');
      option.value = device.deviceId;
      option.textContent = device.label || `${t('unnamedDevice')} ${index + 1}`;
      select.append(option);
    });
    select.value = [...select.options].some((option) => option.value === selected) ? selected : '';
  }

export function renderSoundboardView(this: ClubboxApp) : ReturnType<typeof html> {
    return soundboardView(audioEngine.soundEffects, this.editingSoundId, audioEngine.getSoundpadVolume());
  }

export async function commitSoundEdit(this: ClubboxApp, target: HTMLInputElement) : Promise<void> {
    const id = target.dataset.fxId;
    if (!id) return;
    try {
      if (target.id === 'sound-name') await audioEngine.updateSound(id, { name: target.value });
      else if (target.id === 'sound-icon') await audioEngine.updateSound(id, { icon: target.value });
      else if (target.id === 'sound-hotkey') await audioEngine.updateSound(id, { hotkey: target.value });
      else if (target.id === 'sound-volume') await audioEngine.updateSound(id, { volume: parseFloat(target.value) });
      else if (target.id === 'sound-loop') await audioEngine.updateSound(id, { loop: target.checked });
      if (this.currentTab === 'soundboard' && target.id !== 'sound-volume') this.render();
    } catch {
      this.showToast(t('somethingWrong'), '⚠️');
    }
  }

export async function removeSound(this: ClubboxApp, id: string) : Promise<void> {
    try {
      await audioEngine.deleteSound(id);
      if (this.editingSoundId === id) this.editingSoundId = null;
      this.render();
    } catch {
      this.showToast(t('somethingWrong'), '⚠️');
    }
  }

export async function assignShortcut(this: ClubboxApp, action: ShortcutAction, accelerator: string) : Promise<void> {
    const next: ShortcutMap = { ...this.shortcuts, [action]: accelerator };
    if (accelerator) {
      for (const key of Object.keys(next) as ShortcutAction[]) {
        if (key !== action && next[key] === accelerator) next[key] = '';
      }
    }
    this.shortcuts = normalizeShortcuts(next);
    this.recordingShortcut = null;
    writeShortcuts(this.shortcuts);
    await this.publishShortcuts();
    if (this.currentTab === 'settings') this.render();
  }

export async function syncShortcuts(this: ClubboxApp) : Promise<void> {
    const api = electronAPI();
    if (api?.getGlobalShortcuts) {
      try {
        const stored = await api.getGlobalShortcuts();
        if (stored) {
          this.shortcuts = normalizeShortcuts(stored);
          writeShortcuts(this.shortcuts);
        }
      } catch {
        // The browser preview has no desktop bridge.
      }
    }
    await this.publishShortcuts();
  }

export async function publishShortcuts(this: ClubboxApp) : Promise<void> {
    const api = electronAPI();
    if (!api?.setGlobalShortcuts) return;
    try {
      const result = await api.setGlobalShortcuts(this.shortcuts);
      if (result.failed.length > 0) this.showToast(t('shortcutFailed'), '⌨️');
    } catch {
      // Registration is a desktop-app feature.
    }
  }

export function isShortcutAction(this: ClubboxApp, action: string | undefined) : action is ShortcutAction {
    return action === 'mute' || action === 'clip' || /^pad[1-9]$/.test(action || '');
  }

export function wireStudioCtl(proto: ClubboxApp): void {
  proto.setupHotkeys = setupHotkeys;
  proto.handleGlobalShortcut = handleGlobalShortcut;
  proto.updateVuMeter = updateVuMeter;
  proto.handleRecordingEvent = handleRecordingEvent;
  proto.toggleMute = toggleMute;
  proto.toggleMusicMode = toggleMusicMode;
  proto.queueMusicMode = queueMusicMode;
  proto.applyMusicMode = applyMusicMode;
  proto.applyAudioPrefs = applyAudioPrefs;
  proto.saveAudioPrefs = saveAudioPrefs;
  proto.fillAudioDevices = fillAudioDevices;
  proto.fillDeviceSelect = fillDeviceSelect;
  proto.renderSoundboardView = renderSoundboardView;
  proto.commitSoundEdit = commitSoundEdit;
  proto.removeSound = removeSound;
  proto.assignShortcut = assignShortcut;
  proto.syncShortcuts = syncShortcuts;
  proto.publishShortcuts = publishShortcuts;
  proto.isShortcutAction = isShortcutAction;
}

/** Every way to trigger a pad: get its track published first, then play. */
export async function playPad(app: ClubboxApp, id: string): Promise<void> {
    const fx = audioEngine.soundEffects.find((item) => item.id === id);
    if (!fx) return;
    app.showToast(t('soundNamed', { name: fx.name }), fx.icon);
    // A failed or slow publish still plays the pad here.
    if (agoraVoice.isInChannel()) await agoraVoice.preparePadPlay();
    audioEngine.playSoundEffect(id);
  }
