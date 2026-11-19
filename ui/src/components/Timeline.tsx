import { useEffect, useRef } from 'react';
import type { Project, Track } from '../api.ts';
import type { SceneLen } from '../../../src/core/types.ts';
import type { Timeline as TL } from '../../../src/core/timeline.ts';

const COLORS = ['#3a4a3e', '#4a3e36', '#3a4256', '#4d4630', '#46384f', '#30484b'];

export function Timeline({ project, track, tl, t, onSeek, onScenes }: {
  project: Project; track: Track | null; tl: TL; t: number; onSeek: (t: number) => void; onScenes: (s: SceneLen[]) => void;
}) {
  const lane = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const D = tl.duration || 1;
  const pct = (x: number) => `${(x / D) * 100}%`;

  useEffect(() => { drawWave(canvas.current, track, project.track?.start ?? 0, tl); }, [track, project.track?.start, tl]);

  /** Drag a scene's right edge: the new length snaps to whole beats. */
  function startDrag(e: React.PointerEvent, i: number) {
    e.preventDefault(); e.stopPropagation();
    const el = lane.current!;
    const width = el.getBoundingClientRect().width, x0 = e.clientX, D0 = D;
    const startBeat = project.scenes.slice(0, i).reduce((a, s) => a + s.beats, 0);
    const end0 = tl.scenes[i].end;
    const move = (ev: PointerEvent) => {
      const target = end0 + ((ev.clientX - x0) / width) * D0;
      let best = startBeat + 1, d = Infinity;
      for (let b = startBeat + 1; b < startBeat + 64; b++) {
        const bt = tl.beats[b] ?? (tl.beats[tl.beats.length - 1] ?? 0) + (b - tl.beats.length + 1) * tl.period;
        if (Math.abs(bt - target) < d) { d = Math.abs(bt - target); best = b; }
      }
      const beats = best - startBeat;
      if (beats !== project.scenes[i].beats) onScenes(project.scenes.map((s, j) => (j === i ? { ...s, beats } : s)));
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  const seekAt = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onSeek(((e.clientX - r.left) / r.width) * D);
  };

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="row muted" style={{ fontSize: 12, justifyContent: 'space-between' }}>
        <span>Scenes snap to beats · drag the right edge of a scene · Space plays</span>
        <span>{tl.scenes.length} scenes · {project.scenes.reduce((a, s) => a + s.beats, 0)} beats · {(60 / tl.period).toFixed(1)} BPM</span>
      </div>
      <div className="lane" ref={lane}>
        {tl.scenes.map((s, i) => {
          const on = t >= s.start && t < s.end;
          return (
            <button key={s.id} className={'scene' + (on ? ' on' : '')} style={{ left: pct(s.start), width: `calc(${pct(s.end - s.start)} - 3px)`, background: COLORS[i % COLORS.length] }} onClick={() => onSeek(s.start + 0.01)}>
              {s.id} · {s.beats} beats
              <span className="handle" onPointerDown={(e) => startDrag(e, i)} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div className="wave" onClick={seekAt} role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={D} aria-valuenow={t} tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') onSeek(t + 1 / project.fps); if (e.key === 'ArrowLeft') onSeek(t - 1 / project.fps); }}>
        <canvas ref={canvas} />
        {project.notes.filter((n) => !n.resolved).map((n) => <span key={n.id} className="npin" style={{ left: pct(n.t) }} title={n.text} />)}
        <div className="head" style={{ left: pct(t) }} />
      </div>
      <div className="ticks">{[0, 0.25, 0.5, 0.75, 1].map((f) => <span key={f}>{(D * f).toFixed(2)}</span>)}</div>
    </section>
  );
}

function drawWave(c: HTMLCanvasElement | null, track: Track | null, start: number, tl: TL) {
  if (!c) return;
  const dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  const D = tl.duration || 1;
  if (track) {
    g.fillStyle = '#3a3e46';
    const per = track.peaks.length / track.duration;
    for (let x = 0; x < w; x += 3) {
      const at = start + (x / w) * D, v = track.peaks[Math.floor(at * per)] ?? 0;
      const bh = Math.max(1, v * (h - 6));
      g.fillRect(x, (h - bh) / 2, 2, bh);
    }
  }
  const bars = new Set((track?.bars ?? []).map((b) => +(b - start).toFixed(2)));
  for (const b of tl.beats) {
    if (b > D) break;
    const x = (b / D) * w;
    g.fillStyle = bars.has(+b.toFixed(2)) ? 'rgba(240,199,94,.9)' : 'rgba(240,199,94,.35)';
    g.fillRect(x, 0, bars.has(+b.toFixed(2)) ? 2 : 1, h);
  }
  for (const d of track?.drops ?? []) {
    const x = ((d - start) / D) * w;
    if (x >= 0 && x <= w) { g.fillStyle = '#f39b8a'; g.fillRect(x, 0, 2, h); }
  }
}
