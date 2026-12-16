import test from 'node:test';
import assert from 'node:assert/strict';
import {validRange,trimArgs,filenameFor} from './src/trim.mjs';
test('trim limits and invalid input',()=>{
  assert(validRange(1,3,4)); assert(validRange(0,60,60)); assert(validRange(0,.5,.5));
  for (const v of [[0,61,62],[0,.49,2],[1,3,2],[-.01,1,2],[0,1,Infinity],[NaN,3,5]]) assert(!validRange(...v));
});
test('framing and source audio produce the intended fixed arguments',()=>{
  const options={start:1,end:3,duration:4,mode:'fit',keepAudio:true};
  let args=trimArgs(options);
  assert(args.includes('0:a:0?')&&args.includes('1.00')&&args.includes('2.00'));
  assert(args.includes('output.mp4')&&args[args.indexOf('-vf')+1].includes('pad=720:1280'));
  args=trimArgs({...options,keepAudio:false,mode:'fill'});
  assert(args.includes('-an')&&!args.includes('0:a:0?')&&args[args.indexOf('-vf')+1].includes('crop=720:1280'));
  assert.throws(()=>trimArgs({...options,mode:'unexpected'}));
  assert.equal(filenameFor({name:'../example📹.mov'}),'example-vertical.mp4');
});
