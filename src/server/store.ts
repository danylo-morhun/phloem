// File-system adapter: the data folder is the database.
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AssetMeta, Config, Project, TemplateMeta, Track } from '../core/types.ts';
import { DEFAULT_CONFIG } from '../core/project.ts';

export const REPO = path.resolve(import.meta.dirname, '../..');

/** PHLOEM_DATA, else "dataDir" in ~/.config/phloem.json, else ~/Phloem. */
export function dataDir(): string {
  if (process.env.PHLOEM_DATA) return path.resolve(process.env.PHLOEM_DATA);
  const home = process.env.HOME || '.';
  try { return path.resolve(JSON.parse(readFileSync(path.join(home, '.config', 'phloem.json'), 'utf8')).dataDir); }
  catch { return path.join(home, 'Phloem'); }
}

export const P = {
  config: () => path.join(dataDir(), 'phloem.config.json'),
  projects: () => path.join(dataDir(), 'projects'),
  project: (slug: string) => path.join(dataDir(), 'projects', safe(slug)),
  templates: () => path.join(dataDir(), 'templates'),
  template: (id: string) => path.join(dataDir(), 'templates', safe(id)),
  tracks: () => path.join(dataDir(), 'tracks'),
  track: (id: string) => path.join(dataDir(), 'tracks', safe(id)),
  assets: () => path.join(dataDir(), 'assets'),
  ref: (id: string) => path.join(dataDir(), 'refs', safe(id)),
};

/** Reject path tricks in ids coming from URLs. */
export function safe(id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(id) || id.includes('..')) throw new Error(`bad id: ${id}`);
  return id;
}

/** Asset path relative to assets/, checked to stay inside. */
export function assetPath(rel: string): string {
  const abs = path.resolve(P.assets(), rel);
  if (!abs.startsWith(P.assets() + path.sep)) throw new Error(`bad asset path: ${rel}`);
  return abs;
}

export async function readJSON<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, 'utf8')) as T;
}

export async function writeJSON(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n');
  await fs.rename(tmp, file);
}

export async function init(): Promise<void> {
  for (const d of [P.projects(), P.templates(), P.tracks(), P.assets()]) await fs.mkdir(d, { recursive: true });
  if (!existsSync(P.config())) await writeJSON(P.config(), { exportNames: DEFAULT_CONFIG.exportNames, lint: DEFAULT_CONFIG.lint });
  const ex = path.join(REPO, 'examples', 'templates');
  for (const id of await fs.readdir(ex)) {
    if (!existsSync(P.template(id))) await fs.cp(path.join(ex, id), P.template(id), { recursive: true });
  }
}

export async function loadConfig(): Promise<Config> {
  const file = existsSync(P.config()) ? await readJSON<Partial<Config>>(P.config()) : {};
  return { ...DEFAULT_CONFIG, ...file, lint: { ...DEFAULT_CONFIG.lint, ...file.lint }, claude: { ...DEFAULT_CONFIG.claude, ...file.claude } };
}

// ---- projects

export async function listProjects(): Promise<Project[]> {
  const dirs = existsSync(P.projects()) ? await fs.readdir(P.projects()) : [];
  const out: Project[] = [];
  for (const d of dirs) {
    const f = path.join(P.projects(), d, 'project.json');
    if (existsSync(f)) out.push(await readJSON<Project>(f));
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const getProject = (slug: string) => readJSON<Project>(path.join(P.project(slug), 'project.json'));
export const projectExists = (slug: string) => existsSync(path.join(P.project(slug), 'project.json'));

export async function saveProject(p: Project): Promise<Project> {
  const next = { ...p, updatedAt: new Date().toISOString() };
  await writeJSON(path.join(P.project(p.slug), 'project.json'), next);
  return next;
}

export async function uniqueSlug(base: string): Promise<string> {
  let s = base, i = 2;
  while (projectExists(s)) s = `${base}-${i++}`;
  return s;
}

// ---- templates

export async function listTemplates(): Promise<TemplateMeta[]> {
  const dirs = existsSync(P.templates()) ? await fs.readdir(P.templates()) : [];
  const out: TemplateMeta[] = [];
  for (const d of dirs) {
    try { out.push(await getTemplateMeta(d)); } catch (e) { console.warn(`template ${d}: ${(e as Error).message}`); }
  }
  return out;
}

export async function getTemplateMeta(id: string): Promise<TemplateMeta> {
  const file = path.join(P.template(id), 'template.js');
  const stat = await fs.stat(file);
  const mod = await import(pathToFileURL(file).href + '?v=' + stat.mtimeMs);
  return { ...mod.meta, id } as TemplateMeta;
}

// ---- tracks

export async function listTracks(): Promise<Track[]> {
  const dirs = existsSync(P.tracks()) ? await fs.readdir(P.tracks()) : [];
  const out: Track[] = [];
  for (const d of dirs) {
    const f = path.join(P.tracks(), d, 'track.json');
    if (existsSync(f)) out.push(await readJSON<Track>(f));
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const getTrack = (id: string) => readJSON<Track>(path.join(P.track(id), 'track.json'));
export const saveTrack = (t: Track) => writeJSON(path.join(P.track(t.id), 'track.json'), t);

// ---- assets

const IMG = /\.(png|jpe?g|webp|gif|svg)$/i;

export async function listAssets(): Promise<{ path: string; meta: AssetMeta }[]> {
  const root = P.assets();
  if (!existsSync(root)) return [];
  const files = (await fs.readdir(root, { recursive: true })).filter((f) => IMG.test(f));
  return Promise.all(files.sort().map(async (f) => ({ path: f.split(path.sep).join('/'), meta: await assetMeta(f) })));
}

export async function assetMeta(rel: string): Promise<AssetMeta> {
  const f = assetPath(rel) + '.json';
  return existsSync(f) ? readJSON<AssetMeta>(f) : {};
}

export const saveAssetMeta = (rel: string, m: AssetMeta) => writeJSON(assetPath(rel) + '.json', m);
