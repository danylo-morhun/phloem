import { useEffect, useState } from 'react';
import { api, assetUrl, fmt, type AppState, type AssetMeta, type Project, type TemplateMeta, type Track } from '../api.ts';
import { resolveSlots } from '../../../src/core/project.ts';
import { snapToBeat } from '../../../src/core/timeline.ts';
import { Icon } from './Icon.tsx';

export function Slots({ project, meta, app, track, t, onChange, onTrack }: {
  project: Project; meta: TemplateMeta; app: AppState; track: Track | null; t: number;
  onChange: (p: Project) => void; onTrack: (id: string | null, start?: number) => void;
}) {
  const [picking, setPicking] = useState<string | null>(null);
  const v = resolveSlots(meta, project.slots);
  const set = (kind: 'texts' | 'images' | 'colors', key: string, value: string) =>
    onChange({ ...project, slots: { ...project.slots, [kind]: { ...project.slots[kind], [key]: value } } });

  return (
    <>
      <section className="col">
        <div className="label">Track</div>
        <select className="input" aria-label="Track" value={project.track?.id ?? ''} onChange={(e) => onTrack(e.target.value || null)}>
          <option value="">No track ({project.bpm} BPM grid)</option>
          {app.tracks.map((tr) => <option key={tr.id} value={tr.id}>{tr.name} · {tr.bpm} BPM</option>)}
        </select>
        {project.track && track && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="field" style={{ width: 100 }}><span>Start, s</span>
              <input className="input mono" type="number" step="0.01" min={0} value={project.track.start}
                onChange={(e) => onTrack(track.id, Math.max(0, +e.target.value))} />
            </label>
            <button className="btn small" style={{ marginTop: 18 }} onClick={() => onTrack(track.id, snapToBeat(track.beats, project.track!.start))}>Snap</button>
            {track.drops.map((d) => (
              <button key={d} className="btn small" style={{ marginTop: 18 }} title="Start 8 beats before the drop" onClick={() => onTrack(track.id, beatsBefore(track, d, 8))}>Drop {fmt(d)}</button>
            ))}
          </div>
        )}
        {!project.track && (
          <label className="field"><span>BPM</span><input className="input mono" type="number" min={40} max={220} value={project.bpm} onChange={(e) => onChange({ ...project, bpm: +e.target.value || 120 })} /></label>
        )}
      </section>

      {Object.entries(meta.slots.images ?? {}).length > 0 && (
        <section className="col">
          <div className="label">Images</div>
          {Object.entries(meta.slots.images ?? {}).map(([k, s]) => (
            <div key={k} className="row card" style={{ padding: 8 }}>
              <div style={{ width: 40, height: 52, borderRadius: 6, background: 'var(--panel-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                {v.images[k] ? <img src={assetUrl(v.images[k])} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span className="muted" style={{ fontSize: 10 }}>none</span>}
              </div>
              <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
                <span style={{ fontWeight: 500 }}>{s.label}</span>
                <span className="muted" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.images[k] || 'placeholder shape'}</span>
              </div>
              <button className="btn small" onClick={() => setPicking(k)}>Pick</button>
            </div>
          ))}
        </section>
      )}

      {Object.entries(meta.slots.texts ?? {}).length > 0 && (
        <section className="col">
          <div className="label">Texts</div>
          {Object.entries(meta.slots.texts ?? {}).map(([k, s]) => {
            const val = v.texts[k];
            return (
              <label key={k} className="field">
                <span>{s.label}{s.max ? <span className={'count' + (val.length > s.max ? ' over' : '')}>{val.length} / {s.max}</span> : null}</span>
                <input className="input" value={val} onChange={(e) => set('texts', k, e.target.value)} />
              </label>
            );
          })}
        </section>
      )}

      {Object.entries(meta.slots.colors ?? {}).length > 0 && (
        <section className="col">
          <div className="label">Colours</div>
          {Object.entries(meta.slots.colors ?? {}).map(([k, s]) => (
            <div key={k} className="row" style={{ flexWrap: 'wrap' }}>
              <span style={{ width: 90, fontSize: 12, color: 'var(--text-2)' }}>{s.label}</span>
              {(s.options ?? []).map((c) => (
                <button key={c} aria-label={`${s.label} ${c}`} onClick={() => set('colors', k, c)}
                  style={{ width: 26, height: 26, borderRadius: 6, border: 0, background: c, outline: v.colors[k] === c ? '2px solid var(--accent)' : 'none', outlineOffset: 2 }} />
              ))}
              <input type="color" aria-label={`${s.label} custom`} value={v.colors[k]} onChange={(e) => set('colors', k, e.target.value)} style={{ width: 30, height: 28, border: 0, background: 'transparent', padding: 0 }} />
            </div>
          ))}
        </section>
      )}

      <section className="col">
        <div className="label">Cover</div>
        <span className="muted" style={{ fontSize: 12 }}>Frame at {fmt(project.cover)} s. Use “Cover here” under the preview (now {fmt(t)} s).</span>
      </section>

      {picking && (
        <AssetPicker current={v.images[picking]} onClose={() => setPicking(null)}
          onPick={(p) => { set('images', picking, p); setPicking(null); }} />
      )}
    </>
  );
}

function beatsBefore(track: Track, at: number, n: number) {
  const i = track.beats.findIndex((b) => b >= at - 0.02);
  return i < 0 ? at : track.beats[Math.max(0, i - n)];
}

export function AssetPicker({ current, onPick, onClose }: { current?: string; onPick: (p: string) => void; onClose: () => void }) {
  const [assets, setAssets] = useState<{ path: string; meta: AssetMeta }[]>([]);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('products');
  const load = () => api.assets().then(setAssets);
  useEffect(() => { load(); }, []);
  const shown = assets.filter((a) => !q || (a.path + ' ' + (a.meta.brand ?? '') + ' ' + (a.meta.name ?? '')).toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="ap-title" style={{ width: 'min(900px, 100%)' }}>
        <header><h2 id="ap-title">Pick an image</h2><button className="btn icon" aria-label="Close" onClick={onClose}><Icon name="x" /></button></header>
        <div className="body">
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <input className="input" style={{ flex: '1 1 200px' }} placeholder="Search name, brand, folder" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search" />
            <input className="input" style={{ width: 140 }} value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Upload folder" />
            <label className="btn"><Icon name="upload" /> Upload
              <input type="file" accept="image/*" multiple hidden onChange={async (e) => { if (e.target.files?.length) { await api.uploadAssets(e.target.files, folder); load(); } }} />
            </label>
            <button className="btn" onClick={() => onPick('')}>Use placeholder</button>
          </div>
          <div className="agrid">
            {shown.map((a) => (
              <button key={a.path} className={'asset' + (a.path === current ? ' on' : '')} onClick={() => onPick(a.path)}>
                <div className="img"><img src={assetUrl(a.path)} alt="" loading="lazy" /></div>
                <span className="name">{a.meta.name || a.path.split('/').pop()}</span>
                <span className="muted" style={{ fontSize: 11 }}>{a.meta.brand || a.path.split('/').slice(0, -1).join('/') || '—'}</span>
              </button>
            ))}
          </div>
          {!shown.length && <div className="empty">No images. Upload some, or drop files into the assets folder.</div>}
        </div>
      </div>
    </div>
  );
}
