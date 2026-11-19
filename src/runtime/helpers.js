// Helpers every template gets on ctx. All are pure functions of time.
import { projectTimeline } from '/core/timeline.ts';

export const timeline = (project, track) => projectTimeline(project, track);

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, p) => a + (b - a) * p;
/** Progress 0..1 of t between a and b. */
export const k = (t, a, b) => clamp((t - a) / (b - a || 1e-6));

export const ease = {
  linear: (p) => p,
  in: (p) => p * p * p,
  out: (p) => 1 - (1 - p) ** 3,
  inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
  back: (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
  elastic: (p) => (p === 0 || p === 1 ? p : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  /** Damped spring settle, good for "stop-motion" landings. */
  spring: (p) => 1 - Math.exp(-6 * p) * Math.cos(12 * p),
};

/** Seeded random generator (mulberry32). Never use Math.random in templates. */
export function rand(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wrap each letter of el's text in a span (words never break); returns the letter spans. */
export function letters(el, text = el.textContent) {
  el.textContent = '';
  const out = [];
  text.split(/(\s+)/).forEach((part) => {
    if (!part) return;
    if (/^\s+$/.test(part)) { el.appendChild(document.createTextNode(' ')); return; }
    const word = document.createElement('span');
    word.style.display = 'inline-block';
    word.style.whiteSpace = 'nowrap';
    for (const ch of part) {
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.display = 'inline-block';
      word.appendChild(s);
      out.push(s);
    }
    el.appendChild(word);
  });
  return out;
}

/** Show the first p·n spans (letter-by-letter reveal). */
export function reveal(spans, p) {
  const n = Math.floor(clamp(p) * spans.length + 1e-6);
  spans.forEach((s, i) => { s.style.opacity = i < n ? '1' : '0'; });
}

/** Helpers bound to one resolved timeline. */
export function bind(tl) {
  const byId = Object.fromEntries(tl.scenes.map((s) => [s.id, s]));
  return {
    clamp, lerp, k, ease, rand, letters, reveal,
    /** 0..1 progress through scene id. */
    local: (t, id) => { const s = byId[id]; return s ? k(t, s.start, s.end) : 0; },
    /** Is t inside scene id. */
    inScene: (t, id) => { const s = byId[id]; return !!s && t >= s.start && t < s.end; },
    /** Index of the last beat at or before t. */
    beatIndex: (t) => { let i = -1; for (const b of tl.beats) { if (b <= t + 1e-6) i++; else break; } return i; },
    /** 1 right on a beat, decaying to 0 (decay in seconds). */
    pulse: (t, decay = 0.18) => {
      let last = -Infinity;
      for (const b of tl.beats) { if (b <= t + 1e-6) last = b; else break; }
      return Math.exp(-(t - last) / decay);
    },
    /** Time of beat i (relative to the video start). */
    beat: (i) => tl.beats[i] ?? (tl.beats[tl.beats.length - 1] ?? 0) + (i - tl.beats.length + 1) * tl.period,
  };
}
