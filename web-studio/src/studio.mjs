import {MAX_CAPTION_BYTES,parseCaptions,rankCaptions} from './captions.mjs';
import {findHighlights} from './highlights.mjs';
import {MAX_FILE_BYTES, MAX_SOURCE_TIME, validRange, trimArgs, filenameFor} from './trim.mjs';

const $ = id => document.getElementById(id);
const input = $('file'), video = $('video'), start = $('start'), end = $('end'), seek = $('seek');
const play = $('play'), exportButton = $('export'), cancel = $('cancel'), progress = $('progress');
const error = $('file-error'), status = $('status'), download = $('download');
const clamp = (value, min, max) => Math.max(min, Math.min(max,value));
const floor = time => Math.floor(time*100)/100;
let demoSource=null;
let source=null, sourceUrl='', resultUrl='', request=null, loadingFile=0;
let previewEnd=null, pendingPlay=null, playing=false, previewTimer=0;
let maxTime=0, engine=null, engineReady=false, hasExported=false;
let scanTask=null, suggested=[], captionCues=[], captionName="", captionRead=0, captionLoading=false;
const captionInput=$('caption-file'), removeCaption=$('remove-caption'), captionStatus=$('caption-status');
const captionHint='Optional SRT or VTT from this video. Helps keep the setup and payoff together.';
const scan=$('scan'), stopScan=$('stop-scan'), scanProgress=$('scan-progress'), cuts=$('suggestions');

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
  exportButton.disabled=!valid||!!request||!!scanTask;
  scan.disabled=!ready||maxTime<3||!!request||!!scanTask||captionLoading;
  $('caption-tools').hidden=!ready||maxTime<7;
  captionInput.disabled=removeCaption.disabled=!!request||!!scanTask;
  $('caption-label').setAttribute('aria-disabled',String(captionInput.disabled));
  removeCaption.hidden=!captionName;
  for(const button of cuts.querySelectorAll('button')) {
    button.disabled=!!request||!!scanTask;
    const matches=Math.abs(Number(button.dataset.start)-value.start)<.01&&Math.abs(Number(button.dataset.end)-value.end)<.01;
    button.setAttribute('aria-pressed',String(matches));
  }
  $('selection').setAttribute('x',valid?String(1000*value.start/maxTime):'0');
  $('selection').setAttribute('width',valid?String(1000*(value.end-value.start)/maxTime):'0');
  $('duration').textContent=valid?`${(value.end-value.start).toFixed(2)} s`:'0.00 s';
  $('range-note').textContent=ready&&!valid?'In and Out must be within the video, 0.5 to 60 seconds apart.':'Choose a clip from 0.5 to 60 seconds.';
}
function updateTime() {
  if (!maxTime) return;
  const now=clamp(video.currentTime,0,maxTime);
  seek.value=String(now);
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
  if(scanTask) {scanTask.controller.abort(); clearScan(scanTask);}
  $('caption-tools').open=false; captionRead++; captionCues=[]; captionName=''; captionLoading=false; captionInput.value=''; captionStatus.textContent=captionHint;
  suggested=[]; drawSuggestions(); scanNote('Find changes in motion or audio in your video.');
  video.hidden=true; $('empty').hidden=false; $('guides').hidden=true;
  if(sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl=''; video.removeAttribute('src'); video.load();
  $('filename').textContent='Your footage'; $('file-detail').textContent='MP4, MOV or WebM · up to 100 MB';
  $('file-label-text').textContent='Choose video'; $('source-state').textContent='NO VIDEO';
  $('clock').value='00:00 / 00:00'; seek.value='0';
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
  const demo=source===demoSource && maxTime>=14;
  start.value=demo?'6':'0'; end.value=demo?'14':String(Math.min(15,maxTime));
  if(demo) video.currentTime=6;
  seek.max=start.max=end.max=String(maxTime);
  $('filename').textContent=source.name;
  $('file-detail').textContent=`${width} × ${height} · ${formatTime(maxTime)} · ${(source.size/1e6).toFixed(1)} MB`;
  $('file-label-text').textContent='Change video'; $('source-state').textContent='SOURCE READY';
  video.hidden=false; $('empty').hidden=true;
  $('guides').hidden=!$('safe').checked;
  report(demo?'Sample cut set to 00:06–00:14. Preview it or change the cut.':'Set your in and out points, then export.');
  scanNote(maxTime<3?'Use a video at least 3 seconds long to find highlights.':'Find changes in motion or audio in your video.');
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
  if(request||scanTask||!source||!maxTime) return;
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
const scanNote=(note)=>{$('scan-status').textContent=note;};
function invalidateSuggestions(){
  suggested=[]; drawSuggestions();
  scanNote(captionName?'Find highlights using your captions.':'Find changes in motion or audio in your video.');
}
captionInput.addEventListener('change',async()=>{
  const file=captionInput.files?.[0]; captionInput.value='';
  if(!file||!source||request||scanTask||maxTime<7) return;
  const token=++captionRead;
  captionLoading=true; updateRange();
  captionStatus.textContent='Reading captions on this device…';
  try{
    if(!/\.(srt|vtt)$/i.test(file.name)||file.size>MAX_CAPTION_BYTES||!file.size)
      throw new Error('Choose an SRT or VTT file no larger than 512 KB.');
    const raw=await file.text();
    if(token!==captionRead) return;
    const lines=parseCaptions(raw,maxTime);
    if(!lines.length) throw new Error('No timed captions match this video. Try its original SRT or VTT file.');
    captionCues=lines; captionName=file.name;
    invalidateSuggestions();
    captionStatus.textContent=captionName+' added. Captions stay on this device.';
  }catch(error){
    if(token===captionRead) captionStatus.textContent=(error.name==='NotReadableError'?'Couldn’t read that file. Choose it again.':error.message)+(captionName?' Still using '+captionName+'.':'');
  }finally{
    if(token===captionRead){captionLoading=false;updateRange();}
  }
});
removeCaption.addEventListener('click',()=>{
  captionRead++; captionLoading=false; captionName=''; captionCues=[];
  invalidateSuggestions(); captionStatus.textContent=captionHint; captionInput.focus();
});
function drawSuggestions() {
  cuts.replaceChildren();
  cuts.hidden=!suggested.length;
  for(const [index,cut] of suggested.entries()){
    const item=document.createElement('li'), button=document.createElement('button'), details=document.createElement('span');
    const timing=document.createElement('strong'), reason=document.createElement('small'), arrow=document.createElement('span');
    timing.textContent=`${formatTime(cut.start)} – ${formatTime(cut.end)}`;
    reason.textContent=cut.reason;
    arrow.textContent='↳'; arrow.setAttribute('aria-hidden','true');
    details.append(timing,reason);
    button.className='button cut'; button.type='button';
    button.dataset.start=String(cut.start); button.dataset.end=String(cut.end);
    button.setAttribute('aria-label',`Use suggestion ${index+1}: ${timing.textContent}, ${cut.reason}`);
    button.append(details,arrow);
    button.addEventListener('click',()=>{
      if(request||scanTask) return;
      stopPreview(); start.value=String(cut.start); end.value=String(cut.end);
      optionsChanged(); video.currentTime=cut.start; updateTime();
      report('Suggested cut selected. Preview it or export.');
    });
    item.append(button); cuts.append(item);
  }
  updateRange();
}
function clearScan(task){
  if(scanTask!==task) return;
  clearTimeout(task.timeout); scanTask=null;
  scanProgress.hidden=stopScan.hidden=true; scan.hidden=false;
  updateRange();
}
stopScan.addEventListener('click',()=>{
  if(!scanTask)return;
  const task=scanTask;
  task.controller.abort(); clearScan(task);
  scanNote('Scan canceled. Your cut is unchanged.'); scan.focus();
});
scan.addEventListener('click',async()=>{
  if(!source||!sourceUrl||maxTime<3||request||scanTask||captionLoading)return;
  const controller=new AbortController();
  const task={controller,timeout:0};
  scanTask=task;
  task.timeout=setTimeout(()=>{
    if(scanTask!==task) return;
    controller.abort(); clearScan(task);
    scanNote('Scan took too long on this device. Try a shorter source or trim manually.');
  },35000);
  scan.hidden=true; stopScan.hidden=scanProgress.hidden=false;
  scanProgress.value=0;
  stopPreview(); updateRange();
  scanNote('Checking your video on this device…');
  try{
    const captionCuts=rankCaptions(captionCues,maxTime);
    const list=captionCuts.length?captionCuts:await findHighlights({file:source,url:sourceUrl,duration:maxTime,signal:controller.signal,
      onProgress:fraction=>{if(scanTask===task) scanProgress.value=Math.round(fraction*94);}});
    if(scanTask!==task || controller.signal.aborted) return;
    suggested=list; drawSuggestions();
    const label=captionCuts.length?'From captions: ':captionName?'No clear caption cut. Using motion and audio: ':'';
    scanNote(label+(list.length?`Found ${list.length} possible ${list.length===1?'cut':'cuts'}. Pick one to preview or edit it.`:'No clear highlights found. You can still set the cut manually.'));
  }catch{
    if(scanTask===task&&!controller.signal.aborted) scanNote('Couldn’t scan this video. You can still trim it manually.');
  }finally{clearScan(task);}
});
window.addEventListener('pagehide',()=>{
  if(scanTask){const task=scanTask; task.controller.abort(); clearScan(task); scanNote('Scan stopped when you left the editor.');}
  if(request) {const task=request; shutdownEngine(); conclude(task); report('Export stopped when you left the editor.');}
  else shutdownEngine();
});
updateRange();

if(new URLSearchParams(location.search).get('demo')==='1'){
  const revision=loadingFile;
  report('Opening the included sample…');
  fetch(relative('./ridge-sample.mp4'),{signal:AbortSignal.timeout(10000)})
    .then(response=>{if(!response.ok) throw new Error('Sample unavailable'); return response.blob();})
    .then(blob=>{
      if(revision!==loadingFile) return;
      demoSource=new File([blob],'Last light · sample.mp4',{type:'video/mp4'});
      return pick(demoSource);
    })
    .catch(()=>{if(revision===loadingFile) report('Couldn’t open the sample. You can still choose your own video.',true);});
}
