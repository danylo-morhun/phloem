// ffmpeg adapter: audio import, decoding, encoding.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export function run(cmd: string, args: string[], opts: { stdout?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [], err: Buffer[] = [];
    p.stdout.on('data', (d) => opts.stdout !== false && out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (code) => code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exited ${code}: ${Buffer.concat(err).toString().slice(-800)}`)));
  });
}

/** Extract/convert any audio or video file into AAC .m4a. */
export async function importAudio(src: string, dest: string): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', dest]);
}

/** Mono float PCM for analysis. */
export async function decodeMono(file: string, sr = 22050): Promise<Float32Array> {
  const buf = await run('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-']);
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
}

/** PNG sequence → H.264 silent mp4 (IG/TikTok spec). */
export async function encodeFrames(pattern: string, fps: number, out: string): Promise<void> {
  await run('ffmpeg', [
    '-y', '-v', 'error', '-framerate', String(fps), '-i', pattern,
    '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out,
  ]);
}

/** Silent video + track window → preview with sound. */
export async function muxPreview(video: string, audio: string, start: number, dur: number, out: string): Promise<void> {
  await run('ffmpeg', [
    '-y', '-v', 'error', '-i', video, '-ss', start.toFixed(3), '-t', dur.toFixed(3), '-i', audio,
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-af', `afade=t=out:st=${Math.max(0, dur - 0.25).toFixed(3)}:d=0.25`,
    '-shortest', '-movflags', '+faststart', out,
  ]);
}

/** Grid of PNGs → one contact sheet. */
export async function contactSheet(files: string[], out: string, cols = 4): Promise<void> {
  const inputs = files.flatMap((f) => ['-i', f]);
  const n = files.length;
  const scaled = files.map((_, i) => `[${i}:v]scale=270:480[s${i}]`).join(';');
  const layout = files.map((_, i) => `${(i % cols) * 270}_${Math.floor(i / cols) * 480}`).join('|');
  const filter = `${scaled};${files.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${n}:layout=${layout}:fill=black[o]`;
  if (n === 1) { await fs.copyFile(files[0], out); return; }
  await run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[o]', '-frames:v', '1', out]);
}
