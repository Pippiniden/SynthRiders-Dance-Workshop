/*
 * Prints the measures of docs/dance-system.md (src/dance-measure.js) for maps composed from a
 * made-up song, to see what a change of the composer does to the dance.
 *   node tools/measure-dance.js [difficulty] [--opts '{"genre":"rock"}']
 * 24 maps per difficulty (100, 128, 160 BPM x 8 patterns). The song has parts of different
 * strength, a kick on beats 1, 3 and the half beat after 3, and a snare on 2 and 4.
 */
'use strict';
const C = require('../src/composer.js'), L = require('../src/layout.js'), M = require('../src/dance-measure.js');

const PARTS = [[4, 0.3], [8, 0.5], [8, 0.55], [8, 0.9], [4, 0.3], [8, 0.5], [8, 0.92], [4, 0.35], [8, 0.95], [4, 0.4]];   // [bars, strength]
const KICK = [1, 0, 0, 0, 1, 1, 0, 0], SNARE = [0, 0, 1, 0, 0, 0, 1, 0];                 // per half beat of a bar
function song(bpm) {
  const energy = [], edges = [];
  for (const [bars, e] of PARTS) {
    edges[energy.length / 4] = 1;
    for (let i = 0; i < bars * 4; i++) energy.push(e + 0.03 * Math.sin(i * 1.7));
  }
  const n = energy.length, per = (v) => Array.from({ length: n * 2 }, (_, i) => v[i % 8]);
  return { bpm, firstBeat: 2.5, beats: n, energy, silent: energy.map(() => 0), lag: Array(n / 4).fill(0), endBeat: n - 1,
    edges: Array.from({ length: n / 4 + 1 }, (_, i) => edges[i] || 0), low: per(KICK), hi: per(SNARE) };
}

const argv = process.argv.slice(2), oi = argv.indexOf('--opts');
const opts = oi >= 0 ? JSON.parse(argv.splice(oi, 2)[1]) : {};
const lim = L.REACH_DEFAULTS, mean = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN; };
const p = (v) => `${Math.round(v * 100)}%`;
for (const diff of argv.length ? argv : C.DIFFICULTIES) {
  const scale = L.limitScale(L.placement(L.BASE_SCALES[diff], {}, lim), lim), all = [];
  for (const bpm of [100, 128, 160]) for (let seed = 1; seed <= 8; seed++) {
    const s = song(bpm), c = C.compose(s, Object.assign({ difficulty: diff, scale, seed, walls: true }, opts));
    all.push(M.measure({ objects: L.toObjects([c.item], scale, 0), phrases: c.phrases, danceStep: c.danceStep, phaseTick: 0, song: s }));
  }
  const a = (f) => mean(all.map(f));
  console.log(`${diff.padEnd(7)} リズム：直前と同じ ${p(a((m) => m.rhythm.same))}・型 ${a((m) => m.rhythm.kinds).toFixed(1)} 種類・一番多い型 ${p(a((m) => m.rhythm.top))}` +
    ` | 手の速さ ${[0, 1, 2].map((i) => Math.round(a((m) => m.speed[i]))).join('・')} cm/秒・盛り上がりの差 ${a((m) => m.contrast).toFixed(2)} 倍・変化 ${p(a((m) => m.change))}` +
    ` | ゆれ ${a((m) => m.sway).toFixed(1)} cm | 低い音 ${p(a((m) => m.low && m.low.strong))}／${p(a((m) => m.low && m.low.weak))}・高い音 ${p(a((m) => m.hi && m.hi.strong))}／${p(a((m) => m.hi && m.hi.weak))}`);
}
