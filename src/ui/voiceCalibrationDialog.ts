import { t, type MessageKey } from '../i18n';
import { measureVoiceWindow, summarizeVoiceCalibration, type VoiceWindow, type VoiceAdvice } from '../audio/voiceCalibration';
import { html, markup } from './html';
import { audioEngine } from '../audio/audioEngine';
import { optimizeVoice, writePro } from '../audio/studioPro';
import { writeStudioDsp } from '../audio/studioDsp';

const adviceKeys: Record<VoiceAdvice, MessageKey> = {
  noVoice: 'calibrationNoVoice', clipping: 'calibrationClipping', quiet: 'calibrationQuiet',
  noisy: 'calibrationNoisy', healthy: 'calibrationHealthy',
};

/** Separate, unconnected capture graph; never uses the room or recording engine. */
export function openVoiceCalibration(deviceId: string, canMeasure: () => boolean): void {
  if (!canMeasure() || document.getElementById('voice-calibration-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'voice-calibration-dialog';
  dialog.className = 'modal-content voice-calibration-dialog';
  dialog.setAttribute('aria-labelledby', 'voice-calibration-title');
  dialog.innerHTML = markup(html`
    <h3 id="voice-calibration-title" class="modal-title">${t('calibrationTitle')}</h3>
    <p class="list-note">${t('calibrationHelp')}</p>
    <p class="voice-calibration-status" role="status" aria-live="polite">${t('calibrationReady')}</p>
    <progress class="voice-calibration-progress" max="8" value="0" aria-label="${t('calibrationProgress')}"></progress>
    <div class="voice-calibration-result" hidden></div>
    <div class="voice-calibration-actions">
      <button type="button" class="btn btn-primary" data-calibration-start>${t('calibrationStart')}</button>
      <button type="button" class="btn btn-secondary" data-calibration-close>${t('calibrationClose')}</button>
    </div>
  `);
  document.body.append(dialog);
  const status = dialog.querySelector<HTMLElement>('.voice-calibration-status')!;
  const progress = dialog.querySelector<HTMLProgressElement>('progress')!;
  const result = dialog.querySelector<HTMLElement>('.voice-calibration-result')!;
  const start = dialog.querySelector<HTMLButtonElement>('[data-calibration-start]')!;
  let generation = 0;
  let timer: number | undefined;
  let context: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  const release = () => {
    generation += 1;
    window.clearInterval(timer);
    timer = undefined;
    source?.disconnect();
    analyser?.disconnect();
    source = null;
    analyser = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
    context = null;
  };
  const close = () => {
    release();
    window.removeEventListener('pagehide', close);
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  const fail = (key: MessageKey) => {
    release();
    status.textContent = t(key);
    start.disabled = false;
  };
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.addEventListener('close', close, { once: true });
  dialog.querySelector('[data-calibration-close]')!.addEventListener('click', close);
  window.addEventListener('pagehide', close, { once: true });
  start.addEventListener('click', () => {
    if (!canMeasure()) { fail('calibrationOutsideRoom'); return; }
    release();
    const run = generation;
    const active = () => run === generation && dialog.open;
    start.disabled = true;
    result.hidden = true;
    result.replaceChildren();
    progress.value = 0;
    status.textContent = t('calibrationPermission');
    const waitingSince = performance.now();
    timer = window.setInterval(() => {
      if (!canMeasure()) fail('calibrationOutsideRoom');
      else if (performance.now() - waitingSince > 30000) fail('calibrationUnavailable');
    }, 200);
    void (async () => {
      try {
        const ctx = new AudioContext();
        context = ctx;
        // Begin resume within the user gesture, and handle any rejection immediately.
        const resumed = ctx.resume().then(() => true, () => false);
        const captured = await navigator.mediaDevices.getUserMedia({ audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        }, video: false });
        if (!active()) { captured.getTracks().forEach((track) => track.stop()); return; }
        stream = captured;
        if (!(await resumed)) throw new Error('Audio context unavailable');
        if (!active()) return;
        if (!canMeasure()) { fail('calibrationOutsideRoom'); return; }
        window.clearInterval(timer);
        const input = ctx.createMediaStreamSource(captured);
        source = input;
        const meter = ctx.createAnalyser();
        analyser = meter;
        meter.fftSize = 2048;
        input.connect(meter); // No destination, monitor, publish or recording connection.
        const samples = new Float32Array(meter.fftSize);
        const quiet: VoiceWindow[] = [];
        const speech: VoiceWindow[] = [];
        const began = performance.now();
        let speaking = false;
        status.textContent = t('calibrationSilence');
        timer = window.setInterval(() => {
          if (!active()) return;
          if (!canMeasure()) { fail('calibrationOutsideRoom'); return; }
          if (ctx.state !== 'running' || !captured.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted && track.enabled)) {
            fail('calibrationUnavailable'); return;
          }
          const elapsed = (performance.now() - began) / 1000;
          progress.value = Math.min(8, elapsed);
          if (elapsed >= 8) {
            const summary = summarizeVoiceCalibration(quiet, speech);
            if (!summary) { fail('calibrationUnavailable'); return; }
            release();
            status.textContent = t('calibrationComplete');
            const format = (value: number | null) => value === null ? '—' : `${Math.round(value)} dBFS`;
            result.innerHTML = markup(html`
              <dl>
                <dt>${t('calibrationNoise')}</dt><dd>${format(summary.noiseDb)}</dd>
                <dt>${t('calibrationSpeech')}</dt><dd>${format(summary.voiceDb)}</dd>
                <dt>${t('calibrationPeak')}</dt><dd>${format(summary.peakDb)}</dd>
              </dl>
              <p>${t(adviceKeys[summary.advice])}</p>
            `);
            const recommendation = optimizeVoice(summary,audioEngine.getStudioSettings());
            if(recommendation){
              const apply=document.createElement('button');apply.type='button';apply.className='btn btn-secondary';apply.textContent=t('proOptimize');
              apply.addEventListener('click',()=>{
                if(!canMeasure()||!dialog.open)return;
                audioEngine.setStudioSettings(recommendation.studio);audioEngine.setProSettings(recommendation.pro);
                const a=writeStudioDsp(recommendation.studio), b=writePro(recommendation.pro);
                status.textContent=t(a&&b?'studioSaved':'studioSessionOnly');apply.disabled=true;
              });result.append(apply);
            }
            result.hidden = false;
            start.disabled = false;
            return;
          }
          if (elapsed >= 2 && !speaking) {
            speaking = true;
            status.textContent = t('calibrationSpeak');
          }
          meter.getFloatTimeDomainData(samples);
          const measurement = measureVoiceWindow(samples);
          samples.fill(0);
          if (measurement) {
            // Skip the transition so the quiet/speech measurements do not overlap.
            if (elapsed < 1.85) quiet.push(measurement);
            else if (elapsed > 2.2) speech.push(measurement);
          }
        }, 40);
      } catch {
        if (active()) fail('calibrationUnavailable');
      }
    })();
  });
  dialog.showModal();
}
