export const MAX_FILE_BYTES = 100_000_000;
export const MAX_SOURCE_TIME = 3600;
export function validRange(a,b,duration) {
  return [a,b,duration].every(Number.isFinite) && duration <= MAX_SOURCE_TIME &&
    a >= 0 && b <= duration + .001 && b - a >= .5 - .00001 && b - a <= 60 + .00001;
}
export function trimArgs({start,end,duration,mode,keepAudio}) {
  if (!validRange(start,end,duration) || !['fill','fit'].includes(mode) || typeof keepAudio!=='boolean') {
    throw new Error('Choose a valid clip range and framing.');
  }
  const frame = mode === 'fill'
    ? 'scale=720:1280:force_original_aspect_ratio=increase:force_divisible_by=2,crop=720:1280'
    : 'scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black';
  return [
    '-hide_banner','-loglevel','error','-filter_threads','1','-threads','1',
    '-ss',start.toFixed(2),'-i','source.media','-t',(end-start).toFixed(2),
    '-map','0:v:0',...(keepAudio ? ['-map','0:a:0?','-c:a','aac','-b:a','128k'] : ['-an']),
    '-vf',frame+',setsar=1,fps=30','-c:v','libx264','-threads','1','-preset','ultrafast',
    '-crf','22','-maxrate','6M','-bufsize','12M','-pix_fmt','yuv420p',
    '-map_metadata','-1','-map_chapters','-1','-movflags','+faststart','output.mp4',
  ];
}
export function filenameFor(file) {
  const clean = file.name.replace(/\.[^.]*$/,'').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,45);
  return `${clean || 'shortscraft'}-vertical.mp4`;
}
