#!/usr/bin/env node
/*
 * Builds one map per genre (Composer GENRES) from the same song, seed and settings, so the
 * genres can be compared on Quest. Every map has all five difficulties.
 *
 *   node tools/make-genre-maps.js <song.json> <source.synth> [--out-dir out] [--seed 1]
 *                                 [--eye <cm>] [--shoulder <cm>] [--side <cm>] [--diag-up <cm>]
 *                                 [--top <cm>] [--diag-down <cm>] [--bottom <cm>]
 *
 * song.json: the song as the main tool analyses it, the object compose() takes
 *   { bpm, firstBeat, beats, energy, loud, silent, lag, endBeat, edges }. The analysis decodes audio in
 *   the browser (src/audio-analysis.js), so it is made there: in the main tool's page run
 *   SongAnalysis.analyzeFile on the song, take candidates[0], soundRange(A, -32) and beatGrid,
 *   and save { bpm: g.bpm, firstBeat: g.offset, beats: g.F.K, energy: g.F.energy,
 *   loud: g.F.loud, silent: g.F.silent, lag: g.LG.lag, endBeat: g.endBeat,
 *   edges: g.edges } as JSON (the typed arrays through Array.from). Without edges the phrases
 *   start at the first bar 2 s into the song, as before.
 * source.synth: a map with the same song, for its audio and cover.
 * The reach options are the player's measured values, as in tools/make-trial.js.
 * The other settings are the main tool's defaults; the move sliders are the genre's own.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

require('../dictionary/dance-dictionary.js');
const D = globalThis.DanceDictionary;
const W = require('../src/synth-writer.js');
const L = require('../src/layout.js');
const K = require('../src/calibration.js');
const C = require('../src/composer.js');

const EYE_DEFAULT_CM = 27;
const MEASURE_ARGS = { '--shoulder': 'shoulderY', '--side': 'side', '--diag-up': 'diagUp', '--top': 'top', '--diag-down': 'diagDown', '--bottom': 'bottom' };
const ENGLISH = { none: 'None', rock: 'Rock', pop: 'Pop', edm: 'EDM', funk: 'Funk', hiphop: 'Hip Hop', jazz: 'Jazz', ballad: 'Ballad' };
const QUALITY_JA = { percussive: '鋭い', sustained: '滑らか', swinging: '揺れる', suspended: '宙に留まる', collapse: '沈む', vibratory: '震える' };
const SOURCE_JA = { parapara: 'パラパラ', cheer: 'チア', simai: 'simai', locking: 'ロッキング', popping: 'ポッピング', waacking: 'ワッキング', wotagei: 'ヲタ芸', tutting: 'タッティング', dancegame: 'ダンスゲーム' };

function parseArgs(argv) {
  const args = { outDir: path.join(__dirname, '..', 'out'), seed: 1, measured: {}, eye: EYE_DEFAULT_CM, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    if (MEASURE_ARGS[argv[i]]) args.measured[MEASURE_ARGS[argv[i]]] = Number(argv[++i]);
    else if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--seed') args.seed = Number(argv[++i]);
    else if (argv[i] === '--eye') { args.eye = Number(argv[++i]); args.eyeGiven = true; }
    else args.rest.push(argv[i]);
  }
  if (args.rest.length !== 2) {
    console.error('usage: node tools/make-genre-maps.js <song.json> <source.synth> [--out-dir dir] [--seed n] [--eye cm] [--shoulder cm] ...');
    process.exit(1);
  }
  return args;
}

function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen), off = buf.readUInt32LE(p + 42);
    const lnlen = buf.readUInt16LE(off + 26), lxlen = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    files[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
function oggInfo(buf) {
  const id = buf.indexOf(Buffer.from('\x01vorbis', 'latin1'));
  const channels = buf[id + 11], rate = buf.readUInt32LE(id + 12);
  const last = buf.lastIndexOf(Buffer.from('OggS'));
  return { rate, channels, duration: Number(buf.readBigInt64LE(last + 6)) / rate };
}

// how far the hands travel in a move per beat (the hand that moves most), and its longest rail
function shapeOf(m) {
  const ex = D.expandPhrase({ steps: [{ move: m.id }] });
  let path = 0, rail = 0;
  for (const h of ['R', 'L', 'B']) {
    const pts = ex[h].filter((t) => !t.endHit).flatMap((t) => t.points).sort((a, b) => a[0] - b[0]);
    let d = 0;
        for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
        path = Math.max(path, d);
    for (const t of ex[h]) if (t.kind === 'rail') rail = Math.max(rail, t.points[t.points.length - 1][0] - t.points[0][0]);
  }
  return { travel: path / m.beats, rail };
}
// what a map is made of: beats of moves by quality and source, sets, notes a second
function count(comp, objects, bpm) {
  const q = {}, s = {};
  let beats = 0, kime = 0, travel = 0, longRail = 0;
  for (const ph of comp.phrases) {
    for (const st of ph.steps || []) {
      if (st.move) {
        const m = D.moveIndex[st.move], w = m.beats * (st.stretch || 1);
        beats += w;
        for (const x of m.quality) q[x] = (q[x] || 0) + w / m.quality.length;
        s[m.source] = (s[m.source] || 0) + w;
        const sh = shapeOf(m);
        travel += sh.travel * m.beats;            // per count, at the move's own length
        if (sh.rail >= 2) longRail += w;
      }
    }
  }
  kime = comp.stats.kime;
  const notes = objects.filter((o) => !o.wall).length;
  // the hands as played: their path in cm a second (rails and the jumps between notes), and
  // the mean jump from one note to the next of the same hand (a both-hands note counts for both)
  const CM = L.GRID_M * 100;
  let pathCm = 0, jumps = 0, jumpCm = 0, t0 = Infinity, t1 = -Infinity;
  for (const h of ['R', 'L']) {
    const pts = [];
    for (const o of objects) {
      if (o.wall || (o.hand !== h && o.hand !== 'B')) continue;
      pts.push({ ...o.head, note: true });
      for (const n of o.nodes || []) pts.push(n);
    }
    pts.sort((a, b) => a.tick - b.tick);
    let lastNote = null;
    for (let i = 0; i < pts.length; i++) {
      t0 = Math.min(t0, pts[i].tick); t1 = Math.max(t1, pts[i].tick);
      if (i) pathCm += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * CM;
      if (pts[i].note) {
        if (lastNote) { jumpCm += Math.hypot(pts[i].x - lastNote.x, pts[i].y - lastNote.y) * CM; jumps++; }
        lastNote = pts[i];
      }
    }
  }
  const secs = (t1 - t0) / W.TICKS_PER_BEAT * 60 / bpm;
  const pct = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(100 * v / (beats || 1))]);
  return { q: pct(q), s: pct(s), kime, notes, compromise: comp.stats.compromise,
    travel: travel / (beats || 1), longRail: Math.round(100 * longRail / (beats || 1)),
    speed: pathCm / 2 / secs, jump: jumpCm / (jumps || 1) };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const song = JSON.parse(fs.readFileSync(args.rest[0], 'utf8'));
  const src = readZip(fs.readFileSync(args.rest[1]));
  const beatmap = JSON.parse(src['beatmap.meta.bin'].toString('utf8').replace(/^\uFEFF/, ''));
  const audio = src[beatmap.AudioName], cover = src[beatmap.Artwork] || null;
  const info = oggInfo(audio);
  if (Math.abs(info.duration - (song.duration || info.duration)) > 1) console.warn(`warning: song.json is ${song.duration}s, the audio ${info.duration.toFixed(1)}s`);
  fs.mkdirSync(args.outDir, { recursive: true });

  // reach, as tools/make-trial.js and the main tool's "fit"
  const measured = Object.keys(args.measured).length > 0;
  const fitted = measured ? K.fit(Object.assign({}, args.measured, args.eyeGiven ? { eye: args.eye } : {})) : null;
  const limits = measured ? { ...L.REACH_DEFAULTS, ...fitted.limits } : L.REACH_DEFAULTS;
  const adjust = measured ? { spread: fitted.adjust.spread / 100, height: fitted.adjust.height / 100, lift: fitted.adjust.lift, shoulder: fitted.limits.shoulderY } : {};
  const eye = args.eyeGiven || !(fitted && fitted.guessed.eye) ? args.eye : fitted.eye;
  const phaseTick = Math.round(song.firstBeat * song.bpm / 60 * W.TICKS_PER_BEAT);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

  const sheet = ['# ジャンルごとのテスト譜面', '',
    `- 曲：${beatmap.Name}（${mmss(info.duration)}、BPM ${song.bpm}）。どのジャンルも同じ曲・同じパターン（seed ${args.seed}）・同じ設定で、変えたのはジャンルだけです。`,
    '- つまみ（突き出す動きなど）は各ジャンルの初期値。ほかは本体の初期値です。',
    measured ? '- 届く範囲：測定の結果（' + Object.entries(args.measured).map(([k, v]) => `${k} ${v}cm`).join('、') + `）、目の高さ ${eye}cm` : '- 届く範囲：初期値',
    '- 数は Hard のもの。質と出典は、組み立てた動き（ポーズ・壁を除く）の拍数の割合です。',
    '- 手の速さ：遊ぶときに片手が1秒に動く距離（レールと、ノーツからノーツへの移動）の平均。1回の移動：同じ手のノーツからノーツまでの距離の平均。',
    '- 1拍の移動：動きの中で手が1拍に動く距離（辞書の座標、よく動く方の手）の平均。長いライン：2拍以上のレールがある動きの拍数の割合。', '',
    '| ジャンル | ファイル | Hard のノーツ/秒 | 決め | 手の速さ | 1回の移動 | 1拍の移動 | 長いライン | 質（多い順） | 出典（多い順） |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const [id, g] of Object.entries(C.GENRES)) {
    const difficulties = {};
    let hard = null;
    for (const diff of C.DIFFICULTIES) {
      const pl = L.placement(L.BASE_SCALES[diff], adjust, limits);
      const scale = L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, limits);
      if (eye !== EYE_DEFAULT_CM) scale.eye = L.cm(eye);
      const comp = C.compose(song, {
        difficulty: diff, scale, seed: args.seed, walls: true, minMove: 20, maxMoveSpeed: 4, leadIn: 2,
        freq: g.freq, answer: 1, kime: 5, finale: true, genre: id, exclude: [], quietDb: 0, levels: [], repeats: [],
      });
      const objects = L.toObjects([comp.item], scale, phaseTick);
      const problems = L.checkWalls(objects);
      if (problems.length) throw new Error(`${id} ${diff}:\n  ${problems.join('\n  ')}`);
      difficulties[diff] = objects;
      if (diff === 'Hard') hard = count(comp, objects, song.bpm);
    }
    const file = `genre-${id}`;
    const meta = {
      name: `Genre Test - ${ENGLISH[id] || id}`, artist: beatmap.Artist || 'Unknown', mapper: 'SynthRiders Dance Workshop', bpm: song.bpm,
      audioName: beatmap.AudioName, audioRate: info.rate, audioChannels: info.channels,
      coverName: cover ? beatmap.Artwork : '', coverBase64: cover ? cover.toString('base64') : '',
    };
    const zip = W.buildSynth({ meta, difficulties, audio, cover, durationSeconds: info.duration, deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }) });
    fs.writeFileSync(path.join(args.outDir, `${file}.synth`), zip);
    const nps = (hard.notes / (song.endBeat * 60 / song.bpm)).toFixed(2);
    const fmt = (list, ja) => list.slice(0, 4).map(([k, v]) => `${ja[k] || k} ${v}%`).join('・');
    sheet.push(`| ${g.name} | ${file}.synth（ゲーム内「${meta.name}」） | ${nps} | ${hard.kime} | ${Math.round(hard.speed)} cm/秒 | ${Math.round(hard.jump)} cm | ${hard.travel.toFixed(2)} | ${hard.longRail}% | ${fmt(hard.q, QUALITY_JA)} | ${fmt(hard.s, SOURCE_JA)} |`);
    console.log(`wrote ${file}.synth  Hard: ${nps} notes/s, ${hard.kime} sets, compromises ${hard.compromise}`);
  }
  fs.writeFileSync(path.join(args.outDir, 'genre-cuesheet.md'), sheet.join('\n') + '\n');
  console.log('wrote genre-cuesheet.md');
}

main();
