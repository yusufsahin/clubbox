import { t, type MessageKey } from '../i18n';
import { enterSurface } from './viewMotion';

export const STUDIO_SECTIONS = [
  { id: 'listen', label: 'v3StudioListen' },
  { id: 'mic', label: 'v3StudioMic' },
  { id: 'processing', label: 'v3StudioProcessing' },
  { id: 'routing', label: 'v3StudioRouting' },
  { id: 'recording', label: 'v3StudioRecording' },
  { id: 'diagnostics', label: 'v3StudioDiagnostics' },
  { id: 'benchmark', label: 'v3StudioBenchmark' },
] as const satisfies readonly { id: string; label: MessageKey }[];

/** Navigation hides sections without remounting them. Drafts, active tasks and
 * the original panel's cleanup/permission checks remain in their owners. */
export function mountStudioWorkspace(nav: HTMLElement, content: HTMLElement): () => void {
  const sections = Array.from(content.querySelectorAll<HTMLElement>('[data-studio-section]'));
  const available = STUDIO_SECTIONS.filter(({ id }) => sections.some(section => section.dataset.studioSection === id));
  const stop = content.querySelector<HTMLButtonElement>('[data-stem-stop]');
  const recording = () => !!stop && !stop.disabled;
  let activeId: string | undefined;
  const activate = (id: string) => {
    if ((recording() && id !== 'recording') || activeId === id) return;
    const previous = activeId;
    activeId = id;
    for (const section of sections) section.hidden = section.dataset.studioSection !== id;
    for (const button of Array.from(nav.querySelectorAll<HTMLButtonElement>('button[data-studio-tab]'))) {
      button.setAttribute('aria-pressed', String(button.dataset.studioTab === id));
    }
    content.scrollTop = 0;
    if (previous) enterSurface(content, 4);
  };
  for (const { id, label } of available) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'studio-workspace-tab';
    button.dataset.studioTab = id;
    button.textContent = t(label);
    button.addEventListener('click', () => activate(id));
    nav.append(button);
  }
  if (available.length) activate(available[0].id);
  // Keep the stop button visible and reachable during an active recording.
  const syncRecording = () => {
    for (const button of Array.from(nav.querySelectorAll<HTMLButtonElement>('button[data-studio-tab]'))) {
      button.disabled = recording() && button.dataset.studioTab !== 'recording';
    }
  };
  const observer = new MutationObserver(syncRecording);
  if (stop) observer.observe(stop, { attributes: true, attributeFilter: ['disabled'] });
  syncRecording();
  return () => observer.disconnect();
}
