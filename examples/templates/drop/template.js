// Example template: hook → product drop → claim → end card.
// Contract: export meta, mount(root, ctx) once, render(t, ctx) for any t. See TEMPLATES.md.

export const meta = {
  name: 'Drop',
  description: 'Letter-by-letter hook, two products drop in on the beat, claim with a drawn underline, end card.',
  scenes: [
    { id: 'hook', name: 'Hook', beats: 6 },
    { id: 'drop', name: 'Drop', beats: 6 },
    { id: 'claim', name: 'Claim', beats: 4 },
    { id: 'end', name: 'End card', beats: 4 },
  ],
  slots: {
    texts: {
      hook: { label: 'Hook', max: 28, default: 'Ready for a twist?' },
      claim: { label: 'Claim', max: 32, default: 'No added sugar.' },
      end: { label: 'End line', max: 24, default: 'Link in bio' },
    },
    images: {
      a: { label: 'Product A', kind: 'product' },
      b: { label: 'Product B', kind: 'product' },
    },
    colors: {
      bg: { label: 'Background', default: '#F5E89A', options: ['#F5E89A', '#F9BE96', '#CFE3C3', '#F8EBA5'] },
      accent: { label: 'Accent', default: '#F9BE96' },
      ink: { label: 'Text', default: '#1F4D3A' },
    },
  },
  fonts: ['https://fonts.googleapis.com/css2?family=Manrope:wght@500;800&display=swap'],
};

let el = {};

export function mount(root, ctx) {
  const { colors: c, texts, images } = ctx;
  root.style.background = c.bg;
  root.style.fontFamily = 'Manrope, sans-serif';
  const product = (src, id) => src
    ? `<img id="${id}" src="${src}" style="position:absolute;width:520px;left:280px;top:700px;filter:drop-shadow(0 30px 34px rgba(0,0,0,.2))">`
    : `<div id="${id}" style="position:absolute;width:420px;height:560px;left:330px;top:760px;border-radius:40px 40px 56px 56px;background:${c.accent};box-shadow:0 30px 40px rgba(0,0,0,.18)"></div>`;
  root.innerHTML = `
    <div id="blob" style="position:absolute;width:1100px;height:1100px;border-radius:50%;background:${c.accent};left:-360px;top:1240px"></div>
    <div id="wipe" style="position:absolute;inset:0;background:#fff;clip-path:circle(0px at 540px 960px)"></div>
    <p id="hook" data-slot="hook" style="position:absolute;left:90px;right:90px;top:760px;margin:0;text-align:center;font-size:118px;font-weight:800;line-height:1.05;color:${c.ink}"></p>
    ${product(images.a, 'pa')}${product(images.b, 'pb')}
    <p id="claim" data-slot="claim" style="position:absolute;left:90px;right:90px;top:420px;margin:0;text-align:center;font-size:104px;font-weight:800;line-height:1.08;color:${c.ink}">${esc(texts.claim)}</p>
    <svg id="ul" width="700" height="60" style="position:absolute;left:190px;top:660px;overflow:visible"><path d="M10 40 C 200 10, 480 10, 690 34" fill="none" stroke="${c.ink}" stroke-width="12" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/></svg>
    <p id="end" data-slot="end" style="position:absolute;left:90px;right:90px;top:1420px;margin:0;text-align:center;font-size:72px;font-weight:500;color:${c.ink}">${esc(texts.end)}</p>`;
  el = Object.fromEntries([...root.querySelectorAll('[id]')].map((n) => [n.id, n]));
  el.hookLetters = ctx.letters(el.hook, texts.hook);
  el.path = el.ul.querySelector('path');
}

export function render(t, ctx) {
  const { scenes: S, k, ease, lerp, pulse, inScene } = ctx;
  const hook = ctx.local(t, 'hook'), drop = ctx.local(t, 'drop'), claim = ctx.local(t, 'claim'), end = ctx.local(t, 'end');

  // background blob breathes on the beat
  const beat = pulse(t, 0.2);
  el.blob.style.transform = `translateY(${lerp(0, -260, ease.inOut(k(t, S.drop.start, S.claim.start)))}px) scale(${1 + 0.03 * beat})`;

  // hook: letters appear over the first 70 % of the scene, then the line lifts away
  ctx.reveal(el.hookLetters, ease.out(k(hook, 0.05, 0.7)));
  el.hook.style.opacity = t < S.drop.start + 0.25 ? '1' : '0';
  el.hook.style.transform = `translateY(${lerp(0, -520, ease.in(k(t, S.drop.start - 0.1, S.drop.start + 0.25)))}px)`;

  // products fall in on the first beats of the drop scene and settle with a spring
  const land = (p) => ease.spring(k(p, 0, 0.35));
  const pa = inScene(t, 'drop') ? land(drop) : t >= S.claim.start ? 1 : 0;
  const pb = inScene(t, 'drop') ? land(k(drop, 0.25, 1)) : t >= S.claim.start ? 1 : 0;
  el.pa.style.transform = `translate(${lerp(0, -170, pb)}px, ${lerp(-1600, 0, pa)}px) rotate(${lerp(-25, -8, pa)}deg)`;
  el.pb.style.transform = `translate(${lerp(0, 170, pb)}px, ${lerp(-1600, 0, pb)}px) rotate(${lerp(25, 8, pb)}deg)`;
  const showProducts = t >= S.drop.start;
  el.pa.style.opacity = el.pb.style.opacity = showProducts ? '1' : '0';

  // claim: circle wipe to white, text rises, underline draws itself
  el.wipe.style.clipPath = `circle(${lerp(0, 1300, ease.inOut(k(t, S.claim.start - 0.15, S.claim.start + 0.35)))}px at 540px 960px)`;
  el.claim.style.opacity = String(k(claim, 0.05, 0.25));
  el.claim.style.transform = `translateY(${lerp(40, 0, ease.out(k(claim, 0.05, 0.3)))}px)`;
  el.path.style.strokeDashoffset = String(1 - ease.inOut(k(claim, 0.3, 0.7)));

  // end card: products slide down and shrink, end line fades in
  const e = ease.inOut(k(end, 0, 0.4));
  if (t >= S.end.start) {
    el.pa.style.transform += ` translateY(${lerp(0, 120, e)}px) scale(${lerp(1, 0.7, e)})`;
    el.pb.style.transform += ` translateY(${lerp(0, 120, e)}px) scale(${lerp(1, 0.7, e)})`;
  }
  el.end.style.opacity = String(k(end, 0.3, 0.6));
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}
