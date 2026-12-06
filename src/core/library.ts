// Video library rules without I/O: which files belong to one video, and where the calendar uses them.

export type FileRole = 'silent' | 'preview' | 'cover' | 'video';

export interface Suffixes { silent: string[]; preview: string[]; cover: string[] }

/** A video and its sibling files in one folder, paths relative to the library root. */
export interface VideoGroup {
  key: string;                 // dir + lower-case stem, unique inside a root
  dir: string;                 // '' for the root itself
  stem: string;
  title: string;
  silent?: string;
  preview?: string;
  cover?: string;
  videos: string[];            // other video files with this stem
}

export interface CalendarFields {
  date: string; time: string; channels: string; title: string; caption: string; status: string; format: string;
  files: string[];             // keys that hold file paths (string or array)
}

export interface PostRef {
  date: string; time: string; channels: string[]; title: string; caption: string; status: string; format: string;
  published: boolean;
}

/** What the library screen gets: one video with its files. */
export interface LibraryFile { kind: 'preview' | 'silent' | 'cover' | 'video'; name: string; path: string; size: number; audio: boolean | null }
export interface LibraryItem {
  id: string; title: string; root: string; dir: string;
  files: LibraryFile[];               // index in this list is the media URL's :n
  play: number;                       // index of the file to play first
  cover: number | null;
  duration: number | null; width: number | null; height: number | null;
  mtime: number; size: number;
  posts: PostRef[];
  project: string | null;             // Phloem project slug with the same name, if any
}

export const VIDEO_RE = /\.(mp4|mov|m4v|webm)$/i;
export const IMAGE_RE = /\.(png|jpe?g|webp)$/i;

const BASE_SUFFIXES: Suffixes = {
  silent: ['-silent', '-bez-dzwieku'],
  preview: ['-preview-with-track', '-preview', '-podglad-z-trackiem', '-podglad'],
  cover: ['-cover', '_cover', '-okladka', '_okladka'],
};

/** Suffixes from the config's export names ("{SLUG}-bez-dzwieku.mp4" gives "-bez-dzwieku") plus the usual ones. */
export function suffixesFrom(names: { silent: string; preview: string; cover: string }): Suffixes {
  const own = (pattern: string) => pattern.replace(/^.*\{SLUG\}/i, '').replace(/\.[^.]+$/, '');
  const add = (list: string[], s: string) => (s && !list.some((x) => x.toLowerCase() === s.toLowerCase()) ? [s, ...list] : list);
  return {
    silent: add(BASE_SUFFIXES.silent, own(names.silent)),
    preview: add(BASE_SUFFIXES.preview, own(names.preview)),
    cover: add(BASE_SUFFIXES.cover, own(names.cover)),
  };
}

/** Role of one file and the stem it shares with its siblings. Null for files that are neither video nor image. */
export function splitName(name: string, sfx: Suffixes): { stem: string; role: FileRole } | null {
  const isVideo = VIDEO_RE.test(name), isImage = IMAGE_RE.test(name);
  if (!isVideo && !isImage) return null;
  const base = name.replace(/\.[^.]+$/, '');
  const lower = base.toLowerCase();
  const roles: [FileRole, string[]][] = isVideo ? [['preview', sfx.preview], ['silent', sfx.silent]] : [['cover', sfx.cover]];
  for (const [role, list] of roles) {
    // longest suffix first, so "-preview-with-track" wins over "-preview"
    for (const s of [...list].sort((a, b) => b.length - a.length)) {
      if (lower.endsWith(s.toLowerCase()) && lower.length > s.length) return { stem: base.slice(0, -s.length), role };
    }
  }
  return isVideo ? { stem: base, role: 'video' } : { stem: base, role: 'cover' };
}

/** Group files into videos. Images only count as covers of a video with the same stem in the same folder. */
export function groupFiles(rels: string[], sfx: Suffixes): VideoGroup[] {
  const groups = new Map<string, VideoGroup>();
  const covers = new Map<string, string>();
  for (const rel of [...rels].sort()) {
    const slash = rel.lastIndexOf('/');
    const dir = slash < 0 ? '' : rel.slice(0, slash);
    const split = splitName(rel.slice(slash + 1), sfx);
    if (!split) continue;
    const key = `${dir}/${split.stem.toLowerCase()}`;
    if (split.role === 'cover') { if (!covers.has(key)) covers.set(key, rel); continue; }
    const g = groups.get(key) ?? { key, dir, stem: split.stem, title: titleOf(split.stem), videos: [] };
    if (split.role === 'silent' && !g.silent) g.silent = rel;
    else if (split.role === 'preview' && !g.preview) g.preview = rel;
    else g.videos.push(rel);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.cover = covers.get(g.key);
  return [...groups.values()];
}

/** The file to play first: the version with the track, then the upload file, then anything else. */
export const playable = (g: VideoGroup): string => g.preview ?? g.silent ?? g.videos[0];

export const titleOf = (stem: string): string => stem.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim() || stem;

/**
 * Field names of a calendar entry, read from the config's entry template:
 * the key whose value is "{date}" holds the date, keys that mention {silent}/{preview}/{cover}/{files} hold files.
 */
export function calendarFields(template: Record<string, unknown>, overrides: Partial<CalendarFields> = {}): CalendarFields {
  const find = (v: string, fallback: string) => Object.entries(template).find(([, x]) => x === `{${v}}`)?.[0] ?? fallback;
  const files = Object.entries(template).filter(([, x]) => /\{(silent|preview|cover|files)\}/.test(JSON.stringify(x))).map(([k]) => k);
  return {
    date: find('date', 'date'), time: find('time', 'time'), channels: find('channels', 'channels'),
    title: find('title', 'title'), caption: find('caption', 'caption'), status: 'status', format: 'format',
    files: files.length ? files : ['files'],
    ...overrides,
  };
}

const PUBLISHED_RE = /^(published|posted|opublikowan)/i;

/** Map from resolved file path to the calendar entries that use it. resolve turns an entry path into the same form as the keys you look up. */
export function postsByFile(entries: Record<string, unknown>[], f: CalendarFields, resolve: (p: string) => string): Map<string, PostRef[]> {
  const out = new Map<string, PostRef[]>();
  const str = (v: unknown) => (v == null ? '' : String(v));
  for (const e of entries) {
    const channels = ([] as unknown[]).concat(e[f.channels] ?? []).map(str).filter(Boolean);
    const status = str(e[f.status]);
    const post: PostRef = {
      date: str(e[f.date]), time: str(e[f.time]), channels, title: str(e[f.title]), caption: str(e[f.caption]),
      status, format: str(e[f.format]), published: PUBLISHED_RE.test(status),
    };
    const paths = f.files.flatMap((k) => ([] as unknown[]).concat(e[k] ?? [])).map(str).filter(Boolean);
    for (const p of new Set(paths.map(resolve))) {
      const list = out.get(p) ?? [];
      list.push(post);
      out.set(p, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return out;
}
