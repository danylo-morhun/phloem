// Track import: any audio/video file → track folder with audio.m4a + track.json (beats, bars, drops, waveform).
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Track } from '../core/types.ts';
import { analyzeBeats } from '../core/beats.ts';
import { slugify } from '../core/project.ts';
import { P, saveTrack } from './store.ts';
import { decodeMono, importAudio } from './media.ts';
import { existsSync } from 'node:fs';

export async function importTrack(src: string, name?: string): Promise<Track> {
  const title = name || path.basename(src).replace(/\.[^.]+$/, '');
  let id = slugify(title), i = 2;
  while (existsSync(P.track(id))) id = `${slugify(title)}-${i++}`;
  const dest = path.join(P.track(id), 'audio.m4a');
  await importAudio(src, dest);
  return analyzeTrack(id, title, 'audio.m4a');
}

export async function analyzeTrack(id: string, name: string, file: string): Promise<Track> {
  const pcm = await decodeMono(path.join(P.track(id), file));
  const a = analyzeBeats(pcm, 22050);
  const track: Track = { id, name, file, duration: a.duration, bpm: a.bpm, beats: a.beats, bars: a.bars, drops: a.drops, peaks: a.peaks };
  await saveTrack(track);
  return track;
}

export async function removeTrack(id: string) {
  await fs.rm(P.track(id), { recursive: true, force: true });
}
