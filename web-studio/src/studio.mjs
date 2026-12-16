import {MAX_FILE_BYTES, MAX_SOURCE_TIME, validRange, trimArgs, filenameFor} from './trim.mjs';

const $ = id => document.getElementById(id);
const input = $('file'), video = $('video'), start = $('start'), end = $('end'), seek = $('seek');
const play = $('play'), exportButton = $('export'), cancel = $('cancel'), progress = $('progress');
const error = $('file-error'), status = $('status'), download = $('download');
const clamp = (value, min, max) => Math.max(min, Math.min(max,value));
const floor = time => Math.floor(time*100)/100;
let source=null, sourceUrl='', resultUrl='', request=null, loadingFile=0;
let previewEnd=null, pendingPlay=null, playing=false, previewTimer=0;
let maxTime=0, engine=null, engineReady=false, hasExported=false;

const relative = path => new URL(path,import.meta.url).href;
const formatTime = seconds => {
  const value=Math.max(0,Math.floor(seconds));
  return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
};
const report = (message, isError=false) => { status.textContent=message; status.dataset.error=String(isError); };
const fileError = (message) => { error.textContent=message; error.hidden=!message; };
const clearResult = () => {
  if(resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl=''; download.hidden=true; download.removeAttribute('href');
};
const currentRange = () => ({start:start.valueAsNumber,end:end.valueAsNumber,duration:maxTime,mode:$('frame-mode').value,keepAudio:$('sound').checked});
function updateRange() {
  const value=currentRange();
  const ready=!!source && maxTime>=.5;
  const valid=ready&&validRange(value.start,value.end,maxTime);
  $('edits').disabled=!ready||!!request;
  input.disabled=!!request;
  $('file-label').setAttribute('aria-disabled',String(!!request));
  seek.disabled=!ready||!!request;
  play.disabled=!valid||!!request;
  exportButton.disabled=!valid||!!request;
  $('duration').textContent=valid?`${(value.end-value.start).toFixed(2)} s`:'0.00 s';
  $('range-note').textContent=ready&&!valid?'In and Out must be within the video, 0.5 to 60 seconds apart.':'Choose a clip from 0.5 to 60 seconds.';
}
function updateTime() {
  if (!maxTime) return;
  const now=clamp(video.currentTime,0,maxTime);
  seek.value=String(now);
  $('segment').value=100*now/maxTime;
  $('clock').value=`${formatTime(now)} / ${formatTime(maxTime)}`;
}
function stopPreview() {
  cancelAnimationFrame(previewTimer); previewTimer=0;
  previewEnd=null; pendingPlay=null; playing=false;
  video.pause();
  $('play-text').textContent='Play selection';
}
function previewLoop() {
  if(!playing) return;
  if(video.ended || (previewEnd!==null && video.currentTime>=previewEnd)) {
    const at=previewEnd;
    stopPreview();
    if(at!==null) video.currentTime=at;
    updateTime();
    return;
  }
  previewTimer=requestAnimationFrame(previewLoop);
}
function beginPlay(target) {
  if(target.sequence!==loadingFile||request) return;
  previewEnd=target.end;
  playing=true;
  $('play-text').textContent='Pause preview';
  video.play().then(previewLoop).catch(() => {
    stopPreview(); report('Preview couldn’t play. Try another file or press Play again.',true);
  });
}
function resetSource() {
  stopPreview(); clearResult(); source=null; maxTime=0;
  video.hidden=true; $('empty').hidden=false; $('guides').hidden=true;
  if(sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl=''; video.removeAttribute('src'); video.load();
  $('filename').textContent='Start with a video'; $('file-detail').textContent='MP4, MOV or WebM · up to 100 MB';
  $('file-label-text').textContent='Choose video'; $('source-state').textContent='NO VIDEO';
  $('clock').value='00:00 / 00:00'; seek.value='0'; $('segment').value=0;
  start.value=end.value='0';
  updateRange();
}
async function pick(file) {
  if (!file || request) return;
  if(file.size>MAX_FILE_BYTES || file.size===0 || !/\.(mp4|mov|webm)$/i.test(file.name)) {
    fileError('Choose an MP4, MOV, or WebM video no larger than 100 MB.'); return;
  }
  const token=++loadingFile; resetSource(); fileError('');
  source=file; sourceUrl=URL.createObjectURL(file); video.src=sourceUrl;
  video.dataset.file=String(token);
  $('source-state').textContent='READING';
  report('Opening the video…');
}
input.addEventListener('change',() => {
  const file=input.files?.[0]; input.value=''; void pick(file);
});
const drop=$('drop');
drop.addEventListener('dragover',event=>{event.preventDefault(); if(!request) drop.dataset.over='true';});
drop.addEventListener('dragleave',event=>{if(!drop.contains(event.relatedTarget)) delete drop.dataset.over;});
drop.addEventListener('drop',event=>{event.preventDefault(); delete drop.dataset.over; void pick(event.dataTransfer.files?.[0]);});
video.addEventListener('loadedmetadata',() => {
  if(!source || Number(video.dataset.file)!==loadingFile) return;
  const width=video.videoWidth,height=video.videoHeight,duration=video.duration;
  if(!Number.isFinite(duration) || duration<.5 || duration>MAX_SOURCE_TIME || !width || !height || width>4096 || height>4096) {
    resetSource(); fileError('Use a video 0.5 seconds to 1 hour long, no more than 4096 pixels per side.'); report('Choose a shorter or smaller source.'); return;
  }
  maxTime=floor(duration);
  start.value='0'; end.value=String(Math.min(15,maxTime));
  seek.max=start.max=end.max=String(maxTime);
  $('filename').textContent=source.name;
  $('file-detail').textContent=`${width} × ${height} · ${formatTime(maxTime)} · ${(source.size/1e6).toFixed(1)} MB`;
  $('file-label-text').textContent='Change video'; $('source-state').textContent='SOURCE READY';
  video.hidden=false; $('empty').hidden=true;
  $('guides').hidden=!$('safe').checked;
  report('Set your in and out points, then export.');
  updateTime(); updateRange();
});
video.addEventListener('error',()=> {
  if(!source || video.getAttribute('src')!==sourceUrl) return;
  resetSource(); fileError('This browser can’t preview that file. Try an H.264 MP4.'); report('Choose a compatible video.');
});
video.addEventListener('timeupdate',updateTime);
video.addEventListener('seeked',()=> {
  if(!pendingPlay) return;
  const setting=pendingPlay;
  pendingPlay=null;
  if(Math.abs(video.currentTime-setting.start)<.15) beginPlay(setting);
});
video.addEventListener('ended',stopPreview);
seek.addEventListener('input',()=>{stopPreview(); video.currentTime=seek.valueAsNumber; updateTime();});
play.addEventListener('click',()=>{
  if(playing||pendingPlay) {stopPreview();return;}
  const value=currentRange();
  if(!validRange(value.start,value.end,maxTime)) return;
  const setting={...value,sequence:loadingFile};
  if(Math.abs(video.currentTime-value.start)<.01) beginPlay(setting);
  else {pendingPlay=setting; video.currentTime=value.start;}
});
function optionsChanged() {
  stopPreview(); clearResult(); updateRange();
  if(hasExported) report('Settings updated. Export again to apply your changes.');
}
for(const field of [start,end]) field.addEventListener('input',optionsChanged);
document.querySelectorAll('[data-mark]').forEach(button=>button.addEventListener('click',()=>{
  $(button.dataset.mark).value=String(floor(clamp(video.currentTime,0,maxTime))); optionsChanged();
}));
$('frame-mode').addEventListener('change',()=>{
  video.dataset.fit=String($('frame-mode').value==='fit'); optionsChanged();
});
$('sound').addEventListener('change',()=>{
  video.muted=!$('sound').checked; optionsChanged();
});
$('safe').addEventListener('change',()=>{$('guides').hidden=!$('safe').checked||!maxTime;});
function shutdownEngine() {
  if(engine) {engine.terminate(); engine=null;}
  engineReady=false;
}
function conclude(task) {
  if(request!==task) return;
  clearTimeout(task.timeout);
  request=null;
  progress.hidden=cancel.hidden=true;
  updateRange();
}
cancel.addEventListener('click',()=>{
  if(!request) return;
  const task=request;
  shutdownEngine();
  conclude(task); report('Export canceled. Your cut is unchanged.'); exportButton.focus();
});
exportButton.addEventListener('click',async()=>{
  if(request||!source||!maxTime) return;
  if(!('WebAssembly' in window) || !('Worker' in window)) {report('This browser can’t encode clips. Try a recent Chrome or Edge.',true);return;}
  const chosen=source;
  const options=currentRange();
  if(!validRange(options.start,options.end,maxTime)) return;
  stopPreview(); clearResult();
  const task={timeout:0}; request=task;
  task.timeout=setTimeout(()=>{
    if(request!==task) return;
    shutdownEngine(); conclude(task);
    report('The export timed out. Try a shorter clip or a desktop browser.',true);
  },180000);
  updateRange(); cancel.hidden=false; progress.hidden=false; progress.removeAttribute('value');
  let worker=null;
  try {
    report(engineReady?'Preparing your clip…':'Loading the encoder on first export (about 31 MB)…');
    if (!engine) {
      const {FFmpeg}=await import('./codec/ffmpeg/index.js');
      if(request!==task) return;
      engine=new FFmpeg();
    }
    worker=engine;
    if(!engineReady) {
      await worker.load({coreURL:relative('./codec/core/ffmpeg-core.js'),wasmURL:relative('./codec/core/ffmpeg-core.wasm')});
      if(request!==task) return;
      engineReady=true;
    }
    const percentage=(event)=>{
      if(request!==task||!Number.isFinite(event.time)) return;
      progress.value=Math.round(clamp(event.time/1e6/(options.end-options.start)*100,1,95));
    };
    worker.on('progress',percentage);
    try {
      const bytes=new Uint8Array(await chosen.arrayBuffer());
      if(request!==task) return;
      await worker.writeFile('source.media',bytes);
      if(request!==task) return;
      report('Rendering 9:16 MP4. Keep this tab open.');
      progress.value=1;
      const code=await worker.exec(trimArgs(options),150000);
      if(request!==task) return;
      if(code!==0) throw new Error('Encoder failed');
      const result=await worker.readFile('output.mp4');
      if(request!==task) return;
      if(!(result instanceof Uint8Array) || result.byteLength<200) throw new Error('Missing output');
      resultUrl=URL.createObjectURL(new Blob([result],{type:'video/mp4'}));
      download.href=resultUrl; download.download=filenameFor(chosen); download.hidden=false;
      hasExported=true;
      report(`MP4 ready · ${(result.byteLength/1e6).toFixed(2)} MB`);
    } finally {
      worker.off('progress',percentage);
      // Clear per-export data without carrying any source footage into the next operation.
      if(request===task && engineReady) {
        await Promise.allSettled([worker.deleteFile('source.media'),worker.deleteFile('output.mp4')]);
      }
    }
  } catch {
    if(request===task) {
      const phase=engineReady; shutdownEngine();
      report(phase?'Couldn’t encode this clip. Try a shorter selection or a different video.':'Couldn’t load the encoder. Check your connection and try again.',true);
    }
  } finally {conclude(task);}
});
window.addEventListener('pagehide',()=>{
  if(request) {const task=request; shutdownEngine(); conclude(task); report('Export stopped when you left the editor.');}
  else shutdownEngine();
});
updateRange();
