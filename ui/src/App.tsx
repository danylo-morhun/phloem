import { useCallback, useEffect, useState } from 'react';
import { api, useServerEvents, type AppState, type Job } from './api.ts';
import { Gallery } from './pages/Gallery.tsx';
import { Editor } from './pages/Editor.tsx';
import { Tracks } from './pages/Tracks.tsx';
import { Assets } from './pages/Assets.tsx';
import { Library } from './pages/Library.tsx';
import { Chat } from './components/Chat.tsx';
import { Icon } from './components/Icon.tsx';

function useHash() {
  const [h, setH] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const on = () => setH(location.hash.slice(1) || '/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return h;
}

export function App() {
  const route = useHash();
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState('');
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const [chatOpen, setChatOpen] = useState(false);

  const reload = useCallback(() => api.state().then(setState, (e) => setError(e.message)), []);
  useEffect(() => { reload(); }, [reload]);
  useServerEvents((e) => {
    if (e.type === 'change') reload();
    if (e.type === 'job') setJobs((j) => ({ ...j, [e.job.slug]: e.job }));
  });

  const [, page, id] = route.split('/');
  const nav: [string, string, boolean][] = [
    ['#/', 'Gallery', page === '' || page === 'p'],
    ['#/library', 'Library', page === 'library'],
    ['#/tracks', 'Tracks', page === 'tracks'],
    ['#/assets', 'Assets', page === 'assets'],
  ];

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/"><Icon name="logo" size={22} /> Phloem</a>
        <nav className="nav" aria-label="Sections">
          {nav.map(([href, label, on]) => <a key={href} href={href} className={on ? 'on' : ''}>{label}</a>)}
        </nav>
        <div className="grow" />
        {page !== 'p' && (
          <button className={'btn' + (chatOpen ? ' primary' : '')} onClick={() => setChatOpen(!chatOpen)}>
            <Icon name="chat" /> Claude
          </button>
        )}
      </header>
      {error && <div className="empty error">Cannot reach the Phloem server: {error}</div>}
      {state && (
        <div className="main">
          {page === 'p' && id ? <Editor key={id} slug={decodeURIComponent(id)} app={state} job={jobs[decodeURIComponent(id)]} />
            : page === 'tracks' ? <Tracks app={state} selected={id} />
            : page === 'assets' ? <Assets />
            : page === 'library' ? <Library app={state} />
            : <Gallery app={state} jobs={jobs} />}
        </div>
      )}
      {chatOpen && page !== 'p' && (
        <aside className="drawer" aria-label="Claude"><Chat scope="_global" /></aside>
      )}
    </div>
  );
}
