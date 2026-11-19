// Project rules: creation, slot defaults, edits by path. Pure.
import type { Config, Note, Project, SlotValues, TemplateMeta } from './types.ts';
import { DEFAULT_RULES } from './lint.ts';

export const DEFAULT_CONFIG: Config = {
  exportNames: { silent: '{SLUG}-silent.mp4', preview: '{SLUG}-preview-with-track.mp4', cover: '{SLUG}-cover.png' },
  lint: DEFAULT_RULES,
  claude: {},
};

export function slugify(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video';
}

export function newProject(meta: TemplateMeta, slug: string, now: string, opts: Partial<Project> = {}): Project {
  return {
    slug,
    title: opts.title ?? slug,
    template: meta.id,
    track: opts.track ?? null,
    bpm: opts.bpm ?? 120,
    scenes: meta.scenes.map((s) => ({ id: s.id, beats: s.beats })),
    slots: { texts: {}, images: {}, colors: {}, ...opts.slots },
    cover: opts.cover ?? 2.5,
    fps: 30,
    status: 'draft',
    notes: [],
    variantOf: opts.variantOf ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

/** Template defaults overlaid with the project's own values. */
export function resolveSlots(meta: TemplateMeta, v: SlotValues): SlotValues {
  const pick = <T extends { default?: string }>(defs: Record<string, T> | undefined, vals: Record<string, string>) =>
    Object.fromEntries(Object.entries(defs ?? {}).map(([k, d]) => [k, vals[k] ?? d.default ?? '']));
  return { texts: pick(meta.slots.texts, v.texts), images: pick(meta.slots.images, v.images), colors: pick(meta.slots.colors, v.colors) };
}

/** Set a value by dotted path ("slots.texts.hook"), returning a new object. Values that parse as JSON are parsed. */
export function setPath<T extends object>(obj: T, path: string, raw: string | unknown): T {
  const value = typeof raw === 'string' ? parseLoose(raw) : raw;
  const keys = path.split('.');
  const copy = structuredClone(obj) as Record<string, unknown>;
  let cur = copy;
  for (const k of keys.slice(0, -1)) {
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys[keys.length - 1]] = value;
  return copy as T;
}

function parseLoose(s: string): unknown {
  try { return JSON.parse(s); } catch { return s; }
}

export function addNote(p: Project, n: Omit<Note, 'id' | 'createdAt'>, now: string): Project {
  const id = 'n' + (p.notes.reduce((m, x) => Math.max(m, +x.id.slice(1) || 0), 0) + 1);
  return { ...p, notes: [...p.notes, { ...n, id, createdAt: now }] };
}

export function variantOf(p: Project, slug: string, now: string): Project {
  return { ...structuredClone(p), slug, title: p.title + ' (variant)', status: 'draft', notes: [], variantOf: p.slug, createdAt: now, updatedAt: now };
}

/** "{SLUG}-silent.mp4" → "MY-VIDEO-silent.mp4"; {slug} keeps case. */
export function fileName(pattern: string, slug: string): string {
  return pattern.replaceAll('{SLUG}', slug.toUpperCase()).replaceAll('{slug}', slug);
}

/** Fill {key} placeholders in strings of a JSON-like template. Arrays given as values replace whole strings like "{files}". */
export function fillTemplate(tpl: unknown, vars: Record<string, string | string[]>): unknown {
  if (typeof tpl === 'string') {
    const whole = tpl.match(/^\{(\w+)\}$/);
    if (whole && Array.isArray(vars[whole[1]])) return vars[whole[1]];
    return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  if (Array.isArray(tpl)) return tpl.map((x) => fillTemplate(x, vars));
  if (tpl && typeof tpl === 'object') return Object.fromEntries(Object.entries(tpl).map(([k, v]) => [k, fillTemplate(v, vars)]));
  return tpl;
}
