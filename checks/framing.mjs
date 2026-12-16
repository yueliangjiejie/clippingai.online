import assert from "node:assert/strict";
import {buildCandidates} from "../lib/clip-core.ts";
const dialog = ["We have a decision to make.", "Can we finish today?", "Yes, we have enough time."]
  .map((text,i)=>({text, id:String(i), start:i*6, end:i*6+6}));
const [clip]=buildCandidates(dialog);
assert.equal(clip.text,dialog.map(s=>s.text).join(" "));
const {outputSize,framePlan,frameAt,faceConfidence}=await import("../lib/framing.ts");
assert.equal(faceConfidence(.9,-.01),0);
assert.deepEqual(outputSize(16/9,"original",720),[1280,720]);
assert.deepEqual(outputSize(9/16,"original",720),[720,1280]);
assert.deepEqual(outputSize(16/9,"smart",720),[720,1280]);
const left={center:.19,width:.12},right={center:.8,width:.13};
const samples=[[left],[left],[left,right],[left],[right],[right],[]].map((faces,i)=>({time:i/5,faces,cut:i===2||i===4||i===6}));
const plan=framePlan(samples,16/9);
assert.ok(frameAt(plan,.1).centerPct<25);
assert.equal(frameAt(plan,.4).mode,"group");
assert.equal(frameAt(plan,.6).mode,"group");
assert.ok(frameAt(plan,.81).centerPct>75);
assert.equal(frameAt(plan,1.2).mode,"fit");
assert.equal(frameAt([],1).mode,"fit");
assert.equal(framePlan([{time:0,faces:[{center:.33,width:.38}],cut:true}],16/9)[0].mode,"fit");
console.log("PASS dialogue boundaries, native landscape, face changes and wide shots");

const pair=Array.from({length:20},(_,i)=>({
  time:i/5,cut:i===0,
  faces:[{...left,mouth:i<9?12:1},{...right,mouth:i<9?1:12}]
}));
const speaking=framePlan(pair,16/9);
assert.deepEqual(speaking[4].pair,[left.center,right.center]);
assert.ok(speaking[4].speaker<25 && speaking[14].speaker>75);
assert.equal(speaking[8].speaker,undefined);
assert.equal(speaking[8].mode,"group");
assert.equal(framePlan([{...pair[0],faces:[left,right,left]}],16/9)[0].pair,undefined);
const {readSegments}=await import("../lib/local-asr.ts");
const aligned=readSegments({chunks:[
  {text:"Why",timestamp:[.02,.27]}, {text:"now?",timestamp:[.38,.61]},
  {text:"Timing.",timestamp:[1.02,null]}
]},30,1.4,true);
assert.equal(aligned.length,2);
assert.equal(aligned[0].words[1].start,30.38);
assert.equal(aligned[1].end,31.4);
assert.equal(readSegments({chunks:[{text:"A sentence.",timestamp:[0,2]}]},0,3,false)[0].words,undefined);
const lecture=["Can you hear me?", "Let me find my slides.", "Why does context matter?", "Because context changes how we learn.", "For example, stories provide context."]
  .map((text,i)=>({text,id:String(i),start:i*6,end:i*6+6}));
const [first]=buildCandidates(lecture,{maxCount:1});
assert.ok(first.text.startsWith("Why does context"));
console.log("PASS word timing, talk focus, two-up and uncertain speaker fallback");
