import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankHighlights,summarizeAudio} from './src/highlights.mjs';
test('quiet and visually still material does not produce invented recommendations',()=>{
 const motion=Array.from({length:50},(_,time)=>({time,value:0.001}));
 assert.deepEqual(rankHighlights({duration:52,motion,audio:motion}),[]);
});
test('a real late peak is selected ahead of quiet opening; clips do not overlap',()=>{
 const motion=Array.from({length:60},(_,time)=>({time,value:time>=38&&time<=50?.13:time>=19&&time<=26?.09:.003}));
 const cuts=rankHighlights({duration:60,motion});
 assert(cuts.length>1&&cuts[0].start>32,cuts);
 assert.equal(cuts[0].reason,'Visual activity');
 assert(cuts.every(cut=>cut.end-cut.start===15));
 assert(cuts.slice(1).every(({start,end})=>end<=cuts[0].start||start>=cuts[0].end));
});
test('audio is measured rather than inferred from filename',()=>{
 const data=Float32Array.from({length:128000},(_,i)=>i>=56000&&i<96000?.2*Math.sin(i):0);
 const audio=summarizeAudio([data],8000);
 const cuts=rankHighlights({duration:16,audio});
 assert(cuts[0].start>0&&cuts[0].end>=9,cuts);
 assert.equal(cuts[0].reason,'Audio activity');
});
