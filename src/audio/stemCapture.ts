export const MAX_STEMS = 4;
export const MAX_STEM_DURATION_MS = 60_000;
export const MAX_STEM_BYTES = 16 * 1024 * 1024;
export type StemInput = { label: string; node: AudioNode };
export type StemFile = { label: string; blob: Blob };
export type StemResult = { status: 'complete'|'revoked'|'error'; files: StemFile[] };
type Slot = { input: StemInput; dest: MediaStreamAudioDestinationNode; recorder: MediaRecorder; chunks: Blob[]; stopped: boolean };
/** Small, explicit local export. No persistence until the user downloads a file. */
export class StemCapture {
  private slots: Slot[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private deadline = 0;
  private stopDeadline: ReturnType<typeof setTimeout> | null = null;
  private bytes = 0;
  private stopping = false;
  private finished = false;
  private status: StemResult['status'] = 'complete';
  private resolve!: (result: StemResult) => void;
  readonly done = new Promise<StemResult>(resolve => { this.resolve=resolve; });
  private allowed: () => boolean;
  constructor(allowed: () => boolean) { this.allowed=allowed; }
  private permitted(): boolean { try { return this.allowed(); } catch { return false; } }
  start(ctx: AudioContext, inputs: StemInput[]): boolean {
    if(this.finished || this.stopping || this.slots.length || inputs.length<1 || inputs.length>MAX_STEMS || !this.permitted()) { this.stop('revoked'); return false; }
    try {
      for(const input of inputs) {
        const dest=ctx.createMediaStreamDestination();
        let recorder: MediaRecorder;
        try { recorder=new MediaRecorder(dest.stream,{mimeType:'audio/webm;codecs=opus'}); }
        catch(err){ dest.stream.getTracks().forEach(track=>track.stop()); dest.disconnect(); throw err; }
        const slot:Slot={input,dest,recorder,chunks:[],stopped:false}; this.slots.push(slot);
        input.node.connect(dest);
        recorder.ondataavailable=e=>{
          if(this.finished || this.status!=='complete') return;
          if(!this.permitted()){this.stop('revoked');return;}
          if(this.bytes+e.data.size>MAX_STEM_BYTES){this.stop('error');return;}
          this.bytes+=e.data.size;if(e.data.size)slot.chunks.push(e.data);
        };
        recorder.onerror=()=>this.stop('error');
        recorder.onstop=()=>{slot.stopped=true;if(!this.stopping)this.stop('error');this.maybeFinish();};
      }
      if(!this.permitted()){this.stop('revoked');return false;}
      for(const slot of this.slots) slot.recorder.start(250);
      this.deadline=performance.now()+MAX_STEM_DURATION_MS;
      this.timer=setInterval(()=>{ if(!this.permitted())this.stop('revoked');else if(performance.now()>=this.deadline)this.stop(); },100);
      return true;
    } catch {this.stop('error');return false;}
  }
  stop(status:StemResult['status']='complete'):void {
    if(this.finished)return;
    if(status!=='complete')this.status=status;
    if(!this.permitted())this.status='revoked';
    if(this.status!=='complete')for(const slot of this.slots)slot.chunks.length=0;
    if(this.stopping)return;
    this.stopping=true;if(this.timer!==null)clearInterval(this.timer);this.timer=null;
    // Disconnect immediately on revocation; don't stop any original speaker track.
    for(const slot of this.slots){
      try{slot.input.node.disconnect(slot.dest);}catch{/* already disconnected */}
      try{if(slot.recorder.state!=='inactive')slot.recorder.stop();else slot.stopped=true;}catch{slot.stopped=true;this.status='error';}
    }
    this.stopDeadline=setTimeout(()=>{this.status='error';this.finish();},2000);
    this.maybeFinish();
  }
  private maybeFinish():void {if(this.stopping && this.slots.every(slot=>slot.stopped))this.finish();}
  private finish():void {
    if(this.finished)return;this.finished=true;
    if(this.stopDeadline!==null)clearTimeout(this.stopDeadline);this.stopDeadline=null;
    if(!this.permitted())this.status='revoked';
    if(this.status==='complete' && this.slots.some(slot=>!slot.chunks.length))this.status='error';
    const files=this.status==='complete'?this.slots.map(slot=>({label:slot.input.label,blob:new Blob(slot.chunks,{type:'audio/webm;codecs=opus'})})):[];
    for(const slot of this.slots){
      slot.recorder.ondataavailable=null;slot.recorder.onerror=null;slot.recorder.onstop=null;
      try{slot.input.node.disconnect(slot.dest);}catch{/* already disconnected */}
      try{slot.dest.disconnect();}catch{/* no output */}
      slot.dest.stream.getTracks().forEach(track=>track.stop());slot.chunks.length=0;
    }
    this.slots=[];this.resolve({status:this.status,files});
  }
}
