// phloem — command line for the owner and for Claude. Prints JSON (or a file path) so it is easy to script.
import { serve } from '@hono/node-server';
import net from 'node:net';
import path from 'node:path';
import { createApp } from '../server/app.ts';
import * as store from '../server/store.ts';
import { P, dataDir } from '../server/store.ts';
import { closeBrowser, measure, renderFrame, renderSheet, renderVideo } from '../server/render.ts';
import { importTrack } from '../server/tracks.ts';
import { breakdown } from '../server/breakdown.ts';
import { newProject, setPath, slugify } from '../core/project.ts';
import { lint } from '../core/lint.ts';
import { projectTimeline } from '../core/timeline.ts';

const PORT = Number(process.env.PHLOEM_PORT || 4317);
// localhost only: the app has no login. Remote access goes through a tunnel with its own auth.
const HOST = process.env.PHLOEM_HOST || '127.0.0.1';
const [cmd = 'help', ...args] = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf('--' + name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const out = (x: unknown) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));

/** URL of a running Phloem server; starts one in this process if none answers. */
async function server(): Promise<string> {
  const url = process.env.PHLOEM_URL || `http://127.0.0.1:${PORT}`;
  if (await fetch(url + '/api/state').then((r) => r.ok, () => false)) return url;
  const port = await freePort();
  serve({ fetch: createApp(port).fetch, port, hostname: HOST });
  return `http://127.0.0.1:${port}`;
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); });
  });
}

const commands: Record<string, () => Promise<unknown>> = {
  async serve() {
    await store.init();
    const app = createApp(PORT);
    serve({ fetch: app.fetch, port: PORT, hostname: HOST });
    console.log(`Phloem on http://localhost:${PORT}  ·  data: ${dataDir()}`);
    return new Promise(() => {});
  },
  async init() { await store.init(); return { dataDir: dataDir() }; },
  async list() {
    return (await store.listProjects()).map((p) => ({ slug: p.slug, title: p.title, template: p.template, status: p.status, updated: p.updatedAt }));
  },
  async show() { return store.getProject(need(0, 'slug')); },
  async templates() { return (await store.listTemplates()).map((t) => ({ id: t.id, name: t.name, description: t.description, scenes: t.scenes, slots: t.slots })); },
  async tracks() { return (await store.listTracks()).map((t) => ({ id: t.id, name: t.name, bpm: t.bpm, duration: t.duration, drops: t.drops })); },
  async new() {
    const template = need(0, 'template'), title = args[1] || template;
    const meta = await store.getTemplateMeta(template);
    const trackId = flag('track');
    const track = trackId ? { id: trackId, start: Number(flag('start') ?? (await store.getTrack(trackId)).beats[0] ?? 0) } : null;
    const slug = await store.uniqueSlug(slugify(title));
    return store.saveProject(newProject(meta, slug, new Date().toISOString(), { title, track }));
  },
  async set() {
    const slug = need(0, 'slug'), key = need(1, 'path'), value = need(2, 'value');
    if (key === 'slug') throw new Error('slug cannot be changed');
    return store.saveProject(setPath(await store.getProject(slug), key, value));
  },
  async frame() {
    const slug = need(0, 'slug'), t = Number(need(1, 't'));
    const file = flag('out') || path.join(P.project(slug), 'renders', `.frame-${t.toFixed(2)}.png`);
    return renderFrame(await server(), slug, t, path.resolve(file));
  },
  async sheet() {
    const slug = need(0, 'slug');
    return renderSheet(await server(), slug, path.join(P.project(slug), 'renders', '.sheet.png'));
  },
  async render() {
    const slug = need(0, 'slug');
    let last = '';
    return renderVideo(await server(), slug, (d, t, s) => {
      const line = `${s} ${Math.round((d / t) * 100)}%`;
      if (line !== last && process.stderr.isTTY) { process.stderr.write(`\r${line}   `); last = line; }
    });
  },
  async lint() {
    const slug = need(0, 'slug');
    const project = await store.getProject(slug), cfg = await store.loadConfig();
    const meta = await store.getTemplateMeta(project.template);
    const track = project.track ? await store.getTrack(project.track.id) : null;
    const measures = await measure(await server(), slug);
    return lint({ project, meta, rules: cfg.lint, duration: projectTimeline(project, track).duration, assets: {}, recentImages: {}, measures })
      .filter((i) => i.level !== 'ok');
  },
  async notes() {
    const p = await store.getProject(need(0, 'slug'));
    return args.includes('--all') ? p.notes : p.notes.filter((n) => !n.resolved);
  },
  async resolve() {
    const slug = need(0, 'slug'), id = need(1, 'noteId'), reply = args[2] ?? '';
    const p = await store.getProject(slug);
    if (!p.notes.some((n) => n.id === id)) throw new Error(`no note ${id}`);
    return store.saveProject({ ...p, notes: p.notes.map((n) => (n.id === id ? { ...n, resolved: true, reply } : n)) });
  },
  async 'track-import'() {
    const file = need(0, 'file');
    const t = await importTrack(path.resolve(file), flag('name'));
    return { id: t.id, name: t.name, bpm: t.bpm, beats: t.beats.length, drops: t.drops };
  },
  async breakdown() {
    const file = need(0, 'file'), threshold = flag('threshold'), every = flag('every');
    return breakdown(path.resolve(file), { name: flag('name'), threshold: threshold ? Number(threshold) : undefined, every: every ? Number(every) : undefined });
  },
  async help() {
    return `phloem <command>

  serve                         start the app (http://localhost:${PORT})
  init                          create the data folder (PHLOEM_DATA, default ~/Phloem)
  list | show <slug>            projects
  templates | tracks            what is available
  new <template> [title] [--track id --start s]
  set <slug> <path> <json>      e.g. set my-video slots.texts.hook '"Hello"'
  frame <slug> <t> [--out f]    render one frame → PNG path
  sheet <slug>                  contact sheet of all scenes → PNG path
  lint <slug>                   brand checks (only problems)
  notes <slug> [--all]          owner comments
  resolve <slug> <id> [reply]   mark a comment done
  render <slug>                 final files (silent mp4, preview with track, cover)
  track-import <file> [--name]  add a track and detect beats
  breakdown <video> [--name n --threshold 0.2 --every 0.5]
                                reference → refs/<id>/: motion.md, timeline.json, style.json, frames, sheet

data: ${dataDir()}`;
  },
};

function need(i: number, name: string): string {
  const v = args[i];
  if (v === undefined) throw new Error(`missing <${name}>. Run: phloem help`);
  return v;
}

const fn = commands[cmd] ?? commands.help;
fn().then(async (r) => { if (r !== undefined) out(r); await closeBrowser(); if (cmd !== 'serve') process.exit(0); })
  .catch(async (e) => { console.error('error:', e.message); await closeBrowser(); process.exit(1); });
