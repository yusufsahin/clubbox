import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceDuckHold, AudioStageError, choosePro, DEFAULT_PRO, liveDspReadiness, loadProWorkletSource, optimizeVoice, sanitizePro, withAudioDeadline } from '../src/audio/studioPro.ts';
import { DEFAULT_STUDIO_DSP } from '../src/audio/studioDsp.ts';
import { measureBench } from '../src/audio/studioBenchmark.ts';
import { StemCapture } from '../src/audio/stemCapture.ts';
import type { DoctorSample } from '../src/audio/audioDoctor.ts';
import { AudioEngine } from '../src/audio/audioEngine.ts';
import { DynamicsChannel, estimatedPeak } from '../src/audio/worklets/studio-pro-dynamics.js';

test('Pro is opt-in, rejects coercion and clamps settings',()=>{
  assert.equal(DEFAULT_PRO.gate,false);assert.equal(DEFAULT_PRO.deEss,false);assert.equal(DEFAULT_PRO.limiter,false);
  const s=sanitizePro({gate:'true',gateDb:999,deEssDb:-99,ceilingDb:0,duckHoldMs:Infinity});
  assert.equal(s.gate,false);assert.equal(s.gateDb,-25);assert.equal(s.deEssDb,0);assert.equal(s.ceilingDb,-1);assert.equal(s.duckHoldMs,250);
  assert.equal(choosePro('off').limiter,false);assert.equal(choosePro('broadcast').limiter,true);
});
test('optimizer declines uncertain, quiet, clipping measurements; never suggests gain boost or unmeasured de-essing',()=>{
  const sample={noiseDb:-55,voiceDb:-24,peakDb:-8,nearClip:false,advice:'healthy' as const};
  assert.equal(optimizeVoice({...sample,nearClip:true},DEFAULT_STUDIO_DSP),null);
  assert.equal(optimizeVoice({...sample,voiceDb:null},DEFAULT_STUDIO_DSP),null);
  assert.equal(optimizeVoice({...sample,advice:'quiet'},DEFAULT_STUDIO_DSP),null);
  const p=optimizeVoice(sample,DEFAULT_STUDIO_DSP)!;assert.equal(p.pro.gate,true);assert.equal(p.pro.gateDb,-47);assert.equal(p.pro.deEss,false);
  assert.equal(optimizeVoice({...sample,noiseDb:-32,advice:'noisy'},DEFAULT_STUDIO_DSP)!.pro.gate,false);
});
test('ducking has hysteresis, hold and immediate mute release',()=>{
  const cfg={...choosePro('speech'),duckThreshold:.2,duckHoldMs:250};
  let d=advanceDuckHold({speaking:false,until:0},100,.21,false,cfg);assert.equal(d.speaking,true);
  d=advanceDuckHold(d,200,.15,false,cfg);assert.equal(d.until,450);d=advanceDuckHold(d,400,.01,false,cfg);assert.equal(d.speaking,true);
  assert.equal(advanceDuckHold(d,451,0,false,cfg).speaking,false);assert.equal(advanceDuckHold(d,201,.9,true,cfg).speaking,false);
});
test('live DSP cannot report a processed route as validated',()=>{
  const s:DoctorSample={mode:'live',inRoom:true,joined:true,speaker:true,muted:false,mic:'live',context:'running',music:false,rtt:20,sendBitrate:60,uplink:1};
  assert.equal(liveDspReadiness(s),'needsPeerTest');assert.equal(liveDspReadiness({...s,mode:'sandbox'}),'sandbox');assert.equal(liveDspReadiness({...s,muted:true}),'muted');assert.equal(liveDspReadiness({...s,music:true}),'music');
});
const render=(hz:number,amp:number,config:Record<string,unknown>)=>{
  const channel=new DynamicsChannel(48000,config);const inBuf=new Float32Array(128),out=new Float32Array(128);const result=new Float32Array(128*400);
  for(let b=0;b<400;b++){for(let i=0;i<128;i++)inBuf[i]=amp*Math.sin(2*Math.PI*hz*(b*128+i)/48000);channel.process(inBuf,out);result.set(out,b*128);}
  return result.subarray(24000);
};
test('real worklet algorithm attenuates quiet noise while preserving voice',()=>{
  const low=measureBench(render(220,.001,{gate:true,gateDb:-48}));const flat=measureBench(render(220,.001,{}));
  assert.ok(low.rmsDb<flat.rmsDb-20);const voice=measureBench(render(220,.15,{gate:true,gateDb:-48}));assert.ok(voice.rmsDb> -22);
});
test('de-esser reduces a high-frequency signal more than low-frequency voice',()=>{
  const config={deEss:true,deEssDb:8};
  const high=measureBench(render(9000,.3,config)),low=measureBench(render(220,.3,config));
  const flat=measureBench(render(9000,.3,{}));assert.ok(high.rmsDb<flat.rmsDb-2);assert.ok(low.rmsDb>flat.rmsDb-1);
});
test('estimated peak detects overshoot and limiter contains sample peaks',()=>{
  assert.ok(estimatedPeak(new Float32Array([-.8,.8,.8,-.8]))>.8);
  const result=measureBench(render(9000,1.8,{limiter:true,ceilingDb:-3}));assert.ok(result.peakDb<=-3);assert.equal(result.clippedSamples,0);
  assert.throws(()=>measureBench(new Float32Array([NaN])));
});
test('benchmark reports known RMS and clip count',()=>{const m=measureBench(new Float32Array([1,-1,1,-1]));assert.equal(m.rmsDb,0);assert.equal(m.peakDb,0);assert.equal(m.clippedSamples,4);});
test('stem capture denies missing consent before creating any graph',async()=>{
  const capture=new StemCapture(()=>false);assert.equal(capture.start({} as AudioContext,[{label:'speaker',node:{} as AudioNode}]),false);assert.deepEqual(await capture.done,{status:'revoked',files:[]});
});
class FakeRecorder {
  static items:FakeRecorder[]=[];
  state='inactive';ondataavailable:((e:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;onerror:(()=>void)|null=null;
  constructor(){FakeRecorder.items.push(this);}
  start(){this.state='recording';}
  stop(){this.state='inactive';queueMicrotask(()=>this.onstop?.());}
  send(text:string){this.ondataavailable?.({data:new Blob([text])});}
}
async function stemFixture(run:(ctx:AudioContext,node:AudioNode,stopped:()=>number)=>Promise<void>){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'MediaRecorder');let stopped=0;FakeRecorder.items=[];
  Object.defineProperty(globalThis,'MediaRecorder',{configurable:true,value:FakeRecorder});
  const ctx={createMediaStreamDestination:()=>({stream:{getTracks:()=>[{stop:()=>stopped++}]},disconnect(){}})} as unknown as AudioContext;
  const node={connect(){},disconnect(){}} as unknown as AudioNode;
  try{await run(ctx,node,()=>stopped);}finally{if(previous)Object.defineProperty(globalThis,'MediaRecorder',previous);else Reflect.deleteProperty(globalThis,'MediaRecorder');}
}
test('two stems finalize separately, preserve data and stop only owned destination tracks',()=>stemFixture(async(ctx,node,stopped)=>{
  const capture=new StemCapture(()=>true);assert.equal(capture.start(ctx,[{label:'a',node},{label:'b',node}]),true);
  FakeRecorder.items[0].send('one');FakeRecorder.items[1].send('two');capture.stop();const done=await capture.done;
  assert.equal(done.status,'complete');assert.equal(await done.files[0].blob.text(),'one');assert.equal(await done.files[1].blob.text(),'two');assert.equal(stopped(),2);
}));
test('revocation discards all stems and releases capture',()=>stemFixture(async(ctx,node,stopped)=>{
  let allowed=true;const capture=new StemCapture(()=>allowed);assert.equal(capture.start(ctx,[{label:'a',node}]),true);
  FakeRecorder.items[0].send('old');allowed=false;FakeRecorder.items[0].send('boundary');assert.deepEqual(await capture.done,{status:'revoked',files:[]});assert.equal(stopped(),1);
}));
test('existing mixed recording and separate stems are mutually exclusive',async()=>{
  const engine=new AudioEngine();Object.assign(engine,{stemCapture:{}});assert.equal(engine.startRecording('a'),false);assert.equal(engine.toggleRecording('a'),false);assert.equal(engine.getRecorderState(),'idle');
  const busy=new AudioEngine();Object.assign(busy,{ctx:{state:'running'},remoteNodes:new Map([['1',{source:{}}]]),recorder:{state:'recording'}});assert.equal(busy.startProStems([{key:'1',label:'a'}],()=>true),null);
});


test('audio deadline preserves successful values and identifies rejection or timeout', async () => {
  assert.equal(await withAudioDeadline('offline-render', Promise.resolve(42), 50), 42);
  await assert.rejects(withAudioDeadline('worklet-source', Promise.reject(new Error('private detail')), 50),
    (err: unknown) => err instanceof AudioStageError && err.message === 'worklet-source: failed');
  await assert.rejects(withAudioDeadline('offline-render', new Promise(() => {}), 10),
    (err: unknown) => err instanceof AudioStageError && err.message === 'offline-render: timeout');
});
test('worklet loader uses bundled blob and releases it on success and timeout', async () => {
  let url = '';
  const source = 'registerProcessor("test", class {});';
  const ctx = { audioWorklet: { addModule: async (u: string) => {
    url = u; assert.ok(u.startsWith('blob:')); assert.equal(await (await fetch(u)).text(), source);
  } } } as unknown as BaseAudioContext;
  await loadProWorkletSource(ctx, source, 1000);
  await assert.rejects(fetch(url));
  const stalled = { audioWorklet: { addModule: (u: string) => { url = u; return new Promise(() => {}); } } } as unknown as BaseAudioContext;
  await assert.rejects(loadProWorkletSource(stalled, source, 10), /worklet-module: timeout/);
  await assert.rejects(fetch(url));
});
