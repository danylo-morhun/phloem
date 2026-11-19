# Writing a Phloem template

A template is one ES module: `templates/<id>/template.js` in the data folder.
It draws a 1080×1920 frame with plain HTML/CSS/SVG. The same code runs in the editor preview and in the renderer, so **every frame must be a pure function of time `t`**.

```
templates/
  my-template/
    template.js     required
    README.md       optional: what the ref was, what products suit it
    *.png, *.svg    optional files the template loads by relative URL: /templates/my-template/<file>
```

Start from `examples/templates/drop/template.js`.

## The contract

```js
export const meta = {
  name: 'Drop',
  description: 'One line: what happens in the video.',
  scenes: [                                   // order matters; lengths are in beats and the owner can change them
    { id: 'hook', name: 'Hook', beats: 6 },
    { id: 'end', name: 'End card', beats: 4 },
  ],
  slots: {                                    // what the owner can change without touching code
    texts:  { hook: { label: 'Hook', max: 28, default: 'Ready?' } },
    images: { a: { label: 'Product A', kind: 'product' } },          // value = path inside assets/, '' = none
    colors: { bg: { label: 'Background', default: '#F5E89A', options: ['#F5E89A', '#CFE3C3'] } },
  },
  fonts: ['https://fonts.googleapis.com/css2?family=Manrope:wght@500;800&display=swap'],
};

export function mount(root, ctx) { /* build the DOM once from ctx.texts / ctx.images / ctx.colors */ }
export function render(t, ctx) { /* set transforms, opacity, clip-paths for time t */ }
```

- `mount` runs again whenever a slot value changes. Build all elements there, keep references in a module variable.
- `render(t)` is called for any `t` in any order (scrubbing, parallel render workers). Never rely on the previous call. Never use `Math.random`, `Date`, CSS transitions or CSS animations.
- `root` is the 1080×1920 stage (`position: relative; overflow: hidden`). Use absolute positioning in px.
- Mark every text element with `data-slot="<key>"` so the safe-zone check can measure it.
- Images may be empty (`''`): draw a placeholder shape instead, so the template works before products are picked.
- Escape slot text before putting it in `innerHTML`, or set `textContent`.

## ctx

| Field | What it is |
|---|---|
| `W`, `H`, `fps`, `duration` | 1080, 1920, 30, video length in seconds |
| `scenes.<id>` | `{ start, end, dur, beats }` in seconds |
| `sceneList` | the same, as an array in order |
| `beats` | beat times in seconds from the video start (from the track, or an even grid) |
| `period` | median beat length in seconds |
| `texts`, `images`, `colors` | slot values (defaults filled in; images are URLs) |
| `k(t, a, b)` | progress 0..1 of `t` between `a` and `b`, clamped |
| `local(t, id)` | progress 0..1 through scene `id` |
| `inScene(t, id)` | `t` is inside scene `id` |
| `beat(i)` | time of beat `i` |
| `beatIndex(t)` | index of the last beat at or before `t` |
| `pulse(t, decay = 0.18)` | 1 on each beat, decaying to 0 (bounce, flash, scale on the beat) |
| `ease.linear / in / out / inOut / back / elastic / spring` | easing curves for 0..1 |
| `lerp(a, b, p)`, `clamp(x, a, b)` | |
| `rand(seed)` | seeded random generator: `const r = ctx.rand(7); r()` |
| `letters(el, text)` | split text into letter spans (words never break); returns the spans |
| `reveal(spans, p)` | show the first `p` share of the spans (letter-by-letter reveal) |

## Timing by beats

Cut on beats, not on seconds. Scene boundaries already sit on beats. Inside a scene use beat times:

```js
const s = ctx.scenes.drop;
const firstBeat = ctx.beatIndex(s.start);
const swap = ctx.beat(firstBeat + 2);              // swap the product on the 3rd beat of the scene
el.a.style.opacity = t < swap ? '1' : '0';
el.b.style.opacity = t < swap ? '0' : '1';
```

## Checking your work

```
phloem sheet <slug>        # all scenes at 25 % and 75 % → one PNG
phloem frame <slug> 3.2    # one frame
phloem lint <slug>         # safe zone, text length, banned words, brands, duration
```

The editor reloads the template when the file changes, so the owner sees edits live.

## Style notes

- Few elements, big products, flat colour fields, motion that hands an object from one scene to the next.
- Text in the safe zone (y 240–1540 by default; TikTok and Reels put UI over the edges).
- Hi-res images only; don't scale an image above its natural size.
