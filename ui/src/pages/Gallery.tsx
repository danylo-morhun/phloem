import { useState } from 'react';
import { api, type AppState, type Job, type Project } from '../api.ts';
import { STATUSES, type Status } from '../../../src/core/types.ts';
import { fileName } from '../../../src/core/project.ts';
import { Icon } from '../components/Icon.tsx';

export function Gallery({ app, jobs }: { app: AppState; jobs: Record<string, Job> }) {
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const shown = app.projects.filter((p) => filter === 'all' || p.status === filter);
  const count = (s: Status) => app.projects.filter((p) => p.status === s).length;

  return (
    <div className="gallery">
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <h1 style={{ margin: '0 12px 0 0', fontSize: 20 }}>Videos</h1>
        <button className={'pill' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>All {app.projects.length}</button>
        {STATUSES.map((s) => (
          <button key={s} className={'pill' + (filter === s ? ' on' : '')} onClick={() => setFilter(s)}>{cap(s)} {count(s) || ''}</button>
        ))}
        <div className="grow" />
        <button className="btn primary" onClick={() => setCreating(true)} disabled={!app.templates.length}><Icon name="plus" /> New video</button>
      </div>

      {!app.projects.length && (
        <div className="empty">
          No videos yet. Press <b>New video</b>, pick a template and a track.<br />
          Data folder: <span className="mono">{app.dataDir}</span>
        </div>
      )}

      <div className="grid">
        {shown.map((p) => <Card key={p.slug} p={p} cover={fileName(app.config.exportNames.cover, p.slug)} job={jobs[p.slug]} />)}
      </div>
      {creating && <NewVideo app={app} onClose={() => setCreating(false)} />}
    </div>
  );
}

function Card({ p, cover, job }: { p: Project; cover: string; job?: Job }) {
  const [broken, setBroken] = useState(false);
  const rendering = job && job.stage !== 'done' && job.stage !== 'error';
  return (
    <a className="vcard" href={`#/p/${encodeURIComponent(p.slug)}`}>
      <div className="thumb">
        {!broken && <img src={`/media/renders/${p.slug}/${cover}?v=${p.updatedAt}`} alt="" onError={() => setBroken(true)} />}
        {broken && <div className="ph">{p.template}<br />not rendered yet</div>}
        {rendering && <div className="ph" style={{ background: 'rgba(0,0,0,.55)', color: '#fff' }}>Rendering {Math.round((job!.done / job!.total) * 100)}%</div>}
      </div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
        <span className={'chip ' + p.status}>{cap(p.status)}</span>
      </div>
      <span className="muted" style={{ fontSize: 12 }}>{p.template}{p.track ? ' · ' + p.track.id : ''}{p.variantOf ? ' · variant' : ''}</span>
    </a>
  );
}

function NewVideo({ app, onClose }: { app: AppState; onClose: () => void }) {
  const [template, setTemplate] = useState(app.templates[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [trackId, setTrackId] = useState(app.tracks[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function create() {
    setBusy(true);
    try {
      const p = await api.createProject({ template, title: title || undefined, trackId: trackId || undefined });
      location.hash = `#/p/${encodeURIComponent(p.slug)}`;
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <div className="backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="nv-title">
        <header><h2 id="nv-title">New video</h2><button className="btn icon" aria-label="Close" onClick={onClose}><Icon name="x" /></button></header>
        <div className="body">
          <label className="field"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Citrus twist" autoFocus /></label>
          <div className="label">Template</div>
          <div className="col">
            {app.templates.map((t) => (
              <button key={t.id} className={'card' + (template === t.id ? ' on' : '')} style={{ textAlign: 'left', border: `2px solid ${template === t.id ? 'var(--accent)' : 'transparent'}` }} onClick={() => setTemplate(t.id)}>
                <div style={{ fontWeight: 600 }}>{t.name} <span className="muted mono" style={{ fontSize: 12 }}>{t.id}</span></div>
                <div className="muted" style={{ fontSize: 12 }}>{t.description} · {t.scenes.length} scenes, {t.scenes.reduce((a, s) => a + s.beats, 0)} beats</div>
              </button>
            ))}
          </div>
          <label className="field"><span>Track</span>
            <select className="input" value={trackId} onChange={(e) => setTrackId(e.target.value)}>
              <option value="">No track (120 BPM grid)</option>
              {app.tracks.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.bpm} BPM</option>)}
            </select>
          </label>
          {err && <div className="error">{err}</div>}
        </div>
        <footer><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !template} onClick={create}>Create</button></footer>
      </div>
    </div>
  );
}

export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
