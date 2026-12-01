// Browser runtime for one template. Same code drives the editor preview and the frame renderer.
// window.phloem = { ready, seek(t), measure(), setProject(p), info }
import * as helpers from '/runtime/helpers.js';

const root = document.getElementById('stage');
const errBox = document.getElementById('err');
const qs = new URLSearchParams(location.search);
const slug = qs.get('project');

let mod = null, ctx = null, project = null, track = null, lastT = 0, mountedKey = '';

async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function showError(e) {
  errBox.style.display = 'block';
  errBox.textContent = String(e && e.stack || e);
  window.parent?.postMessage({ type: 'phloem:error', message: String(e && e.message || e) }, '*');
}

async function loadTemplate(id, bust) {
  mod = await import(`/templates/${id}/template.js?v=${bust}`);
  await Promise.all((mod.meta.fonts || []).filter((href) => !document.querySelector(`link[href="${href}"]`)).map((href) => new Promise((ok) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href; l.onload = l.onerror = ok; document.head.appendChild(l);
  })));
  // a font loads only when text uses it, so the first frames would use a fallback: load every face now
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => null)));
}

function buildCtx(p, tl) {
  const meta = mod.meta;
  const pick = (defs = {}, vals = {}) => Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, vals[k] ?? d.default ?? '']));
  const images = pick(meta.slots?.images, p.slots.images);
  for (const k in images) images[k] = images[k] ? `/assets/${images[k].split('/').map(encodeURIComponent).join('/')}` : '';
  const scenes = Object.fromEntries(tl.scenes.map((s) => [s.id, { ...s, dur: s.end - s.start }]));
  return {
    W: 1080, H: 1920, fps: p.fps, duration: tl.duration, period: tl.period,
    beats: tl.beats.filter((b) => b <= tl.duration + 0.001), scenes, sceneList: tl.scenes,
    texts: pick(meta.slots?.texts, p.slots.texts), images, colors: pick(meta.slots?.colors, p.slots.colors),
    ...helpers.bind(tl),
  };
}

async function mount() {
  const tl = helpers.timeline(project, track);
  const key = JSON.stringify([project.template, project.slots, mod && mod.meta.id]);
  ctx = buildCtx(project, tl);
  if (key !== mountedKey) {
    root.innerHTML = '';
    mod.mount(root, ctx);
    mountedKey = key;
    await settle();
  }
  window.phloem.info = { duration: tl.duration, scenes: tl.scenes, beats: ctx.beats, period: tl.period };
  render(lastT);
}

async function settle() {
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll('img')].map((i) => i.complete ? null : i.decode().catch(() => null)));
}

function render(t) {
  lastT = t;
  try { mod.render(t, ctx); errBox.style.display = 'none'; } catch (e) { showError(e); }
}

async function start() {
  project = await json(`/api/projects/${slug}`);
  track = project.track ? await json(`/api/tracks/${project.track.id}`) : null;
  await loadTemplate(project.template, Date.now());
  await mount();
}

window.phloem = {
  info: null,
  ready: null,
  seek(t) { render(t); },
  /** Boxes of visible text elements marked with data-slot (for the safe-zone check). */
  measure() {
    const out = [];
    for (const el of root.querySelectorAll('[data-slot]')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect(); // the glyphs, not the (often full-width) box
      const cs = getComputedStyle(el);
      if (r.width < 1 || cs.visibility === 'hidden' || +cs.opacity < 0.05 || opacityChain(el) < 0.05) continue;
      out.push({ slot: el.dataset.slot, text: el.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height, t: lastT });
    }
    return out;
  },
  async setProject(p, opts = {}) {
    const templateChanged = !project || p.template !== project.template || opts.reloadTemplate;
    const trackChanged = !project || p.track?.id !== project.track?.id || opts.reloadTrack;
    project = p;
    if (trackChanged) track = p.track ? await json(`/api/tracks/${p.track.id}`) : null;
    if (templateChanged) { await loadTemplate(p.template, Date.now()); mountedKey = ''; }
    await mount();
  },
};

function opacityChain(el) {
  let o = 1;
  for (let n = el; n && n !== root; n = n.parentElement) o *= +getComputedStyle(n).opacity;
  return o;
}

window.phloem.ready = start().then(() => true, (e) => { showError(e); return false; });

// Editor bridge
window.addEventListener('message', async (ev) => {
  const m = ev.data || {};
  if (m.type === 'phloem:seek') window.phloem.seek(m.t);
  if (m.type === 'phloem:project') { try { await window.phloem.setProject(m.project, m.opts || {}); } catch (e) { showError(e); } }
  if (m.type === 'phloem:measure') {
    const res = [];
    for (const t of m.times) { window.phloem.seek(t); res.push(...window.phloem.measure()); }
    window.phloem.seek(m.restore ?? 0);
    ev.source.postMessage({ type: 'phloem:measured', id: m.id, measures: res }, '*');
  }
  if (m.type === 'phloem:info') ev.source.postMessage({ type: 'phloem:info', info: window.phloem.info }, '*');
});
window.phloem.ready.then((ok) => window.parent?.postMessage({ type: 'phloem:ready', ok, info: window.phloem.info }, '*'));
