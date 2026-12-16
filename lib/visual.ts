// All times are source seconds. No speech, file name or external service is needed.
export function isSpeech(text: string) {
  if (/^\s*(?:\([^)]*\)|\[[^\]]*\])\s*$/.test(text)) return false;
  return /[\p{L}\p{N}]/u.test(text.replace(/[\[(（【]\s*(?:music|instrumental|applause|silence|background music|音乐|音樂|掌声|伴奏)\s*[\])）】]/gi, ""));
}

export function cropBox(w: number, h: number, center: number, zoom: number) {
  const width = Math.min(w, h * 9 / 16) / zoom;
  const height = Math.min(h, w * 16 / 9) / zoom;
  const left = Math.max(0, Math.min(w - width, w * center / 100 - width / 2));
  return [left, (h - height) / 2, width, height] as const;
}

type Grid = { bpm: number; first: number };
export type MotionWindow = { start: number; end: number; activity: number; bpm?: number };

// Compare attacks in the low band and full spectrum on a 10 ms clock.
// Fit phase as well as tempo. Reject a weak pulse instead of inventing BPM.
export function beatGrid(pcm: Float32Array): Grid | null {
  const onset = new Float32Array(Math.floor(pcm.length / 160));
  if (onset.length < 240) return null;
  let low = 0, prev = 0, prevBass = 0, power = 0;
  for (let i = 0; i < onset.length; i++) {
    let energy = 0, bass = 0;
    for (let j = i*160; j < (i+1)*160; j++) {
      const v = pcm[j];
      low += 0.065 * (v - low);
      energy += v*v;
      bass += low*low;
    }
    const level = Math.sqrt(energy), kick = Math.sqrt(bass);
    onset[i] = Math.max(0, level-prev) + 3*Math.max(0, kick-prevBass);
    power += onset[i] ** 2;
    prev = level;
    prevBass = kick;
  }
  if (power / onset.length < 0.0001) return null;
  let best = 0, grid: Grid | null = null;
  for (let bpm = 75; bpm <= 178; bpm++) {
    const step = 6000 / bpm;
    let correlation = 0;
    for (let i = 0; i < onset.length-step-2; i++) {
      const j = Math.round(i + step);
      correlation += onset[i] * Math.max(onset[j-1], onset[j], onset[j+1]);
    }
    if (correlation / power < 0.15) continue;
    for (let phase = 0; phase < step; phase++) {
      let strength = 0, hits = 0, count = 0;
      for (let t = phase; t < onset.length; t += step) {
        const k = Math.round(t);
        const peak = Math.max(onset[k-1] || 0, onset[k] || 0, onset[k+1] || 0);
        strength += peak;
        if (peak*peak > power/onset.length) hits++;
        count++;
      }
      const score = strength / count * Math.sqrt(correlation / power);
      if (hits >= Math.max(4, count * 0.45) && score > best) {
        best = score;
        grid = {bpm, first: phase / 100};
      }
    }
  }
  return grid;
}

// Prefer sustained, detailed motion over a single jump or a global brightness change.
export function frameActivity(current: Uint8ClampedArray, previous?: Uint8ClampedArray) {
  if (!previous) return 0;
  let shift = 0, motion = 0, texture = 0;
  for (let i=1; i<current.length; i+=4) shift += current[i]-previous[i];
  shift /= current.length / 4;
  for (let i=5; i<current.length; i+=4) {
    motion += Math.min(64, Math.max(0, Math.abs(current[i]-previous[i]-shift)-5));
    texture += Math.abs(current[i]-current[i-4]);
  }
  const pixels = current.length / 4;
  return motion / pixels * Math.min(1, texture / pixels / 8);
}

export function chooseWindows(activity: number[], seconds: number, grid: Grid | null) {
  const desired = Math.min(24, seconds * (seconds < 25 ? 0.80 : 0.45));
  const step = grid ? 60/grid.bpm : Math.max(seconds/activity.length, 0.1);
  const first = grid?.first ?? 0;
  const length = grid ? Math.max(1, Math.round(desired / step)) * step : desired;
  const options: MotionWindow[] = [];
  const sum = [0];
  for (const a of activity) sum.push(sum[sum.length-1]+a);
  for (let i=0; first+i*step+length<=seconds+1e-6; i++) {
    const start = first+i*step, end = Math.min(seconds, start+length);
    const a = Math.floor(start/seconds*activity.length);
    const b = Math.round(end/seconds*activity.length);
    options.push({start, end, activity:(sum[b]-sum[a])/Math.max(1,b-a), bpm:grid?.bpm});
  }
  if (!options.length || seconds < 2 || !sum[activity.length]) return [{start:0,end:seconds,activity:0} as MotionWindow];
  const picks: MotionWindow[] = [];
  for (const opt of options.sort((a,b)=>b.activity-a.activity)) {
    if (picks.some(p=>p.start<opt.end && opt.start<p.end)) continue;
    picks.push(opt);
    if (picks.length===5) break;
  }
  return picks;
}
