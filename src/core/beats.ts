// Beat detection from mono PCM. Pure, no dependencies.
// Onset envelope (spectral flux) → tempo (weighted autocorrelation) → beats (dynamic programming, Ellis 2007)
// → bars (strongest phase of 4) → drops (biggest energy jump) → waveform peaks.

export interface BeatAnalysis { bpm: number; beats: number[]; bars: number[]; drops: number[]; peaks: number[]; duration: number }

const HOP = 128, WIN = 512;

export function analyzeBeats(pcm: Float32Array, sr: number): BeatAnalysis {
  const duration = pcm.length / sr;
  const fps = sr / HOP;
  const env = onsetEnvelope(pcm);
  const lag = estimateLag(env, fps);
  const frames = trackBeats(env, lag).map((f) => onsetStart(env, f));
  const centre = WIN / 2 / sr; // a frame's flux belongs to the middle of its window
  const beats = frames.map((f) => +(f / fps + centre).toFixed(3));
  const bpm = beats.length > 2 ? +(60 / median(diffs(beats))).toFixed(1) : +(60 * fps / lag).toFixed(1);
  const bars = pickBars(beats, frames, env);
  return { bpm, beats, bars, drops: findDrops(pcm, sr, bars), peaks: waveformPeaks(pcm, 1000), duration: +duration.toFixed(3) };
}

export function onsetEnvelope(pcm: Float32Array): Float32Array {
  const n = Math.max(0, Math.floor((pcm.length - WIN) / HOP) + 1);
  const win = new Float32Array(WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  const re = new Float64Array(WIN), im = new Float64Array(WIN);
  const bins = WIN / 2;
  let prev = new Float64Array(bins);
  const flux = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = pcm[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(bins);
    let s = 0;
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) s += d;
    }
    flux[f] = s;
    prev = cur;
  }
  // remove slow trend (≈0.5 s moving mean), half-wave rectify, unit std
  const w = 21, out = new Float32Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += flux[i];
    if (i >= w) acc -= flux[i - w];
    const mean = acc / Math.min(i + 1, w);
    out[i] = Math.max(0, flux[i] - mean);
  }
  const sd = Math.sqrt(out.reduce((a, v) => a + v * v, 0) / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) out[i] /= sd;
  return out;
}

/** Beat period in frames; prior centred on 120 BPM (one octave std). */
export function estimateLag(env: Float32Array, fps: number): number {
  const lo = Math.floor((60 / 200) * fps), hi = Math.ceil((60 / 60) * fps);
  const score = (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < env.length; i++) s += env[i] * env[i + lag];
    const bpm = (60 * fps) / lag;
    return (s / (env.length - lag)) * Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
  };
  let best = lo, bestS = -Infinity;
  const sc: number[] = [];
  for (let l = lo; l <= hi; l++) { sc[l] = score(l); if (sc[l] > bestS) { bestS = sc[l]; best = l; } }
  // parabolic refinement
  const a = sc[best - 1] ?? bestS, c = sc[best + 1] ?? bestS, den = a - 2 * bestS + c;
  return den < 0 ? best + (0.5 * (a - c)) / den : best;
}

export function trackBeats(env: Float32Array, period: number, tightness = 100): number[] {
  const n = env.length;
  if (n === 0) return [];
  const cs = new Float64Array(n), back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2), hi = Math.round(period * 2);
  for (let t = 0; t < n; t++) {
    let best = 0, arg = -1;
    for (let p = t - hi; p <= t - lo; p++) {
      if (p < 0) continue;
      const v = cs[p] - tightness * Math.log((t - p) / period) ** 2;
      if (arg < 0 || v > best) { best = v; arg = p; }
    }
    cs[t] = env[t] + (arg >= 0 ? best : 0);
    back[t] = arg;
  }
  let t = n - 1, best = -Infinity;
  for (let i = Math.max(0, n - Math.round(period)); i < n; i++) if (cs[i] > best) { best = cs[i]; t = i; }
  const out: number[] = [];
  while (t >= 0) { out.push(t); t = back[t]; }
  return out.reverse();
}

/** The DP may land a frame or two late on a wide onset; move to where the onset starts rising. */
function onsetStart(env: Float32Array, f: number, r = 2): number {
  let peak = f;
  for (let i = Math.max(0, f - r); i <= Math.min(env.length - 1, f + r); i++) if (env[i] > env[peak]) peak = i;
  let s = peak;
  while (s > Math.max(0, f - r) && env[s - 1] >= 0.5 * env[peak]) s--;
  return s;
}

function pickBars(beats: number[], frames: number[], env: Float32Array): number[] {
  if (beats.length < 4) return beats.slice();
  let phase = 0, best = -1;
  for (let ph = 0; ph < 4; ph++) {
    let s = 0;
    for (let i = ph; i < frames.length; i += 4) s += env[frames[i]] ?? 0;
    if (s > best) { best = s; phase = ph; }
  }
  return beats.filter((_, i) => i >= phase && (i - phase) % 4 === 0);
}

/** Points where loudness jumps the most (4 s after vs 4 s before), snapped to bars. */
export function findDrops(pcm: Float32Array, sr: number, bars: number[]): number[] {
  const step = Math.floor(sr / 4), rms: number[] = [];
  for (let i = 0; i + step <= pcm.length; i += step) {
    let s = 0;
    for (let j = i; j < i + step; j++) s += pcm[j] * pcm[j];
    rms.push(Math.sqrt(s / step));
  }
  const W = 16, cands: { t: number; r: number }[] = [];
  for (let i = W; i + W < rms.length; i++) {
    const before = mean(rms.slice(i - W, i)), after = mean(rms.slice(i, i + W));
    if (before > 0 && after / before > 1.4) cands.push({ t: i / 4, r: after / before });
  }
  cands.sort((a, b) => b.r - a.r);
  const out: number[] = [];
  for (const c of cands) {
    const t = bars.length ? bars.reduce((p, b) => (Math.abs(b - c.t) < Math.abs(p - c.t) ? b : p), bars[0]) : c.t;
    if (out.every((o) => Math.abs(o - t) > 10)) out.push(+t.toFixed(3));
    if (out.length === 2) break;
  }
  return out.sort((a, b) => a - b);
}

export function waveformPeaks(pcm: Float32Array, buckets: number): number[] {
  const size = Math.max(1, Math.floor(pcm.length / buckets)), out: number[] = [];
  let max = 0;
  for (let b = 0; b < buckets && b * size < pcm.length; b++) {
    let m = 0;
    for (let i = b * size; i < Math.min(pcm.length, (b + 1) * size); i++) m = Math.max(m, Math.abs(pcm[i]));
    out.push(m); max = Math.max(max, m);
  }
  return out.map((v) => +(v / (max || 1)).toFixed(3));
}

/** Move the whole grid by ms (fix a late/early detection). */
export function shiftBeats<T extends { beats: number[]; bars: number[] }>(t: T, ms: number): T {
  const mv = (xs: number[]) => xs.map((b) => +(b + ms / 1000).toFixed(3));
  return { ...t, beats: mv(t.beats), bars: mv(t.bars) };
}

/** Detection locked to half or double the real tempo: factor 2 adds midpoints, 0.5 keeps every other beat. */
export function scaleTempo<T extends { beats: number[]; bars: number[]; bpm: number }>(t: T, factor: 2 | 0.5): T {
  const beats = factor === 2
    ? t.beats.flatMap((b, i) => (i + 1 < t.beats.length ? [b, +((b + t.beats[i + 1]) / 2).toFixed(3)] : [b]))
    : t.beats.filter((_, i) => i % 2 === 0);
  return { ...t, bpm: +(t.bpm * factor).toFixed(1), beats, bars: beats.filter((_, i) => i % 4 === 0) };
}

/** Rebuild an even grid from tapped times (tap tempo) across the track. */
export function gridFromTaps(taps: number[], duration: number): { bpm: number; beats: number[] } {
  const p = median(diffs(taps));
  const first = taps[0] - Math.floor(taps[0] / p) * p;
  const beats: number[] = [];
  for (let t = first; t < duration; t += p) beats.push(+t.toFixed(3));
  return { bpm: +(60 / p).toFixed(1), beats };
}

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const diffs = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
function median(xs: number[]) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0.5; }
