// Turns "scene lengths in beats" + a beat grid into scene times. Pure.
import type { Project, SceneLen, Track } from './types.ts';

export interface ResolvedScene { id: string; beats: number; start: number; end: number }
export interface Timeline { beats: number[]; scenes: ResolvedScene[]; duration: number; period: number }

/** Beat times relative to the window start (first entry 0 when start sits on a beat). */
export function relativeBeats(track: Pick<Track, 'beats' | 'bpm'> | null, start: number, bpm: number): number[] {
  if (!track || track.beats.length < 2) {
    const p = 60 / bpm;
    return Array.from({ length: 512 }, (_, i) => +(i * p).toFixed(4));
  }
  return track.beats.filter((b) => b >= start - 0.02).map((b) => +Math.max(0, b - start).toFixed(4));
}

/** Time of beat index i, extrapolated past the end of the list. */
export function beatAt(beats: number[], i: number, period: number): number {
  if (i < beats.length) return beats[i];
  const last = beats.length ? beats[beats.length - 1] : 0;
  return +(last + (i - beats.length + 1) * period).toFixed(4);
}

export function medianPeriod(beats: number[], fallback: number): number {
  if (beats.length < 3) return fallback;
  const d = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)];
}

export function resolveTimeline(scenes: SceneLen[], beats: number[], bpm: number): Timeline {
  const period = medianPeriod(beats, 60 / bpm);
  let idx = 0;
  const out: ResolvedScene[] = scenes.map((s, n) => {
    const start = n === 0 ? 0 : beatAt(beats, idx, period);
    idx += Math.max(1, Math.round(s.beats));
    return { id: s.id, beats: s.beats, start, end: beatAt(beats, idx, period) };
  });
  return { beats, scenes: out, duration: out.length ? out[out.length - 1].end : 0, period };
}

export function projectTimeline(p: Project, track: Track | null): Timeline {
  const beats = relativeBeats(track, p.track?.start ?? 0, p.bpm);
  return resolveTimeline(p.scenes, beats, track?.bpm ?? p.bpm);
}

/** Nearest beat to an absolute time in the track (for snapping the window start). */
export function snapToBeat(beats: number[], t: number): number {
  let best = t, d = Infinity;
  for (const b of beats) if (Math.abs(b - t) < d) { d = Math.abs(b - t); best = b; }
  return best;
}
