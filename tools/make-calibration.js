#!/usr/bin/env node
/*
 * Builds the measuring maps (src/calibration.js): their own click track, 8 steps a section.
 * Need no song. The click track is encoded to Ogg Vorbis with ffmpeg.
 *
 *   node tools/make-calibration.js [--out-dir calibration]
 *
 * Writes <out-dir>/measure.synth (shoulder and reach, for every player),
 * <out-dir>/eye-check.synth (where the game puts the eyes) and <out-dir>/README.md (what
 * comes when, and the cm of every step). The finished files are kept in the repository,
 * so players need neither Node nor ffmpeg. Names inside the maps are in English: Synth
 * Riders shows little Japanese (and garbles brackets such as 【】).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const W = require('../src/synth-writer.js');
const C = require('../src/calibration.js');

const RATE = 44100;

function parseArgs(argv) {
  const args = { outDir: path.join(__dirname, '..', 'calibration') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else { console.error('usage: node tools/make-calibration.js [--out-dir dir]'); process.exit(1); }
  }
  return args;
}

function wav(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

function toOgg(samples, rate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-'));
  const inPath = path.join(dir, 'click.wav'), outPath = path.join(dir, 'click.ogg');
  fs.writeFileSync(inPath, wav(samples, rate));
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', inPath, '-c:a', 'libvorbis', '-q:a', '3', outPath]);
  } catch (err) {
    throw new Error('ffmpeg (with libvorbis) is needed to encode the click track: ' + err.message);
  }
  const ogg = fs.readFileSync(outPath);
  fs.rmSync(dir, { recursive: true, force: true });
  return ogg;
}

const mmss = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

function buildMap(map, outDir) {
  const samples = C.renderAudio(map, RATE);
  const duration = samples.length / RATE;
  const audio = toOgg(samples, RATE);
  const objects = C.objects(map);
  const difficulties = Object.fromEntries(['Easy', 'Normal', 'Hard', 'Expert'].map((d) => [d, objects]));
  const meta = {
    name: map.name,
    artist: 'Dance Workshop',
    mapper: 'SynthRiders Dance Workshop',
    bpm: C.BPM,
    audioName: `${map.file}.ogg`,
    audioRate: RATE,
    audioChannels: 1,
    coverName: '',
    coverBase64: '',
  };
  const zip = W.buildSynth({
    meta, difficulties, audio, cover: null, durationSeconds: duration,
    deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }),
  });
  const out = path.join(outDir, `${map.file}.synth`);
  fs.writeFileSync(out, zip);
  console.log(`wrote ${out}: ${objects.length} notes, ${mmss(duration)}, ${(zip.length / 1024).toFixed(0)} KB`);
  return { duration };
}

// the sections of a map as a table: when it starts, what to note, the cm of every step
function table(map, duration) {
  const t = C.timeline(map), sec = (b) => b * 60 / C.BPM;
  return [
    '| 区間 | 始まり | 覚える番号 | ' + C.SOLFA.map((s, i) => `${i + 1} ${s}`).join(' | ') + ' |',
    '|---|---|---|' + C.SOLFA.map(() => '---').join('|') + '|',
    ...t.sections.map((s, i) => `| ${i + 1}. ${s.section.name} | ${mmss(sec(s.startBeat))} | ${s.section.ask} | ${s.section.steps.join(' | ')} |`),
    '', `終わり：${mmss(duration)}`,
  ];
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.outDir, { recursive: true });
  const measure = buildMap(C.MAPS.measure, args.outDir);
  const eye = buildMap(C.MAPS.eye, args.outDir);

  const sheet = [
    '# 測定用の譜面', '',
    'クリック音だけの譜面です。遊んで数えた番号を、譜面工房の「調整」→「体に合わせる」で選ぶと、設定が決まります。', '',
    '| ファイル | ゲーム内の曲名 | 測るもの | 誰が |',
    '|---|---|---|---|',
    `| \`measure.synth\` | ${C.MAPS.measure.name} | 肩の高さと、5方向の手の届く距離 | 遊ぶ人ごとに |`,
    `| \`eye-check.synth\` | ${C.MAPS.eye.name} | ゲームの格子の中での目の位置 | 一度だけ |`, '',
    '## 遊び方', '',
    '1. `.synth` を Quest の `SynthRidersUC/CustomSongs` に入れます。どの難易度も同じ内容です。',
    '2. 足を踏み出さず、その場で遊びます。',
    `3. どの区間も8段階です。区間の前に「ピンポン」と鳴ります。テンポは ${C.BPM} BPM、1段階は ${C.STAGE_BEATS} 拍です。`,
    '4. 段階ごとに、音が「ド・レ・ミ・ファ・ソ・ラ・シ・ド」と上がります。「ソ」まで届いたら5番目です。「ファとソの間」のときは、4.5番目を選びます。', '',
    '表の数値は、体の中心からの距離です。単位は cm です。', '',
    `## 手の届く距離と肩の高さ：measure.synth`, '',
    '- 両手を体の前から外へ出し、戻してから次の段階へ出します。',
    '- **肩の高さ**：体の中心から横に 60cm の所で、少しずつ高くなります。**腕が水平のまま打てた番号**を覚えます。',
    '- **届く距離**：少しずつ遠くなります。**楽に届いた最後の番号**を覚えます。届かないノーツは見送ります。', '',
    ...table(C.MAPS.measure, measure.duration), '',
    '- 斜めは 45° の線に沿った距離です。横と縦は、その 0.71 倍になります。',
    '- 真上・真下は、両手を肩幅に開いた所での高さです。体の中心から左右に 25cm ずつです。',
    '- 両手は左右対称に動きます。真横と斜めは両手を反対の方向へ伸ばすため、片手のときより少し近くなります。', '',
    '## 目の高さ：eye-check.synth', '',
    'ゲームがノーツの高さをどう決めているかを調べる譜面です。遊ぶ人ごとに測る必要はありません。結果は、頭の前と目の高さを通る線のチェックに使います。', '',
    '- 両手で取る黄色いノーツが、体の中心から少しずつ上がります。**目の高さに来た番号**を覚えます。',
    '- 1回目と2回目は立ったまま、3回目は膝を曲げて頭を約 20cm 下げて遊びます。',
    '  - 3回目の番号が下がれば、ノーツの高さは遊び始めか身長の設定で決まり、遊んでいる間は動きません。',
    '  - 背の違う人が同じ番号になれば、ゲームが身長に合わせてノーツの高さを変えています。その場合、目の高さは全員同じ値で使えます。', '',
    ...table(C.MAPS.eye, eye.duration), '',
    '## 作り直すとき', '', 'libvorbis の入った ffmpeg が必要です。', '', '```', 'node tools/make-calibration.js', '```', '',
  ];
  const sheetPath = path.join(args.outDir, 'README.md');
  fs.writeFileSync(sheetPath, sheet.join('\n'));
  console.log(`wrote ${sheetPath}`);
}

main();
