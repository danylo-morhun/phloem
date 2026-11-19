import { useEffect, useRef, useState } from 'react';
import { api, fmt, type AppState, type Track } from '../api.ts';
import { Icon } from '../components/Icon.tsx';

export function Tracks({ app, selected }: { app: AppState; selected?: string }) {
  const id = selected ? decodeURIComponent(selected) : app.tracks[0]?.id;
  const [uploading, setUploading] = useState('');

  async function upload(f: File) {
    setUploading(`Importing ${f.name} and finding beats…`);
    try { const t = await api.uploadTrack(f, f.name.replace(/\.[^.]+$/, '')); location.hash = `#/tracks/${t.id}`; setUploading(''); }
    catch (e) { setUploading((e as Error).message); }
  }

  return (
    <div className="tracks">
      <nav className="list" aria-label="Tracks">
        <label className="btn primary" style={{ justifyContent: 'center', marginBottom: 8 }}>
          <Icon name="upload" /> Import track
          <input type="file" accept="audio/*,video/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        {uploading && <span className="muted" style={{ fontSize: 12 }}>{uploading}</span>}
        {app.tracks.map((t) => (
          <button key={t.id} className={t.id === id ? 'on' : ''} onClick={() => (location.hash = `#/tracks/${t.id}`)}>
            <div style={{ fontWeight: 500 }}>{t.name}</div>
            <div className="muted" style={{ fontSize: 12 }}>{t.bpm} BPM · {Math.round(t.duration)} s</div>
          </button>
        ))}
        {!app.tracks.length && <span className="muted" style={{ fontSize: 12 }}>Import an audio file or a screen recording with the trending sound.</span>}
      </nav>
      <main className="tmain">{id ? <TrackEditor key={id} id={id} /> : <div className="empty">No tracks yet.</div>}</main>
    </div>
  );
}

function TrackEditor({ id }: { id: string }) {
  const [track, setTrack] = useState<Track | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(0);            // seconds visible, 0 = whole track
  const [from, setFrom] = useState(0);
  const [taps, setTaps] = useState<number[]>([]);
  const [busy, setBusy] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    api.track(id).then(setTrack);
    const a = new Audio(`/media/tracks/${id}`);
    audio.current = a;
    let raf = 0;
    const loop = () => { setT(a.currentTime); raf = requestAnimationFrame(loop); };
    a.onplay = () => { setPlaying(true); raf = requestAnimationFrame(loop); };
    a.onpause = () => { setPlaying(false); cancelAnimationFrame(raf); };
    return () => { a.pause(); cancelAnimationFrame(raf); };
  }, [id]);

  const view = track ? { a: zoom ? Math.min(from, Math.max(0, track.duration - zoom)) : 0, b: zoom ? Math.min(track.duration, from + zoom) : track.duration } : { a: 0, b: 1 };
  useEffect(() => { draw(canvas.current, track, view.a, view.b); });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.code === 'Space') { e.preventDefault(); audio.current?.paused ? audio.current.play() : audio.current?.pause(); }
      if (e.key === 't' && audio.current && !audio.current.paused) setTaps((x) => [...x, audio.current!.currentTime]);
      if (e.key === 'd' && track) save({ ...track, drops: [...track.drops, +t.toFixed(3)].sort((a, b) => a - b) });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  async function save(next: Track) { setTrack(await api.saveTrack(next)); }
  async function act(label: string, f: () => Promise<Track>) { setBusy(label); try { setTrack(await f()); } finally { setBusy(''); } }

  function onWave(e: React.MouseEvent) {
    if (!track) return;
    const r = e.currentTarget.getBoundingClientRect();
    const at = view.a + ((e.clientX - r.left) / r.width) * (view.b - view.a);
    if (e.altKey) {
      const near = track.beats.reduce((p, b) => (Math.abs(b - at) < Math.abs(p - at) ? b : p), track.beats[0]);
      save({ ...track, beats: track.beats.filter((b) => b !== near), bars: track.bars.filter((b) => b !== near) });
    } else if (e.shiftKey) {
      save({ ...track, beats: [...track.beats, +at.toFixed(3)].sort((a, b) => a - b) });
    } else if (audio.current) { audio.current.currentTime = at; setT(at); }
  }

  if (!track) return <div className="muted">Loading…</div>;

  return (
    <>
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end', gap: 24 }}>
        <div className="col" style={{ gap: 2 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>{track.name}</h1>
          <span className="muted" style={{ fontSize: 13 }}>{fmt(track.duration)} s · {track.beats.length} beats · {track.bars.length} bars · never put into exported videos</span>
        </div>
        <div className="grow" />
        <div className="stat"><span className="muted" style={{ fontSize: 12 }}>BPM</span><b>{track.bpm}</b></div>
        <div className="stat"><span className="muted" style={{ fontSize: 12 }}>Position</span><b>{fmt(t)}</b></div>
      </div>

      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => (playing ? audio.current?.pause() : audio.current?.play())}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        <span className="muted" style={{ fontSize: 12 }}>Zoom</span>
        {[0, 30, 10].map((z) => <button key={z} className={'pill' + (zoom === z ? ' on' : '')} onClick={() => { setZoom(z); setFrom(Math.max(0, t - z / 2)); }}>{z ? `${z} s` : 'All'}</button>)}
        {zoom > 0 && <input type="range" min={0} max={Math.max(0, track.duration - zoom)} step={0.1} value={from} onChange={(e) => setFrom(+e.target.value)} aria-label="Scroll" style={{ flex: '1 1 200px', accentColor: 'var(--accent)' }} />}
      </div>

      <div className="bigwave" onClick={onWave}>
        <canvas ref={canvas} />
        {t >= view.a && t <= view.b && <div className="head" style={{ left: `${((t - view.a) / (view.b - view.a)) * 100}%` }} />}
      </div>
      <div className="ticks"><span>{fmt(view.a)}</span><span>{fmt((view.a + view.b) / 2)}</span><span>{fmt(view.b)}</span></div>

      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'stretch', gap: 16 }}>
        <div className="card col" style={{ flex: '1 1 280px' }}>
          <div className="label">Fix the grid</div>
          <div className="row">
            <span style={{ width: 80 }}>Offset</span>
            {[-20, -10, 10, 20].map((ms) => <button key={ms} className="btn small" onClick={() => act('shift', () => api.shiftTrack(track.id, ms))}>{ms > 0 ? '+' : ''}{ms} ms</button>)}
          </div>
          <div className="row">
            <span style={{ width: 80 }}>Tempo</span>
            <button className="btn small" onClick={() => act('tempo', () => api.tempo(track.id, 0.5))}>½× slower</button>
            <button className="btn small" onClick={() => act('tempo', () => api.tempo(track.id, 2))}>2× faster</button>
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <span style={{ width: 80 }}>Tap tempo</span>
            <span className="mono">{taps.length} taps</span>
            <button className="btn small" disabled={taps.length < 4} onClick={() => act('taps', () => api.tapTrack(track.id, taps)).then(() => setTaps([]))}>Apply</button>
            <button className="btn small" disabled={!taps.length} onClick={() => setTaps([])}>Clear</button>
          </div>
          <button className="btn small" onClick={() => act('analyze', () => api.reanalyze(track.id))} disabled={!!busy}>Detect beats again</button>
          <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
            Click: seek. Shift+click: add a beat. Alt+click: remove the nearest beat. Space: play. While playing press T on each beat, then Apply. D marks a drop at the playhead.
          </span>
        </div>
        <div className="card col" style={{ flex: '1 1 220px' }}>
          <div className="label">Drops</div>
          {track.drops.map((d) => (
            <div key={d} className="row">
              <button className="btn small mono" onClick={() => { if (audio.current) audio.current.currentTime = d; }}>{fmt(d)} s</button>
              <button className="btn small icon" aria-label={`Remove drop ${fmt(d)}`} onClick={() => save({ ...track, drops: track.drops.filter((x) => x !== d) })}><Icon name="x" size={12} /></button>
            </div>
          ))}
          {!track.drops.length && <span className="muted" style={{ fontSize: 12 }}>None found. Press D at the drop.</span>}
        </div>
        <div className="card col" style={{ flex: '1 1 220px' }}>
          <label className="field"><span>Name</span><input className="input" value={track.name} onChange={(e) => setTrack({ ...track, name: e.target.value })} onBlur={() => save(track)} /></label>
          <label className="field"><span>Note</span><textarea className="input" value={track.note ?? ''} placeholder="mood, where it is from" onChange={(e) => setTrack({ ...track, note: e.target.value })} onBlur={() => save(track)} /></label>
        </div>
      </div>
      {busy && <span className="muted">Working…</span>}
    </>
  );
}

function draw(c: HTMLCanvasElement | null, track: Track | null, a: number, b: number) {
  if (!c || !track) return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const per = track.peaks.length / track.duration, span = b - a;
  g.fillStyle = '#3a3e46';
  for (let x = 0; x < w; x += 2) {
    const v = track.peaks[Math.floor((a + (x / w) * span) * per)] ?? 0;
    const bh = Math.max(1, v * (h - 10));
    g.fillRect(x, (h - bh) / 2, 1.5, bh);
  }
  const bars = new Set(track.bars);
  for (const bt of track.beats) {
    if (bt < a || bt > b) continue;
    const x = ((bt - a) / span) * w, bar = bars.has(bt);
    g.fillStyle = bar ? 'rgba(240,199,94,.9)' : 'rgba(240,199,94,.35)';
    g.fillRect(x, 0, bar ? 2 : 1, h);
  }
  for (const d of track.drops) {
    if (d < a || d > b) continue;
    const x = ((d - a) / span) * w;
    g.fillStyle = '#f39b8a'; g.fillRect(x, 0, 2, h);
    g.font = '600 11px Inter, sans-serif'; g.fillText('DROP', x + 5, 14);
  }
}
