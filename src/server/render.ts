// Frame renderer: headless Chromium loads the same stage page as the editor, steps t, screenshots each frame.
import { chromium, type Browser, type Page } from 'playwright';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Measure, Project } from '../core/types.ts';
import { fileName } from '../core/project.ts';
import { P, getProject, getTrack, loadConfig } from './store.ts';
import { contactSheet, encodeFrames, muxPreview } from './media.ts';

export interface RenderResult { silent: string; preview: string | null; cover: string; frames: number; seconds: number; copied: string[] }
type Progress = (done: number, total: number, stage: string) => void;

let browser: Browser | null = null;
async function getBrowser() {
  browser ??= await chromium.launch();
  return browser;
}
export async function closeBrowser() { await browser?.close(); browser = null; }

async function openStage(base: string, slug: string): Promise<{ page: Page; info: { duration: number } }> {
  const b = await getBrowser();
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await page.goto(`${base}/stage/?project=${encodeURIComponent(slug)}`);
  const ok = await page.evaluate(() => (window as any).phloem.ready);
  if (!ok) throw new Error('Template failed: ' + (await page.textContent('#err')));
  const info = await page.evaluate(() => (window as any).phloem.info);
  return { page, info };
}

async function shoot(page: Page, t: number, file: string) {
  await page.evaluate((tt) => (window as any).phloem.seek(tt), t);
  await page.locator('#stage').screenshot({ path: file, type: 'png', animations: 'disabled' });
}

/** One frame as PNG. */
export async function renderFrame(base: string, slug: string, t: number, out: string): Promise<string> {
  const { page } = await openStage(base, slug);
  try { await fs.mkdir(path.dirname(out), { recursive: true }); await shoot(page, t, out); } finally { await page.close(); }
  return out;
}

/** Frames at the middle of each scene, tiled into one PNG. */
export async function renderSheet(base: string, slug: string, out: string): Promise<string> {
  const { page, info } = await openStage(base, slug);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'phloem-sheet-'));
  try {
    const scenes = (info as any).scenes as { start: number; end: number }[];
    const files: string[] = [];
    for (const [i, s] of scenes.entries()) {
      for (const f of [0.25, 0.75]) {
        const file = path.join(tmp, `${i}-${f}.png`);
        await shoot(page, s.start + (s.end - s.start) * f, file);
        files.push(file);
      }
    }
    await fs.mkdir(path.dirname(out), { recursive: true });
    await contactSheet(files, out, 4);
  } finally { await page.close(); await fs.rm(tmp, { recursive: true, force: true }); }
  return out;
}

/** Text boxes at sampled times, for the safe-zone check. */
export async function measure(base: string, slug: string): Promise<Measure[]> {
  const { page, info } = await openStage(base, slug);
  try {
    const times = sampleTimes((info as any).scenes);
    return await page.evaluate((ts) => ts.flatMap((t) => { (window as any).phloem.seek(t); return (window as any).phloem.measure(); }), times);
  } finally { await page.close(); }
}

export function sampleTimes(scenes: { start: number; end: number }[]): number[] {
  return scenes.flatMap((s) => [0.5, 0.9].map((f) => +(s.start + (s.end - s.start) * f).toFixed(3)));
}

export async function renderVideo(base: string, slug: string, onProgress: Progress = () => {}, workers = Math.min(6, Math.max(2, os.cpus().length - 2))): Promise<RenderResult> {
  const t0 = Date.now();
  const project: Project = await getProject(slug);
  const cfg = await loadConfig();
  const outDir = path.join(P.project(slug), 'renders');
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'phloem-frames-'));
  await fs.mkdir(outDir, { recursive: true });
  try {
    const first = await openStage(base, slug);
    const fps = project.fps || 30;
    const total = Math.max(1, Math.round(first.info.duration * fps));
    const pages = [first.page, ...(await Promise.all(Array.from({ length: workers - 1 }, () => openStage(base, slug).then((s) => s.page))))];
    let done = 0;
    onProgress(0, total, 'frames');
    await Promise.all(pages.map(async (page, w) => {
      for (let f = w; f < total; f += pages.length) {
        await shoot(page, f / fps, path.join(tmp, `f${String(f).padStart(5, '0')}.png`));
        onProgress(++done, total, 'frames');
      }
      await page.close();
    }));

    const names = cfg.exportNames;
    const silent = path.join(outDir, fileName(names.silent, slug));
    const cover = path.join(outDir, fileName(names.cover, slug));
    onProgress(total, total, 'encode');
    await encodeFrames(path.join(tmp, 'f%05d.png'), fps, silent);
    const coverFrame = Math.min(total - 1, Math.round(project.cover * fps));
    await fs.copyFile(path.join(tmp, `f${String(coverFrame).padStart(5, '0')}.png`), cover);

    let preview: string | null = null;
    if (project.track) {
      const track = await getTrack(project.track.id);
      preview = path.join(outDir, fileName(names.preview, slug));
      onProgress(total, total, 'audio');
      await muxPreview(silent, path.join(P.track(track.id), track.file), project.track.start, total / fps, preview);
    }

    const copied: string[] = [];
    if (cfg.exportDir) {
      await fs.mkdir(cfg.exportDir, { recursive: true });
      for (const f of [silent, preview, cover]) if (f) { const d = path.join(cfg.exportDir, path.basename(f)); await fs.copyFile(f, d); copied.push(d); }
    }
    onProgress(total, total, 'done');
    return { silent, preview, cover, frames: total, seconds: +((Date.now() - t0) / 1000).toFixed(1), copied };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
