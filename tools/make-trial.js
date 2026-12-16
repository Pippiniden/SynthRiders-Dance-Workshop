#!/usr/bin/env node
/*
 * Builds trial .synth files that play every pose, move and phrase of the dance
 * dictionary, to check reach and comfort on Quest. One short file per group
 * (poses, each move group, phrases, walls), so it is easy to tell what is playing.
 * No music analysis: the BPM and beat position are borrowed from an existing .synth.
 *
 *   node tools/make-trial.js <source.synth> [--out-dir out] [--spread 1.0] [--phase <ticks>]
 *
 * --spread multiplies every distance (how far apart the notes are), e.g. 1.2 = 20% wider.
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

// ---- arguments -----------------------------------------------------------
function parseArgs(argv) {
  const args = { outDir: path.join(__dirname, '..', 'out'), phase: null, spread: 1 };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--phase') args.phase = Number(argv[++i]);
    else if (argv[i] === '--spread') args.spread = Number(argv[++i]);
    else rest.push(argv[i]);
  }
  if (rest.length !== 1) {
    console.error('usage: node tools/make-trial.js <source.synth> [--out-dir dir] [--spread 1.0] [--phase ticks]');
    process.exit(1);
  }
  args.source = rest[0];
  if (!(args.spread > 0)) { console.error('--spread must be a positive number'); process.exit(1); }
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
function trialGroups() {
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
  return groups.map((g, i) => ({ ...g, number: i + 1 }));
}

function buildTimeline(group) {
  const items = [];
  let beat = START_BEAT;
  for (const it of group.items) {
    const ex = it.ex || D.expandPhrase({ steps: it.steps });
    items.push({ label: it.label, startBeat: beat, ex, walls: it.walls || [] });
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
  const SCALES = Object.fromEntries(Object.entries(BASE_SCALES)
    .map(([d, s]) => [d, { x: s.x * args.spread, y: s.y * args.spread }]));

  const sheet = [
    '# 試作譜面の進行表', '',
    `- 音源：${beatmap.Name}（${beatmap.AudioName}、${mmss(info.duration)}）。BPM ${bpm}`,
    `- 広げ方（--spread）：${args.spread}`,
    '- 難易度ごとの広さ（体の中心から、横×縦の最大）：' + Object.entries(SCALES).map(([d, s]) => `${d} ${Math.round(s.x * 13.65)}×${Math.round(s.y * 13.65)}cm`).join('、') + '（配置は同じで、広さだけが違います）',
    `- 項目と項目の間は ${REST_BEATS} 拍（約${(REST_BEATS * 60 / bpm).toFixed(1)}秒）空いています。何番目かを数えると特定しやすいです。`,
  ];

  for (const group of trialGroups()) {
    const { items, lastBeat } = buildTimeline(group);
    if (sec(lastBeat) > info.duration - END_MARGIN_S) {
      throw new Error(`${group.title}: needs ${mmss(sec(lastBeat))} but the audio is only ${mmss(info.duration)}`);
    }
    const difficulties = {};
    for (const [d, scale] of Object.entries(SCALES)) {
      difficulties[d] = toObjects(items, scale, phaseTick);
      checkWalls(difficulties[d], `${group.title} ${d}`);
    }
    const meta = {
      name: `【試作${group.number}】${group.title}`,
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

    sheet.push('', `## 試作${group.number}：${group.title}（${group.file}.synth）`, '', group.note, '',
      '| 番号 | 時刻 | 内容 |', '|---|---|---|',
      ...items.map((it, i) => `| ${CIRCLED[i] || i + 1} | ${mmss(sec(it.startBeat))} | ${it.label} |`),
      `| | ${mmss(sec(lastBeat))} | 終わり |`);
  }
  const cuePath = path.join(args.outDir, 'trial-cuesheet.md');
  fs.writeFileSync(cuePath, sheet.join('\n') + '\n');
  console.log(`wrote ${cuePath}`);
}

main();
