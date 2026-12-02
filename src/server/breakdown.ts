// Reference breakdown: one video → refs/<id>/ with motion.md, timeline.json, style.json, frames/, sheet.png.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { alignToBeats, motionMd, palette, parseSceneScores, pickCuts, stagesFromCuts, type Breakdown } from '../core/breakdown.ts';
import { analyzeBeats } from '../core/beats.ts';
import { slugify } from '../core/project.ts';
import { contactSheet, decodeMono, run } from './media.ts';
import { P, writeJSON } from './store.ts';

export async function breakdown(src: string, opts: { name?: string; threshold?: number; every?: number } = {}) {
  const name = opts.name || path.basename(src).replace(/\.[^.]+$/, '');
  let id = slugify(name), i = 2;
  while (existsSync(P.ref(id))) id = `${slugify(name)}-${i++}`;
  const dir = P.ref(id);
  await fs.mkdir(path.join(dir, 'frames'), { recursive: true });
  const video = path.join(dir, 'ref' + path.extname(src).toLowerCase());
  await fs.copyFile(src, video);

  const info = await probe(video);
  const scores = parseSceneScores((await run('ffmpeg', ['-v', 'error', '-i', video, '-an', '-vf', "scale=160:-2,select='gte(scene\\,0)',metadata=print:file=-", '-f', 'null', '-'])).toString());
  const cuts = pickCuts(scores, opts.threshold ?? 0.2);
  const audio = info.hasAudio ? analyzeBeats(await decodeMono(video), 22050) : null;
  const stages = alignToBeats(stagesFromCuts(cuts, info.duration), audio?.beats ?? []);

  // one frame per stage, a little after its start so a cut frame is not caught mid-blend
  for (const s of stages) await grab(video, Math.min(s.start + 0.1, (s.start + s.end) / 2), path.join(dir, 'frames', `${s.id}.png`));
  const every = opts.every ?? 0.5, evidence: Breakdown['evidence'] = [];
  for (let t = 0; t < info.duration - 0.01; t += every) {
    const file = `frames/t${t.toFixed(2).padStart(6, '0')}.png`;
    await grab(video, t, path.join(dir, file));
    evidence.push({ t: +t.toFixed(2), file });
  }
  await contactSheet(evidence.map((e) => path.join(dir, e.file)), path.join(dir, 'sheet.png'), 6);
  const pixels = Buffer.concat(await Promise.all(stages.map((s) => run('ffmpeg', ['-v', 'error', '-i', path.join(dir, 'frames', `${s.id}.png`), '-vf', 'scale=36:64', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']))));

  const b: Breakdown = { name, source: path.basename(src), ...info, bpm: audio?.bpm ?? null, stages, palette: palette(pixels), evidence };
  await writeJSON(path.join(dir, 'timeline.json'), { duration: b.duration, fps: b.fps, bpm: b.bpm, beats: audio?.beats ?? [], stages, cuts, scores: scores.map(([t, s]) => [+t.toFixed(3), +s.toFixed(3)]), evidence });
  await writeJSON(path.join(dir, 'style.json'), { size: [b.width, b.height], palette: { status: 'measured', basis: 'stage frames, 4-bit buckets', swatches: b.palette }, objects: [] });
  await fs.writeFile(path.join(dir, 'motion.md'), motionMd(b));
  return { id, dir, duration: b.duration, bpm: b.bpm, stages: stages.length, sheet: path.join(dir, 'sheet.png') };
}

async function probe(file: string) {
  const j = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate:format=duration', '-of', 'json', file])).toString());
  const v = j.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
  if (!v) throw new Error('no video stream');
  const [num, den] = String(v.r_frame_rate).split('/').map(Number);
  return { duration: Number(j.format.duration), fps: Math.round((num / (den || 1)) * 100) / 100, width: v.width, height: v.height, hasAudio: j.streams.some((s: { codec_type: string }) => s.codec_type === 'audio') };
}

const grab = (video: string, t: number, out: string) =>
  run('ffmpeg', ['-y', '-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', out]);
