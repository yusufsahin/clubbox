import type { PubNubSubscribeParams, RealtimeHubStatus } from '../api/realtimeHub.ts';
import type { ShortcutMap } from '../shortcuts.ts';

export type RecordingReply = { ok: boolean; reason?: string; id?: string; name?: string };

export type ElectronAPI = {
  isElectron: boolean;
  platform?: string;
  forceSandbox?: boolean;
  getGlobalShortcuts: () => Promise<ShortcutMap | null>;
  setGlobalShortcuts: (shortcuts: ShortcutMap) => Promise<{ ok: boolean; failed: string[] }>;
  onGlobalShortcut: (callback: (action: string) => void) => void;
  setZoomFactor?: (factor: number) => Promise<unknown> | unknown;
  openOfficialSignIn?: (bounds?: { x: number; y: number; width: number; height: number }) => Promise<{ ok: boolean }>;
  closeOfficialSignIn?: () => Promise<{ ok: boolean }>;
  showEmbeddedSignIn?: (bounds?: { x: number; y: number; width: number; height: number }) => Promise<{ ok: boolean }>;
  hideEmbeddedSignIn?: () => Promise<{ ok: boolean }>;
  setEmbeddedSignInBounds?: (bounds?: { x: number; y: number; width: number; height: number }) => Promise<{ ok: boolean }>;
  hasWebSession?: () => Promise<{ ok: boolean; hasSession?: boolean; authReady?: boolean }>;
  onWebSessionMaybe?: (callback: () => void) => void;
  onSignInProgress?: (callback: (payload: { step?: string }) => void) => () => void;
  onAgoraAppId?: (callback: (appId: string) => void) => () => void;
  pubnubSubscribe?: (params: PubNubSubscribeParams) => Promise<{ ok: boolean; reason?: string }>;
  pubnubResubscribe?: () => Promise<{ ok: boolean }>;
  pubnubUnsubscribe?: () => Promise<{ ok: boolean }>;
  pubnubSetPaused?: (paused: boolean) => Promise<{ ok: boolean }>;
  ensureRealtimeConfig?: () => Promise<{ ok: boolean; reason?: string; hasKeys?: boolean }>;
  connectionStatus?: () => Promise<{
    ok: boolean;
    webSession?: boolean;
    realtimeKeys?: boolean;
    pubnubConnected?: boolean;
    agoraAppIdPresent?: boolean;
    agoraJoined?: boolean;
  }>;
  onPubNubMessage?: (callback: (message: Record<string, unknown>) => void) => () => void;
  onPubNubStatus?: (callback: (status: RealtimeHubStatus) => void) => () => void;
  onRealtimeConfig?: (callback: (payload: { hasKeys?: boolean; reason?: string | null }) => void) => () => void;
  clearWebSession?: () => Promise<{ ok: boolean }>;
  micAccessStatus?: () => Promise<{ ok: boolean; status?: string }>;
  openMicrophoneSettings?: () => Promise<{ ok: boolean; reason?: string }>;
  setNativeThemeSource?: (source: 'system' | 'light' | 'dark') => Promise<{ ok: boolean }>;
  appendApiLog?: (record: {
    endpoint: string;
    status: number;
    ok?: boolean;
    bodyKeys?: string[];
    error?: string;
    kind?: string;
    appVersion?: string;
    timestamp?: string;
  }) => Promise<{ ok: boolean }>;
  apiLogStats?: () => Promise<{ ok: boolean; days?: number; bytes?: number }>;
  openApiLogFolder?: () => Promise<{ ok: boolean; reason?: string }>;
  runApiTriage?: () => Promise<{
    ok: boolean;
    promotions?: string[];
    failures?: Array<{ endpoint: string; status: number; error?: string; bodyKeys?: string[] }>;
  }>;
  recordingStart?: (name: string) => Promise<RecordingReply>;
  recordingAppend?: (id: string, seq: number, chunk: Uint8Array) => Promise<RecordingReply>;
  recordingChapters?: (id: string, text: string) => Promise<RecordingReply>;
  recordingFinish?: (id: string) => Promise<RecordingReply>;
  recordingRecovered?: () => Promise<{ ok: boolean; names?: string[] }>;
  openRecordingsFolder?: () => Promise<RecordingReply>;
  /** Main → renderer lifecycle (quit/close/suspend/resume). Return false only on hard failure. */
  onLifecycle?: (callback: (payload: { action?: string }) => boolean | void | Promise<boolean | void>) => () => void;
};

export function electronAPI(): ElectronAPI | null {
  return (window as Window & { electronAPI?: ElectronAPI }).electronAPI ?? null;
}
