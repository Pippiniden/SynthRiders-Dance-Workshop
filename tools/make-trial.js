#!/usr/bin/env node
/*
 * Builds trial .synth files that play every pose, move and phrase of the dance
 * dictionary, to check reach and comfort on Quest. Every move is played as a set of three
 * (see setOfSteps), at most five sets a map, so it is easy to tell what is playing.
 * No music analysis: the BPM and beat position are borrowed from an existing .synth.
 *
 *   node tools/make-trial.js <source.synth> [--out-dir out] [--spread 1.0] [--phase <ticks>]
 *                            [--eye <cm>] [--only <name>]
 *                            [--shoulder <cm>] [--side <cm>] [--diag-up <cm>] [--top <cm>]
 *                            [--diag-down <cm>] [--bottom <cm>]
 *
 * --spread multiplies every distance (how far apart the notes are), e.g. 1.2 = 20% wider.
 * --eye    the eye height in cm from the body center, for the eye-level trial (default 27,
 *          the tool's provisional value; calibration/eye-check.synth finds the real one).
 * --only   build only the trial files whose name contains this, e.g. --only eye-level.
 * --shoulder, --side, --diag-up, --top, --diag-down, --bottom: the player's measured
 *          shoulder height and reach in cm from the body center (calibration/measure.synth),
 *          the values the main tool's "measured results" put in. They become the reach limits
 *          (notes beyond them are pulled in, each hand around its shoulder), and the size and
 *          height of the moves follow them the way the main tool's "fit" button does
 *          (DanceCalibration.fit). Directions not given keep the defaults (L.REACH_DEFAULTS).
 *          Trial 10 (reach) and the eye-level trial place notes in cm and do not change.
 *
 * Easy / Normal / Hard use the same layout at different reach (scale), so the
 * comfortable reach can be found by switching difficulty.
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

// Reach per difficulty, before --spread (shared with the main tool; Expert is not used here).
const BASE_SCALES = { Easy: L.BASE_SCALES.Easy, Normal: L.BASE_SCALES.Normal, Hard: L.BASE_SCALES.Hard };
const START_BEAT = 8;        // empty beats before the first item
const REST_BEATS = 8;        // empty beats between items, long enough to notice the break
const END_MARGIN_S = 1.5;    // keep the last note this far from the end of the audio
const EYE_DEFAULT_CM = 27;   // the tool's provisional eye height (L.HEAD.y)

// ---- arguments -----------------------------------------------------------
// the measured values: option -> key of the reach limits
const MEASURE_ARGS = { '--shoulder': 'shoulderY', '--side': 'side', '--diag-up': 'diagUp', '--top': 'top', '--diag-down': 'diagDown', '--bottom': 'bottom' };
function parseArgs(argv) {
  const args = { outDir: path.join(__dirname, '..', 'out'), phase: null, spread: 1, eye: EYE_DEFAULT_CM, only: null, measured: {} };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (MEASURE_ARGS[argv[i]]) {
      const v = Number(argv[++i]);
      if (!Number.isFinite(v)) { console.error(`${argv[i - 1]} must be a number (cm)`); process.exit(1); }
      args.measured[MEASURE_ARGS[argv[i - 1]]] = v;
    } else if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--phase') args.phase = Number(argv[++i]);
    else if (argv[i] === '--spread') args.spread = Number(argv[++i]);
    else if (argv[i] === '--eye') { args.eye = Number(argv[++i]); args.eyeGiven = true; }
    else if (argv[i] === '--only') args.only = argv[++i];
    else rest.push(argv[i]);
  }
  if (rest.length !== 1) {
    console.error('usage: node tools/make-trial.js <source.synth> [--out-dir dir] [--spread 1.0] [--phase ticks] [--eye cm] [--only name]' +
      ' [--shoulder cm] [--side cm] [--diag-up cm] [--top cm] [--diag-down cm] [--bottom cm]');
    process.exit(1);
  }
  args.source = rest[0];
  if (!(args.spread > 0)) { console.error('--spread must be a positive number'); process.exit(1); }
  if (!Number.isFinite(args.eye)) { console.error('--eye must be a number (cm)'); process.exit(1); }
  return args;
}

// ---- reading the source .synth -----------------------------------------------
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + csize);
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? Buffer.from(raw) : null;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// sample rate, channels and duration of an Ogg Vorbis file
function oggInfo(buf) {
  const id = buf.indexOf(Buffer.from('\x01vorbis', 'latin1'));
  const channels = buf[id + 11];
  const rate = buf.readUInt32LE(id + 12);
  const last = buf.lastIndexOf(Buffer.from('OggS'));
  const granule = Number(buf.readBigInt64LE(last + 6));
  return { rate, channels, duration: granule / rate };
}

// most common position inside the beat among the source notes = where its beats fall
function detectPhase(beatmap) {
  const counts = new Array(64).fill(0);
  for (const track of Object.values(beatmap.Track)) {
    for (const k of Object.keys(track)) counts[((Math.round(Number(k)) % 64) + 64) % 64]++;
  }
  return counts.indexOf(Math.max(...counts));
}

// ---- layout ------------------------------------------------------------------
/*
 * How every trial is built (the rule from the eye-level and simai trials on, now used for all):
 *  - one move to try = a set of SET_REPS plays with a short rest (SET_REST_BEATS) between,
 *    every other play mirrored, so the move can be learned before it is judged;
 *  - at most SETS_PER_FILE sets in one map; more are split into maps of about the same size,
 *    parts of the same trial (2-1, 2-2, ...). A control case goes in the same map as its cases.
 * The checks of the dictionary preview are run on every set and written in the cue sheet.
 * Trial 10 (reach) is a measurement, not moves to try, and keeps its own form.
 */
const SET_REPS = 3;
const SET_REST_BEATS = 2;
const SETS_PER_FILE = 5;
const SET_NOTE = `（${SET_REPS}回、2回目は左右反転、間に${SET_REST_BEATS}拍の休み）`;
// a set of a list of dictionary steps ({ move } / { pose, beats } / { body, beats })
function setOfSteps(label, steps) {
  const out = [];
  for (let i = 0; i < SET_REPS; i++) {
    if (i) out.push({ rest: SET_REST_BEATS });
    out.push(...steps.map((st) => ({ ...st, mirror: !!st.mirror !== (i % 2 === 1) })));
  }
  return { label: label + SET_NOTE, steps: out, checks: true };
}
const setOf = (m, groupName) => setOfSteps(`${m.name}　[${groupName[m.group]}]`, [{ move: m.id }]);
// the same, for a case built directly as { beats, R, L, B } (no dictionary move), with
// optional walls [{ beat, wall }]. check: a fixed text for the cue sheet in place of the
// preview's checks.
const mirrorTrack = (t) => ({ ...t, points: t.points.map(([b, x, y]) => [b, -x, y]), ...(t.pivot ? { pivot: [-t.pivot[0], t.pivot[1]] } : {}) });
const MIRROR_WALL = { right: 'left', left: 'right', angle_right: 'angle_left', angle_left: 'angle_right' };
function setOfEx(label, ex, { check, walls = [] } = {}) {
  const out = { beats: 0, R: [], L: [], B: [] }, outWalls = [];
  for (let i = 0; i < SET_REPS; i++) {
    if (i) out.beats += SET_REST_BEATS;
    const mir = i % 2 === 1;
    const src = mir ? { R: ex.L.map(mirrorTrack), L: ex.R.map(mirrorTrack), B: ex.B.map(mirrorTrack) } : ex;
    for (const h of ['R', 'L', 'B']) for (const t of src[h]) out[h].push({ ...t, points: t.points.map(([b, x, y]) => [b + out.beats, x, y]) });
    for (const w of walls) outWalls.push({ beat: w.beat + out.beats, wall: mir ? (MIRROR_WALL[w.wall] || w.wall) : w.wall });
    out.beats += ex.beats;
  }
  return { label: label + SET_NOTE, ex: out, walls: outWalls, check, checks: !check };
}
// the maps of one trial: at most SETS_PER_FILE sets a map, split into maps of about the same
// size, named trial-<number>-<key>-1, -2, ... (trial 2-1, 2-2, ...)
function splitFiles(number, key, title, note, items) {
  const parts = Math.ceil(items.length / SETS_PER_FILE), size = Math.ceil(items.length / parts);
  return Array.from({ length: parts }, (_, i) => {
    const many = parts > 1, k = i + 1;
    return {
      number, key, part: many ? k : undefined,
      file: `trial-${number}-${key}${many ? `-${k}` : ''}`,
      title: many ? `${title} ${k}` : title, note, items: items.slice(i * size, (i + 1) * size),
    };
  });
}

// the trials, in order of their numbers
function trialGroups(opts = {}) {
  const groups = [];
  const groupName = Object.fromEntries(D.groups.map((g) => [g.id, g.name]));
  const N = D.groups.length;
  const add = (number, key, title, note, items) => groups.push(...splitFiles(number, key, title, note, items));

  // 1. poses: from the ready pose to the pose
  add(1, 'poses', 'ポーズ', '「構え」→ ポーズ',
    D.poses.filter((p) => p.id !== 'neutral').map((p) => setOfSteps(p.name, [{ pose: 'neutral', beats: 2 }, { pose: p.id, beats: 2 }])));
  // 2-4. the moves, group by group (sets added later get their own trial)
  D.groups.forEach((g, i) => add(i + 2, g.id, g.name, g.desc,
    D.moves.filter((m) => m.group === g.id && !m.set).map((m) => setOf(m, groupName))));
  // 5. phrases
  add(N + 2, 'phrases', 'フレーズ', '8カウントのフレーズ', D.phrases.map((ph) => setOfSteps(ph.name, ph.steps)));
  // 6. walls. Rules from the first wall trial:
  //  - a wall always comes with notes (a map with only walls left seems to end there)
  //  - between two walls there is a hit that brings the body back (same-side walls in a
  //    row just keep the player leaning, with no movement)
  // A sequence is a list of { beat, body } (wall + hits on the far side), { beat, pose }
  // (hits) and { beat, wall } (a wall with nothing to hit).
  const sequence = (label, steps) => {
    const ex = { beats: Math.max(...steps.map((st) => st.beat)) + 1, R: [], L: [], B: [] }, walls = [];
    for (const st of steps) {
      let hit;
      if (st.body) { const b = D.bodyIndex[st.body]; hit = D.resolveMove(b); if (b.wall) walls.push({ beat: st.beat, wall: b.wall }); }
      else if (st.pose) hit = D.resolvePose(D.poseIndex[st.pose], !!st.mirror);
      else { walls.push({ beat: st.beat, wall: st.wall }); continue; }
      for (const h of ['R', 'L', 'B']) {
        for (const tr of hit[h]) ex[h].push({ ...tr, points: tr.points.map((p) => [p[0] + st.beat, p[1], p[2]]) });
      }
    }
    return setOfEx(label, ex, { walls });
  };
  const back = (beat, pose = 'neutral') => ({ beat, pose });
  // a wall kind whose dodge is not known yet: ready pose before and after, nothing at the wall
  const lookAt = (label, wall) => sequence(label, [back(0), { beat: 2, wall }, back(4)]);
  add(N + 3, 'walls', '壁', '壁を避けて打ち、構えに戻る。左右反転すると壁も反対側から来ます', [
    sequence('横の壁で反対へ傾けて打つ → 構えに戻る', [back(0), { beat: 2, body: 'lean_left' }, back(4)]),
    sequence('しゃがんで低く打つ → 立ってハイV', [back(0), { beat: 2, body: 'squat' }, back(4, 'high_v')]),
    sequence('左右の壁を交互に（ステップの代わり）', [back(0), { beat: 2, body: 'lean_left' }, { beat: 4, body: 'lean_right' }, back(6)]),
    sequence('左右の壁としゃがむ壁の組み合わせ',
      [back(0), { beat: 2, body: 'lean_left' }, back(4, 'high_v'), { beat: 6, body: 'squat' }, back(8, 'high_v'), { beat: 10, body: 'lean_right' }, back(12)]),
    lookAt('斜めの壁（種類2・4）※避け方の確認。前後は構え', 'angle_right'),
    lookAt('中央の壁（種類3）※見え方の確認。前後は構え', 'center'),
  ]);
  // 7. parts taken from para para lessons (short moves only, not their order)
  add(N + 4, 'lesson', 'パラパラのパーツ', 'パラパラの講習ページから拾った短い動き。黄色のレールあり',
    D.moves.filter((m) => m.set === 'lesson').map((m) => setOf(m, groupName)));
  // 8-9. candidates from the song pages and from the movement theory
  add(N + 5, 'parapara-parts', 'パラパラのパーツ2', '曲別ページから拾った動きを、試遊の決まりに合わせて直したもの',
    D.moves.filter((m) => m.set === 'parts2').map((m) => setOf(m, groupName)));
  add(N + 6, 'theory', '動きの考え方', 'ポイの両手の円、指揮の型、同じ円をタイミングだけ変えたもの（docs/movement-theory.md）',
    D.moves.filter((m) => m.set === 'candidate').map((m) => setOf(m, groupName)));
  // 10. reach (a measurement: its own form, see reachGroup)
  groups.push(reachGroup(N + 7));
  // 11. one-hand parts (each answered by the other hand) and the step units inside phrases
  add(N + 8, 'one-hand', '片手のパーツとステップ',
    '片手の動き（2回目は反対の手で答える）と、フレーズの中に入るステップ（左右に傾ける・しゃがんで伸びる）',
    D.moves.filter((m) => m.set === 'onehand').map((m) => setOf(m, groupName)).concat([
      setOfSteps('ステップ：左に傾けて、右に傾けて、構え', [{ body: 'lean_left', beats: 2 }, { body: 'lean_right', beats: 2 }, { pose: 'neutral', beats: 2 }]),
      setOfSteps('ステップ：しゃがんで、伸びてハイV', [{ body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }]),
    ]));
  // 12. types counted in simai charts (docs/simai-analysis.md)
  add(N + 9, 'simai', 'simai の型',
    'simai の譜面で数えた型から作った動き（docs/simai-analysis.md）。2回目は左右反転（風車とリレー回しは逆回り）',
    D.moves.filter((m) => m.set === 'simai').map((m) => setOf(m, groupName)));
  // 13. what is hard to see at eye height
  groups.push(...eyeFiles(N + 10, opts.eye == null ? EYE_DEFAULT_CM : opts.eye, opts.bpm || 120));
  // 14. parts read from a dance game's pictograms (set 'jdc', not implemented in the main
  // tool yet). A part that is not the same on both sides is answered by its mirror in the
  // same play (right, then left), the way the game dances them in pairs.
  // the both-hands double punch is tried inside the flows (trial 15). Trial 18 tried fixes for
  // two parts that were hard to read (up and out, side snap); none felt right and both are gone
  const jd = D.moves.filter((m) => m.set === 'jdc' && m.id !== 'jd_double_punch_both');
  const pair = (m) => setOfSteps(`${m.name}　[${groupName[m.group]}]`,
    m.L === 'mirror' || m.id === 'jd_robot' || m.id === 'jd_drop_turns'
      ? [{ move: m.id }] : [{ move: m.id }, { move: m.id, mirror: true }]);
  // the drop with a crouch wall: the hand ends low as the wall comes
  const getdown = () => {
    const ex = D.expandPhrase({ steps: [{ move: 'jd_getdown' }, { move: 'jd_getdown', mirror: true }] });
    return setOfEx('しゃがみながら片手を落とす（しゃがむ壁つき）　[なぞる系]', ex, { walls: [{ beat: 1, wall: 'crouch' }, { beat: 3, wall: 'crouch' }] });
  };
  add(N + 11, 'dance-game', 'ダンスゲームのパーツ（未実装）',
    'ダンスゲームのピクトグラムから読み取り、このゲームで表せると選んだ動き。左右で形が違うものは、右 → 左の順に1回ずつ',
    jd.map((m) => (m.id === 'jd_getdown' ? getdown() : pair(m))));
  // 15. flows: types of order seen there (never a song's order), built from the parts above
  add(N + 12, 'dance-game-flows', 'ダンスゲームの流れの型（未実装）',
    'パーツを前後でつなぐ型。弧・弧・決め／片手でやって両手でもう一度、決め／往復を重ねて大きく締める／ペアを続けて別のペアへ', [
      setOfSteps('弧・弧・決め（頭上の弧を右、左 → サボテン）',
        [{ move: 'jd_wipe_over' }, { move: 'jd_wipe_over', mirror: true }, { move: 'jd_cactus' }]),
      setOfSteps('片手でやって両手でもう一度、決め（2連続の突き上げ 右・左・両手 → ローV）',
        [{ move: 'jd_double_punch' }, { move: 'jd_double_punch', mirror: true }, { move: 'jd_double_punch_both' }, { pose: 'low_v', prep: true, beats: 2 }]),
      setOfSteps('往復を重ねて大きく締める（頭上で横へ振る×4 → 頭上から大きく下ろす）',
        [{ move: 'jd_wave_overhead' }, { move: 'jd_wave_overhead', mirror: true }, { move: 'jd_wave_overhead' }, { move: 'jd_wave_overhead', mirror: true }, { move: 'jd_big_drop' }]),
      setOfSteps('ペアを続けて別のペアへ（外回りの突き上げ 右左×2 → すくい上げ 右左×2）',
        [{ move: 'jd_overhead' }, { move: 'jd_overhead', mirror: true }, { move: 'jd_overhead' }, { move: 'jd_overhead', mirror: true },
         { move: 'jd_scoop_hip' }, { move: 'jd_scoop_hip', mirror: true }, { move: 'jd_scoop_hip' }, { move: 'jd_scoop_hip', mirror: true }]),
    ]);
  // 16-17. what is still to be checked before it goes into the main tool
  // (docs/choreography-theory.md chapter 7)
  groups.push(...checkGroups(N));
  return groups.map((g) => ({ ...g, number: g.part ? `${g.number}-${g.part}` : String(g.number) }));
}

// a play built by hand in body units (x for the hand given, not mirrored): parts
// { h, notes: [[t, x, y]...] } or { h, rail: [[t, x, y]...], interp }. Every rail ends with a
// note (dictionary rule 1), the way the dictionary's rail() does.
function exOf(parts, beats) {
  const ex = { R: [], L: [], B: [], walls: [] };
  let last = 0;
  for (const p of parts) {
    const pts = (p.rail || p.notes).map((q) => q.slice());
    last = Math.max(last, ...pts.map((q) => q[0]));
    if (p.rail) {
      ex[p.h].push({ kind: 'rail', interp: p.interp || 'linear', points: pts });
      ex[p.h].push({ kind: 'notes', points: [pts[pts.length - 1].slice()], endHit: true });
    } else ex[p.h].push({ kind: 'notes', points: pts });
  }
  ex.beats = beats || last + 1;
  return ex;
}
// a play moved later by dt beats
function shiftEx(ex, dt) {
  const out = { beats: ex.beats + dt, walls: [] };
  for (const h of ['R', 'L', 'B']) out[h] = ex[h].map((t) => ({ ...t, points: t.points.map(([b, x, y]) => [b + dt, x, y]) }));
  return out;
}
// two plays at once
function mergeEx(a, b) {
  const out = { beats: Math.max(a.beats, b.beats), walls: [] };
  for (const h of ['R', 'L', 'B']) out[h] = a[h].concat(b[h]);
  return out;
}
// retrograde (逆回し): the play from its end back to its start. A rail runs the other way and
// gets its end note at its new end.
function retroEx(ex) {
  const T = Math.max(...['R', 'L', 'B'].flatMap((h) => ex[h].flatMap((t) => t.points.map((q) => q[0]))));
  const out = { beats: ex.beats, walls: [] };
  for (const h of ['R', 'L', 'B']) {
    out[h] = [];
    for (const t of ex[h]) {
      if (t.endHit) continue;
      const pts = t.points.map(([b, x, y]) => [T - b, x, y]).reverse();
      const tr = { ...t, points: pts };
      if (t.pivot) tr.pivot = t.pivot.slice();
      out[h].push(tr);
      if (t.kind === 'rail') out[h].push({ kind: 'notes', points: [pts[pts.length - 1].slice()], endHit: true });
    }
  }
  return out;
}

function checkGroups(N) {
  const groups = [];
  const push = (number, key, title, note, items) => groups.push(...splitFiles(number, key, title, note, items));
  // 16. offbeats, swing and holds (ISTD: syncopation from the middle grades, stillness at the top)
  // spots: right / left hand up and out, side
  const RU = [0.7, 0.65], LU = [-0.7, 0.65], RS = [0.9, 0.15], LS = [-0.9, 0.15], RH = [0.8, 0.3], LH = [-0.8, 0.3];
  const at = (t, p) => [t, p[0], p[1]];
  // a count on the beat before the pattern, both hands at the chest, so the offbeats have a beat to be off
  const anchor = [{ h: 'R', notes: [[0, 0.3, -0.1]] }, { h: 'L', notes: [[0, -0.3, -0.1]] }];
  const hits = (times) => times.map((t, i) => ({ h: i % 2 ? 'L' : 'R', notes: [at(t, [RU, LU, RS, LS][i % 4])] }));
  const lowV = (t) => [{ h: 'R', notes: [[t, 0.7, -0.6]] }, { h: 'L', notes: [[t, -0.7, -0.6]] }];
  const ap = D.expandPhrase({ steps: [{ move: 'alt_punch_up' }] });
  push(N + 13, 'rhythm', 'リズム：裏拍・跳ね・止める（未実装）',
    '裏拍（拍の間）・跳ねるリズム・止まる線が Quest で読めるか、楽しいかを確かめます。裏拍の項目は、最初に胸の前で両手を1つ打ってから始まります（その1つが表拍）。比べる用の項目と同じ譜面に入れています', [
      setOfEx('表拍：右上・左上・右横・左横を1拍ずつ（比べる用）', exOf(anchor.concat(hits([1, 2, 3, 4])))),
      setOfEx('裏拍：同じ4つを半拍ずつ遅らせる', exOf(anchor.concat(hits([1.5, 2.5, 3.5, 4.5])))),
      setOfEx('表と裏を混ぜる（3・3・2：1拍目・2拍目の裏・4拍目・5拍目）', exOf(anchor.concat(hits([1, 2.5, 4, 5])))),
      setOfEx('決めを裏拍に（右上・左上のあと、半拍遅れて両手でローV）', exOf(anchor.concat(hits([1, 2]), lowV(3.5)))),
      setOfEx('辞書の動き「交互に突き上げる」を半拍遅らせる', mergeEx(exOf(anchor, 1), shiftEx(ap, 1.5))),
      setOfEx('まっすぐの8分：半拍ごとに右・左（比べる用）', exOf(hits([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]))),
      setOfEx('跳ねる8分（スウィング）：拍の頭と、拍の3分の2の所', exOf(hits([0, 2 / 3, 1, 5 / 3, 2, 8 / 3, 3, 11 / 3]))),
      // held at shoulder height: a hold at eye height breaks rule 6 (no rails at eye height)
      setOfEx('打つだけ：右の肩の高さ、2拍後に左（比べる用）', exOf([{ h: 'R', notes: [at(0, RH)] }, { h: 'L', notes: [at(2, LH)] }], 5)),
      setOfEx('打って止める：右の肩の高さを打って2拍そこに留まる線、次に左で同じ', exOf([{ h: 'R', rail: [at(0, RH), at(2, RH)] }, { h: 'L', rail: [at(2, LH), at(4, LH)] }])),
      setOfEx('決めで止まる：右横・左横のあと、両手のハイVで2拍留まる線',
        exOf([{ h: 'R', notes: [at(0, RS)] }, { h: 'L', notes: [at(1, LS)] }, { h: 'R', rail: [[2, 0.75, 0.85], [4, 0.75, 0.85]] }, { h: 'L', rail: [[2, -0.75, 0.85], [4, -0.75, 0.85]] }])),
    ]);
  // 17. ways to change a move (B.C. curriculum: retrograde, theme and variation)
  const scoop = D.expandPhrase({ steps: [{ move: 'scoop' }] });
  push(N + 14, 'variations', '動きを変える手：逆回し・主題と変奏（未実装）',
    '逆回し（動きを終わりから始まりへたどる）と、主題と変奏（同じ動きを大きさを変えてくり返す）。どちらも組み立てに入れる前に、読めるか・面白いかを確かめます', [
      setOfSteps('すくい上げる（比べる用）', [{ move: 'scoop' }]),
      setOfEx('すくい上げるの逆回し（頭上から外を回って下へ）', retroEx(scoop)),
      setOfEx('斜め上に突き出すの逆回し（斜め上から胸へ引く）', retroEx(D.expandPhrase({ steps: [{ move: 'diag_punch' }] }))),
      setOfSteps('主題と変奏：斜め上に突き出すを小 → 中 → 大', [{ move: 'diag_punch', size: 0.6 }, { move: 'diag_punch', size: 0.8 }, { move: 'diag_punch' }]),
      setOfSteps('主題と変奏：交互に突き上げるを小 → 大', [{ move: 'alt_punch_up', size: 0.7 }, { move: 'alt_punch_up' }]),
    ]);
  return groups;
}

// Reach test: both hands go out from the ready spot to a target, back, and to the next
// target a step farther, 6 steps per direction. The player notes the last target that was
// still comfortable. Positions are in cm from the body center (the same measure as the
// tool's side / top / bottom limits), the same for every difficulty.
const REACH_HOME = [20, -15];                    // cm: the ready spot of the right hand
const REACH_DIRS = [
  { name: '真横', at: (d) => [d, 0], steps: [60, 75, 90, 105, 120, 135], measure: '横' },
  { name: '斜め上', at: (d) => [d * 0.71, d * 0.71], steps: [50, 65, 80, 95, 110, 125], measure: '斜め' },
  { name: '真上（肩幅で）', at: (d) => [25, d], steps: [30, 45, 60, 75, 90, 105], measure: '上' },
  { name: '斜め下', at: (d) => [d * 0.71, -d * 0.71], steps: [40, 55, 70, 85, 100, 115], measure: '斜め' },
  { name: '真下（肩幅で）', at: (d) => [25, -d], steps: [30, 45, 60, 75, 90, 105], measure: '下' },
];
const REACH_STEP_BEATS = 2;                       // home -> target -> home, 2 beats each
function reachGroup(number) {
  const g = (cm) => cm / (L.GRID_M * 100);        // cm -> grid units (used with scale 1)
  const items = REACH_DIRS.map((dir) => {
    const R = [[0, g(REACH_HOME[0]), g(REACH_HOME[1])]];
    dir.steps.forEach((d, i) => {
      const [x, y] = dir.at(d);
      const t = (2 * i + 1) * REACH_STEP_BEATS;
      R.push([t, g(x), g(y)], [t + REACH_STEP_BEATS, g(REACH_HOME[0]), g(REACH_HOME[1])]);
    });
    const Lp = R.map(([t, x, y]) => [t, -x, y]);
    const beats = R[R.length - 1][0] + 1;
    const where = dir.steps.map((d) => { const [x, y] = dir.at(d); return dir.measure === '斜め' ? `${Math.round(x)}/${Math.round(y)}` : `${Math.abs(dir.measure === '横' ? x : y)}`; });
    return {
      label: `${dir.name}：${where.join('・')} cm` + (dir.measure === '斜め' ? '（横/縦）' : ''),
      ex: { beats, R: [{ kind: 'notes', points: R }], L: [{ kind: 'notes', points: Lp }], B: [] },
    };
  });
  return {
    number, key: 'reach', file: `trial-${number}-reach`, title: '届く距離の測定', absolute: true,
    note: '両手を構えの位置から外へ出し、戻ってから少し遠くへ。1方向に6段階で、ノーツは2拍ごと（構え → 1番目 → 構え → 2番目 …）。' +
      '「何番目まで楽に届いたか」を方向ごとに数えてください。距離は体の中心からで、ツールの「横・上・下の上限」と同じ測り方です。難易度による違いはありません。',
    items,
  };
}

// The names inside the maps are in English: Synth Riders shows little Japanese (and
// garbles brackets such as 【】). Keyed by the trial's key; a part adds its number.
const ENGLISH_TITLES = {
  poses: 'Poses', hit: 'Hit Moves', circle: 'Circle Moves', trace: 'Trace Moves', phrases: 'Phrases',
  walls: 'Walls', lesson: 'Para Para Parts', 'parapara-parts': 'Para Para Parts 2', theory: 'Movement Theory',
  reach: 'Reach', 'one-hand': 'One-Hand Parts and Steps', simai: 'Ring Patterns', 'eye-level': 'Eye Level',
  'dance-game': 'Dance Game Parts', 'dance-game-flows': 'Dance Game Flows',
  rhythm: 'Offbeat Swing Hold', variations: 'Retrograde and Variation',
};
function englishTitle(group) {
  const title = ENGLISH_TITLES[group.key];
  if (!title) throw new Error(`no English title for ${group.file}`);
  return group.part ? `${title} ${group.part}` : title;
}

/*
 * Eye-level trial: what is hard to see at eye height. The rule so far (dictionary rule 6)
 * bans every rail that stays mostly at eye height; the guess to check is that only rails
 * that go back and forth there are a problem (the line of sight flattens every sideways
 * path at eye height onto one line, so the way out and the way back lie on top of each
 * other), while a rail that goes one way, single notes, and paths that cross the eye
 * height are fine. Notes at eye height one after another may be hard to see as well, so
 * runs of 1, 2, 4 and 8 are compared. Each case has a control at chest height, in the
 * same map as the cases it is compared with.
 * Built the way of the newer trials: every case is a set of three plays (see setOfEx),
 * at most SETS_PER_FILE sets a map, so the trial is three maps (13-1, 13-2, 13-3).
 * Positions are cm from the body center, the same in every difficulty.
 */
function eyeFiles(number, eyeCm, bpm) {
  const g = (cm) => cm / (L.GRID_M * 100);
  const E = eyeCm, C = 0;                          // eye height, chest height (the body center)
  const scale = { x: 1, y: 1, dy: 0, eye: g(E) };
  // parts: { h, rail: [[t, x, y]...], interp } or { h, notes: [[t, x, y]...] }; x is for the
  // right hand and mirrored for the left. Every rail ends with a note (dictionary rule 1).
  // One play of the case; setOfEx repeats it.
  const build = (label, parts) => {
    const ex = { R: [], L: [], B: [] };
    let last = 0;
    for (const p of parts) {
      const s = p.h === 'L' ? -1 : 1;
      const pts = (p.rail || p.notes).map(([t, x, y]) => [t, g(s * x), g(y)]);
      last = Math.max(last, ...pts.map((q) => q[0]));
      if (p.rail) {
        ex[p.h].push({ kind: 'rail', interp: p.interp || 'linear', points: pts });
        ex[p.h].push({ kind: 'notes', points: [pts[pts.length - 1].slice()], endHit: true });
      } else ex[p.h].push({ kind: 'notes', points: pts });
    }
    ex.beats = last + 1;
    const m = L.measure(ex, scale, bpm);
    const check = [m.eye ? '目の高さのレールあり' : null, m.head ? '頭の前' : null, m.gap ? '両手が近い' : null].filter(Boolean);
    return setOfEx(label, ex, { check: check.length ? `今のチェック：${check.join('・')}` : '今のチェック：通る' });
  };
  const wave = (y) => [[0, 30, y], [1, 70, y], [2, 30, y], [3, 70, y], [4, 30, y]];
  // notes, one a beat, the hands taking turns; heights: 'E' (eye) or 'C' (chest). Each hand
  // moves between 40 and 60 cm so no spot is hit twice in a row.
  const run = (label, heights) => build(label, ['R', 'L'].map((h, k) => ({
    h, notes: heights.map((y, i) => [i, [40, 60][Math.floor(i / 2) % 2], y === 'E' ? E : C]).filter((_, i) => i % 2 === k),
  })));
  const note = `目の高さ（体の中心から ${E}cm）で、何が見えにくいかを確かめます。胸の高さは ${C}cm。` +
    'どの項目も3回（2回目は左右反転、間に2拍の休み）。レールの終わりには必ずノーツがあります。' +
    '項目ごとに「見やすい／少し見にくい／見えない」を覚えてください。難易度による違いはありません。';
  return [
    { part: 1, key: 'eye-level-1', title: '目の高さ 1：往復と一方向のレール',
      note: note + '①が見えにくくなければ、目の高さの値がずれています（calibration/eye-check.synth で測って --eye で直す）。',
      items: [
        build('レール：目の高さで左右に往復（基準。見えにくいはず）', [{ h: 'R', interp: 'smooth', rail: wave(E) }]),
        build('レール：同じ往復を胸の高さで（比べる用）', [{ h: 'R', interp: 'smooth', rail: wave(C) }]),
        build('レール：目の高さで外へ一方向（2拍）', [{ h: 'R', rail: [[0, 25, E], [2, 80, E]] }]),
        build('レール：目の高さで内へ一方向（2拍）', [{ h: 'R', rail: [[0, 80, E], [2, 25, E]] }]),
        build('レール：目の高さで外へ一方向・速め（1拍）', [{ h: 'R', rail: [[0, 25, E], [1, 80, E]] }]),
      ] },
    { part: 2, key: 'eye-level-2', title: '目の高さ 2：両手・通り抜け・戻り道',
      note,
      items: [
        build('レール：目の高さで両手を同時に外へ（2拍）', ['R', 'L'].map((h) => ({ h, rail: [[0, 25, E], [2, 80, E]] }))),
        build('レール：同じく両手を同時に外へ、胸の高さで（比べる用）', ['R', 'L'].map((h) => ({ h, rail: [[0, 25, C], [2, 80, C]] }))),
        build('レール：下から上へ目の高さを通り抜ける（2拍）', [{ h: 'R', rail: [[0, 45, E - 40], [2, 45, E + 35]] }]),
        build('レール：目の高さで外へ、胸の高さで内へ戻る', [{ h: 'R', rail: [[0, 25, E], [2, 80, E]] }, { h: 'R', rail: [[3, 80, C], [5, 25, C]] }]),
      ] },
    { part: 3, key: 'eye-level-3', title: '目の高さ 3：ノーツの続き方',
      note: note + 'ノーツは1拍ごとに左右交互です。',
      items: [
        run('ノーツ：目の高さが1つ（胸・胸・目・胸）', ['C', 'C', 'E', 'C']),
        run('ノーツ：目の高さが2つ続く', ['C', 'E', 'E', 'C']),
        run('ノーツ：目の高さが4つ続く', ['C', 'E', 'E', 'E', 'E', 'C']),
        run('ノーツ：目の高さが8つ続く', ['C', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'C']),
        run('ノーツ：同じ並びを胸の高さで8つ（比べる用）', ['C', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C']),
      ] },
  ].map((f) => ({ number, key: 'eye-level', file: `trial-${number}-${f.key}`, part: f.part, title: f.title, note: f.note, absolute: true, items: f.items }));
}

function buildTimeline(group) {
  const items = [];
  let beat = START_BEAT;
  for (const it of group.items) {
    const ex = it.ex || D.expandPhrase({ steps: it.steps });
    items.push({ label: it.label, check: it.check, startBeat: beat, ex, walls: it.walls || ex.walls || [] });
    beat += ex.beats + REST_BEATS;
  }
  return { items, lastBeat: beat - REST_BEATS };
}

function checkWalls(objects, label) {
  const problems = L.checkWalls(objects);
  if (problems.length) throw new Error(`${label}:\n  ${problems.join('\n  ')}`);
}
const toObjects = L.toObjects;

const mmss = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';

// ---- main --------------------------------------------------------------------
function main() {
  const args = parseArgs(process.argv.slice(2));
  const src = readZip(fs.readFileSync(args.source));
  const beatmap = JSON.parse(src['beatmap.meta.bin'].toString('utf8').replace(/^\uFEFF/, ''));
  const audio = src[beatmap.AudioName];
  if (!audio) throw new Error(`audio ${beatmap.AudioName} not found in the source`);
  const cover = src[beatmap.Artwork] || null;
  const info = oggInfo(audio);
  const bpm = beatmap.BPM;
  const phaseTick = Number.isFinite(args.phase) ? args.phase : detectPhase(beatmap);
  const sec = (beat) => (phaseTick / 64 + beat) * 60 / bpm;
  fs.mkdirSync(args.outDir, { recursive: true });
  // the reach limits: the main tool's defaults (L.REACH_DEFAULTS), or the player's measured
  // values with the size and height the main tool's "fit" gives them. Notes beyond the
  // limits are pulled in toward the shoulder. The eye height goes into the checks.
  const measured = Object.keys(args.measured).length > 0;
  // the eye goes in too: a shoulder not measured is then inferred from it (and the other way round)
  const fitted = measured ? K.fit(Object.assign({}, args.measured, args.eyeGiven ? { eye: args.eye } : {})) : null;
  const limits = measured ? { ...L.REACH_DEFAULTS, ...fitted.limits } : L.REACH_DEFAULTS;
  // with a measured shoulder, an arm out to the side goes to it (DanceDictionary.gridY)
  const adjust = measured ? { spread: fitted.adjust.spread / 100, height: fitted.adjust.height / 100, lift: fitted.adjust.lift, shoulder: fitted.limits.shoulderY } : {};
  // the eye for the checks: measured, or else inferred from the shoulder (trial 13 keeps --eye)
  const checkEye = args.eyeGiven || !(fitted && fitted.guessed.eye) ? args.eye : fitted.eye;
  const SCALES = Object.fromEntries(Object.entries(BASE_SCALES).map(([d, s]) => {
    const pl = L.placement({ x: s.x * args.spread, y: s.y * args.spread }, adjust, limits);
    const scale = L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, limits);
    if (checkEye !== EYE_DEFAULT_CM) scale.eye = L.cm(checkEye);
    return [d, scale];
  }));
  const sh = L.shoulderOf(limits);

  const sheet = [
    '# 試作譜面の進行表', '',
    `- 音源：${beatmap.Name}（${beatmap.AudioName}、${mmss(info.duration)}）。BPM ${bpm}`,
    `- 広げ方（--spread）：${args.spread}`,
    measured
      ? '- 遊ぶ人の測定の結果（体の中心から）：' + Object.entries(args.measured).map(([k, v]) => `${{ shoulderY: '肩の高さ', side: '横', top: '上', bottom: '下', diagUp: '斜め上', diagDown: '斜め下' }[k]} ${v}cm`).join('、') +
        `。本体の「この結果で合わせる」と同じく、広さ ${fitted.adjust.spread}%・縦の広さ ${fitted.adjust.height}%・高さ ${fitted.adjust.lift > 0 ? '+' : ''}${fitted.adjust.lift}cm にしています` +
        (fitted.notes.length ? `（${fitted.notes.join('。')}）` : '')
      : '- 遊ぶ人の測定の結果：なし（最初に測った人の値）',
    '- 届く範囲の上限（体の中心から）：' + Object.entries({ side: '横', top: '上', bottom: '下', diagUp: '斜め上', diagDown: '斜め下' }).map(([k, name]) => `${name} ${limits[k]}cm`).join('、') +
      `。肩は左右 ${Math.round(sh.x)}cm・高さ ${sh.y > 0 ? '+' : ''}${Math.round(sh.y)}cm、腕は ${Math.round(sh.r)}cm。外に出るノーツは寄せています（試作10・13を除く）`,
    `- 目の高さ：${checkEye}cm` + (args.eyeGiven || !(fitted && fitted.guessed.eye) ? '（試作13の位置と、チェックの「目の高さのレール」に使います）' : `（肩から推測。チェックの「目の高さのレール」に使います。試作13の位置は ${args.eye}cm のまま）`),
    '- 難易度ごとの広さ（体の中心から、横×縦の最大）：' + Object.entries(SCALES).map(([d, s]) => `${d} ${Math.round(s.x * 13.65)}×${Math.round(s.y * 13.65)}cm`).join('、') + '（配置は同じで、広さだけが違います）',
    `- 項目と項目の間は ${REST_BEATS} 拍（約${(REST_BEATS * 60 / bpm).toFixed(1)}秒）空いています。何番目かを数えると特定しやすいです。`,
  ];

  for (const group of trialGroups({ eye: args.eye, bpm })) {
    if (args.only && !group.file.includes(args.only)) continue;
    const { items, lastBeat } = buildTimeline(group);
    // the preview's checks, at every difficulty's reach (sets built with setOf)
    for (const it of items) {
      if (!group.items.find((g) => g.label === it.label && g.checks)) continue;
      const found = new Set();
      let vmax = 0;
      for (const scale of Object.values(SCALES)) {
        const m = L.measure(it.ex, scale, bpm);
        if (m.head) found.add('頭の前');
        if (m.eye) found.add('目の高さのレール');
        if (m.gap) found.add('両手が近い');
        if (m.fast) found.add('速すぎる');
        vmax = Math.max(vmax, m.vmax);
      }
      it.check = `チェック：${found.size ? [...found].join('・') : '通る'}、手の速さ最大 ${vmax.toFixed(1)} m/秒`;
    }
    if (sec(lastBeat) > info.duration - END_MARGIN_S) {
      throw new Error(`${group.title}: needs ${mmss(sec(lastBeat))} but the audio is only ${mmss(info.duration)}`);
    }
    const difficulties = {};
    for (const [d, scale] of Object.entries(SCALES)) {
      // absolute: positions are already grid units, the same for every difficulty
      difficulties[d] = toObjects(items, group.absolute ? { x: 1, y: 1, dy: 0 } : scale, phaseTick);
      checkWalls(difficulties[d], `${group.title} ${d}`);
    }
    const meta = {
      name: `Trial ${group.number} - ${englishTitle(group)}`,
      artist: 'Dance Workshop',
      mapper: 'SynthRiders Dance Workshop',
      bpm,
      audioName: beatmap.AudioName,
      audioRate: info.rate,
      audioChannels: info.channels,
      coverName: cover ? beatmap.Artwork : '',
      coverBase64: cover ? cover.toString('base64') : '',
    };
    const zip = W.buildSynth({
      meta, difficulties, audio, cover, durationSeconds: info.duration,
      deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }),
    });
    const out = path.join(args.outDir, `${group.file}.synth`);
    fs.writeFileSync(out, zip);
    console.log(`wrote ${out}: ${items.length} items, ends at ${mmss(sec(lastBeat))}, ${difficulties.Normal.length} objects`);

    sheet.push('', `## 試作${group.number}：${group.title}（${group.file}.synth、ゲーム内では「${meta.name}」）`, '', group.note, '',
      '| 番号 | 時刻 | 内容 |', '|---|---|---|',
      ...items.map((it, i) => `| ${CIRCLED[i] || i + 1} | ${mmss(sec(it.startBeat))} | ${it.label}${it.check ? `（${it.check}）` : ''} |`),
      `| | ${mmss(sec(lastBeat))} | 終わり |`);
  }
  // with --only, a cue sheet of its own, so the full one is not overwritten
  const cuePath = path.join(args.outDir, args.only ? `trial-cuesheet-${args.only}.md` : 'trial-cuesheet.md');
  fs.writeFileSync(cuePath, sheet.join('\n') + '\n');
  console.log(`wrote ${cuePath}`);
}

main();
