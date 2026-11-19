// Brand checks. Pure: gets everything it needs as arguments.
import type { AssetMeta, LintItem, LintRules, Measure, Project, TemplateMeta } from './types.ts';

export const DEFAULT_RULES: LintRules = {
  safeZone: { top: 240, bottom: 1540, left: 60, right: 1020 },
  bannedWords: [],
  minBrands: 1,
  duration: [6, 30],
  reuseWindow: 10,
};

export interface LintInput {
  project: Project;
  meta: TemplateMeta;
  rules: LintRules;
  duration: number;
  assets: Record<string, AssetMeta>;         // meta of images used by this project
  recentImages: Record<string, string[]>;    // image path → slugs of recent other projects using it
  measures?: Measure[];                      // text boxes from the preview, optional
}

export function lint(i: LintInput): LintItem[] {
  return [
    ...textLength(i), ...bannedWords(i), ...safeZone(i), ...brands(i), ...reuse(i), ...duration(i),
  ];
}

const ok = (rule: string, title: string, hint = ''): LintItem => ({ level: 'ok', rule, title, hint });

function textLength({ project, meta }: LintInput): LintItem[] {
  const out: LintItem[] = [];
  for (const [k, s] of Object.entries(meta.slots.texts ?? {})) {
    const v = project.slots.texts[k] ?? s.default;
    if (s.max && v.length > s.max) out.push({ level: 'warn', rule: 'text-length', title: `"${s.label}" too long`, hint: `${v.length} / ${s.max} characters.` });
  }
  return out.length ? out : [ok('text-length', 'Text lengths ok')];
}

function bannedWords({ project, rules }: LintInput): LintItem[] {
  const all = Object.values(project.slots.texts).join(' \n ').toLowerCase();
  const hits = rules.bannedWords.filter((w) => w && all.includes(w.toLowerCase()));
  return hits.length
    ? [{ level: 'error', rule: 'banned-words', title: 'Banned words in text', hint: hits.join(', ') }]
    : [ok('banned-words', 'No banned words')];
}

function safeZone({ measures, rules }: LintInput): LintItem[] {
  if (!measures) return [];
  const z = rules.safeZone;
  const bad = measures.filter((m) => m.w > 0 && (m.y < z.top || m.y + m.h > z.bottom || m.x < z.left || m.x + m.w > z.right));
  if (!bad.length) return [ok('safe-zone', 'Text inside safe zone', `All text between y ${z.top} and ${z.bottom}.`)];
  const where = [...new Set(bad.map((m) => `"${m.text.slice(0, 24)}" at ${m.t.toFixed(1)} s`))].slice(0, 3).join('; ');
  return [{ level: 'warn', rule: 'safe-zone', title: 'Text outside safe zone', hint: where }];
}

function brands({ project, assets, rules }: LintInput): LintItem[] {
  if (rules.minBrands <= 1) return [];
  const set = new Set(Object.values(project.slots.images).map((p) => assets[p]?.brand).filter(Boolean));
  return set.size >= rules.minBrands
    ? [ok('brands', `${set.size} brands`)]
    : [{ level: 'warn', rule: 'brands', title: `Only ${set.size} brand${set.size === 1 ? '' : 's'}`, hint: `Rule: at least ${rules.minBrands}. Set "brand" in the image's info or add a product.` }];
}

function reuse({ recentImages }: LintInput): LintItem[] {
  const hits = Object.entries(recentImages).filter(([, s]) => s.length);
  return hits.length
    ? hits.map(([img, s]) => ({ level: 'warn' as const, rule: 'reuse', title: `${img.split('/').pop()} used recently`, hint: `Also in: ${s.slice(0, 3).join(', ')}. Pick a fresh product?` }))
    : [ok('reuse', 'Fresh images')];
}

function duration({ duration: d, rules }: LintInput): LintItem[] {
  const [lo, hi] = rules.duration;
  return d < lo || d > hi
    ? [{ level: 'warn', rule: 'duration', title: `Length ${d.toFixed(1)} s`, hint: `Target ${lo}–${hi} s.` }]
    : [ok('duration', `Length ${d.toFixed(1)} s`)];
}
