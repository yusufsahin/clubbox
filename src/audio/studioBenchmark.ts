import { createStudioChain, type StudioDspSettings } from './studioDsp';
import { AudioStageError, createProNode, proEnabled, withAudioDeadline, type ProSettings } from './studioPro';
export type BenchmarkReport = { schema: 1; sampleRate: number; durationMs: number; renderMs: number; realtimeFactor: number; rmsDb: number; peakDb: number; clippedSamples: number; workletDelayMs: number; worklet: boolean };
export function measureBench(samples: Float32Array): Pick<BenchmarkReport,'rmsDb'|'peakDb'|'clippedSamples'> {
  let sum=0, peak=0, clippedSamples=0;
  for(const x of samples) { if(!Number.isFinite(x)) throw new Error('Non-finite output'); sum+=x*x; peak=Math.max(peak,Math.abs(x)); if(Math.abs(x)>=.999) clippedSamples++; }
  const db=(v:number)=>20*Math.log10(Math.max(1e-6,v));
  return {rmsDb:db(Math.sqrt(sum/Math.max(1,samples.length))),peakDb:db(peak),clippedSamples};
}
/** No devices, playback, network, or room audio: synthetic signal only. */
export async function runStudioBenchmark(studio: StudioDspSettings, pro: ProSettings): Promise<BenchmarkReport> {
  const rate=48000, seconds=2, ctx=new OfflineAudioContext(1,rate*seconds,rate);
  const buffer=ctx.createBuffer(1,rate*seconds,rate), data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++) { const time=i/rate; const gain=time<.25?.001:time<1?.18:.75; data[i]=gain*(.72*Math.sin(2*Math.PI*220*time)+.28*Math.sin(2*Math.PI*7500*time)); }
  const source=ctx.createBufferSource(); source.buffer=buffer;
  const chain=createStudioChain(ctx,studio); source.connect(chain.input);
  let worklet: AudioWorkletNode | null = null;
  try {
    worklet = proEnabled(pro) ? await createProNode(ctx, pro) : null;
    let processorFailed = false;
    if (worklet) {
      worklet.onprocessorerror = () => { processorFailed = true; };
      chain.output.connect(worklet);
      worklet.connect(ctx.destination);
    } else chain.output.connect(ctx.destination);
    source.start();
    const started = performance.now();
    const rendered = await withAudioDeadline('offline-render', ctx.startRendering(), 12000);
    const renderMs = Math.max(.01, performance.now() - started);
    if (processorFailed) throw new AudioStageError('processor-error');
    const result = measureBench(rendered.getChannelData(0));
    if (result.rmsDb <= -65) throw new AudioStageError('silent-output');
    return { schema:1, sampleRate:rate, durationMs:seconds*1000, renderMs, realtimeFactor:seconds*1000/renderMs, workletDelayMs:worklet?128/rate*1000:0, worklet:!!worklet, ...result };
  } finally {
    if (worklet) { worklet.onprocessorerror = null; worklet.disconnect(); }
    source.disconnect();
    chain.dispose();
  }
}

/** Local browser-to-browser loopback using a generated tone, not Agora or a room.
 * No STUN/TURN servers, no microphone, no playback. Closes both peers on every exit.
 */
export async function runStudioLoopback(studio: StudioDspSettings, pro: ProSettings): Promise<{ receivedRmsDb:number; receivedPeakDb:number; connected:boolean; sampleRate:number; }> {
  const ctx=new AudioContext({sampleRate:48000});
  let left:RTCPeerConnection|null=null,right:RTCPeerConnection|null=null;
  let chain:ReturnType<typeof createStudioChain>|null=null,worklet:AudioWorkletNode|null=null,osc:OscillatorNode|null=null;
  let destination:MediaStreamAudioDestinationNode|null=null, source:MediaStreamAudioSourceNode|null=null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let aborted=false;
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{aborted=true;reject(new Error('Local loopback timeout'));},10000);});
  const check=()=>{if(aborted)throw new Error('Local loopback cancelled');};
  const cleanup=async()=>{aborted=true;clearTimeout(timer);left?.close();right?.close();try{osc?.stop();}catch{/* not started */}source?.disconnect();chain?.dispose();worklet?.disconnect();destination?.stream.getTracks().forEach(track=>track.stop());await ctx.close().catch(()=>undefined);};
  const run=async()=>{
    await ctx.resume();check();
    left=new RTCPeerConnection({iceServers:[]});right=new RTCPeerConnection({iceServers:[]});
    const a=left,b=right;
    const pendingA:RTCIceCandidate[]=[];const pendingB:RTCIceCandidate[]=[];
    a.onicecandidate=e=>{if(e.candidate){if(b.remoteDescription)void b.addIceCandidate(e.candidate).catch(()=>undefined);else pendingB.push(e.candidate);}};
    b.onicecandidate=e=>{if(e.candidate){if(a.remoteDescription)void a.addIceCandidate(e.candidate).catch(()=>undefined);else pendingA.push(e.candidate);}};
    const incoming=new Promise<MediaStreamTrack>(resolve=>{b.ontrack=e=>resolve(e.track);});
    destination=ctx.createMediaStreamDestination();
    osc=ctx.createOscillator();osc.frequency.value=440;
    const level=ctx.createGain();level.gain.value=.18;osc.connect(level);
    chain=createStudioChain(ctx,studio);level.connect(chain.input);
    if(proEnabled(pro)){worklet=await createProNode(ctx,pro);if(aborted)worklet.disconnect();check();chain.output.connect(worklet);worklet.connect(destination);}else chain.output.connect(destination);
    const track=destination.stream.getAudioTracks()[0];a.addTrack(track,destination.stream);osc.start();
    await a.setLocalDescription(await a.createOffer());check();await b.setRemoteDescription(a.localDescription!);check();
    for(const ice of pendingB.splice(0))await b.addIceCandidate(ice);
    await b.setLocalDescription(await b.createAnswer());check();await a.setRemoteDescription(b.localDescription!);check();
    for(const ice of pendingA.splice(0))await a.addIceCandidate(ice);
    const received=await incoming;check();source=ctx.createMediaStreamSource(new MediaStream([received]));
    const analyser=ctx.createAnalyser();analyser.fftSize=2048;source.connect(analyser);
    // Silent sink ensures the analyser graph is rendered but never audible.
    const silent=ctx.createGain();silent.gain.value=0;analyser.connect(silent);silent.connect(ctx.destination);
    const samples=new Float32Array(analyser.fftSize);let result=measureBench(samples);
    for(let i=0;i<30;i++){await new Promise(resolve=>setTimeout(resolve,150));check();analyser.getFloatTimeDomainData(samples);result=measureBench(samples);if(result.rmsDb>-65)break;}
    if(result.rmsDb<=-65)throw new Error('No decoded local audio');
    return {receivedRmsDb:result.rmsDb,receivedPeakDb:result.peakDb,connected:a.connectionState==='connected',sampleRate:ctx.sampleRate};
  };
  try{return await Promise.race([run(),deadline]);}
  finally{await cleanup();}
}
