// Thin client for the local Phloem server.
import { useEffect, useRef } from 'react';
import type { AssetMeta, LintItem, Measure, Project, TemplateMeta, Track } from '../../src/core/types.ts';

export type { AssetMeta, LintItem, Measure, Project, TemplateMeta, Track };
export type { LibraryFile, LibraryItem } from '../../src/core/library.ts';
import type { LibraryItem } from '../../src/core/library.ts';
export interface TrackSummary { id: string; name: string; bpm: number; duration: number }
export interface AppState {
  dataDir: string;
  projects: Project[];
  templates: TemplateMeta[];
  tracks: TrackSummary[];
  config: { lint: { safeZone: { top: number; bottom: number; left: number; right: number } }; exportNames: { silent: string; preview: string; cover: string }; exportDir: string | null; calendar: boolean; cutout: boolean };
}
export interface Job { id: string; slug: string; done: number; total: number; stage: string; error?: string; result?: { silent: string; preview: string | null; cover: string; seconds: number; copied: string[] } }
export type ServerEvent = { type: 'change'; paths: string[] } | { type: 'job'; job: Job };

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body instanceof FormData || body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${r.status} ${url}`);
  return data as T;
}

export const api = {
  state: () => req<AppState>('GET', '/api/state'),
  project: (slug: string) => req<Project>('GET', `/api/projects/${slug}`),
  createProject: (b: { template: string; title?: string; trackId?: string }) => req<Project>('POST', '/api/projects', b),
  saveProject: (p: Project) => req<Project>('PUT', `/api/projects/${p.slug}`, p),
  variant: (slug: string) => req<Project>('POST', `/api/projects/${slug}/variant`),
  addNote: (slug: string, n: { t: number; x?: number; y?: number; text: string }) => req<Project>('POST', `/api/projects/${slug}/notes`, n),
  lint: (slug: string, measures?: Measure[]) => req<LintItem[]>('POST', `/api/projects/${slug}/lint`, { measures }),
  render: (slug: string) => req<Job>('POST', `/api/projects/${slug}/render`),
  renders: (slug: string) => req<{ name: string; size: number; mtime: number }[]>('GET', `/api/projects/${slug}/renders`),
  reveal: (slug: string) => req('POST', `/api/projects/${slug}/reveal`),
  calendar: (slug: string, b: { date: string; time: string; channels: string[]; caption: string }) => req<{ ok: boolean; build: string }>('POST', `/api/projects/${slug}/calendar`, b),
  track: (id: string) => req<Track>('GET', `/api/tracks/${id}`),
  saveTrack: (t: Track) => req<Track>('PUT', `/api/tracks/${t.id}`, t),
  shiftTrack: (id: string, ms: number) => req<Track>('POST', `/api/tracks/${id}/shift`, { ms }),
  tempo: (id: string, factor: 2 | 0.5) => req<Track>('POST', `/api/tracks/${id}/tempo`, { factor }),
  tapTrack: (id: string, taps: number[]) => req<Track>('POST', `/api/tracks/${id}/taps`, { taps }),
  reanalyze: (id: string) => req<Track>('POST', `/api/tracks/${id}/reanalyze`),
  uploadTrack: (file: File, name: string) => { const f = new FormData(); f.append('file', file); f.append('name', name); return req<Track>('POST', '/api/tracks', f); },
  assets: () => req<{ path: string; meta: AssetMeta }[]>('GET', '/api/assets'),
  uploadAssets: (files: FileList | File[], folder: string) => { const f = new FormData(); for (const x of files) f.append('file', x); f.append('folder', folder); return req<string[]>('POST', '/api/assets', f); },
  saveAssetMeta: (path: string, meta: AssetMeta) => req('PUT', '/api/assets/meta', { path, meta }),
  cutout: (path: string) => req<{ path: string }>('POST', '/api/assets/cutout', { path }),
  library: () => req<LibraryItem[]>('GET', '/api/library'),
  revealLibraryFile: (id: string, n: number) => req('POST', `/api/library/${id}/${n}/reveal`),
  chat: (scope: string) => req<{ sessionId: string | null; turns: { role: 'user' | 'claude'; text: string; tools: string[] }[] }>('GET', `/api/claude/${scope}`),
  resetChat: (scope: string) => req('POST', `/api/claude/${scope}/reset`),
  stopChat: (scope: string) => req('DELETE', `/api/claude/${scope}`),
};

export const assetUrl = (p: string) => '/assets/' + p.split('/').map(encodeURIComponent).join('/');

/** Subscribe to server events (file changes, render jobs). */
export function useServerEvents(fn: (e: ServerEvent) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.onmessage = (m) => { try { ref.current(JSON.parse(m.data)); } catch { /* ignore */ } };
    return () => es.close();
  }, []);
}

/** POST that answers with a server-sent event stream; calls onEvent for each JSON event. */
export async function streamPost(url: string, body: unknown, onEvent: (e: any) => void, signal?: AbortSignal) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.body) return;
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (data) { try { onEvent(JSON.parse(data)); } catch { /* ignore */ } }
    }
  }
}

export const libraryUrl = (it: LibraryItem, n: number) => `/media/library/${it.id}/${n}/${encodeURIComponent(it.files[n].name)}`;
export const libraryThumb = (it: LibraryItem) => (it.cover != null ? libraryUrl(it, it.cover) : `/media/library/${it.id}/${it.play}/thumb`);

export const fmt = (t: number) => t.toFixed(2);
