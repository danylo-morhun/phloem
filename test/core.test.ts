import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBeats, gridFromTaps, shiftBeats } from '../src/core/beats.ts';
import { relativeBeats, resolveTimeline, snapToBeat } from '../src/core/timeline.ts';
import { lint, DEFAULT_RULES } from '../src/core/lint.ts';
import { fileName, fillTemplate, newProject, resolveSlots, setPath, slugify } from '../src/core/project.ts';
import type { TemplateMeta } from '../src/core/types.ts';
import { alignToBeats, palette, parseSceneScores, pickCuts, stagesFromCuts } from '../src/core/breakdown.ts';

const meta: TemplateMeta = {
  id: 'drop', name: 'Drop',
  scenes: [{ id: 'a', name: 'A', beats: 4 }, { id: 'b', name: 'B', beats: 2 }],
  slots: { texts: { hook: { label: 'Hook', max: 5, default: 'Hi' } }, images: { p: { label: 'P' } }, colors: { bg: { label: 'Bg', default: '#fff' } } },
};

test('clicks at 120 BPM are found within 15 ms', () => {
  const sr = 22050, period = 0.5, pcm = new Float32Array(sr * 12);
  for (let b = 0.25; b < 12; b += period) for (let i = 0; i < 400; i++) pcm[Math.floor(b * sr) + i] = Math.sin(i / 3) * Math.exp(-i / 120);
  const a = analyzeBeats(pcm, sr);
  assert.ok(Math.abs(a.bpm - 120) < 1, `bpm ${a.bpm}`);
  const inner = a.beats.slice(1, -1);
  for (const t of inner) assert.ok(Math.abs(((t - 0.25 + period / 2) % period) - period / 2) < 0.015, `beat ${t}`);
});

test('timeline: scenes end on beats, first scene starts at 0', () => {
  const beats = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
  const tl = resolveTimeline([{ id: 'a', beats: 4 }, { id: 'b', beats: 2 }], beats, 120);
  assert.deepEqual(tl.scenes.map((s) => [s.start, s.end]), [[0, 2], [2, 3]]);
  assert.equal(tl.duration, 3);
});

test('timeline extrapolates past the last beat', () => {
  const tl = resolveTimeline([{ id: 'a', beats: 6 }], [0, 0.5, 1], 120);
  assert.equal(tl.duration, 3);
});

test('relative beats start at the window', () => {
  assert.deepEqual(relativeBeats({ beats: [1, 1.5, 2], bpm: 120 }, 1.5, 120), [0, 0.5]);
  assert.equal(snapToBeat([1, 1.5, 2], 1.6), 1.5);
});

test('shift and taps', () => {
  assert.deepEqual(shiftBeats({ beats: [1], bars: [1] }, 20).beats, [1.02]);
  const g = gridFromTaps([0.5, 1, 1.5, 2], 3);
  assert.equal(g.bpm, 120);
  assert.deepEqual(g.beats, [0, 0.5, 1, 1.5, 2, 2.5]);
});

test('project helpers', () => {
  const p = newProject(meta, 'x', '2026-01-01T00:00:00Z');
  assert.deepEqual(p.scenes, [{ id: 'a', beats: 4 }, { id: 'b', beats: 2 }]);
  assert.equal(resolveSlots(meta, p.slots).texts.hook, 'Hi');
  assert.equal(setPath(p, 'slots.texts.hook', '"Yo"').slots.texts.hook, 'Yo');
  assert.equal(slugify('Złóż zestaw — Cocoa!'), 'zloz-zestaw-cocoa');
  assert.equal(fileName('{SLUG}-bez-dzwieku.mp4', 'a-b'), 'A-B-bez-dzwieku.mp4');
  assert.deepEqual(fillTemplate({ k: '{channels}', s: 'at {time}' }, { channels: ['tiktok'], time: '19:00' }), { k: ['tiktok'], s: 'at 19:00' });
});

test('lint flags long text, banned words, safe zone, brands', () => {
  const p = { ...newProject(meta, 'x', 'now'), slots: { texts: { hook: 'Spoiler hello' }, images: { p: 'a.png' }, colors: {} } };
  const items = lint({
    project: p, meta, rules: { ...DEFAULT_RULES, bannedWords: ['spoiler'], minBrands: 2 }, duration: 3,
    assets: { 'a.png': { brand: 'X' } }, recentImages: { 'a.png': ['other'] },
    measures: [{ text: 'hello', x: 100, y: 100, w: 200, h: 80, t: 1 }],
  });
  const bad = items.filter((i) => i.level !== 'ok').map((i) => i.rule).sort();
  assert.deepEqual(bad, ['banned-words', 'brands', 'duration', 'reuse', 'safe-zone', 'text-length']);
});

test('tempo scale', async () => {
  const { scaleTempo } = await import('../src/core/beats.ts');
  const t = { bpm: 60, beats: [0, 1, 2], bars: [0] };
  assert.deepEqual(scaleTempo(t, 2).beats, [0, 0.5, 1, 1.5, 2]);
  assert.deepEqual(scaleTempo(t, 0.5).beats, [0, 2]);
});

test('breakdown: scene scores → cuts → stages on beats', () => {
  const text = 'frame:0 pts:0 pts_time:0\nlavfi.scene_score=0.000000\nframe:1 pts:1 pts_time:1.0\nlavfi.scene_score=0.6\nframe:2 pts:2 pts_time:1.1\nlavfi.scene_score=0.3\nframe:2 pts:2 pts_time:2.4\nlavfi.scene_score=0.01\nframe:3 pts:3 pts_time:2.5\nlavfi.scene_score=0.25\n';
  const scores = parseSceneScores(text);
  assert.deepEqual(scores, [[0, 0], [1, 0.6], [1.1, 0.3], [2.4, 0.01], [2.5, 0.25]]);
  const cuts = pickCuts(scores, 0.2, 0.4);
  assert.deepEqual(cuts.map((c) => c.t), [1, 2.5]);
  const stages = alignToBeats(stagesFromCuts(cuts, 4), [0, 0.98, 2]);
  assert.deepEqual(stages.map((s) => [s.id, s.start, s.end]), [['S1', 0, 1], ['S2', 1, 2.5], ['S3', 2.5, 4]]);
  assert.deepEqual(stages[1].beat, { index: 1, offsetMs: 20 });
});

test('breakdown: palette finds the two colours and their shares', () => {
  const px = new Uint8Array(300);
  for (let i = 0; i < 100; i++) px.set(i < 75 ? [245, 232, 154] : [31, 77, 58], i * 3);
  assert.deepEqual(palette(px), [{ hex: '#f5e89a', share: 0.75 }, { hex: '#1f4d3a', share: 0.25 }]);
});
