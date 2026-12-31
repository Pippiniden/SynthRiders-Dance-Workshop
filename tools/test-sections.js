/*
 * 強さを手で決めた所と、似た所の候補を、合成した曲で確かめる。
 *
 *   node tools/test-sections.js
 *
 * - くり返しの所の強さを変えると、その強さの振りになる
 * - 判定の一括変更（levelMap）が、曲全体に効く。範囲や区間を手で決めた所はそちらを優先する
 * - 何も決めなければ、譜面は変わらない
 * - 似た所（likeParts）が、同じ所・キーの違う所・途中で切れる所を見つけ、違う所は出さない
 */
const path = require('path'), ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'src/composer.js')), L = require(path.join(ROOT, 'src/layout.js'));
const A = require(path.join(ROOT, 'src/audio-analysis.js')).SongAnalysis;

let bad = 0;
const ok = (yes, name, more = '') => { if (!yes) bad++; console.log(`${yes ? 'ok ' : 'NG '} ${name}${more ? `  (${more})` : ''}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- a song of 8-bar parts, with the chorus B three times ----------------------------------
const PARTS = [['I', 0.1], ['A', 0.5], ['B', 0.9], ['A', 0.5], ['B', 0.9], ['C', 0.1], ['B', 0.9], ['D', 0.5]], BARS = 8;
const [FIRST, SECOND, THIRD] = [2, 4, 6];                 // where the choruses are
const beats = PARTS.length * BARS * 4;
const song = { bpm: 128, firstBeat: 0, beats, endBeat: beats - 1, energy: [], loud: [], silent: [], lag: [], edges: [] };
PARTS.forEach(([name, energy], i) => {
  const before = PARTS.slice(0, i).map(([n]) => n).lastIndexOf(name);
  for (let b = 0; b < BARS; b++) {
    song.lag.push(before < 0 ? 0 : (i - before) * BARS); song.edges.push(b ? 0 : 1);
    for (let k = 0; k < 4; k++) { song.energy.push(energy); song.loud.push(-30 + 20 * energy); song.silent.push(0); }
  }
});
song.edges.push(1);
const make = (difficulty, over) => C.compose(song, Object.assign({ difficulty, scale: Object.assign({}, L.BASE_SCALES[difficulty]), seed: 3, walls: true, leadIn: 0 }, over));
const inPart = (r, i) => r.phrases.filter((p) => p.start >= i * BARS * 4 && p.start < (i + 1) * BARS * 4);
// the moves and poses alone: the leaning walls are put in by chance afterwards
const danced = (list) => list.flatMap((p) => p.steps.map((st) => [st.move || st.pose || st.body || '休み', !!st.mirror]));
const part = (i, level) => ({ from: i * BARS * 4, to: (i + 1) * BARS * 4, level, part: true });

for (const d of C.DIFFICULTIES) {
  const plain = make(d);
  ok(inPart(plain, THIRD).every((p) => p.kind === 'copy' && p.level === 2), `${d}：何も決めなければ、3回目のサビは前と同じ振り`);
  ok(same(plain.item, make(d, { levelMap: [0, 1, 2], levels: [] }).item), `${d}：「そのまま」の一括変更では、譜面は変わらない`);

  const base = make(d, { vary: 0 }), quiet = make(d, { vary: 0, levels: [part(THIRD, 1)] }), last = inPart(quiet, THIRD);   // without 変奏: it picks its repeats by chance too
  ok(last.every((p) => p.level === 1 && p.danced === 1), `${d}：くり返しのサビを「普通」にすると、普通の振りになる`);
  ok(same(danced(inPart(quiet, SECOND)), danced(inPart(base, SECOND))), `${d}：ほかのサビの振りは残る`);

  const two = make(d, { levels: [part(SECOND, 1), part(THIRD, 1)] });
  ok(inPart(two, THIRD).every((p) => p.kind === 'copy' && p.copyOf >= SECOND * BARS * 4), `${d}：2か所を「普通」にすると、2か所どうしは同じ振り`);

  const map = [0, 2, 1], swap = make(d, { levelMap: map });
  ok(swap.phrases.every((p) => p.kind === 'rest' || p.level === map[p.autoLevel]), `${d}：普通と盛り上がりの入れ替えが、曲全体に効く`);
  ok(swap.phrases.every((p) => p.kind === 'rest' || p.level === p.autoLevel || p.danced === p.level), `${d}：入れ替えた所は、くり返しでも新しい強さの振り`);
  ok(inPart(make(d, { levelMap: [0, 1, 1], levels: [part(FIRST, 2)] }), FIRST).every((p) => p.level === 2), `${d}：範囲で決めた所は、一括変更より優先`);
}

// ---- the like places: parts of 16 bars, X comes three times --------------------------------
const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1; })();
const unit = (v) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1; return v.map((x) => x / n); };
const music = (bars) => Array.from({ length: bars * 4 }, () => ({ ch: unit(Array.from({ length: 12 }, rng)), tb: unit(Array.from({ length: 12 }, rng)) }));
const up = (part, k) => part.map((b) => ({ ch: b.ch.map((_, j) => b.ch[(j - k + 12) % 12]), tb: b.tb }));
const X = music(16), other = () => music(16);
const songOf = (...parts) => { const all = parts.flat(); return { K: all.length, ch: Float32Array.from(all.flatMap((b) => b.ch)), tb: Float32Array.from(all.flatMap((b) => b.tb)), silent: new Uint8Array(all.length) }; };
const spans = (list) => list.map((p) => `${p.from}-${p.to}${p.key ? `+${p.key}` : ''}`).join(' ');
const find = (F, from = 16, to = 32) => spans(A.likeParts(F, from, to));

let got = find(songOf(other(), X, other(), X, other(), X));
ok(got === '48-64 80-96', '似た所：同じ所を2つとも見つける', got);
got = find(songOf(other(), X, other(), up(X, 2)));
ok(got === '48-64+2', '似た所：キーが2つ上の所も見つける', got);
got = find(songOf(other(), X, other(), X.slice(0, 32).concat(up(X.slice(32), 1))));
ok(/^48-64/.test(got), '似た所：途中でキーが変わる所も見つける', got);
got = find(songOf(other(), X, other(), X.slice(0, 32), other()));
ok(got === '48-56', '似た所：前半だけの所は、前半だけを出す', got);
got = find(songOf(other(), X, other(), other()));
ok(got === '', '似た所：無ければ何も出さない', got);
ok(find(songOf(other(), X, X), 16, 18) === '', '似た所：4小節より短い範囲では探さない');

console.log(bad ? `${bad} NG` : 'all ok');
process.exit(bad ? 1 : 0);
