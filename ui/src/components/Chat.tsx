import { useEffect, useRef, useState } from 'react';
import { api, streamPost } from '../api.ts';
import { Icon } from './Icon.tsx';

interface Turn { role: 'user' | 'claude'; text: string; tools: string[]; error?: string }

/** Chat with the local Claude Code. scope = project slug, or "_global". */
export function Chat({ scope, hint }: { scope: string; hint?: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { api.chat(scope).then((c) => setTurns(c.turns)).catch(() => {}); }, [scope]);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [turns]);

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setText(''); setBusy(true);
    setTurns((t) => [...t, { role: 'user', text: message, tools: [] }, { role: 'claude', text: '', tools: [] }]);
    const patch = (f: (t: Turn) => Turn) => setTurns((all) => [...all.slice(0, -1), f(all[all.length - 1])]);
    try {
      await streamPost(`/api/claude/${scope}`, { message }, (e) => {
        if (e.kind === 'text') patch((t) => ({ ...t, text: t.text + e.text }));
        if (e.kind === 'tool') patch((t) => ({ ...t, tools: [...t.tools, e.summary] }));
        if (e.kind === 'error') patch((t) => ({ ...t, error: e.message }));
      });
    } catch (e) { patch((t) => ({ ...t, error: (e as Error).message })); }
    setBusy(false);
  }

  return (
    <div className="chat">
      <div className="msgs" ref={box} aria-live="polite">
        {!turns.length && (
          <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
            Claude works in the Phloem data folder with your Claude Code login. It can change this video, write or fix templates, check frames and answer your notes.
            {hint && <><br /><br />{hint}</>}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={'msg ' + t.role}>
            {t.tools.length > 0 && <div className="col" style={{ gap: 2, marginBottom: 6 }}>{t.tools.map((x, j) => <span key={j} className="tool">{x}</span>)}</div>}
            {t.text || (t.role === 'claude' && busy && i === turns.length - 1 ? <span className="muted">Working…</span> : null)}
            {t.error && <div className="error" style={{ fontSize: 12 }}>{t.error}</div>}
          </div>
        ))}
      </div>
      <div className="composer">
        <textarea className="input" rows={3} value={text} placeholder={scope === '_global' ? 'e.g. make a new template like this pin…' : 'e.g. slower hook, bigger product in scene 2'}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} aria-label="Message to Claude" />
        <div className="row">
          <button className="btn small" onClick={async () => { await api.resetChat(scope); setTurns([]); }} disabled={busy}>New chat</button>
          <div className="grow" />
          {busy ? <button className="btn small" onClick={() => api.stopChat(scope)}><Icon name="stop" size={12} /> Stop</button>
            : <button className="btn primary small" onClick={send} disabled={!text.trim()}>Send</button>}
        </div>
      </div>
    </div>
  );
}
