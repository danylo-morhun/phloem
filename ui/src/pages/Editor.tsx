import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt, useServerEvents, type AppState, type Job, type LintItem, type Measure, type Project, type Track } from '../api.ts';
import { projectTimeline } from '../../../src/core/timeline.ts';
import { Icon } from '../components/Icon.tsx';
import { Slots } from '../components/Slots.tsx';
import { Timeline } from '../components/Timeline.tsx';
import { Chat } from '../components/Chat.tsx';
import { RenderPanel } from '../components/RenderPanel.tsx';
import { cap } from './Gallery.tsx';

type Tab = 'checks' | 'notes' | 'claude' | 'render';

export function Editor({ slug, app, job }: { slug: string; app: AppState; job?: Job }) {
  const [project, setProject] = useState<Project | null>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [error, setError] = useState('');
  const [stageError, setStageError] = useState('');
  const [tab, setTab] = useState<Tab>('checks');
  const [safe, setSafe] = useState(true);
  const [lint, setLint] = useState<LintItem[]>([]);
  const frame = useRef<HTMLIFrameElement>(null);
  const wrap = useRef<HTMLElement>(null);
  const previewH = usePreviewHeight(wrap);
  const ready = useRef(false);
  const dirty = useRef(false);
  const saveTimer = useRef<number>(0);
  const lintTimer = useRef<number>(0);

  const meta = app.templates.find((t) => t.id === project?.template) ?? null;
  const tl = useMemo(() => (project ? projectTimeline(project, track) : null), [project, track]);
  const player = usePlayer(tl?.duration ?? 1, project?.track ? `/media/tracks/${project.track.id}` : null, project?.track?.start ?? 0, (t) => post({ type: 'phloem:seek', t }));

  const post = (m: unknown) => frame.current?.contentWindow?.postMessage(m, '*');

  // ---- load
  const load = useCallback(async () => {
    try {
      const p = await api.project(slug);
      setProject(p);
      setTrack(p.track ? await api.track(p.track.id) : null);
      if (ready.current) post({ type: 'phloem:project', project: p });
    } catch (e) { setError((e as Error).message); }
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  // ---- stage bridge
  useEffect(() => {
    const on = (ev: MessageEvent) => {
      if (ev.source !== frame.current?.contentWindow) return;
      const m = ev.data || {};
      if (m.type === 'phloem:ready') { ready.current = true; setStageError(m.ok ? '' : 'Template failed to load'); post({ type: 'phloem:seek', t: player.t }); scheduleLint(); }
      if (m.type === 'phloem:error') setStageError(m.message);
      if (m.type === 'phloem:measured') runLint(m.measures);
    };
    addEventListener('message', on);
    return () => removeEventListener('message', on);
  });

  // ---- outside changes (Claude, CLI, other tabs)
  useServerEvents((e) => {
    if (e.type !== 'change' || !project) return;
    if (e.paths.some((p) => p === `projects/${slug}/project.json`) && !dirty.current) load();
    if (e.paths.some((p) => p.startsWith(`templates/${project.template}/`))) { setStageError(''); post({ type: 'phloem:project', project, opts: { reloadTemplate: true } }); scheduleLint(); }
    if (project.track && e.paths.some((p) => p.startsWith(`tracks/${project.track!.id}/`))) api.track(project.track.id).then((t) => { setTrack(t); post({ type: 'phloem:project', project, opts: { reloadTrack: true } }); });
  });

  // ---- edits
  function update(next: Project, opts: { reloadTrack?: boolean } = {}) {
    setProject(next);
    post({ type: 'phloem:project', project: next, opts });
    dirty.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      try { await api.saveProject(next); } catch (e) { setError((e as Error).message); }
      dirty.current = false;
    }, 400);
    scheduleLint();
  }

  async function changeTrack(id: string | null, start?: number) {
    if (!project) return;
    const t = id ? await api.track(id) : null;
    setTrack(t);
    update({ ...project, track: t ? { id: t.id, start: start ?? t.beats[0] ?? 0 } : null }, { reloadTrack: true });
  }

  function scheduleLint() {
    clearTimeout(lintTimer.current);
    lintTimer.current = window.setTimeout(() => {
      if (!tl) return runLint(undefined);
      const times = tl.scenes.flatMap((s) => [0.5, 0.9].map((f) => s.start + (s.end - s.start) * f));
      post({ type: 'phloem:measure', id: Date.now(), times, restore: player.t });
    }, 1200);
  }
  function runLint(measures?: Measure[]) { api.lint(slug, measures).then(setLint, () => {}); }

  async function addVariant() {
    const v = await api.variant(slug);
    location.hash = `#/p/${encodeURIComponent(v.slug)}`;
  }

  if (error) return <div className="empty error">{error}</div>;
  if (!project || !tl) return <div className="empty">Loading…</div>;

  const scale = previewH / 1920;
  const z = app.config.lint.safeZone;
  const problems = lint.filter((l) => l.level !== 'ok').length;
  const open = project.notes.filter((n) => !n.resolved).length;
  const cur = tl.scenes.find((s) => player.t >= s.start && player.t < s.end) ?? tl.scenes[tl.scenes.length - 1];

  return (
    <div className="editor">
      <aside className="side left" aria-label="Slots">
        <div className="row">
          <a className="btn icon" href="#/" aria-label="Back to gallery"><Icon name="back" /></a>
          <input className="input" aria-label="Title" value={project.title} onChange={(e) => update({ ...project, title: e.target.value })} />
        </div>
        <div className="row">
          <select className="input" aria-label="Status" value={project.status} onChange={(e) => update({ ...project, status: e.target.value as Project['status'] })}>
            {['draft', 'review', 'approved', 'rejected', 'scheduled', 'published'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}
          </select>
          <button className="btn" onClick={addVariant} title="Copy this video as a new variant">Variant</button>
        </div>
        {meta ? <Slots project={project} meta={meta} app={app} track={track} t={player.t} onChange={update} onTrack={changeTrack} />
          : <div className="error">Template "{project.template}" not found.</div>}
      </aside>

      <main className="stagewrap" ref={wrap}>
        <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className={'pill' + (safe ? ' on' : '')} onClick={() => setSafe(!safe)}>Safe zone</button>
          <span className="muted" style={{ fontSize: 12 }}>{project.template} · scene {cur?.id} · {project.track ? `${track?.name ?? project.track.id} from ${fmt(project.track.start)} s` : `${project.bpm} BPM grid`}</span>
        </div>
        <div className="stagebox" style={{ width: 1080 * scale, height: previewH }}>
          <iframe ref={frame} title="Preview" src={`/stage/?project=${encodeURIComponent(slug)}`} style={{ transform: `scale(${scale})` }} />
          {safe && <div className="safe" style={{ left: z.left * scale, top: z.top * scale, width: (z.right - z.left) * scale, height: (z.bottom - z.top) * scale }} />}
        </div>
        {stageError && <div className="error" style={{ maxWidth: 520, fontSize: 12 }}>{stageError}</div>}
        <div className="transport">
          <button className="btn icon" aria-label="Previous frame" onClick={() => player.seek(player.t - 1 / project.fps)}><Icon name="prev" /></button>
          <button className="play" aria-label={player.playing ? 'Pause' : 'Play'} onClick={player.toggle}><Icon name={player.playing ? 'pause' : 'play'} size={18} /></button>
          <button className="btn icon" aria-label="Next frame" onClick={() => player.seek(player.t + 1 / project.fps)}><Icon name="next" /></button>
          <span className="mono" style={{ fontSize: 13, color: 'var(--text-2)' }}>{fmt(player.t)} / {fmt(tl.duration)}</span>
          <button className="btn small" onClick={() => update({ ...project, cover: +player.t.toFixed(2) })} title="Use this frame as the cover">Cover here</button>
        </div>
      </main>

      <aside className="side right" aria-label="Checks, notes, Claude, render">
        <div className="tabs" role="tablist">
          {([['checks', `Checks${problems ? ` ${problems}` : ''}`], ['notes', `Notes${open ? ` ${open}` : ''}`], ['claude', 'Claude'], ['render', 'Render']] as [Tab, string][]).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        {tab === 'checks' && (
          <div className="tabbody">
            {lint.map((l, i) => (
              <div key={i} className="lint"><span className={'dot ' + l.level} /><div className="col" style={{ gap: 2 }}><b style={{ fontWeight: 500 }}>{l.title}</b>{l.hint && <span className="muted" style={{ fontSize: 12 }}>{l.hint}</span>}</div></div>
            ))}
            {!lint.length && <div className="muted">Checking…</div>}
          </div>
        )}
        {tab === 'notes' && <Notes project={project} t={player.t} onSeek={player.seek} onSaved={(p) => { setProject(p); }} />}
        {tab === 'claude' && <Chat scope={slug} hint={open ? `There ${open === 1 ? 'is 1 open note' : `are ${open} open notes`}. Ask Claude to fix them.` : undefined} />}
        {tab === 'render' && <RenderPanel project={project} app={app} job={job} />}
      </aside>

      <Timeline project={project} track={track} tl={tl} t={player.t} onSeek={player.seek} onScenes={(scenes) => update({ ...project, scenes })} />
    </div>
  );
}

function Notes({ project, t, onSeek, onSaved }: { project: Project; t: number; onSeek: (t: number) => void; onSaved: (p: Project) => void }) {
  const [text, setText] = useState('');
  async function add() {
    if (!text.trim()) return;
    onSaved(await api.addNote(project.slug, { t: +t.toFixed(2), text: text.trim() }));
    setText('');
  }
  return (
    <div className="tabbody">
      <label className="field"><span>Comment at {fmt(t)} s</span>
        <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. swap faster, on the beat" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && add()} />
      </label>
      <button className="btn primary" onClick={add} disabled={!text.trim()}>Add comment</button>
      {[...project.notes].reverse().map((n) => (
        <button key={n.id} className="card col" style={{ gap: 4, textAlign: 'left', border: 0, opacity: n.resolved ? 0.6 : 1 }} onClick={() => onSeek(n.t)}>
          <span className="mono" style={{ fontSize: 12, color: 'var(--sched)' }}>{fmt(n.t)} s · {n.id}</span>
          <span>{n.text}</span>
          {n.reply && <span style={{ fontSize: 12, color: 'var(--ok)' }}>Claude: {n.reply}</span>}
          <span className="muted" style={{ fontSize: 12 }}>{n.resolved ? 'done' : 'open'}</span>
        </button>
      ))}
    </div>
  );
}

/** Preview height that fits the middle column (room left for the toolbar and transport). */
function usePreviewHeight(ref: React.RefObject<HTMLElement | null>) {
  const [h, setH] = useState(560);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(Math.max(320, Math.min(960, el.clientHeight - 120))));
    ro.observe(el);
    return () => ro.disconnect();
  });
  return h;
}

/** Playback clock. With a track, the audio element is the clock; without, wall time. */
function usePlayer(duration: number, src: string | null, start: number, onTime: (t: number) => void) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const raf = useRef(0);
  const clock = useRef({ t0: 0, at: 0 });
  const tRef = useRef(0);
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  useEffect(() => {
    audio.current?.pause();
    audio.current = src ? new Audio(src) : null;
    if (audio.current) audio.current.preload = 'auto';
    setPlaying(false);
    return () => audio.current?.pause();
  }, [src]);

  const set = (x: number) => { tRef.current = x; setT(x); onTimeRef.current(x); };

  const tick = () => {
    let x = audio.current ? audio.current.currentTime - start : clock.current.at + (performance.now() - clock.current.t0) / 1000;
    if (x >= duration) {
      x = 0;
      if (audio.current) audio.current.currentTime = start;
      clock.current = { t0: performance.now(), at: 0 };
    }
    set(Math.max(0, x));
    raf.current = requestAnimationFrame(tick);
  };

  const play = () => {
    if (audio.current) { audio.current.currentTime = start + tRef.current; audio.current.play().catch(() => {}); }
    clock.current = { t0: performance.now(), at: tRef.current };
    setPlaying(true);
    raf.current = requestAnimationFrame(tick);
  };
  const pause = () => { audio.current?.pause(); cancelAnimationFrame(raf.current); setPlaying(false); };
  const seek = (x: number) => {
    const v = Math.max(0, Math.min(duration - 0.001, x));
    if (audio.current) audio.current.currentTime = start + v;
    clock.current = { t0: performance.now(), at: v };
    set(v);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  return { t, playing, toggle: () => (playing ? pause() : play()), seek };
}
