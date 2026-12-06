import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarFields, groupFiles, playable, postsByFile, splitName, suffixesFrom } from '../src/core/library.ts';

const sfx = suffixesFrom({ silent: '{SLUG}-bez-dzwieku.mp4', preview: '{SLUG}-podglad-z-trackiem.mp4', cover: '{SLUG}-okladka.png' });

test('library: file roles come from the export names', () => {
  assert.deepEqual(splitName('KOLO-bez-dzwieku.mp4', sfx), { stem: 'KOLO', role: 'silent' });
  assert.deepEqual(splitName('KOLO-podglad-z-trackiem.mp4', sfx), { stem: 'KOLO', role: 'preview' });
  assert.deepEqual(splitName('KOLO-okladka.png', sfx), { stem: 'KOLO', role: 'cover' });
  assert.deepEqual(splitName('x-preview-with-track.mp4', sfx), { stem: 'x', role: 'preview' });
  assert.deepEqual(splitName('2026-11-30_reel_zegar_okladka.png', sfx), { stem: '2026-11-30_reel_zegar', role: 'cover' });
  assert.equal(splitName('notes.txt', sfx), null);
});

test('library: siblings in one folder make one video, other folders stay apart', () => {
  const g = groupFiles([
    'gotowe/KOLO/KOLO-bez-dzwieku.mp4', 'gotowe/KOLO/KOLO-podglad-z-trackiem.mp4', 'gotowe/KOLO/KOLO-okladka.png',
    'gotowe/KOLO/plakat.png', 'gotowe/STUK/STUK.mp4', 'phloem/KOLO-bez-dzwieku.mp4',
  ], sfx);
  assert.equal(g.length, 3);
  const kolo = g.find((x) => x.dir === 'gotowe/KOLO')!;
  assert.equal(kolo.cover, 'gotowe/KOLO/KOLO-okladka.png');
  assert.equal(playable(kolo), 'gotowe/KOLO/KOLO-podglad-z-trackiem.mp4');
  const stuk = g.find((x) => x.dir === 'gotowe/STUK')!;
  assert.equal(playable(stuk), 'gotowe/STUK/STUK.mp4');
  assert.equal(stuk.cover, undefined);
});

test('library: calendar fields are read from the entry template, posts are linked by file', () => {
  const f = calendarFields({ data: '{date}', godz: '{time}', kanal: '{channels}', opis: '{caption}', tytul: '{title}', pliki: ['wideo/{silent}'], okladka: 'wideo/{cover}', status: 'gotowe' });
  assert.equal(f.date, 'data');
  assert.deepEqual(f.files, ['pliki', 'okladka']);
  const map = postsByFile([
    { data: '2026-12-30', godz: '19:00', kanal: ['tiktok'], pliki: ['wideo/A-bez-dzwieku.mp4'], status: 'gotowe' },
    { data: '2026-11-21', godz: '', kanal: 'stories', pliki: ['wideo/A-bez-dzwieku.mp4'], status: 'opublikowane' },
  ], f, (p) => '/base/' + p);
  const posts = map.get('/base/wideo/A-bez-dzwieku.mp4')!;
  assert.deepEqual(posts.map((p) => [p.date, p.published, p.channels]), [['2026-11-21', true, ['stories']], ['2026-12-30', false, ['tiktok']]]);
});
