import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCaptions,rankCaptions,MAX_CAPTION_BYTES} from './src/captions.mjs';
import {rankHighlights} from './src/highlights.mjs';

const examples=[
  [24,'Why does the cup stay colder?','The air trapped inside the sleeve slows down the transfer of heat.','Take the sleeve off and the ice melts much faster.'],
  [29,'How did we make the form easier to use?','We moved the error message next to its field instead of putting everything at the top.','Now you can fix the mistake without searching the whole page.'],
  [38,'What made the engine stop?','The filter was blocked, so fuel could not reach the engine.','Replacing the filter brought it back to life.'],
  [19,'Can you make the picture brighter without losing the sky?','Expose for the sky first, then lift the shadows separately.','That keeps both the clouds and the subject visible.'],
  [43,'Did you add more workers to speed it up?','We batched all those little reads instead of running each one separately.','One database trip replaced thirty trips.'],
  [31,'Why does this plant droop at noon?','Water leaves the leaves faster than the roots can replace it.','The plant usually perks back up after the shade returns.'],
  [37,'I kept missing the last note when I played up to speed.','The trick was to practice just the last two notes slowly.','Once those felt natural I added the rest of the phrase back.'],
  [52,'My first loaf looked fine until I cut into it.','It turned out the crumb still needed time to set while cooling.','The next loaf sat for an hour and sliced cleanly.'],
  [15,'The map looks wider at the top and narrower at the bottom.','That happens because the camera is tilted toward the board.','Move the camera level with the board and those edges line up.'],
  [48,'I used to keep all the leftovers in one big container.','Instead I started packing portions on the night I cooked.','Now lunch is ready when I open the fridge.'],
];

test('caption picker vs shipped activity picker on ten synthetic, prelabelled speech examples',()=>{
  let byCaption=0, byActivity=0;
  for(const [i,[start,setup,body,payoff]] of examples.entries()){
    const end=start+15+[0,1,-2][i%3], duration=81;
    const expected={start,end};
    const points=Array.from({length:duration*2},(_,n)=> {
      const time=n*.5;
      const peaks=i%3===0 ? [[start+4,start+10]] : i%3===1 ? [[2,12],[64,75]] : [];
      return {time,value:peaks.some(([a,b])=>time>=a&&time<=b)?.3:.003};
    });
    const cues=[
      {start:1,end:4,text:'Welcome back, before we get started.'},
      {start:5,end:9,text:'We will be right back after this break.'},
      {start,end:start+4,text:setup},
      {start:start+4.4,end:start+9,text:body},
      {start:start+9.3,end,text:payoff},
      {start:73,end:75,text:'Thanks for watching.'},
    ];
    // Prefer a clip that includes the complete setup and payoff (± 0.5 s)
    // and does not leave more than two seconds of unrelated lead/tail.
    const usable=({start,end})=>start>=expected.start-2 && start<=expected.start+.5 && end>=expected.end-.5 && end<=expected.end+2;
    if(rankCaptions(cues,duration).some(usable)) byCaption++;
    if(rankHighlights({duration,motion:points,audio:points}).some(usable)) byActivity++;
  }
  console.log('Fixture results: captions='+byCaption+'/10; motion/audio='+byActivity+'/10');
  assert.ok(byCaption>=8);
  assert.ok(byCaption>byActivity);
});

test('handles SRT and WebVTT, ignores metadata/music, and bounds time and file size',()=>{
  assert.deepEqual(parseCaptions('\uFEFF1\r\n00:00:01,250 --> 00:00:03,000\r\n<i>Hello</i> there!\r\n',5),[{start:1.25,end:3,text:'Hello there!'}]);
  const vtt='WEBVTT\n\nNOTE 00:02 is not a cue\n\nname\n00:00.001 --> 00:04.500 position:50% align:center\n<v Mae>Did it work?</v>\n\n00:04.900 --> 00:05.000\n[Music]\n\n00:07.000 --> 00:07.400\nOutside the source.';
  assert.deepEqual(parseCaptions(vtt,6),[{start:.001,end:4.5,text:'Did it work?'}]);
  assert.deepEqual(parseCaptions('00:00.000 --> 00:99.000\nBad time.',200),[]);
  assert.deepEqual(parseCaptions(' '.repeat(MAX_CAPTION_BYTES+1),200),[]);
});

test('no reliable caption suggestions from music, interrupted context or unanswered questions',()=>{
  assert.deepEqual(rankCaptions([{start:5,end:15,text:'Why did the team think this plan was worth discussing in the first place after last week?'}],30),[]);
  assert.deepEqual(rankCaptions([{start:5,end:15,text:'Because it was late in the morning and nobody had expected to see rain in the forecast.'}],30),[]);
});
