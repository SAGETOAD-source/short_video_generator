const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const floor=(x)=>Math.floor(x*100)/100;

export function cutLength(duration) {
  // Keep short footage editable rather than always suggesting the whole file.
  return duration >= 24 ? 15 : Math.min(12,Math.max(3,floor(duration*.6)));
}

export function summarizeAudio(channels, sampleRate) {
  const points=[];
  const width=Math.max(1,Math.floor(sampleRate/2));
  const length=channels[0]?.length??0;
  for(let from=0;from<length;from+=width){
    const to=Math.min(length,from+width);
    let energy=0;
    for(const channel of channels){
      for(let at=from;at<to;at+=4) energy+=channel[at]*channel[at];
    }
    points.push({time:(from+to)/(2*sampleRate),value:Math.sqrt(energy/(Math.ceil((to-from)/4)*channels.length))});
  }
  return points;
}

function level(points, offset, width) {
  if(!points.length) return 0;
  let sum=0,count=0;
  for(const {time,value} of points) {
    if(time>=offset && time<offset+width){sum+=value; count++;}
  }
  return count?sum/count:0;
}
function normalized(samples, threshold) {
  const values=samples.map(x=>x.value).sort((a,b)=>a-b);
  const min=values[Math.floor(values.length*.2)]??0;
  const high=values[Math.floor((values.length-1)*.97)]??0;
  if(high<threshold || high-min<threshold*.6) return [];
  return samples.map(({time,value})=>({time,value:clamp((value-min)/(high-min),0,1)}));
}

export function rankHighlights({duration,motion=[],audio=[],limit=3}) {
  if(!Number.isFinite(duration)||duration<3||limit<=0) return [];
  const width=cutLength(duration);
  const changes=normalized(motion,.019);
  const loudness=normalized(audio,.012);
  if(!changes.length&&!loudness.length) return [];
  const getWindow=(start,anchor)=>{
    const visual=level(changes,start,width), sound=level(loudness,start,width);
    const peak=Math.max(...[...changes,...loudness].filter(x=>Math.abs(x.time-anchor)<1.2).map(x=>x.value),0);
    const score=Math.max(visual,sound)*.68+Math.min(visual,sound)*.20+peak*.12;
    return {start,end:floor(Math.min(duration,start+width)),score,video:visual,audio:sound};
  };
  const seen=new Set();
  const points=[...changes,...loudness].filter(x=>x.value>.25);
  const candidates=[];
  for(const point of points){
    const start=Math.max(0,floor(clamp(point.time-width*.33,0,duration-width)));
    const key=Math.round(start*4);
    if(seen.has(key)) continue;
    seen.add(key);
    const candidate=getWindow(start,point.time);
    if(candidate.score>=.21) candidates.push(candidate);
  }
  candidates.sort((a,b)=>b.score-a.score||a.start-b.start);
  const selected=[];
  for(const candidate of candidates){
    if(selected.some(x=>x.start<candidate.end && candidate.start<x.end)) continue;
    const reason=candidate.audio>.2 && candidate.video>.2 ? 'Motion + audio' : candidate.audio>candidate.video ? 'Audio activity' : 'Visual activity';
    selected.push({start:candidate.start,end:candidate.end,reason});
    if(selected.length===Math.min(3,limit)) break;
  }
  return selected;
}

function abortError(){return new DOMException('Scan canceled.','AbortError');}
function once(media,event,signal,trigger) {
  return new Promise((resolve,reject)=>{
    let timer;
    function close(){
      clearTimeout(timer);
      media.removeEventListener(event,good);
      media.removeEventListener('error',bad);
      signal.removeEventListener('abort',abort);
    }
    function good(){close();resolve();}
    function bad(){close();reject(new Error('Could not read a source frame.'));}
    function abort(){close();reject(abortError());}
    if(signal.aborted){abort();return;}
    timer=setTimeout(bad,4500);
    media.addEventListener(event,good,{once:true});
    media.addEventListener('error',bad,{once:true});
    signal.addEventListener('abort',abort,{once:true});
    try{trigger();}catch{bad();}
  });
}
async function readAudio(file,duration,signal){
  const Offline=window.OfflineAudioContext??window.webkitOfflineAudioContext;
  if(!Offline||file.size>24_000_000||duration>360||signal.aborted) return [];
  try{
    const input=await file.arrayBuffer();
    if(signal.aborted) return [];
    const decoder=new Offline(1,1,8000);
    const audio=await decoder.decodeAudioData(input);
    if(signal.aborted) return [];
    if(audio.duration>365) return [];
    return summarizeAudio(Array.from({length:Math.min(2,audio.numberOfChannels)},(_,i)=>audio.getChannelData(i)),audio.sampleRate);
  }catch{return [];}
}
async function scanMotion(url,duration,signal,onProgress){
  const sampler=document.createElement('video');
  sampler.preload='auto';sampler.muted=true;sampler.playsInline=true;
  const canvas=document.createElement('canvas');canvas.width=40;canvas.height=24;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const points=[];
  try{
    await once(sampler,'loadeddata',signal,()=>{sampler.src=url;sampler.load();});
    const count=Math.max(8,Math.min(70,Math.ceil(duration*3)));
    let prior=null;
    for(let i=0;i<count;i++){
      const time=Math.min(duration-.05,.04+(duration-.1)*i/(count-1));
      if(Math.abs(sampler.currentTime-time)>.015) await once(sampler,'seeked',signal,()=>{sampler.currentTime=time;});
      if(signal.aborted) throw abortError();
      ctx.drawImage(sampler,0,0,canvas.width,canvas.height);
      const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      const luma=new Uint8Array(canvas.width*canvas.height);
      let difference=0;
      for(let pixel=0;pixel<luma.length;pixel++){
        const j=pixel*4;
        luma[pixel]=(rgba[j]*54+rgba[j+1]*183+rgba[j+2]*19)>>8;
        if(prior) difference+=Math.abs(luma[pixel]-prior[pixel]);
      }
      if(prior) points.push({time,value:difference/(luma.length*255)});
      prior=luma;
      if(i%4===0 || i===count-1) onProgress((i+1)/count);
    }
    return points;
  } finally {
    sampler.removeAttribute('src');sampler.load();
  }
}

export async function findHighlights({file,url,duration,signal,onProgress}){
  const audioPromise=readAudio(file,duration,signal);
  let motion=[];
  try{motion=await scanMotion(url,duration,signal,onProgress);}
  catch(error){if(error.name==='AbortError') throw error;}
  if(signal.aborted) throw abortError();
  let timeout;
  const audio=await Promise.race([audioPromise,new Promise(resolve=>{timeout=setTimeout(()=>resolve([]),3000);})]);
  clearTimeout(timeout);
  if(signal.aborted) throw abortError();
  return rankHighlights({duration,motion,audio});
}
