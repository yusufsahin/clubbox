import { audioEngine } from '../audio/audioEngine';
import { diagnoseAudio, flightRecorder, type DoctorSample, type DoctorCode } from '../audio/audioDoctor';
import { chooseStudioProfile, sanitizeStudioDsp, writeStudioDsp, type StudioDspSettings, type StudioProfileId } from '../audio/studioDsp';
import { t, type MessageKey } from '../i18n';
import { html, markup } from './html';
import { mountStudioProPanel, type StudioProContext } from './studioProPanel';
import { mountStudioWorkspace } from './studioWorkspace';

const advice: Record<DoctorCode, MessageKey> = {
  sandbox: 'doctorSandbox', outside: 'doctorOutside', connecting: 'doctorConnecting', listener: 'doctorListener', muted: 'doctorMuted',
  micMissing: 'doctorMicMissing', contextSuspended: 'doctorContext', network: 'doctorNetwork', sendUnknown: 'doctorUnknown', sendZero: 'doctorZero', sending: 'doctorSending',
};
let collecting = false;
export function collectStudioDiagnostics(read: () => DoctorSample): void { if (collecting) { const sample = read(); if (sample.inRoom) flightRecorder.add(sample); } }
const metric = (value: number | null) => value === null ? '—' : String(Math.round(value));

export function openStudioTools(read: () => DoctorSample, context?:StudioProContext): void {
  if (document.getElementById('studio-tools-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'studio-tools-dialog'; dialog.className = 'modal-content voice-calibration-dialog studio-tools-dialog';
  dialog.setAttribute('aria-labelledby', 'studio-tools-title');
  const slider = (name: keyof StudioDspSettings, label: MessageKey, min: number, max: number, step: number) => html`
    <label class="studio-slider"><span>${t(label)} <output data-out="${name}"></output></span>
      <input type="range" data-setting="${name}" min="${min}" max="${max}" step="${step}" /></label>`;
  dialog.innerHTML = markup(html`
    <header class="studio-workspace-header">
      <div><h3 id="studio-tools-title" class="modal-title">${t('studioToolsTitle')}</h3><p class="list-note">${t('v3StudioLocal')}</p></div>
      <button type="button" class="btn btn-secondary" data-studio-close>${t('calibrationClose')}</button>
    </header>
    <div class="studio-workspace-layout"><nav class="studio-workspace-nav" aria-label="${t('v3StudioNavigation')}" data-studio-navigation></nav><div class="studio-workspace-content" data-studio-content>
    <section class="studio-tool-section" data-studio-section="diagnostics"><h4>${t('studioDoctor')}</h4>
      <p class="list-note" data-doctor-message role="status" aria-live="polite"></p>
      <dl class="studio-readout"><dt>RTC RTT (ms)</dt><dd data-doctor-rtt>—</dd><dt>${t('studioBitrate')}</dt><dd data-doctor-send>—</dd><dt>${t('studioUplink')}</dt><dd data-doctor-network>—</dd></dl>
      <label><input type="checkbox" data-flight-enabled /> ${t('studioFlight')}</label>
      <p class="list-note">${t('studioFlightHelp')}</p><p class="list-note" data-flight-count></p>
      <div class="voice-calibration-actions"><button type="button" class="btn btn-secondary" data-flight-export>${t('studioExport')}</button><button type="button" class="btn btn-secondary" data-flight-clear>${t('studioClear')}</button></div>
    </section>
    <section class="studio-tool-section" data-studio-section="processing"><h4>${t('studioVoiceProfile')}</h4><p class="list-note">${t('studioMonitorOnly')}</p>
      <label class="form-label">${t('studioPreset')}<select class="form-input" data-profile>
        <option value="flat">${t('studioFlat')}</option><option value="natural">${t('studioNatural')}</option><option value="clarity">${t('studioClarity')}</option><option value="night">${t('studioNight')}</option><option value="custom">${t('studioCustom')}</option>
      </select></label>
      <label><input type="checkbox" data-setting="enabled" /> ${t('studioDspEnabled')}</label>
      ${slider('lowDb', 'studioLow', -12, 6, 1)} ${slider('midDb', 'studioMid', -12, 6, 1)} ${slider('highDb', 'studioHigh', -12, 6, 1)}
      <details><summary>${t('studioAdvanced')}</summary>${slider('lowHz', 'studioLowHz', 60, 400, 10)} ${slider('midHz', 'studioMidHz', 400, 4500, 100)} ${slider('midQ', 'studioMidQ', .3, 4, .1)} ${slider('highHz', 'studioHighHz', 4500, 10000, 100)}</details>
      <label><input type="checkbox" data-setting="compressor" /> ${t('studioCompressor')}</label>
      ${slider('threshold', 'studioThreshold', -48, -6, 1)} ${slider('ratio', 'studioRatio', 1, 8, .5)}
      <details><summary>${t('studioAdvanced')}</summary>${slider('attackMs', 'studioAttack', 2, 50, 1)} ${slider('releaseMs', 'studioRelease', 50, 600, 10)}</details>
      <p class="list-note" data-studio-save role="status"></p>
      <div class="voice-calibration-actions"><button type="button" class="btn btn-primary" data-studio-apply>${t('studioApply')}</button></div>
    </section>
    <section class="studio-tool-section" data-studio-section="listen"><h4>${t('studioSpatial')}</h4><p class="list-note">${t('studioSpatialHelp')}</p>
      <p class="list-note">${t('v3ListenHelp')}</p>
      ${slider('spatialWidth', 'studioWidth', 0, 1, .05)}
      <p class="list-note" data-spatial-save role="status"></p>
      <button class="btn btn-primary" type="button" data-spatial-apply>${t('studioApply')}</button>
    </section>
    <section class="studio-tool-section" data-studio-section="mic"><h4>${t('calibrationTitle')}</h4>
      <p class="list-note">${t('v3StudioMicHelp')}</p><p class="list-note">${t('calibrationOutsideRoom')}</p>
      <button type="button" class="btn btn-secondary" data-studio-audio-settings data-action="open-settings">${t('v3OpenAudioSettings')}</button>
    </section>
    <div data-studio-pro></div></div></div>`);
  document.body.append(dialog);
  const query = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  let draft = audioEngine.getStudioSettings();
  const inputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('[data-setting]'));
  const profile = query<HTMLSelectElement>('[data-profile]');
  const sync = () => {
    profile.value = draft.profile;
    for (const input of inputs) {
      const key = input.dataset.setting as keyof StudioDspSettings;
      if (input.type === 'checkbox') input.checked = draft[key] === true;
      else {
        input.value = String(draft[key]);
        const out = query<HTMLOutputElement>(`[data-out="${key}"]`);
        out.textContent = key === 'spatialWidth' ? `${Math.round(Number(draft[key]) * 100)}%` : key === 'ratio' ? `${draft[key]}:1` : key.endsWith('Hz') ? `${draft[key]} Hz` : key.endsWith('Ms') ? `${draft[key]} ms` : key === 'midQ' ? String(draft[key]) : `${draft[key]} dB`;
      }
    }
  };
  sync();
  profile.addEventListener('change', () => {
    if (profile.value === 'custom') draft = { ...draft, profile: 'custom' };
    else draft = chooseStudioProfile(draft, profile.value as Exclude<StudioProfileId, 'custom'>);
    sync();
  });
  for (const input of inputs) input.addEventListener('input', () => {
    const key = input.dataset.setting as keyof StudioDspSettings;
    draft = sanitizeStudioDsp({ ...draft, [key]: input.type === 'checkbox' ? input.checked : Number(input.value), ...(key === 'spatialWidth' ? {} : { profile: 'custom' }) });
    sync();
  });
  query('[data-studio-apply]').addEventListener('click', () => {
    const next = { ...draft, spatialWidth: audioEngine.getStudioSettings().spatialWidth };
    audioEngine.setStudioSettings(next);
    query('[data-studio-save]').textContent = t(writeStudioDsp(next) ? 'studioSaved' : 'studioSessionOnly');
  });
  query('[data-spatial-apply]').addEventListener('click', () => {
    // Apply spatial width only, without silently committing an unsaved EQ draft.
    const next = { ...audioEngine.getStudioSettings(), spatialWidth: draft.spatialWidth };
    audioEngine.setStudioSettings(next);
    query('[data-spatial-save]').textContent = t(writeStudioDsp(next) ? 'studioSaved' : 'studioSessionOnly');
  });
  const flight = query<HTMLInputElement>('[data-flight-enabled]'); flight.checked = collecting;
  flight.addEventListener('change', () => { collecting = flight.checked; });
  query('[data-flight-clear]').addEventListener('click', () => { flightRecorder.clear(); refresh(); });
  query('[data-flight-export]').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ schema: 1, events: flightRecorder.snapshot() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = 'clubbox-flight-recorder.json'; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
  const refresh = () => {
    const sample = read();
    const message = t(advice[diagnoseAudio(sample)]);
    const label = query('[data-doctor-message]'); if (label.textContent !== message) label.textContent = message;
    query('[data-doctor-rtt]').textContent = metric(sample.rtt);
    query('[data-doctor-send]').textContent = metric(sample.sendBitrate);
    query('[data-doctor-network]').textContent = metric(sample.uplink);
    query('[data-flight-count]').textContent = t('studioFlightCount', { n: flightRecorder.snapshot().length });
  };
  const disposePro = mountStudioProPanel(query('[data-studio-pro]'),read,()=>draft,context);
  const disposeWorkspace = mountStudioWorkspace(query('[data-studio-navigation]'), query('[data-studio-content]'));
  const timer = window.setInterval(refresh, 1000);
  const close = () => { disposeWorkspace(); disposePro(); window.clearInterval(timer); window.removeEventListener('pagehide', close); if (dialog.open) dialog.close(); dialog.remove(); };
  query('[data-studio-close]').addEventListener('click', close);
  query('[data-studio-audio-settings]').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', close, { once: true }); window.addEventListener('pagehide', close, { once: true });
  refresh(); dialog.showModal();
}
