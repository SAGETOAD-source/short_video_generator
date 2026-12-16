export const MAX_CAPTION_BYTES=512_000;
function timestamp(value){
  const parts=value.replace(',','.').split(':').map(Number);
  const seconds=parts.pop(), minutes=parts.pop(), hours=parts.pop()??0;
  if(!Number.isFinite(seconds)||seconds>=60||minutes>=60||!Number.isFinite(minutes)) return NaN;
  return hours*3600+minutes*60+seconds;
}

export function parseCaptions(raw,duration){
  if(raw.length>MAX_CAPTION_BYTES || !Number.isFinite(duration) || duration<=0) return [];
  const cues=[];
  const pattern=/^[ \t]*((?:\d{1,3}:)?\d{2}:\d{2}[.,]\d{3})[ \t]+-->[ \t]+((?:\d{1,3}:)?\d{2}:\d{2}[.,]\d{3})(?:[ \t].*)?$/;
  for(const block of raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/)){
    const lines=block.split('\n');
    if(/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue;
    const index=pattern.test(lines[0])?0:1;
    const match=pattern.exec(lines[index]??'');
    if(!match) continue;
    const start=timestamp(match[1]), end=timestamp(match[2]);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>duration+.05) continue;
    const text=lines.slice(index+1).join(' ').replace(/<[^<>]*>/g,'').replace(/\[[^\[\]]*\]/g,' ').replace(/\s+/g,' ').trim();
    if(!/[\p{L}\p{N}]/u.test(text)) continue;
    if(cues.length>=5000) return [];
    cues.push({start,end:Math.min(duration,end),text});
  }
  cues.sort((a,b)=>a.start-b.start||a.end-b.end);
  // Rolling captions often repeat the same line or overlap. Avoid repeating identical cues.
  return cues.filter((cue,i)=>cue.end>cue.start&&!(i && cues[i-1].end>=cue.start && cues[i-1].text===cue.text));
}

const GAP=1.7, MIN=7, MAX=45;
const closer = /[.!?…]["'’”)]?$/;
const contextNeeded = /^(?:and|but|so|because|which|then|also|therefore|this is why|that is why|that's why|it was|they were)\b/i;
const filler = /\b(?:welcome back|before we get started|like and subscribe|thanks for watching|music|applause)\b/i;
const question = /\?|^(?:how|why|what|when|which|can you|did you)\b/i;

export function rankCaptions(cues, duration){
  if(!Number.isFinite(duration)||duration<MIN) return [];
  const candidates=[];
  for(let i=0;i<cues.length;i++){
    const first=cues[i], prior=cues[i-1];
    const pause=prior?first.start-prior.end:8;
    if(prior && pause<.8 && !closer.test(prior.text)) continue;
    if(contextNeeded.test(first.text)) continue;
    let words=0, insight=false;
    const opensQuestion=question.test(first.text);
    for(let j=i;j<cues.length;j++){
      const cue=cues[j], next=cues[j+1];
      const seconds=cue.end-first.start;
      if(seconds>MAX || cue.end>duration || (j>i && cue.start-cues[j-1].end>GAP)) break;
      if(filler.test(cue.text)) break;
      words+=cue.text.split(/\s+/).length;
      if(j>i && /\b(?:because|instead|turns out|the trick|the key|for example|which means|so now|the answer|actually)\b/i.test(cue.text)) insight=true;
      if(seconds<MIN||words<16||!closer.test(cue.text)||/\?["'’”)]?$/.test(cue.text)) continue;
      if(opensQuestion && j===i) continue;
      const tail=next?next.start-cue.end:5;
      if(next && tail<.8 && contextNeeded.test(next.text)) continue;
      const score=(opensQuestion?3:0)+(insight?2:0)+(pause>=.8?1:0)+(tail>=.8?2:0)+Math.min(1,words/42)-Math.abs(seconds-22)/34;
      if(score<3.25) continue;
      const start=Math.max(0, Math.floor(Math.max(prior?.end??0,first.start-.2)*100)/100);
      const end=Math.min(duration, Math.floor(Math.min(next?.start??duration,cue.end+.25)*100)/100);
      candidates.push({start:Math.min(start,first.start),end:Math.max(end,cue.end),score,reason:opensQuestion?'Question + answer':'Complete thought'});
    }
  }
  const picks=[];
  candidates.sort((a,b)=>b.score-a.score||a.start-b.start||a.end-b.end);
  for(const {start,end,reason} of candidates){
    if(picks.some(p=>p.start<end && start<p.end)) continue;
    picks.push({start,end,reason}); if(picks.length===3) break;
  }
  return picks;
}
