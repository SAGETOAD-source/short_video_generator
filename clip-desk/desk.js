'use strict';
const $ = (id) => document.getElementById(id);
const input = $('file'), video = $('preview'), placeholder = $('placeholder'), controls = $('controls');
const start = $('start'), end = $('end'), seek = $('seek'), time = $('time'), status = $('status'), download = $('download');
let source = null, sourceURL = '', resultURL = '', playingTo = null, exporting = false, pendingSeek = null;
const markStatus = (message, error = false) => {
  status.textContent = message;
  status.dataset.error = String(error);
};
const range = () => {
  const a = start.valueAsNumber, b = end.valueAsNumber;
  const valid = Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b <= video.duration + 0.001 && b - a >= 0.49999 && b - a <= 60.00001;
  return {a, b, valid};
};
const syncRange = () => {
  const {a,b,valid} = range();
  $('range').textContent = valid ? `${(b-a).toFixed(2)} s selected · 0.5–60 s per clip` : 'Pick 0.5 to 60 seconds within the source video.';
  $('play').disabled = !valid;
  $('export').disabled = !valid;
};
function clearResult() {
  if (resultURL) URL.revokeObjectURL(resultURL);
  resultURL = '';
  download.removeAttribute('href'); download.hidden = true;
}
function jump(value) {
  if (!Number.isFinite(video.duration)) return;
  video.currentTime = Math.max(0, Math.min(video.duration, value));
}
input.addEventListener('change', () => {
  video.pause(); playingTo = null; pendingSeek = null;
  clearResult(); controls.disabled = true; seek.disabled = true;
  video.hidden = true; placeholder.hidden = false;
  if (sourceURL) URL.revokeObjectURL(sourceURL);
  sourceURL = ''; source = null;
  video.removeAttribute('src'); video.load();
  const next = input.files?.[0];
  if (!next) { markStatus('Choose a video to start.'); return; }
  if (!next.size || next.size > 150 * 1024 * 1024 || !/\.(mp4|mov|webm)$/i.test(next.name)) {
    markStatus('Choose an MP4, MOV, or WebM file under 150 MB.', true); return;
  }
  source = next;
  sourceURL = URL.createObjectURL(next);
  video.src = sourceURL;
  markStatus('Reading video…');
});
video.addEventListener('loadedmetadata', () => {
  if (!source || !Number.isFinite(video.duration) || video.duration < .5 || video.duration > 7200 || !video.videoWidth) {
    markStatus('Use a video between 0.5 seconds and 2 hours.', true); return;
  }
  const max = Math.floor(video.duration*100)/100;
  start.value = '0'; end.value = String(Math.min(max, 15));
  start.max = end.max = seek.max = String(max); seek.value = '0'; time.value = '0:00';
  controls.disabled = seek.disabled = false;
  video.hidden = false; placeholder.hidden = true;
  markStatus('Preview or adjust the start and end, then export.');
  syncRange();
});
video.addEventListener('error', () => { if (source) markStatus('This browser couldn’t preview the format. Try an MP4 encoded with H.264 video.', true); });
video.addEventListener('timeupdate', () => {
  if (!Number.isFinite(video.currentTime)) return;
  const t = video.currentTime;
  seek.value = String(t);
  time.value = `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
  if (playingTo !== null && t >= playingTo) { video.pause(); jump(playingTo); playingTo = null; }
});
video.addEventListener('seeked', () => {
  if (!pendingSeek) return;
  const target = pendingSeek;
  pendingSeek = null;
  if (Math.abs(video.currentTime-target.a) > .15) return;
  playingTo = target.b;
  video.play().catch(() => markStatus('Preview could not play. Try another file.', true));
});
seek.addEventListener('input', () => { video.pause(); pendingSeek = playingTo = null; jump(seek.valueAsNumber); });
for (const field of [start,end]) field.addEventListener('input', () => { clearResult(); syncRange(); });
document.querySelectorAll('[data-mark]').forEach((button) => button.addEventListener('click', () => {
  $(button.dataset.mark).value = String(Math.floor(video.currentTime*100)/100); clearResult(); syncRange();
}));
$('play').addEventListener('click', () => {
  const {a,b,valid} = range();
  if (!valid) return;
  video.pause();
  playingTo = null;
  if (Math.abs(video.currentTime - a) < .01) {
    playingTo = b; video.play().catch(() => markStatus('Preview could not play.', true));
  } else { pendingSeek = {a,b}; jump(a); }
});
$('trim').addEventListener('submit', async (event) => {
  event.preventDefault();
  const {a,b,valid} = range();
  if (!source || !valid || exporting) return;
  clearResult(); video.pause(); pendingSeek = playingTo = null;
  exporting = true; controls.disabled = input.disabled = seek.disabled = true;
  markStatus('Encoding on this computer…');
  try {
    const response = await fetch(`/export?start=${a.toFixed(2)}&end=${b.toFixed(2)}`, {
      method:'POST', headers:{'Content-Type':'application/octet-stream'}, body:source,
    });
    if (!response.ok) { markStatus(await response.text(), true); return; }
    const clip = await response.blob();
    if (!clip.size || clip.type !== 'video/mp4') throw new Error('Unexpected response');
    resultURL = URL.createObjectURL(clip);
    download.href = resultURL;
    download.hidden = false;
    markStatus('Your MP4 is ready.');
  } catch { markStatus('Export could not finish. Check that Clip Desk is running, then try again.', true); }
  finally { exporting = false; controls.disabled = input.disabled = seek.disabled = false; }
});
