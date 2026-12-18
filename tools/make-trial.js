#!/usr/bin/env node
/*
 * Builds trial .synth files that play every pose, move and phrase of the dance
 * dictionary, to check reach and comfort on Quest. One short file per group
 * (poses, each move group, phrases, walls), so it is easy to tell what is playing.
 * No music analysis: the BPM and beat position are borrowed from an existing .synth.
 *
 *   node tools/make-trial.js <source.synth> [--out-dir out] [--spread 1.0] [--phase <ticks>]
 *                            [--eye <cm>] [--only <name>]
 *
 * --spread multiplies every distance (how far apart the notes are), e.g. 1.2 = 20% wider.
 * --eye    the eye height in cm from the body center, for the eye-level trial (default 27,
 *          the tool's provisional value; calibration/eye-check.synth finds the real one).
 * --only   build only the trial files whose name contains this, e.g. --only eye-level.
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

// Reach per difficulty, before --spread (shared with the main tool; Expert is not used here).
const BASE_SCALES = { Easy: L.BASE_SCALES.Easy, Normal: L.BASE_SCALES.Normal, Hard: L.BASE_SCALES.Hard };
const START_BEAT = 8;        // empty beats before the first item
const REST_BEATS = 8;        // empty beats between items, long enough to notice the break
const END_MARGIN_S = 1.5;    // keep the last note this far from the end of the audio
const EYE_DEFAULT_CM = 27;   // the tool's provisional eye height (L.HEAD.y)

// ---- arguments -----------------------------------------------------------
function parseArgs(argv) {
  const args = { outDir: path.join(__dirname, '..', 'out'), phase: null, spread: 1, eye: EYE_DEFAULT_CM, only: null };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--phase') args.phase = Number(argv[++i]);
    else if (argv[i] === '--spread') args.spread = Number(argv[++i]);
    else if (argv[i] === '--eye') args.eye = Number(argv[++i]);
    else if (argv[i] === '--only') args.only = argv[++i];
    else rest.push(argv[i]);
  }
  if (rest.length !== 1) {
    console.error('usage: node tools/make-trial.js <source.synth> [--out-dir dir] [--spread 1.0] [--phase ticks] [--eye cm] [--only name]');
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
const nameOf = (step) => (step.pose ? D.poseIndex[step.pose].name : D.moveIndex[step.move].name) + (step.mirror ? '（左右反転）' : '');

// one trial file per group; every item is about 8 beats with a long rest after it
function trialGroups(opts = {}) {
  const groups = [];

  // poses: back to the ready pose between hits, so no spot repeats
  const poseItems = [];
  for (const p of D.poses) {
    if (p.id === 'neutral') continue;
    for (const mirror of (p.L !== 'mirror' && !p.B) ? [false, true] : [false]) {
      const hit = { pose: p.id, beats: 2, mirror };
      poseItems.push({ label: nameOf(hit), steps: [{ pose: 'neutral', beats: 2 }, hit, { pose: 'neutral', beats: 2 }, hit] });
    }
  }
  groups.push({ file: 'trial-1-poses', title: 'ポーズ', note: '「構え」→ ポーズ → 「構え」→ ポーズ', items: poseItems });

  // moves, group by group, each repeated to fill 8 beats (sets added later get their own file)
  const repeatTo8 = (m) => {
    const reps = Math.max(1, Math.round(8 / m.beats));
    return { label: `${m.name}（${reps}回）`, steps: Array.from({ length: reps }, () => ({ move: m.id })) };
  };
  D.groups.forEach((g, i) => {
    const items = D.moves.filter((m) => m.group === g.id && !m.set).map(repeatTo8);
    groups.push({ file: `trial-${i + 2}-${g.id}`, title: g.name, note: g.desc, items });
  });

  // phrases, then the same phrase mirrored
  groups.push({
    file: `trial-${D.groups.length + 2}-phrases`, title: 'フレーズ', note: '同じフレーズを2回。2回目は左右反転',
    items: D.phrases.map((ph) => ({ label: ph.name, steps: ph.steps.concat(ph.steps.map((st) => ({ ...st, mirror: !st.mirror }))) })),
  });
  // walls. Rules from the first wall trial:
  //  - a wall always comes with notes (a map with only walls left seems to end there)
  //  - between two walls there is a hit that brings the body back (same-side walls in a
  //    row just keep the player leaning, with no movement)
  // A sequence is a list of { beat, body } (wall + hits on the far side) and { beat, pose } (hits).
  const sequence = (label, steps) => {
    const beats = Math.max(...steps.map((st) => st.beat)) + 1;
    const ex = { beats, R: [], L: [], B: [] }, walls = [];
    for (const st of steps) {
      let hit;
      if (st.body) { const b = D.bodyIndex[st.body]; hit = D.resolveMove(b); if (b.wall) walls.push({ beat: st.beat, wall: b.wall }); }
      else if (st.pose) hit = D.resolvePose(D.poseIndex[st.pose], !!st.mirror);
      else { walls.push({ beat: st.beat, wall: st.wall }); continue; }
      for (const h of ['R', 'L', 'B']) {
        for (const tr of hit[h]) ex[h].push({ ...tr, points: tr.points.map((p) => [p[0] + st.beat, p[1], p[2]]) });
      }
    }
    return { label, ex, walls };
  };
  const back = (beat, pose = 'neutral') => ({ beat, pose });
  // a wall kind whose dodge is not known yet: ready pose before and after, nothing at the wall
  const lookAt = (label, wall) => sequence(label, [back(0), { beat: 2, wall }, back(4)]);
  groups.push({
    file: `trial-${D.groups.length + 3}-walls`, title: '壁', note: '壁を避けて打ち、構えに戻ってまた避ける',
    items: [
      sequence('右の壁で左へ傾けて打つ → 構えに戻る ×2',
        [back(0), { beat: 2, body: 'lean_left' }, back(4), { beat: 6, body: 'lean_left' }, back(8)]),
      sequence('左の壁で右へ傾けて打つ → 構えに戻る ×2',
        [back(0), { beat: 2, body: 'lean_right' }, back(4), { beat: 6, body: 'lean_right' }, back(8)]),
      sequence('しゃがんで低く打つ → 立ってハイV ×2',
        [back(0), { beat: 2, body: 'squat' }, back(4, 'high_v'), { beat: 6, body: 'squat' }, back(8, 'high_v')]),
      sequence('左右の壁を交互に（ステップの代わり）',
        [back(0), { beat: 2, body: 'lean_left' }, { beat: 4, body: 'lean_right' }, { beat: 6, body: 'lean_left' }, { beat: 8, body: 'lean_right' }, back(10)]),
      sequence('左右の壁としゃがむ壁の組み合わせ',
        [back(0), { beat: 2, body: 'lean_left' }, back(4, 'high_v'), { beat: 6, body: 'squat' }, back(8, 'high_v'), { beat: 10, body: 'lean_right' }, back(12)]),
      lookAt('斜めの壁・右（種類2）※避け方の確認。前後は構え', 'angle_right'),
      lookAt('中央の壁（種類3）※見え方の確認。前後は構え', 'center'),
      lookAt('斜めの壁・左（種類4）※避け方の確認。前後は構え', 'angle_left'),
    ],
  });
  // parts taken from para para lessons (short moves only, not their order)
  const groupName = Object.fromEntries(D.groups.map((g) => [g.id, g.name]));
  groups.push({
    file: `trial-${D.groups.length + 4}-lesson`, title: 'パラパラのパーツ', note: 'パラパラの講習ページから拾った短い動き。黄色のレールあり',
    items: D.moves.filter((m) => m.set === 'lesson').map((m) => {
      const it = repeatTo8(m);
      return { ...it, label: `${it.label}　[${groupName[m.group]}]` };
    }),
  });
  // candidates: each move, then the same move mirrored ("then the same on the left"),
  // the way the main tool uses them
  const withMirror = (m) => {
    const reps = Math.max(1, Math.round(8 / m.beats));
    const steps = Array.from({ length: reps }, (_, i) => ({ move: m.id, mirror: i % 2 === 1 }));
    return { label: `${m.name}${reps > 1 ? `（左右交互に${reps}回）` : ''}　[${groupName[m.group]}]`, steps };
  };
  const candidates = D.moves.filter((m) => m.set === 'candidate' || m.set === 'parts2');
  groups.push({
    file: `trial-${D.groups.length + 5}-parapara-parts`, title: 'パラパラのパーツ2',
    note: '曲別ページから拾った動きを、試遊の決まりに合わせて直したもの。右でやったら左で反対',
    items: candidates.filter((m) => m.set === 'parts2').map(withMirror),
  });
  groups.push({
    file: `trial-${D.groups.length + 6}-theory`, title: '動きの考え方',
    note: 'ポイの両手の円、指揮の型、同じ円をタイミングだけ変えたもの（docs/movement-theory.md）',
    items: candidates.filter((m) => m.set === 'candidate').map(withMirror),
  });
  groups.push(reachGroup(D.groups.length + 7));
  // one-hand parts (each answered by the other hand) and the step units inside phrases
  groups.push({
    file: `trial-${D.groups.length + 8}-one-hand`, title: '片手のパーツとステップ',
    note: '片手の動き（右でやったら左で答える）と、フレーズの中に入るステップ（左右に傾ける・しゃがんで伸びる）',
    items: D.moves.filter((m) => m.set === 'onehand').map(withMirror).concat([
      { label: 'ステップ：左に傾けて、右に傾ける（2回）', steps: [{ body: 'lean_left', beats: 2 }, { body: 'lean_right', beats: 2 }, { body: 'lean_left', beats: 2 }, { body: 'lean_right', beats: 2 }] },
      { label: 'ステップ：しゃがんで、伸びてハイV（2回）', steps: [{ body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }, { body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }] },
    ]),
  });
  groups.push(...eyeFiles(D.groups.length + 9, opts.eye == null ? EYE_DEFAULT_CM : opts.eye, opts.bpm || 120));
  // types counted in simai charts (docs/simai-analysis.md), in sets of three
  groups.push(...setFiles(D.groups.length + 10, 'simai', 'simai の型',
    'simai の譜面で数えた型から作った動き（docs/simai-analysis.md）。右でやったら左で反対（風車とリレー回しは逆回りに戻る）',
    D.moves.filter((m) => m.set === 'simai'), groupName));
  // the trial number comes from the file name; a trial split into several maps (part) is
  // numbered 12-1, 12-2, ...
  return groups.map((g) => {
    const n = Number(g.file.match(/^trial-(\d+)-/)[1]);
    return { ...g, number: g.part ? `${n}-${g.part}` : String(n) };
  });
}

/*
 * The way trials are built from trial 12 on (trials 1-11 were played before this rule):
 *  - one move to try = a set of SET_REPS plays with a short rest (SET_REST_BEATS) between,
 *    every other play mirrored, so the move can be learned before it is judged;
 *  - at most SETS_PER_FILE sets in one map; more moves are split into further maps, parts of
 *    the same trial (12-1, 12-2, ...). A control case goes in the same map as its cases.
 * The checks of the dictionary preview are run on every set and written in the cue sheet.
 */
const SET_REPS = 3;
const SET_REST_BEATS = 2;
const SETS_PER_FILE = 5;
function setOf(m, groupName) {
  const steps = [];
  for (let i = 0; i < SET_REPS; i++) {
    if (i) steps.push({ rest: SET_REST_BEATS });
    steps.push({ move: m.id, mirror: i % 2 === 1 });
  }
  return { label: `${m.name}（${SET_REPS}回、2回目は左右反転、間に${SET_REST_BEATS}拍の休み）　[${groupName[m.group]}]`, steps, checks: true };
}
// the same, for a case built directly as { beats, R, L, B } (no dictionary move)
const mirrorTrack = (t) => ({ ...t, points: t.points.map(([b, x, y]) => [b, -x, y]), ...(t.pivot ? { pivot: [-t.pivot[0], t.pivot[1]] } : {}) });
function setOfEx(label, ex, check) {
  const out = { beats: 0, R: [], L: [], B: [] };
  for (let i = 0; i < SET_REPS; i++) {
    if (i) out.beats += SET_REST_BEATS;
    const mir = i % 2 === 1;
    const src = mir ? { R: ex.L.map(mirrorTrack), L: ex.R.map(mirrorTrack), B: ex.B.map(mirrorTrack) } : ex;
    for (const h of ['R', 'L', 'B']) for (const t of src[h]) out[h].push({ ...t, points: t.points.map(([b, x, y]) => [b + out.beats, x, y]) });
    out.beats += ex.beats;
  }
  return { label: `${label}（${SET_REPS}回、2回目は左右反転、間に${SET_REST_BEATS}拍の休み）`, ex: out, check };
}
// number: the trial number; when there are more sets than SETS_PER_FILE the maps are parts
// of the same trial, named <key>-1, <key>-2, ... (trial 13-1, 13-2, ...)
function setFiles(number, key, title, note, moves, groupName) {
  const files = [];
  for (let i = 0; i < moves.length; i += SETS_PER_FILE) {
    const k = files.length + 1;
    const many = moves.length > SETS_PER_FILE;
    files.push({
      file: `trial-${number}-${key}${many ? `-${k}` : ''}`,
      part: many ? k : undefined,
      title: many ? `${title} ${k}` : title,
      note,
      items: moves.slice(i, i + SETS_PER_FILE).map((m) => setOf(m, groupName)),
    });
  }
  return files;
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
    file: `trial-${number}-reach`, title: '届く距離の測定', absolute: true,
    note: '両手を構えの位置から外へ出し、戻ってから少し遠くへ。1方向に6段階で、ノーツは2拍ごと（構え → 1番目 → 構え → 2番目 …）。' +
      '「何番目まで楽に届いたか」を方向ごとに数えてください。距離は体の中心からで、ツールの「横・上・下の上限」と同じ測り方です。難易度による違いはありません。',
    items,
  };
}

// The names inside the maps are in English: Synth Riders shows little Japanese (and
// garbles brackets such as 【】). Keyed by the end of the file name.
const ENGLISH_TITLES = {
  poses: 'Poses', hit: 'Hit Moves', circle: 'Circle Moves', trace: 'Trace Moves', phrases: 'Phrases',
  walls: 'Walls', lesson: 'Para Para Parts', 'parapara-parts': 'Para Para Parts 2', theory: 'Movement Theory',
  reach: 'Reach', 'one-hand': 'One-Hand Parts and Steps',
  'eye-level-1': 'Eye Level 1', 'eye-level-2': 'Eye Level 2', 'eye-level-3': 'Eye Level 3',
  'simai-1': 'Ring Patterns 1', 'simai-2': 'Ring Patterns 2',
};
function englishTitle(file) {
  const key = file.replace(/^trial-\d+-/, '');
  if (!ENGLISH_TITLES[key]) throw new Error(`no English title for ${file}`);
  return ENGLISH_TITLES[key];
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
 * at most SETS_PER_FILE sets a map, so the trial is three maps (12-1, 12-2, 12-3).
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
    return setOfEx(label, ex, check.length ? `今のチェック：${check.join('・')}` : '今のチェック：通る');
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
  ].map((f) => ({ file: `trial-${number}-${f.key}`, part: f.part, title: f.title, note: f.note, absolute: true, items: f.items }));
}

function buildTimeline(group) {
  const items = [];
  let beat = START_BEAT;
  for (const it of group.items) {
    const ex = it.ex || D.expandPhrase({ steps: it.steps });
    items.push({ label: it.label, check: it.check, startBeat: beat, ex, walls: it.walls || [] });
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
  // the same reach limits as the main tool's defaults (L.REACH_DEFAULTS): notes beyond
  // them are pulled in toward the body center
  const SCALES = Object.fromEntries(Object.entries(BASE_SCALES).map(([d, s]) => {
    const pl = L.placement({ x: s.x * args.spread, y: s.y * args.spread }, {}, L.REACH_DEFAULTS);
    return [d, L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy }, L.REACH_DEFAULTS)];
  }));

  const sheet = [
    '# 試作譜面の進行表', '',
    `- 音源：${beatmap.Name}（${beatmap.AudioName}、${mmss(info.duration)}）。BPM ${bpm}`,
    `- 広げ方（--spread）：${args.spread}`,
    '- 届く範囲の上限（体の中心から）：' + Object.entries({ side: '横', top: '上', bottom: '下', diagUp: '斜め上', diagDown: '斜め下' }).map(([k, name]) => `${name} ${L.REACH_DEFAULTS[k]}cm`).join('、') + '。外に出るノーツは体の中心へ寄せています（試作10を除く）',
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
      name: `Trial ${group.number} - ${englishTitle(group.file)}`,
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
