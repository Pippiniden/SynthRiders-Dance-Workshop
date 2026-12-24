/*
 * Checks the maps without their song (src/song-print.js, src/share-map.js) with made-up songs:
 *   node tools/test-merge.js
 * a map goes out without its song and comes back with it, the start is found wherever the song
 * begins, other songs and other edits are told apart, and broken files are refused in words.
 *
 * Made-up songs are easier than real ones: the line between "same" and "other" (FIT) was set with
 * real songs. And it does not show that the game opens these files; only a Quest does.
 */
'use strict';
const P = require('../src/song-print.js'), S = require('../src/share-map.js'), W = require('../src/synth-writer.js'), R = require('../src/synth-reader.js'), Ogg = require('../src/ogg-encode.js');
const SR = 44100;
let bad = 0;
const check = (name, ok, more) => { if (!ok) bad++; console.log(`${ok ? 'ok' : 'NG'}  ${name}${more ? `  (${more})` : ''}`); };

function song(seed, seconds) {
  let r = seed;
  const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, o = new Float32Array(seconds * SR);
  for (let t = 0; t < seconds; t += 0.125 * (1 + Math.floor(rnd() * 3))) {
    const f = [60, 110, 400, 1200, 4000, 7000][Math.floor(rnd() * 6)], a = 0.1 + 0.4 * rnd(), i0 = Math.floor(t * SR);
    for (let i = 0; i < SR * 0.2 && i0 + i < o.length; i++) o[i0 + i] += a * Math.exp(-i / SR * 18) * Math.sin(2 * Math.PI * f * i / SR);
  }
  return o;
}
const audio = (...channels) => ({ sampleRate: SR, channels });
const later = (x, n) => { if (n < 0) return x.slice(-n); const o = new Float32Array(x.length + n); o.set(x, n); return o; };
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const refused = async (bytes) => { try { await S.open(bytes); return ''; } catch (e) { return e.message; } };

(async () => {
  const x = song(1, 70), A = await P.make(audio(x)), print = P.unpack(JSON.parse(JSON.stringify(P.pack(A))));
  check('照合用の特徴は、文字にしても元に戻る', print && print.bands.every((b, k) => same(b, A.bands[k])));
  check('形のおかしい特徴は受け取らない', [null, {}, { step: 0.01, n: 5, data: 'AA' }, { step: 0.01, n: 1e9, data: '' }, { step: 0.01, n: 4, data: '??' }].every((o) => P.unpack(o) === null));

  // ---- where the song starts
  for (const n of [0, 16317, -54443, 353020]) {
    const m = P.match(print, await P.make(audio(later(x, n))));
    check(`始まりが ${(n / SR).toFixed(3)} 秒ずれた同じ曲`, m.kind === 'same' && Math.abs(m.lag - n / SR) < 0.002, `${m.kind}・差 ${((m.lag - n / SR) * 1000).toFixed(2)} ms`);
  }
  check('別の曲', P.match(print, await P.make(audio(song(2, 70)))).kind === 'other');
  const short = P.match(print, await P.make(audio(x.slice(0, 40 * SR))));
  check('途中で終わる版', short.kind === 'partly' && short.parts.at(-1).state === 'missing' && short.parts[0].state === 'fit', short.parts.map((p) => p.state).join(' '));
  const cut = new Float32Array(50 * SR); cut.set(x.subarray(0, 30 * SR)); cut.set(x.subarray(50 * SR), 30 * SR);
  const c = P.match(print, await P.make(audio(cut)));
  check('途中が抜けた版', c.kind === 'partly' && c.parts.some((p) => p.state === 'off'), c.parts.map((p) => p.state).join(' '));

  // ---- out without the song, and back
  const at = (tick, x0) => ({ tick, x: x0, y: 1 });
  const meta = { name: '試しの曲 "A"', artist: '作った人', mapper: 'だれか', bpm: 120, audioName: 'song.ogg', audioRate: SR, audioChannels: 1, coverName: 'cover.png', coverBase64: '' };
  const own = new Uint8Array([1, 2, 3, 4]), drawn = new Uint8Array([9, 8, 7]);
  const made = { Normal: [
    { hand: 'R', head: at(128, 3), nodes: null }, { hand: 'L', head: at(128, -3), nodes: null }, { hand: 'B', head: at(192, 0), nodes: null },
    { hand: 'R', head: at(256, 2), nodes: [at(288, 4), at(320, 5)] }, { wall: 'crouch', tick: 512 }, { wall: 'left', tick: 640 },
  ] };
  const zip = await S.strip({ meta, difficulties: made, audio: audio(x), note: ' メモ<b> ', cover: drawn });
  const map = await R.read(zip), o = await S.open(zip), silent = Ogg.info(map.audio.bytes);
  check('曲なしの譜面が開ける', o.bare && o.title === meta.name && o.note === 'メモ<b>' && Math.abs(o.seconds - 70) < 0.01 && !!o.print, `${Math.round(zip.length / 1024)} KB`);
  check('曲名に印が付き、曲の代わりに無音が入る', map.meta.name === S.TAG + meta.name && silent && silent.rate === SR && map.audio.bytes.length < 40000, `${map.audio.bytes.length} バイト`);
  check('元のジャケットは入らない', same(map.cover.bytes, drawn) && Buffer.from(map.beatmap.ArtworkBytes, 'base64').equals(Buffer.from(drawn)));

  const lag = P.match(o.print, await P.make(audio(later(x, 30000)))).lag, moved = S.shifted(audio(later(x, 30000)), lag, 71);
  let off = 0;
  for (let i = SR; i < SR * 60; i += 7) off = Math.max(off, Math.abs(moved.channels[0][i] - x[i]));
  const again = P.match(A, await P.make(moved));
  check('ずれを直した曲は、元の曲と重なる', again.kind === 'same' && Math.abs(again.lag) < 0.002 && moved.channels[0].length === 71 * SR, `残り ${(again.lag * 1000).toFixed(2)} ms`);
  const ogg = await Ogg.encode(moved), info = Ogg.info(ogg);
  const back = await R.read(S.join(o, { audio: { bytes: ogg, rate: info.rate, channels: info.channels, seconds: 71 }, cover: own }));
  check('曲とジャケットが入り、印と追加のファイルは消える', back.meta.name === meta.name && same(back.audio.bytes, ogg) && same(back.cover.bytes, own) && !back.files[S.ENTRY] && back.beatmap.AudioChannels === 1);
  check('ノーツは変わらない', JSON.stringify(back.difficulties) === JSON.stringify(map.difficulties) && back.difficulties.Normal.length === made.Normal.length);
  const plain = await S.open(S.join(o, { audio: { bytes: ogg, rate: SR, channels: 1, seconds: 71 }, cover: own }));
  check('曲入りの譜面も開ける（曲の入れ替え用）', !plain.bare && !plain.print && plain.title === meta.name);

  // ---- files that cannot be read
  const locked = zip.slice(), dv = new DataView(locked.buffer);
  for (let i = 0; i < locked.length - 46; i++) if (dv.getUint32(i, true) === 0x02014b50) dv.setUint16(i + 8, dv.getUint16(i + 8, true) | 1, true);
  check('暗号化された譜面は、わけを言って断る', /暗号化/.test(await refused(locked)));
  const said = [await refused(new Uint8Array(500)), await refused(zip.slice(0, zip.length >> 1)), await refused(W.makeZip([{ name: 'a.txt', data: own }])), await refused(W.makeZip([{ name: 'beatmap.meta.bin', data: new TextEncoder().encode('{"BPM":') }]))];
  check('譜面でないファイルは、日本語で断る', said.every((t) => /[ぁ-ん]/.test(t)), said.join(' / '));
  const odd = await S.open(W.makeZip(W.synthFiles({ beatmap: W.buildBeatmap(meta, made), trackData: {}, audio: own, cover: own }).concat({ name: '../x.txt', data: own }, { name: 'more.txt', data: own })));
  const names = Object.keys((await R.read(S.join(odd, { audio: { bytes: ogg, rate: SR, channels: 1, seconds: 71 }, cover: own }))).files);
  check('ほかのファイルは残し、外のフォルダを指す名前は残さない', names.includes('more.txt') && !names.some((n) => n.includes('..')), names.join(' '));
  console.log(bad ? `${bad} NG` : 'all ok');
  process.exit(bad ? 1 : 0);
})();
