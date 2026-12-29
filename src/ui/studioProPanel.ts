import { audioEngine } from '../audio/audioEngine';
import { AudioStageError, choosePro, liveDspReadiness, sanitizePro, writePro, type ProSettings, type ProPreset, type LiveDspReadiness } from '../audio/studioPro';
import { runStudioBenchmark, runStudioLoopback } from '../audio/studioBenchmark';
import type { DoctorSample } from '../audio/audioDoctor';
import type { StudioDspSettings } from '../audio/studioDsp';
import type { StemCapture } from '../audio/stemCapture';
import { t, type MessageKey } from '../i18n';
import { html, markup } from './html';
export type StemScope = { token: string; speakers: {key:string;label:string}[] };
export type StudioProContext = { stemScope:()=>StemScope|null; saveRouting:(settings:{monitor:boolean;volume:number;duck:boolean;db:number})=>void };
const readiness:Record<LiveDspReadiness,MessageKey>={sandbox:'proLiveSandbox',outside:'proLiveOutside',connection:'proLiveConnection',listener:'proLiveListener',muted:'proLiveMuted',music:'proLiveMusic',noMic:'proLiveNoMic',needsPeerTest:'proLivePeer'};
export function mountStudioProPanel(root:HTMLElement, read:()=>DoctorSample, studioDraft:()=>StudioDspSettings, context?:StudioProContext):()=>void {
  const range=(key:keyof ProSettings,label:MessageKey,min:number,max:number,step:number)=>html`<label class="studio-slider"><span>${t(label)} <output data-pro-out="${key}"></output></span><input type="range" data-pro-setting="${key}" min="${min}" max="${max}" step="${step}"></label>`;
  const toggle=(key:keyof ProSettings,label:MessageKey)=>html`<label><input type="checkbox" data-pro-setting="${key}"> ${t(label)}</label>`;
  root.innerHTML=markup(html`
    <section class="studio-tool-section" data-studio-section="processing"><h4>${t('proTitle')}</h4><p class="list-note">${t('proMonitorOnly')}</p>
    <label class="form-label">${t('studioPreset')}<select class="form-input" data-pro-preset><option value="off">${t('studioFlat')}</option><option value="speech">${t('proSpeech')}</option><option value="broadcast">${t('proBroadcast')}</option><option value="quiet">${t('proQuiet')}</option><option value="custom">${t('studioCustom')}</option></select></label>
    ${toggle('gate','proGate')}${range('gateDb','proGateThreshold',-65,-25,1)}
    ${toggle('deEss','proDeEss')}${range('deEssDb','proDeEssAmount',0,10,1)}
    ${toggle('limiter','proLimiter')}${range('ceilingDb','proCeiling',-12,-1,1)}
    ${toggle('duckPro','proDuck')}${range('duckThreshold','proDuckThreshold',.03,.5,.01)}${range('duckHoldMs','proDuckHold',0,1500,50)}
    <p class="list-note" data-pro-status></p><button class="btn btn-primary" type="button" data-pro-apply>${t('studioApply')}</button><p class="list-note" data-pro-save role="status"></p></section>
    <section class="studio-tool-section" data-studio-section="diagnostics"><h4>${t('proLive')}</h4><p class="list-note" data-pro-live></p><p class="list-note">${t('proLiveNote')}</p></section>
    <section class="studio-tool-section" data-studio-section="routing"><h4>${t('proRouting')}</h4><p class="list-note">${t('proRoutingNote')}</p><p class="list-note" data-pro-route></p>
      ${context?html`<label><input type="checkbox" data-route-monitor> ${t('proExternalMonitor')}</label><label><input type="checkbox" data-route-duck> ${t('proDuck')}</label><label class="studio-slider"><span>${t('proExternalVolume')}</span><input data-route-volume type="range" min="0" max="1" step=".05"></label><label class="studio-slider"><span>${t('proDuckAmount')}</span><input data-route-db type="range" min="-24" max="0" step="1"></label><button type="button" class="btn btn-secondary" data-route-apply>${t('studioApply')}</button>`:''}
    </section>
    <section class="studio-tool-section" data-studio-section="recording"><h4>${t('proStems')}</h4><p class="list-note">${t('proStemsNote')}</p><p class="list-note" data-stem-scope></p><label><input type="checkbox" data-stem-consent> ${t('proStemConsent')}</label><div class="voice-calibration-actions"><button type="button" class="btn btn-secondary" data-stem-start>${t('proStemStart')}</button><button type="button" class="btn btn-secondary" data-stem-stop disabled>${t('proStemStop')}</button></div><p class="list-note" data-stem-status role="status"></p><div data-stem-files></div></section>
    <section class="studio-tool-section" data-studio-section="benchmark"><h4>${t('proBenchmark')}</h4><p class="list-note">${t('proBenchmarkNote')}</p><button type="button" class="btn btn-secondary" data-bench-run>${t('proBenchmarkRun')}</button> <button type="button" class="btn btn-secondary" data-loop-run>${t('proLoopRun')}</button><p class="list-note">${t('proLoopNote')}</p><pre class="list-note" data-bench-out role="status"></pre></section>`);
  const q=<T extends HTMLElement>(selector:string)=>root.querySelector<T>(selector)!;
  let draft=audioEngine.getProSettings(), alive=true, active:StemCapture|null=null, consentScope:StemScope|null=null;
  const preset=q<HTMLSelectElement>('[data-pro-preset]'), inputs=Array.from(root.querySelectorAll<HTMLInputElement>('[data-pro-setting]'));
  const sync=()=>{preset.value=draft.preset;for(const input of inputs){const key=input.dataset.proSetting as keyof ProSettings;if(input.type==='checkbox')input.checked=draft[key]===true;else {input.value=String(draft[key]);q(`[data-pro-out="${key}"]`).textContent=String(draft[key]);}}};
  sync();preset.addEventListener('change',()=>{draft=preset.value==='custom'?{...draft,preset:'custom'}:choosePro(preset.value as ProPreset);sync();});
  for(const input of inputs)input.addEventListener('input',()=>{draft=sanitizePro({...draft,[input.dataset.proSetting!]:input.type==='checkbox'?input.checked:Number(input.value),preset:'custom'});sync();});
  q('[data-pro-apply]').addEventListener('click',()=>{audioEngine.setProSettings(draft);q('[data-pro-save]').textContent=t(writePro(draft)?'studioSaved':'studioSessionOnly');});
  const initial=audioEngine.getProRouting();
  if(context){q<HTMLInputElement>('[data-route-monitor]').checked=initial.externalMonitor;q<HTMLInputElement>('[data-route-duck]').checked=initial.duck;q<HTMLInputElement>('[data-route-volume]').value=String(initial.externalVolume);q<HTMLInputElement>('[data-route-db]').value=String(initial.duckDb);
    q('[data-route-apply]').addEventListener('click',()=>context.saveRouting({monitor:q<HTMLInputElement>('[data-route-monitor]').checked,duck:q<HTMLInputElement>('[data-route-duck]').checked,volume:Number(q<HTMLInputElement>('[data-route-volume]').value),db:Number(q<HTMLInputElement>('[data-route-db]').value)}));}
  const consent=q<HTMLInputElement>('[data-stem-consent]'), stemStart=q<HTMLButtonElement>('[data-stem-start]'), stemStop=q<HTMLButtonElement>('[data-stem-stop]');
  const same=(a:StemScope|null,b:StemScope|null)=>!!a&&!!b&&a.token===b.token&&JSON.stringify(a.speakers.map(s=>s.key).sort())===JSON.stringify(b.speakers.map(s=>s.key).sort());
  const refresh=()=>{
    const sample=read(), route=audioEngine.getProRouting(), status=audioEngine.getProStatus();
    q('[data-pro-status]').textContent=t(status==='active'?'proActive':status==='loading'?'proLoading':status==='unavailable'?'proUnavailable':'proOff');
    q('[data-pro-live]').textContent=t(readiness[liveDspReadiness(sample)]);
    q('[data-pro-route]').textContent=t('proRouteState',{mic:route.mic,monitor:t(route.monitor?'proYes':'proNo'),external:t(route.external?'proYes':'proNo'),remote:route.remoteCount});
    const scope=context?.stemScope()??null;
    if(consent.checked&&!same(consentScope,scope)){consent.checked=false;consentScope=null;}
    q('[data-stem-scope]').textContent=scope?scope.speakers.map(s=>s.label).join(' · '):t('proStemsUnavailable');
    consent.disabled=!!active||!scope;stemStart.disabled=!!active||!scope||!consent.checked;stemStop.disabled=!active;
  };
  consent.addEventListener('change',()=>{consentScope=consent.checked?(context?.stemScope()??null):null;refresh();});
  q('[data-stem-start]').addEventListener('click',()=>{
    const scope=context?.stemScope()??null;if(!scope||!consent.checked||!same(consentScope,scope)||active)return;
    if(!window.confirm(t('proStemConfirm')))return;
    const files=q('[data-stem-files]');files.replaceChildren();
    const capture=audioEngine.startProStems(scope.speakers,()=>alive&&same(scope,context?.stemScope()??null));
    if(!capture){q('[data-stem-status]').textContent=t('proStemsUnavailable');return;}
    active=capture;consent.checked=false;consentScope=null;q('[data-stem-status]').textContent=t('proStemRecording');refresh();
    void capture.done.then(result=>{if(!alive)return;active=null;q('[data-stem-status]').textContent=t(result.status==='complete'?'proStemReady':result.status==='revoked'?'proStemRevoked':'proStemError');
      result.files.forEach((file,index)=>{const button=document.createElement('button');button.type='button';button.className='btn btn-secondary';button.textContent=`${t('proStemDownload')} ${index+1} · ${file.label}`;
        button.addEventListener('click',()=>{const url=URL.createObjectURL(file.blob);const a=document.createElement('a');a.href=url;a.download=`clubbox-stem-${index+1}.webm`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),30_000);});files.append(button);});refresh();});
  });
  stemStop.addEventListener('click',()=>active?.stop());
  const bench=q<HTMLButtonElement>('[data-bench-run]'),loop=q<HTMLButtonElement>('[data-loop-run]');
  const run=(test:()=>Promise<unknown>)=>{bench.disabled=true;loop.disabled=true;q('[data-bench-out]').textContent=t('proLoading');void test().then(report=>{if(alive)q('[data-bench-out]').textContent=JSON.stringify(report,null,2);}).catch((err: unknown)=>{if(alive)q('[data-bench-out]').textContent=t('proUnavailable')+(err instanceof AudioStageError?` [${err.stage}: ${err.reason}]`:'');}).finally(()=>{if(alive){bench.disabled=false;loop.disabled=false;}});};
  bench.addEventListener('click',()=>run(()=>runStudioBenchmark(studioDraft(),draft)));
  loop.addEventListener('click',()=>run(()=>runStudioLoopback(studioDraft(),draft)));
  const timer=window.setInterval(refresh,500);refresh();
  return ()=>{if(!alive)return;alive=false;window.clearInterval(timer);active?.stop('revoked');active=null;root.replaceChildren();};
}
