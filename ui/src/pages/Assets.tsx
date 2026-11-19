import { useEffect, useState } from 'react';
import { api, assetUrl, type AssetMeta } from '../api.ts';
import { Icon } from '../components/Icon.tsx';

type Asset = { path: string; meta: AssetMeta };

export function Assets() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [sel, setSel] = useState<Asset | null>(null);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('products');
  const [msg, setMsg] = useState('');
  const load = () => api.assets().then((a) => { setAssets(a); setSel((s) => (s ? a.find((x) => x.path === s.path) ?? null : null)); });
  useEffect(() => { load(); }, []);

  const shown = assets.filter((a) => !q || (a.path + ' ' + (a.meta.brand ?? '') + ' ' + (a.meta.name ?? '') + ' ' + (a.meta.tags ?? []).join(' ')).toLowerCase().includes(q.toLowerCase()));

  async function cutout(a: Asset) {
    setMsg('Removing background…');
    try { const r = await api.cutout(a.path); await load(); setMsg(`Saved ${r.path}`); } catch (e) { setMsg((e as Error).message); }
  }

  return (
    <div className="tracks">
      <main className="tmain">
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <h1 style={{ margin: '0 12px 0 0', fontSize: 20 }}>Assets</h1>
          <input className="input" style={{ flex: '1 1 220px', maxWidth: 360 }} placeholder="Search name, brand, tag, folder" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          <div className="grow" />
          <input className="input" style={{ width: 160 }} value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Upload folder" />
          <label className="btn primary"><Icon name="upload" /> Upload
            <input type="file" accept="image/*" multiple hidden onChange={async (e) => { if (e.target.files?.length) { await api.uploadAssets(e.target.files, folder); load(); } }} />
          </label>
        </div>
        {msg && <span className="muted" style={{ fontSize: 12 }}>{msg}</span>}
        <div className="agrid">
          {shown.map((a) => (
            <button key={a.path} className={'asset' + (sel?.path === a.path ? ' on' : '')} onClick={() => setSel(a)}>
              <div className="img"><img src={assetUrl(a.path)} alt="" loading="lazy" /></div>
              <span className="name">{a.meta.name || a.path.split('/').pop()}</span>
              <span className="muted" style={{ fontSize: 11 }}>{a.meta.brand || a.path.split('/').slice(0, -1).join('/') || '—'}</span>
            </button>
          ))}
        </div>
        {!shown.length && <div className="empty">No images yet. Upload, or drop files into the assets folder.</div>}
      </main>
      {sel && (
        <aside className="list" style={{ width: 320, borderLeft: '1px solid var(--line)', borderRight: 0, gap: 12 }} aria-label="Image info">
          <div className="asset" style={{ cursor: 'default' }}><div className="img"><img src={assetUrl(sel.path)} alt="" /></div></div>
          <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{sel.path}</span>
          <MetaForm key={sel.path} a={sel} onSaved={load} />
          <button className="btn" onClick={() => cutout(sel)}><Icon name="cut" /> Remove background</button>
          <span className="muted" style={{ fontSize: 12 }}>Brand is used by the “at least N brands” check. Source: where the image is from (licence).</span>
        </aside>
      )}
    </div>
  );
}

function MetaForm({ a, onSaved }: { a: Asset; onSaved: () => void }) {
  const [m, setM] = useState<AssetMeta>(a.meta);
  const save = async () => { await api.saveAssetMeta(a.path, m); onSaved(); };
  return (
    <div className="col">
      <label className="field"><span>Name</span><input className="input" value={m.name ?? ''} onChange={(e) => setM({ ...m, name: e.target.value })} onBlur={save} /></label>
      <label className="field"><span>Brand</span><input className="input" value={m.brand ?? ''} onChange={(e) => setM({ ...m, brand: e.target.value })} onBlur={save} /></label>
      <label className="field"><span>Tags, comma separated</span><input className="input" value={(m.tags ?? []).join(', ')} onChange={(e) => setM({ ...m, tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} onBlur={save} /></label>
      <label className="field"><span>Source</span><input className="input" value={m.source ?? ''} onChange={(e) => setM({ ...m, source: e.target.value })} onBlur={save} /></label>
    </div>
  );
}
