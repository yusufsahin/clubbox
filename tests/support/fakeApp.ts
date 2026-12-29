import { ClubboxApp } from '../../src/app/clubboxApp.ts';
import { readAudioPrefs } from '../../src/audio/audioPrefs.ts';

/** A ClubboxApp without its constructor: real methods, recorded toasts and DOM listeners. */
export function fakeApp() {
  const toasts: Array<{ message: string; icon?: string }> = [];
  const apiErrors: unknown[] = [];
  const renders: string[] = [];
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  const elements = new Map<string, unknown>();
  const store = new Map<string, string>();
  const g = globalThis as Record<string, any>;
  const addEventListener = (type: string, cb: (event: unknown) => void) => {
    listeners.set(type, [...(listeners.get(type) ?? []), cb]);
  };
  class FakeElement {}
  g.HTMLSelectElement = FakeElement;
  g.HTMLInputElement = FakeElement;
  g.HTMLButtonElement = FakeElement;
  g.document = {
    baseURI: 'http://localhost/',
    visibilityState: 'visible',
    getElementById: (id: string) => elements.get(id) ?? null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener,
    removeEventListener() {},
  };
  g.window = {
    setInterval: () => 1,
    clearInterval() {},
    setTimeout,
    clearTimeout,
    confirm: () => false,
    addEventListener,
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });

  const app = Object.assign(Object.create(ClubboxApp.prototype) as ClubboxApp, {
    currentTab: 'stage',
    currentChannel: { channel: 'abc123', users: [] },
    musicModeChain: Promise.resolve(),
    audioPrefs: { ...readAudioPrefs(), externalCopyrightSeen: true },
    externalInputOptions: [],
    systemAudioAvailable: false,
    systemAudioBlockedReason: '',
    roomDetailsOpen: false,
    audioSetupOpen: false,
    audioSetupInputs: [],
    audioSetupOutputs: [],
    audioSetupChecks: [],
    audioSetupChecking: false,
    audioSetupBlock: null,
    eventsBound: false,
    isAuthGated: () => false,
    isMeSpeaker: () => true,
    showToast: (message: string, icon?: string) => { toasts.push({ message, icon }); },
    reportApiError: (err: unknown) => { apiErrors.push(err); },
    render: () => { renders.push('render'); },
    renderCockpit: () => { renders.push('cockpit'); },
    renderStage: () => { renders.push('stage'); },
    renderRoomDetails: () => { renders.push('details'); },
    renderAudioSetup: () => { renders.push('setup'); },
  });

  const control = (props: Record<string, unknown> & { action?: string }) => Object.assign(new FakeElement(), {
    id: '',
    dataset: {},
    getAttribute: (name: string) => (name === 'data-action' ? props.action ?? null : null),
    selectedOptions: [{ textContent: String(props.value ?? '') }],
    ...props,
  }) as unknown as HTMLSelectElement & HTMLInputElement;

  const fire = (type: string, event: Record<string, unknown>) => {
    for (const cb of listeners.get(type) ?? []) cb({ preventDefault() {}, ...event });
  };

  return { app, toasts, apiErrors, renders, elements, control, fire, messages: () => toasts.map((x) => x.message) };
}
