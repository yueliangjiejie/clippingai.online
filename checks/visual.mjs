// node --experimental-strip-types checks/visual.mjs
import assert from "node:assert/strict";
import { beatGrid, chooseWindows, cropBox, isSpeech } from "../lib/visual.ts";
const pcm = new Float32Array(16000 * 16);
assert.equal(beatGrid(pcm), null);
for (let i = 1600; i < pcm.length; i+=8000) {
  for (let j=0;j<800;j++) pcm[i+j] = Math.exp(-j/200)*Math.sin(j*0.04);
}
const grid = beatGrid(pcm);
assert.ok(Math.abs(grid.bpm-120)<=1);
assert.ok(Math.abs(grid.first-0.1)<0.025);
const frames = Array.from({length:160},(_,i)=>i>105 && i<143 ? 1 : 0);
const [best] = chooseWindows(frames, 16, grid);
assert.ok(best.start>0 && best.end>=14 && best.end<=16);
for (const t of [best.start,best.end]) assert.ok(Math.abs((t-grid.first)*2-Math.round((t-grid.first)*2))<0.01);
assert.equal(chooseWindows(frames, 16, null)[0].bpm, undefined);
assert.ok(chooseWindows([0,0], 0.5, null)[0].end<=0.5);
assert.ok(!isSpeech(" [music] ♪ "));
assert.ok(!isSpeech("（音乐）"));
assert.ok(!isSpeech("(dramatic music)"));
assert.ok(isSpeech("How to make music"));
for (const [w,h] of [[768,1376],[1920,1080],[720,1280]]) {
  const [x,y,cw,ch]=cropBox(w,h,90,1);
  assert.ok(x>=0 && y>=0 && x+cw<=w && y+ch<=h);
  assert.ok(Math.abs(cw/ch-9/16)<0.0001);
  if(w/h<=9/16) assert.equal(cw,w);
}
console.log("PASS motion, beats, silence, aspect ratio, music markers");
