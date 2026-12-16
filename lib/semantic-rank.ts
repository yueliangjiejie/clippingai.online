import type { Candidate } from "./clip-core";

type Embed = (text:string[], options:{pooling:string;normalize:boolean})=>Promise<{tolist:()=>number[][]}>;
let encoder:Embed | undefined;

export async function rankByMeaning(clips:Candidate[], focus:string) {
  if (!encoder) {
    const load = new Function("url","return import(url)");
    const {env,pipeline}=await load("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm");
    env.allowLocalModels=false;
    encoder=await pipeline("feature-extraction","Xenova/all-MiniLM-L6-v2",{dtype:"q8"});
  }
  const text=clips.map(c=>c.text);
  if (focus) text.push(focus);
  const vectors=(await encoder!(text,{pooling:"mean",normalize:true})).tolist();
  return semanticOrder(clips,vectors);
}

// Unit-normalized MiniLM embeddings. Without a brief use centrality within the
// shortlist. Penalize repeating the same idea and break ties by original rank.
export function semanticOrder<T>(clips:T[], vectors:number[][]) {
  const dot=(i:number,j:number)=>vectors[i].reduce((sum,x,k)=>sum+x*vectors[j][k],0);
  const remaining=clips.map((_,i)=>i);
  const chosen:number[]=[];
  const relevance=remaining.map(i=>vectors.length>clips.length ? dot(i,clips.length) :
    remaining.reduce((sum,j)=>sum+dot(i,j),0)/clips.length);
  while (remaining.length) {
    const score=(i:number)=>relevance[i]-.25*Math.max(0,...chosen.map(j=>dot(i,j)));
    remaining.sort((a,b)=>score(b)-score(a)||a-b);
    chosen.push(remaining.shift()!);
  }
  return chosen.map(i=>clips[i]);
}
