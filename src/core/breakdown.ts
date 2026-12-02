// Reference breakdown: scene scores → cuts → stages, beat alignment, palette, motion.md. Pure, no I/O.
// Every value says how it was found: "measured" (from frames or audio) or "todo" (a person or Claude fills it in).

export interface Cut { t: number; score: number }
export interface Stage { id: string; start: number; end: number; status: 'measured'; basis: string; beat?: { index: number; offsetMs: number } }
export interface Swatch { hex: string; share: number }

/** ffmpeg `metadata=print` output → [time, scene score] per frame. */
export function parseSceneScores(text: string): [number, number][] {
  const out: [number, number][] = [];
  let t = NaN;
  for (const line of text.split('\n')) {
    const pts = line.match(/pts_time:([\d.]+)/);
    if (pts) t = Number(pts[1]);
    const s = line.match(/lavfi\.scene_score=([\d.]+)/);
    if (s && !Number.isNaN(t)) out.push([t, Number(s[1])]);
  }
  return out;
}

/** Hard cuts: local peaks above the threshold, at least minGap seconds apart (the stronger one wins). */
export function pickCuts(scores: [number, number][], threshold = 0.2, minGap = 0.4): Cut[] {
  const peaks = scores
    .filter(([, s], i) => s >= threshold && s >= (scores[i - 1]?.[1] ?? 0) && s >= (scores[i + 1]?.[1] ?? 0))
    .map(([t, score]) => ({ t, score }))
    .sort((a, b) => b.score - a.score);
  const kept: Cut[] = [];
  for (const p of peaks) if (kept.every((k) => Math.abs(k.t - p.t) >= minGap)) kept.push(p);
  return kept.sort((a, b) => a.t - b.t);
}

/** Cuts → stages covering 0…duration. */
export function stagesFromCuts(cuts: Cut[], duration: number): Stage[] {
  const edges = [0, ...cuts.map((c) => c.t).filter((t) => t > 0 && t < duration), duration];
  return edges.slice(0, -1).map((start, i) => {
    const cut = cuts.find((c) => c.t === start);
    return {
      id: `S${i + 1}`, start: r3(start), end: r3(edges[i + 1]), status: 'measured',
      basis: cut ? `cut, scene score ${cut.score.toFixed(2)}` : 'video start',
    };
  });
}

/** Nearest beat to each stage start, with the offset in ms (positive = cut after the beat). */
export function alignToBeats(stages: Stage[], beats: number[]): Stage[] {
  if (!beats.length) return stages;
  return stages.map((s) => {
    let index = 0;
    for (let i = 1; i < beats.length; i++) if (Math.abs(beats[i] - s.start) < Math.abs(beats[index] - s.start)) index = i;
    return { ...s, beat: { index, offsetMs: Math.round((s.start - beats[index]) * 1000) } };
  });
}

/** Dominant colours of RGB24 pixels: 4-bit buckets, averaged, merged when closer than minDist. */
export function palette(rgb: Uint8Array, n = 6, minDist = 48): Swatch[] {
  const buckets = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const key = ((rgb[i] >> 4) << 8) | ((rgb[i + 1] >> 4) << 4) | (rgb[i + 2] >> 4);
    const b = buckets.get(key) ?? [0, 0, 0, 0];
    b[0] += rgb[i]; b[1] += rgb[i + 1]; b[2] += rgb[i + 2]; b[3]++;
    buckets.set(key, b);
  }
  const total = rgb.length / 3;
  const sorted = [...buckets.values()].map(([r, g, b, c]) => ({ rgb: [r / c, g / c, b / c], c })).sort((a, b) => b.c - a.c);
  const out: { rgb: number[]; c: number }[] = [];
  for (const s of sorted) {
    const near = out.find((o) => Math.hypot(o.rgb[0] - s.rgb[0], o.rgb[1] - s.rgb[1], o.rgb[2] - s.rgb[2]) < minDist);
    if (near) near.c += s.c;
    else if (out.length < n) out.push({ ...s });
  }
  return out.map((o) => ({ hex: '#' + o.rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), share: r3(o.c / total) }));
}

export interface Breakdown {
  name: string; source: string; duration: number; fps: number; width: number; height: number;
  bpm: number | null; stages: Stage[]; palette: Swatch[]; evidence: { t: number; file: string }[];
}

/** motion.md: measured facts first, then one section per stage with the parts left to fill in. */
export function motionMd(b: Breakdown): string {
  const rows = b.stages.map((s) => {
    const beat = s.beat ? `beat ${s.beat.index + 1} (${s.beat.offsetMs >= 0 ? '+' : ''}${s.beat.offsetMs} ms)` : '—';
    return `| ${s.id} | ${s.start.toFixed(2)} | ${s.end.toFixed(2)} | ${(s.end - s.start).toFixed(2)} | ${beat} | ${s.basis} |`;
  });
  const stageSections = b.stages.map((s) => [
    `## ${s.id} · ${s.start.toFixed(2)}–${s.end.toFixed(2)} s`,
    '',
    `![${s.id}](frames/${s.id}.png)`,
    '',
    '- what moves: todo',
    '- text (exact, in order of reveal): todo',
    '- transition into the next stage (cut, shape wipe, hand-off, zoom): todo',
    '- what we replace (product, copy, colour): todo',
  ].join('\n'));
  return [
    `# ${b.name}`,
    '',
    'One line: what the idea of this video is. todo',
    '',
    `Source: \`${b.source}\` · ${b.width}×${b.height} · ${b.fps} fps · ${b.duration.toFixed(2)} s` + (b.bpm ? ` · ${b.bpm} BPM (from its audio)` : ' · no audio'),
    '',
    'Values in this file and in timeline.json and style.json are **measured** from frames or audio unless marked todo.',
    'Only hard cuts are found automatically. Shape wipes and slow moves show up in the evidence sheet (sheet.png), not as cuts.',
    '',
    '| stage | start | end | length | nearest beat | basis |',
    '| :-- | --: | --: | --: | :-- | :-- |',
    ...rows,
    '',
    `Palette (share of pixels across stage frames): ${b.palette.map((p) => `${p.hex} ${Math.round(p.share * 100)} %`).join(' · ')}`,
    '',
    ...stageSections.flatMap((s) => [s, '']),
    '## Rules to keep',
    '',
    '- todo: what must not change when we swap the product (rhythm, hand-offs, framing).',
    '',
  ].join('\n');
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
