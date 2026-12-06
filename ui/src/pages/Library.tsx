import { useEffect, useMemo, useRef, useState } from 'react';
import { api, libraryThumb, libraryUrl, type AppState, type LibraryItem } from '../api.ts';
import type { PostRef } from '../../../src/core/library.ts';
import { Icon } from '../components/Icon.tsx';

type Use = 'all' | 'none' | 'scheduled' | 'published';
type Sort = 'new' | 'old' | 'post' | 'name';

const useOf = (it: LibraryItem): Exclude<Use, 'all'> => (!it.posts.length ? 'none' : it.posts.some((p) => p.published) ? 'published' : 'scheduled');
const nextPost = (it: LibraryItem) => it.posts.find((p) => !p.published) ?? it.posts[it.posts.length - 1];
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}.${d.slice(5, 7)}` : d);
const dur = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;

export function Library({ app }: { app: AppState }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [root, setRoot] = useState('all');
  const [use, setUse] = useState<Use>('all');
  const [sort, setSort] = useState<Sort>('new');
  const [open, setOpen] = useState<string | null>(null);

  const load = () => { setErr(''); api.library().then(setItems, (e) => setErr(e.message)); };
  useEffect(load, []);

  const roots = useMemo(() => [...new Set((items ?? []).map((i) => i.root))], [items]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (items ?? []).filter((it) =>
      (root === 'all' || it.root === root) && (use === 'all' || useOf(it) === use) &&
      (!needle || [it.title, it.dir, ...it.files.map((f) => f.name), ...it.posts.flatMap((p) => [p.title, p.caption, p.channels.join(' ')])].join(' ').toLowerCase().includes(needle)));
    const key = (it: LibraryItem) => { const p = nextPost(it); return p ? p.date + p.time : '9999'; };
    return list.sort(sort === 'old' ? (a, b) => a.mtime - b.mtime : sort === 'name' ? (a, b) => a.title.localeCompare(b.title)
      : sort === 'post' ? (a, b) => key(a).localeCompare(key(b)) : (a, b) => b.mtime - a.mtime);
  }, [items, q, root, use, sort]);
  const count = (u: Use) => (items ?? []).filter((it) => u === 'all' || useOf(it) === u).length;
  const at = shown.findIndex((i) => i.id === open);

  return (
    <div className="gallery">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <h1 style={{ margin: '0 12px 0 0', fontSize: 20 }}>Library</h1>
        <input className="input" style={{ flex: '1 1 220px', maxWidth: 340 }} placeholder="Search title, folder, caption, channel" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="input" style={{ width: 150 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="new">Newest first</option><option value="old">Oldest first</option><option value="post">By post date</option><option value="name">By name</option>
        </select>
        <div className="grow" />
        <button className="btn" onClick={() => { setItems(null); load(); }}>Rescan</button>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {(['all', 'none', 'scheduled', 'published'] as Use[]).map((u) => (
          <button key={u} className={'pill' + (use === u ? ' on' : '')} onClick={() => setUse(u)}>
            {{ all: 'All', none: 'Not in calendar', scheduled: 'Scheduled', published: 'Published' }[u]} {count(u) || ''}
          </button>
        ))}
        {roots.length > 1 && <span style={{ width: 1, height: 20, background: 'var(--line-2)', margin: '0 6px' }} />}
        {roots.length > 1 && ['all', ...roots].map((r) => (
          <button key={r} className={'pill' + (root === r ? ' on' : '')} onClick={() => setRoot(r)}>{r === 'all' ? 'All folders' : r}</button>
        ))}
      </div>

      {err && <div className="empty error">{err}</div>}
      {!items && !err && <div className="empty">Scanning videos… the first scan reads every file, later ones use the cache.</div>}
      {items && !items.length && (
        <div className="empty">No videos found. Add folders to <span className="mono">library.roots</span> in <span className="mono">{app.dataDir}/phloem.config.json</span>.</div>
      )}
      {items && !!items.length && !shown.length && <div className="empty">Nothing matches the filters.</div>}

      <div className="grid">
        {shown.map((it) => <Card key={it.id} it={it} onOpen={() => setOpen(it.id)} />)}
      </div>
      {at >= 0 && (
        <Viewer key={shown[at].id} it={shown[at]} pos={`${at + 1} / ${shown.length}`}
          onClose={() => setOpen(null)}
          onStep={(d) => setOpen(shown[(at + d + shown.length) % shown.length].id)} />
      )}
    </div>
  );
}

function Card({ it, onOpen }: { it: LibraryItem; onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  const [broken, setBroken] = useState(false);
  const post = nextPost(it);
  const u = useOf(it);
  return (
    <button className="vcard lcard" onClick={onOpen} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
      <div className="thumb">
        {!broken && <img src={libraryThumb(it)} alt="" loading="lazy" onError={() => setBroken(true)} />}
        {broken && <div className="ph">no frame</div>}
        {hover && <video src={libraryUrl(it, it.play)} muted autoPlay loop playsInline preload="auto" />}
        <span className="badges">
          {it.files[it.play]?.audio && <span className="badge" title="Has sound">♪</span>}
          {it.duration != null && <span className="badge mono">{dur(it.duration)}</span>}
        </span>
      </div>
      <span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
      <span className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
        <span className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.dir || it.root}</span>
        {post && <span className={'chip ' + u}>{u === 'published' ? 'Posted ' : ''}{day(post.date)}{u === 'scheduled' && post.time ? ' ' + post.time : ''}</span>}
      </span>
    </button>
  );
}

function Viewer({ it, pos, onClose, onStep }: { it: LibraryItem; pos: string; onClose: () => void; onStep: (d: number) => void }) {
  const videos = it.files.map((f, n) => ({ f, n })).filter(({ f }) => f.kind !== 'cover');
  const [n, setN] = useState(it.play);
  const [copied, setCopied] = useState('');
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && !e.altKey) { e.preventDefault(); onStep(1); }
      else if (e.key === 'ArrowLeft' && !e.altKey) { e.preventDefault(); onStep(-1); }
      else if (e.key === ' ' && ref.current) { e.preventDefault(); ref.current.paused ? ref.current.play() : ref.current.pause(); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [onClose, onStep]);

  const copy = async (text: string, what: string) => { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1200); };
  const label = (kind: string, name: string) => ({ preview: 'Preview with track', silent: 'Upload file', video: name } as Record<string, string>)[kind] ?? name;
  const file = it.files[n];

  return (
    <div className="backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog viewer" role="dialog" aria-modal="true" aria-labelledby="lv-title">
        <header>
          <h2 id="lv-title">{it.title}</h2>
          <span className="muted mono" style={{ fontSize: 12, marginRight: 8 }}>{pos}</span>
          <button className="btn icon" aria-label="Previous video" onClick={() => onStep(-1)}><Icon name="prev" /></button>
          <button className="btn icon" aria-label="Next video" onClick={() => onStep(1)}><Icon name="next" /></button>
          <button className="btn icon" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="vbody">
          <div className="vplayer">
            <video ref={ref} key={n} src={libraryUrl(it, n)} controls autoPlay playsInline poster={it.cover != null ? libraryUrl(it, it.cover) : undefined} />
          </div>
          <div className="vinfo">
            {videos.length > 1 && (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {videos.map(({ f, n: i }) => (
                  <button key={i} className={'pill' + (i === n ? ' on' : '')} onClick={() => setN(i)}>{label(f.kind, f.name)}{f.audio === false ? ' · no sound' : ''}</button>
                ))}
              </div>
            )}
            <div className="kv">
              <span>Length</span><b className="mono">{dur(it.duration) || '—'}</b>
              <span>Size</span><b className="mono">{it.width && it.height ? `${it.width}×${it.height}` : '—'}</b>
              <span>Sound</span><b>{file.audio == null ? '—' : file.audio ? 'yes' : 'no'}</b>
              <span>Changed</span><b className="mono">{new Date(it.mtime).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}</b>
              <span>Folder</span><b className="mono" style={{ wordBreak: 'break-all' }}>{it.root}{it.dir ? ' / ' + it.dir : ''}</b>
            </div>

            <div className="label">Calendar</div>
            {!it.posts.length && <span className="muted" style={{ fontSize: 13 }}>Not in the calendar.</span>}
            {it.posts.map((p, i) => <Post key={i} p={p} copied={copied === 'cap' + i} onCopy={() => copy(p.caption, 'cap' + i)} />)}

            <div className="label">Files</div>
            {it.files.map((f, i) => (
              <div key={i} className="frow">
                <span className="grow" style={{ minWidth: 0 }}>
                  <span style={{ fontSize: 12, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                  <span className="muted mono" style={{ fontSize: 11 }}>{f.kind} · {mb(f.size)}{f.kind !== 'cover' && f.audio != null ? (f.audio ? ' · sound' : ' · no sound') : ''}</span>
                </span>
                <button className="btn small icon" title="Copy path" aria-label={`Copy path of ${f.name}`} onClick={() => copy(f.path, 'f' + i)}><Icon name={copied === 'f' + i ? 'check' : 'copy'} size={14} /></button>
                <a className="btn small icon" title="Download" aria-label={`Download ${f.name}`} href={libraryUrl(it, i)} download={f.name}><Icon name="render" size={14} /></a>
              </div>
            ))}
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => api.revealLibraryFile(it.id, n)}><Icon name="folder" /> Show in Finder</button>
              {it.project && <a className="btn" href={`#/p/${encodeURIComponent(it.project)}`}>Open in editor</a>}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>← → next video · Space play/pause · Esc close</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Post({ p, copied, onCopy }: { p: PostRef; copied: boolean; onCopy: () => void }) {
  return (
    <div className="card col" style={{ gap: 6 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <b className="mono" style={{ fontSize: 13 }}>{day(p.date)}{p.time ? ' ' + p.time : ''}</b>
        <span className="muted" style={{ fontSize: 12 }}>{p.channels.join(', ')}{p.format && !p.channels.includes(p.format) ? ' · ' + p.format : ''}</span>
        <div className="grow" />
        <span className={'chip ' + (p.published ? 'published' : 'scheduled')}>{p.status || (p.published ? 'published' : 'scheduled')}</span>
      </div>
      {p.caption && (
        <>
          <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', color: 'var(--text-2)', maxHeight: 120, overflow: 'auto' }}>{p.caption}</div>
          <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={onCopy}><Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy caption'}</button>
        </>
      )}
    </div>
  );
}
