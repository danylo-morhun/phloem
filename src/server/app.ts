// HTTP API + static files. Handlers read top to bottom: parse → call store/domain → respond.
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import fs from 'node:fs/promises';
import { createReadStream, existsSync, watch } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { Readable } from 'node:stream';
import { exec } from 'node:child_process';
import type { Measure, Project, Track } from '../core/types.ts';
import { STATUSES } from '../core/types.ts';
import { addNote, fileName, fillTemplate, newProject, slugify, variantOf } from '../core/project.ts';
import { lint } from '../core/lint.ts';
import { projectTimeline } from '../core/timeline.ts';
import { gridFromTaps, scaleTempo, shiftBeats } from '../core/beats.ts';
import * as store from './store.ts';
import { P, REPO, dataDir } from './store.ts';
import { renderVideo, renderFrame, renderSheet } from './render.ts';
import { importTrack, analyzeTrack } from './tracks.ts';
import { chat, getChat, resetChat, stopChat, type ChatEvent } from './claude.ts';
import { run } from './media.ts';
import { libraryFile, reveal as revealLibraryFile, scanLibrary, thumbnail } from './library.ts';

type Job = { id: string; slug: string; done: number; total: number; stage: string; result?: unknown; error?: string };
const jobs = new Map<string, Job>();
const listeners = new Set<(ev: unknown) => void>();
const broadcast = (ev: unknown) => { for (const l of listeners) l(ev); };

export function createApp(port: number) {
  const base = `http://127.0.0.1:${port}`;
  const app = new Hono();

  app.onError((err, c) => c.json({ error: err.message }, 400));

  // ---------- state
  app.get('/api/state', async (c) => {
    const cfg = await store.loadConfig();
    return c.json({
      dataDir: dataDir(), projects: await store.listProjects(), templates: await store.listTemplates(), tracks: (await store.listTracks()).map(trackSummary),
      config: { lint: cfg.lint, exportNames: cfg.exportNames, exportDir: cfg.exportDir ?? null, calendar: !!cfg.calendar, cutout: !!cfg.cutoutCommand },
    });
  });

  app.get('/api/events', (c) => streamSSE(c, async (s) => {
    const send = (ev: unknown) => { s.writeSSE({ data: JSON.stringify(ev) }).catch(() => {}); };
    listeners.add(send);
    s.onAbort(() => { listeners.delete(send); });
    while (!s.aborted) await s.sleep(25000).then(() => s.writeSSE({ event: 'ping', data: '' }).catch(() => {}));
  }));

  // ---------- projects
  app.get('/api/projects/:slug', async (c) => c.json(await store.getProject(c.req.param('slug'))));

  app.post('/api/projects', async (c) => {
    const body = await c.req.json<{ template: string; title?: string; trackId?: string; start?: number }>();
    const meta = await store.getTemplateMeta(body.template);
    const slug = await store.uniqueSlug(slugify(body.title || meta.name));
    const track = body.trackId ? { id: body.trackId, start: body.start ?? (await store.getTrack(body.trackId)).beats[0] ?? 0 } : null;
    const p = newProject(meta, slug, new Date().toISOString(), { title: body.title || meta.name, track });
    return c.json(await store.saveProject(p));
  });

  app.put('/api/projects/:slug', async (c) => {
    const p = await c.req.json<Project>();
    if (p.slug !== c.req.param('slug')) throw new Error('slug mismatch');
    if (!STATUSES.includes(p.status)) throw new Error('bad status');
    return c.json(await store.saveProject(p));
  });

  app.post('/api/projects/:slug/variant', async (c) => {
    const p = await store.getProject(c.req.param('slug'));
    const slug = await store.uniqueSlug(p.variantOf ? p.slug : p.slug + '-v');
    return c.json(await store.saveProject(variantOf(p, slug, new Date().toISOString())));
  });

  app.post('/api/projects/:slug/notes', async (c) => {
    const p = await store.getProject(c.req.param('slug'));
    const n = await c.req.json<{ t: number; x?: number; y?: number; text: string }>();
    return c.json(await store.saveProject(addNote(p, { ...n, author: 'owner' }, new Date().toISOString())));
  });

  app.post('/api/projects/:slug/lint', async (c) => {
    const slug = c.req.param('slug');
    const { measures } = await c.req.json<{ measures?: Measure[] }>().catch(() => ({ measures: undefined }));
    return c.json(await lintProject(slug, measures));
  });

  app.post('/api/projects/:slug/render', async (c) => {
    const slug = c.req.param('slug');
    const job: Job = { id: Math.random().toString(36).slice(2, 9), slug, done: 0, total: 1, stage: 'start' };
    jobs.set(job.id, job);
    renderVideo(base, slug, (done, total, stage) => { Object.assign(job, { done, total, stage }); broadcast({ type: 'job', job }); })
      .then((r) => { job.result = r; job.stage = 'done'; broadcast({ type: 'job', job }); })
      .catch((e) => { job.error = e.message; job.stage = 'error'; broadcast({ type: 'job', job }); });
    return c.json(job);
  });

  app.get('/api/projects/:slug/renders', async (c) => {
    const dir = path.join(P.project(c.req.param('slug')), 'renders');
    const files = existsSync(dir) ? (await fs.readdir(dir)).filter((f) => !f.startsWith('.')) : [];
    return c.json(await Promise.all(files.map(async (f) => ({ name: f, size: (await fs.stat(path.join(dir, f))).size, mtime: (await fs.stat(path.join(dir, f))).mtimeMs }))));
  });

  app.get('/media/renders/:slug/:file', (c) => sendFile(c, path.join(P.project(c.req.param('slug')), 'renders', store.safe(c.req.param('file')))));

  app.post('/api/projects/:slug/frame', async (c) => {
    const slug = c.req.param('slug');
    const { t } = await c.req.json<{ t: number }>();
    const out = await renderFrame(base, slug, t, path.join(P.project(slug), 'renders', `.frame-${t.toFixed(2)}.png`));
    return c.json({ file: out });
  });

  app.post('/api/projects/:slug/sheet', async (c) => {
    const slug = c.req.param('slug');
    return c.json({ file: await renderSheet(base, slug, path.join(P.project(slug), 'renders', '.sheet.png')) });
  });

  app.post('/api/projects/:slug/calendar', async (c) => {
    const slug = c.req.param('slug');
    const body = await c.req.json<{ date: string; time: string; channels: string[]; caption: string }>();
    return c.json(await sendToCalendar(slug, body));
  });

  app.post('/api/projects/:slug/reveal', async (c) => {
    exec(`open ${JSON.stringify(path.join(P.project(c.req.param('slug')), 'renders'))}`);
    return c.json({ ok: true });
  });

  // ---------- tracks
  app.get('/api/tracks/:id', async (c) => c.json(await store.getTrack(c.req.param('id'))));
  app.put('/api/tracks/:id', async (c) => {
    const t = await c.req.json<Track>();
    if (t.id !== c.req.param('id')) throw new Error('id mismatch');
    await store.saveTrack({ ...t, beats: [...t.beats].sort((a, b) => a - b) });
    return c.json(await store.getTrack(t.id));
  });
  app.post('/api/tracks/:id/shift', async (c) => {
    const { ms } = await c.req.json<{ ms: number }>();
    const t = shiftBeats(await store.getTrack(c.req.param('id')), ms);
    await store.saveTrack(t);
    return c.json(t);
  });
  app.post('/api/tracks/:id/tempo', async (c) => {
    const { factor } = await c.req.json<{ factor: 2 | 0.5 }>();
    if (factor !== 2 && factor !== 0.5) throw new Error('factor must be 2 or 0.5');
    const t = scaleTempo(await store.getTrack(c.req.param('id')), factor);
    await store.saveTrack(t);
    return c.json(t);
  });
  app.post('/api/tracks/:id/taps', async (c) => {
    const { taps } = await c.req.json<{ taps: number[] }>();
    const t = await store.getTrack(c.req.param('id'));
    const g = gridFromTaps(taps, t.duration);
    const next = { ...t, bpm: g.bpm, beats: g.beats, bars: g.beats.filter((_, i) => i % 4 === 0) };
    await store.saveTrack(next);
    return c.json(next);
  });
  app.post('/api/tracks/:id/reanalyze', async (c) => {
    const t = await store.getTrack(c.req.param('id'));
    return c.json(await analyzeTrack(t.id, t.name, t.file));
  });
  app.post('/api/tracks', async (c) => {
    const form = await c.req.parseBody();
    const file = form.file as File;
    if (!file || typeof file === 'string') throw new Error('no file');
    const tmp = path.join(os.tmpdir(), 'phloem-up-' + Date.now() + path.extname(file.name));
    await fs.writeFile(tmp, Buffer.from(await file.arrayBuffer()));
    try { return c.json(await importTrack(tmp, String(form.name || '') || file.name.replace(/\.[^.]+$/, ''))); }
    finally { await fs.rm(tmp, { force: true }); }
  });
  app.get('/media/tracks/:id', async (c) => {
    const t = await store.getTrack(c.req.param('id'));
    return sendFile(c, path.join(P.track(t.id), t.file));
  });

  // ---------- assets
  app.get('/api/assets', async (c) => c.json(await store.listAssets()));
  app.put('/api/assets/meta', async (c) => {
    const { path: rel, meta } = await c.req.json<{ path: string; meta: Record<string, unknown> }>();
    await store.saveAssetMeta(rel, meta);
    return c.json({ ok: true });
  });
  app.post('/api/assets', async (c) => {
    const form = await c.req.parseBody({ all: true });
    const folder = String(form.folder || '').replace(/^\/+|\.\.+/g, '');
    const files = ([] as unknown[]).concat(form.file ?? []).filter((f): f is File => typeof f !== 'string');
    const saved: string[] = [];
    for (const f of files) {
      const rel = path.posix.join(folder, f.name.replace(/[^\w.\- ]+/g, '_'));
      await fs.mkdir(path.dirname(store.assetPath(rel)), { recursive: true });
      await fs.writeFile(store.assetPath(rel), Buffer.from(await f.arrayBuffer()));
      saved.push(rel);
    }
    return c.json(saved);
  });
  app.post('/api/assets/cutout', async (c) => {
    const { path: rel } = await c.req.json<{ path: string }>();
    const cfg = await store.loadConfig();
    if (!cfg.cutoutCommand) throw new Error('Set "cutoutCommand" in phloem.config.json');
    const src = store.assetPath(rel);
    const outRel = rel.replace(/\.[^.]+$/, '') + '-cut.png';
    const cmd = cfg.cutoutCommand.replaceAll('{in}', JSON.stringify(src)).replaceAll('{out}', JSON.stringify(store.assetPath(outRel)));
    await run('/bin/sh', ['-c', cmd]);
    const meta = await store.assetMeta(rel);
    if (Object.keys(meta).length) await store.saveAssetMeta(outRel, meta);
    return c.json({ path: outRel });
  });
  app.get('/assets/*', (c) => sendFile(c, store.assetPath(decodeURIComponent(c.req.path.slice('/assets/'.length)))));

  // ---------- library
  app.get('/api/library', async (c) => c.json(await scanLibrary()));
  app.post('/api/library/:id/:n/reveal', (c) => { revealLibraryFile(c.req.param('id'), +c.req.param('n')); return c.json({ ok: true }); });
  app.get('/media/library/:id/:n/thumb', async (c) => sendFile(c, await thumbnail(c.req.param('id'), +c.req.param('n'))));
  app.get('/media/library/:id/:n/:name', (c) => sendFile(c, libraryFile(c.req.param('id'), +c.req.param('n'))));

  // ---------- Claude
  app.get('/api/claude/:scope', async (c) => c.json(await getChat(scopeOf(c))));
  app.post('/api/claude/:scope/reset', async (c) => { await resetChat(scopeOf(c)); return c.json({ ok: true }); });
  app.delete('/api/claude/:scope', (c) => { stopChat(scopeOf(c)); return c.json({ ok: true }); });
  app.post('/api/claude/:scope', async (c) => {
    const scope = scopeOf(c);
    const { message } = await c.req.json<{ message: string }>();
    return streamSSE(c, async (s) => {
      await chat(scope, message, port, (e: ChatEvent) => { s.writeSSE({ data: JSON.stringify(e) }).catch(() => {}); });
    });
  });

  // ---------- runtime, templates, UI
  app.get('/stage/', (c) => sendFile(c, path.join(REPO, 'src/runtime/stage.html')));
  app.get('/runtime/:file', (c) => sendFile(c, path.join(REPO, 'src/runtime', store.safe(c.req.param('file')))));
  app.get('/core/:file', async (c) => {
    const src = await fs.readFile(path.join(REPO, 'src/core', store.safe(c.req.param('file'))), 'utf8');
    return c.body(stripTypeScriptTypes(src), 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
  });
  app.get('/templates/:id/*', (c) => {
    const rel = c.req.path.split('/').slice(3).map(decodeURIComponent).join('/');
    const abs = path.resolve(P.template(c.req.param('id')), rel);
    if (!abs.startsWith(P.template(c.req.param('id')) + path.sep)) throw new Error('bad path');
    return sendFile(c, abs);
  });
  app.get('*', async (c) => {
    const dist = path.join(REPO, 'ui/dist');
    const rel = c.req.path === '/' ? 'index.html' : c.req.path.slice(1);
    const abs = path.resolve(dist, rel);
    if (abs.startsWith(dist) && existsSync(abs) && (await fs.stat(abs)).isFile()) return sendFile(c, abs);
    if (existsSync(path.join(dist, 'index.html'))) return sendFile(c, path.join(dist, 'index.html'));
    return c.text('UI not built. Run: pnpm build (or pnpm dev for the dev server).', 404);
  });

  watchData();
  return app;
}

// ---------- use cases kept out of the handlers

async function lintProject(slug: string, measures?: Measure[]) {
  const [project, cfg] = [await store.getProject(slug), await store.loadConfig()];
  const meta = await store.getTemplateMeta(project.template);
  const track = project.track ? await store.getTrack(project.track.id) : null;
  const images = Object.values(project.slots.images).filter(Boolean);
  const assets = Object.fromEntries(await Promise.all(images.map(async (p) => [p, await store.assetMeta(p).catch(() => ({}))])));
  const family = (p: Project) => p.variantOf ?? p.slug;
  const others = (await store.listProjects()).filter((p) => family(p) !== family(project)).slice(0, cfg.lint.reuseWindow);
  const recentImages = Object.fromEntries(images.map((img) => [img, others.filter((o) => Object.values(o.slots.images).includes(img)).map((o) => o.slug)]));
  return lint({ project, meta, rules: cfg.lint, duration: projectTimeline(project, track).duration, assets, recentImages, measures });
}

async function sendToCalendar(slug: string, body: { date: string; time: string; channels: string[]; caption: string }) {
  const cfg = await store.loadConfig();
  if (!cfg.calendar) throw new Error('No "calendar" in phloem.config.json');
  const project = await store.getProject(slug);
  const names = cfg.exportNames;
  const files = [fileName(names.silent, slug), fileName(names.cover, slug)];
  const vars = { date: body.date, time: body.time, slug, title: project.title, caption: body.caption, channels: body.channels, files, silent: fileName(names.silent, slug), preview: fileName(names.preview, slug), cover: fileName(names.cover, slug) };
  const entry = fillTemplate(cfg.calendar.entry, vars);
  const file = cfg.calendar.file;
  const data = existsSync(file) ? JSON.parse(await fs.readFile(file, 'utf8')) : (cfg.calendar.entriesKey ? {} : []);
  const list = cfg.calendar.entriesKey ? (data[cfg.calendar.entriesKey] ??= []) : data;
  list.push(entry);
  await store.writeJSON(file, data);
  let build = '';
  if (cfg.calendar.buildCommand) build = (await run('/bin/sh', ['-c', cfg.calendar.buildCommand.replaceAll('{date}', body.date)], {})).toString().slice(-500);
  await store.saveProject({ ...project, status: 'scheduled' });
  return { ok: true, entry, build };
}

const trackSummary = (t: Track) => ({ id: t.id, name: t.name, bpm: t.bpm, duration: t.duration });
const scopeOf = (c: Context) => (c.req.param('scope') === '_global' ? '_global' : store.safe(c.req.param('scope')!));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2',
};

/** Static file with Range support (needed for audio/video seeking). */
async function sendFile(c: Context, abs: string) {
  const st = await fs.stat(abs).catch(() => null);
  if (!st?.isFile()) return c.text('not found', 404);
  const type = TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
  const range = c.req.header('range')?.match(/bytes=(\d*)-(\d*)/);
  const headers: Record<string, string> = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  if (range) {
    const start = range[1] ? +range[1] : 0, end = range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
    headers['content-length'] = String(end - start + 1);
    return c.body(Readable.toWeb(createReadStream(abs, { start, end })) as ReadableStream, 206, headers);
  }
  headers['content-length'] = String(st.size);
  return c.body(Readable.toWeb(createReadStream(abs)) as ReadableStream, 200, headers);
}

let watching = false;
function watchData() {
  if (watching || !existsSync(dataDir())) return;
  watching = true;
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  watch(dataDir(), { recursive: true }, (_e, f) => {
    if (!f || /(^|\/)(renders|\.git|\.cache)(\/|$)|\.tmp$|claude\.json$|\.phloem-chat\.json$|\.DS_Store$/.test(f)) return;
    pending.add(f.split(path.sep).join('/'));
    timer ??= setTimeout(() => { broadcast({ type: 'change', paths: [...pending] }); pending.clear(); timer = null; }, 150);
  });
}
