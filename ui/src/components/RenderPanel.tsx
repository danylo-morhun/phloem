import { useEffect, useState } from 'react';
import { api, type AppState, type Job, type Project } from '../api.ts';
import { fileName } from '../../../src/core/project.ts';
import { Icon } from './Icon.tsx';

const CHANNELS = ['tiktok', 'instagram', 'facebook'];

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);

export function RenderPanel({ project, app, job }: { project: Project; app: AppState; job?: Job }) {
  const [files, setFiles] = useState<{ name: string; mtime: number }[]>([]);
  const [err, setErr] = useState('');
  const running = job && job.stage !== 'done' && job.stage !== 'error';
  const names = app.config.exportNames;
  const preview = fileName(names.preview, project.slug), silent = fileName(names.silent, project.slug);

  useEffect(() => { api.renders(project.slug).then(setFiles).catch(() => {}); }, [project.slug, job?.stage]);
  const has = (n: string) => files.find((f) => f.name === n);
  const video = has(preview) ?? has(silent);

  return (
    <div className="tabbody">
      <button className="btn primary" disabled={!!running} onClick={() => api.render(project.slug).catch((e) => setErr(e.message))}>
        <Icon name="render" /> {running ? 'Rendering…' : 'Render video'}
      </button>
      {running && (
        <div className="col" style={{ gap: 4 }}>
          <div className="row muted" style={{ fontSize: 12, justifyContent: 'space-between' }}><span>{job!.stage}</span><span className="mono">{job!.done} / {job!.total}</span></div>
          <div className="progress"><div style={{ width: `${(job!.done / job!.total) * 100}%` }} /></div>
        </div>
      )}
      {job?.stage === 'done' && job.result && <div className="muted" style={{ fontSize: 12 }}>Done in {job.result.seconds} s{job.result.copied.length ? ` · copied to ${app.config.exportDir}` : ''}.</div>}
      {(job?.error || err) && <div className="error" style={{ fontSize: 12 }}>{job?.error || err}</div>}

      {video && (
        <video key={video.mtime} src={`/media/renders/${project.slug}/${video.name}?v=${video.mtime}`} controls loop playsInline style={{ width: '100%', borderRadius: 8, background: '#000', maxHeight: 420 }} />
      )}
      {files.filter((f) => !f.name.startsWith('.')).map((f) => (
        <a key={f.name} className="row card" style={{ padding: '8px 10px', fontSize: 12 }} href={`/media/renders/${project.slug}/${f.name}`} download>
          <span className="mono grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</span>
          <span className="muted">{f.name === silent ? 'upload this' : f.name === preview ? 'preview only' : ''}</span>
        </a>
      ))}
      {files.length > 0 && isLocal && <button className="btn" onClick={() => api.reveal(project.slug)}><Icon name="folder" /> Show in Finder</button>}
      {app.config.calendar && has(silent) && <CalendarForm project={project} />}
    </div>
  );
}

function CalendarForm({ project }: { project: Project }) {
  const [date, setDate] = useState(new Date(Date.now() + 864e5).toISOString().slice(0, 10));
  const [time, setTime] = useState('19:00');
  const [channels, setChannels] = useState<string[]>(['tiktok', 'instagram']);
  const [caption, setCaption] = useState('');
  const [msg, setMsg] = useState('');
  const toggle = (c: string) => setChannels((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));

  async function send() {
    try { await api.calendar(project.slug, { date, time, channels, caption }); setMsg('Added to the calendar.'); }
    catch (e) { setMsg((e as Error).message); }
  }

  return (
    <div className="card col">
      <div className="label">Add to calendar</div>
      <div className="row">
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
        <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time" style={{ width: 110 }} />
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {CHANNELS.map((c) => <button key={c} className={'pill' + (channels.includes(c) ? ' on' : '')} onClick={() => toggle(c)}>{c}</button>)}
      </div>
      <textarea className="input" placeholder="Caption" value={caption} onChange={(e) => setCaption(e.target.value)} aria-label="Caption" />
      <button className="btn primary" onClick={send} disabled={!channels.length}>Add</button>
      {msg && <span className="muted" style={{ fontSize: 12 }}>{msg}</span>}
    </div>
  );
}
