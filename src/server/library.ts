// Video library: scans folders for finished videos, probes them with ffprobe, links them to the calendar.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { Config } from '../core/types.ts';
import { calendarFields, groupFiles, playable, postsByFile, suffixesFrom, IMAGE_RE, VIDEO_RE, type LibraryFile, type LibraryItem, type PostRef } from '../core/library.ts';
import * as store from './store.ts';
import { dataDir } from './store.ts';
import { run } from './media.ts';

type Probe = { size: number; mtime: number; duration: number | null; audio: boolean; width: number | null; height: number | null };

const cacheDir = () => path.join(dataDir(), '.cache');
const probeFile = () => path.join(cacheDir(), 'library.json');
let probes: Record<string, Probe> | null = null;
let byId = new Map<string, string[]>();          // item id → absolute file paths, same order as item.files

export async function roots(cfg: Config): Promise<{ label: string; path: string }[]> {
  if (cfg.library?.roots?.length) return cfg.library.roots;
  return [cfg.exportDir ? { label: 'Exports', path: cfg.exportDir } : { label: 'Projects', path: store.P.projects() }];
}

export async function scanLibrary(): Promise<LibraryItem[]> {
  const cfg = await store.loadConfig();
  const sfx = suffixesFrom(cfg.exportNames);
  const posts = await calendarIndex(cfg);
  const slugs = new Set((await store.listProjects()).map((p) => p.slug));
  probes ??= existsSync(probeFile()) ? await store.readJSON<Record<string, Probe>>(probeFile()).catch(() => ({})) : {};

  const seen = new Set<string>();
  const items: LibraryItem[] = [];
  const nextIds = new Map<string, string[]>();
  for (const root of await roots(cfg)) {
    const base = path.resolve(root.path);
    if (!existsSync(base)) continue;
    const rels = (await fs.readdir(base, { recursive: true }))
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => (VIDEO_RE.test(f) || IMAGE_RE.test(f)) && !f.split('/').some((s) => s.startsWith('.') || s === 'node_modules'))
      .filter((f) => !seen.has(path.join(base, f)));
    for (const g of groupFiles(rels, sfx)) {
      const parts: [LibraryFile['kind'], string][] = [
        ...(g.preview ? [['preview', g.preview] as [LibraryFile['kind'], string]] : []),
        ...(g.silent ? [['silent', g.silent] as [LibraryFile['kind'], string]] : []),
        ...g.videos.map((v) => ['video', v] as [LibraryFile['kind'], string]),
        ...(g.cover ? [['cover', g.cover] as [LibraryFile['kind'], string]] : []),
      ];
      const abs = parts.map(([, rel]) => path.join(base, rel));
      abs.forEach((a) => seen.add(a));
      const stats = await Promise.all(abs.map((a) => fs.stat(a)));
      const files: LibraryFile[] = parts.map(([kind, rel], i) => ({ kind, name: path.basename(rel), path: abs[i], size: stats[i].size, audio: null }));
      const id = createHash('sha1').update(abs[0]).digest('hex').slice(0, 12);
      nextIds.set(id, abs);
      const play = parts.findIndex(([, rel]) => rel === playable(g));
      const coverAt = files.findIndex((f) => f.kind === 'cover');
      const itemPosts = dedupePosts(abs.flatMap((a) => posts.get(a) ?? []));
      items.push({
        id, title: g.title, root: root.label, dir: g.dir, files, play, cover: coverAt < 0 ? null : coverAt,
        duration: null, width: null, height: null,
        mtime: Math.max(...stats.map((s) => s.mtimeMs)), size: stats.reduce((a, s) => a + s.size, 0),
        posts: itemPosts, project: slugs.has(g.stem.toLowerCase()) ? g.stem.toLowerCase() : null,
      });
    }
  }
  byId = nextIds;

  // probe every video once; the cache is keyed by path and invalidated by size and mtime
  const videos = items.flatMap((it) => it.files.map((f, i) => ({ it, f, i })).filter(({ f }) => f.kind !== 'cover'));
  let dirty = false;
  await pool(videos, 6, async ({ it, f, i }) => {
    const st = { size: f.size, mtime: Math.round((await fs.stat(f.path)).mtimeMs) };
    let p = probes![f.path];
    if (!p || p.size !== st.size || p.mtime !== st.mtime) { p = { ...st, ...(await probe(f.path)) }; probes![f.path] = p; dirty = true; }
    f.audio = p.audio;
    if (i === it.play) Object.assign(it, { duration: p.duration, width: p.width, height: p.height });
  });
  if (dirty) await store.writeJSON(probeFile(), probes);

  return items.sort((a, b) => b.mtime - a.mtime);
}

/** Absolute path of file n of an item, from the last scan. */
export function libraryFile(id: string, n: number): string {
  const files = byId.get(id);
  if (!files || !files[n]) throw new Error('unknown library file; reload the library');
  return files[n];
}

/** A JPEG frame for items without a cover, cached in .cache/thumbs. */
export async function thumbnail(id: string, n: number): Promise<string> {
  const src = libraryFile(id, n);
  const out = path.join(cacheDir(), 'thumbs', `${id}-${n}.jpg`);
  const [s, o] = await Promise.all([fs.stat(src), fs.stat(out).catch(() => null)]);
  if (o && o.mtimeMs >= s.mtimeMs) return out;
  await fs.mkdir(path.dirname(out), { recursive: true });
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', '1', '-i', src, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', out])
    .catch(() => run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', out]));
  return out;
}

export function reveal(id: string, n: number): void {
  execFile('open', ['-R', libraryFile(id, n)]);
}

async function calendarIndex(cfg: Config): Promise<Map<string, PostRef[]>> {
  const cal = cfg.calendar;
  if (!cal || !existsSync(cal.file)) return new Map();
  const data = await store.readJSON<unknown>(cal.file).catch(() => null);
  const list = (cal.entriesKey ? (data as Record<string, unknown> | null)?.[cal.entriesKey] : data) as Record<string, unknown>[] | undefined;
  if (!Array.isArray(list)) return new Map();
  const base = cfg.library?.calendarBase ?? path.dirname(cal.file);
  return postsByFile(list, calendarFields(cal.entry, cfg.library?.calendarFields), (p) => path.resolve(base, p));
}

function dedupePosts(list: PostRef[]): PostRef[] {
  const seen = new Set<string>();
  return list.filter((p) => { const k = JSON.stringify(p); return !seen.has(k) && !!seen.add(k); });
}

async function probe(file: string): Promise<Omit<Probe, 'size' | 'mtime'>> {
  try {
    const out = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file])).toString());
    const streams = (out.streams ?? []) as { codec_type: string; width?: number; height?: number }[];
    const v = streams.find((s) => s.codec_type === 'video');
    const d = parseFloat(out.format?.duration);
    return { duration: Number.isFinite(d) ? d : null, audio: streams.some((s) => s.codec_type === 'audio'), width: v?.width ?? null, height: v?.height ?? null };
  } catch {
    return { duration: null, audio: false, width: null, height: null };
  }
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}
