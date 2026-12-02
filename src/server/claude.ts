// In-app Claude: runs the local Claude Code CLI headless in the data folder, streams events back.
// Uses the owner's own Claude Code login. No API key in this app.
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { P, REPO, dataDir, readJSON, writeJSON } from './store.ts';
import { loadConfig } from './store.ts';

export type ChatEvent =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'done'; sessionId: string | null; cost?: number }
  | { kind: 'error'; message: string };

export interface ChatTurn { role: 'user' | 'claude'; text: string; tools: string[]; at: string }
interface ChatState { sessionId: string | null; turns: ChatTurn[] }

const running = new Map<string, ChildProcess>();
const chatFile = (scope: string) => scope === '_global' ? path.join(dataDir(), '.phloem-chat.json') : path.join(P.project(scope), 'claude.json');

export async function getChat(scope: string): Promise<ChatState> {
  const f = chatFile(scope);
  return existsSync(f) ? readJSON<ChatState>(f) : { sessionId: null, turns: [] };
}

export async function resetChat(scope: string) {
  await writeJSON(chatFile(scope), { sessionId: null, turns: [] });
}

export function stopChat(scope: string) {
  running.get(scope)?.kill('SIGINT');
}

function systemPrompt(scope: string, port: number, extra?: string) {
  return [
    'You are working inside Phloem, a local studio for beat-synced vertical videos (1080x1920).',
    `The working directory is the Phloem data folder. Layout: projects/<slug>/project.json, templates/<id>/template.js, tracks/<id>/track.json, assets/** (images, with optional <file>.json info: name, brand, tags).`,
    `Template contract and helpers: read ${path.join(REPO, 'TEMPLATES.md')} before writing or changing a template.`,
    `CLI (on PATH as \`phloem\`, the app server runs at http://127.0.0.1:${port}): phloem list | show <slug> | new <template> <slug> | set <slug> <path> <json> | frame <slug> <t> | sheet <slug> | lint <slug> | notes <slug> | resolve <slug> <noteId> "<reply>" | render <slug> | templates | tracks.`,
    'After changing a template or project, check your work with `phloem frame` or `phloem sheet` and read the PNG it prints.',
    'The app reloads the preview by itself when files change. Do not render the final video unless asked. Never delete projects or media.',
    scope !== '_global' ? `Current project: ${scope} (projects/${scope}/project.json). Owner comments pinned to times are in its "notes".` : 'No project is open.',
    'Reply in the language the owner writes in. Be brief.',
    extra ?? '',
  ].join('\n');
}

export async function chat(scope: string, message: string, port: number, emit: (e: ChatEvent) => void): Promise<void> {
  if (running.has(scope)) { emit({ kind: 'error', message: 'Claude is still working on the previous message.' }); return; }
  const cfg = await loadConfig();
  const state = await getChat(scope);
  const args = [
    '-p', message,
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash(phloem *)', 'Bash(ls *)',
    '--add-dir', REPO,
    '--append-system-prompt', systemPrompt(scope, port, cfg.claude.extraPrompt),
  ];
  if (cfg.claude.model) args.push('--model', cfg.claude.model);
  if (state.sessionId) args.push('--resume', state.sessionId);

  const child = spawn('claude', args, {
    cwd: dataDir(),
    env: { ...process.env, PATH: `${path.join(REPO, 'bin')}:${process.env.PATH}`, PHLOEM_DATA: dataDir(), PHLOEM_URL: `http://127.0.0.1:${port}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.set(scope, child);

  const turn: ChatTurn = { role: 'claude', text: '', tools: [], at: new Date().toISOString() };
  let sessionId = state.sessionId, buf = '', errText = '';
  child.stdout!.on('data', (d: Buffer) => {
    buf += d.toString();
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line) continue;
      try { handle(JSON.parse(line)); } catch { /* ignore non-JSON lines */ }
    }
  });
  child.stderr!.on('data', (d: Buffer) => { errText += d.toString(); });

  function handle(ev: any) {
    if (ev.session_id) sessionId = ev.session_id;
    if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
      turn.text += ev.event.delta.text;
      emit({ kind: 'text', text: ev.event.delta.text });
    } else if (ev.type === 'assistant') {
      for (const b of ev.message?.content ?? []) {
        if (b.type === 'tool_use') {
          const summary = toolSummary(b.name, b.input);
          turn.tools.push(summary);
          emit({ kind: 'tool', name: b.name, summary });
        }
      }
      if (turn.text && !turn.text.endsWith('\n\n')) { turn.text += '\n\n'; emit({ kind: 'text', text: '\n\n' }); }
    } else if (ev.type === 'result') {
      if (ev.is_error) emit({ kind: 'error', message: String(ev.result ?? 'Claude stopped with an error') });
      emit({ kind: 'done', sessionId, cost: ev.total_cost_usd });
    }
  }

  await new Promise<void>((resolve) => {
    child.on('close', async (code) => {
      running.delete(scope);
      if (code !== 0 && !turn.text) emit({ kind: 'error', message: errText.trim().slice(-600) || `claude exited with ${code}` });
      const next: ChatState = {
        sessionId,
        turns: [...state.turns, { role: 'user', text: message, tools: [], at: turn.at }, { ...turn, text: turn.text.trim() }],
      };
      await writeJSON(chatFile(scope), next);
      resolve();
    });
    child.on('error', (e) => { running.delete(scope); emit({ kind: 'error', message: `Cannot start claude: ${e.message}` }); resolve(); });
  });
}

function toolSummary(name: string, input: any): string {
  const rel = (p: string) => (p ? path.relative(dataDir(), p) || p : '');
  switch (name) {
    case 'Read': return `read ${rel(input?.file_path)}`;
    case 'Edit': return `edit ${rel(input?.file_path)}`;
    case 'Write': return `write ${rel(input?.file_path)}`;
    case 'Bash': return `$ ${String(input?.command ?? '').slice(0, 80)}`;
    case 'Glob': case 'Grep': return `${name.toLowerCase()} ${input?.pattern ?? ''}`;
    default: return name;
  }
}
