#!/usr/bin/env node
/*
 * Builds the measuring map (src/calibration.js): its own click track, eye height and reach
 * in 8 steps each. Needs no song. The click track is encoded to Ogg Vorbis with ffmpeg.
 *
 *   node tools/make-calibration.js [--out-dir calibration]
 *
 * Writes <out-dir>/measure.synth and <out-dir>/README.md (what comes when, and the cm of
 * every step). The finished files are kept in the repository, so players need neither
 * Node nor ffmpeg.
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

function main() {
  const args = parseArgs(process.argv.slice(2));
  const samples = C.renderAudio(RATE);
  const duration = samples.length / RATE;
  const audio = toOgg(samples, RATE);
  const objects = C.objects();
  const difficulties = Object.fromEntries(['Easy', 'Normal', 'Hard', 'Expert'].map((d) => [d, objects]));
  const meta = {
    name: '【測定】手の届く距離と目の高さ',
    artist: 'Dance Workshop',
    mapper: 'SynthRiders Dance Workshop',
    bpm: C.BPM,
    audioName: 'measure.ogg',
    audioRate: RATE,
    audioChannels: 1,
    coverName: '',
    coverBase64: '',
  };
  const zip = W.buildSynth({
    meta, difficulties, audio, cover: null, durationSeconds: duration,
    deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }),
  });
  fs.mkdirSync(args.outDir, { recursive: true });
  const out = path.join(args.outDir, 'measure.synth');
  fs.writeFileSync(out, zip);
  console.log(`wrote ${out}: ${objects.length} notes, ${mmss(duration)}, ${(zip.length / 1024).toFixed(0)} KB`);

  // the sheet: what comes when, and the cm of every step
  const t = C.timeline(), sec = (b) => b * 60 / C.BPM;
  const sheet = [
    '# 測定用の譜面', '',
    'Synth Riders で遊ぶ人ごとに、**手の届く距離**と**目の高さ**を測る譜面です。曲は要らず、拍のクリック音（トン・トン・トン）だけが鳴ります。',
    '数えた番号を本体（`index.html`）の「測定の結果」に入れると、上限・広さ・縦の広さ・高さ・目の高さが自動で決まります。', '',
    '## 遊び方', '',
    '1. `measure.synth` を Quest の Synth Riders のカスタム曲のフォルダに入れ、「【測定】手の届く距離と目の高さ」を選びます。難易度はどれでも同じです。',
    '2. その場から動かず（足を踏み出さず）に遊びます。',
    `3. 6つの区間があり、どれも8段階です。区間の前に「ピンポン」と鳴ります。テンポは ${C.BPM} BPM、1段階は ${C.STAGE_BEATS} 拍です。`,
    '4. 段階ごとに音の高さが「ド・レ・ミ・ファ・ソ・ラ・シ・ド」と上がります。「ソまで届いた」なら5番目です。',
    '5. 届く距離の区間では、両手を「構え」の位置（体の前、少し下）から外へ出し、戻ってから少し遠くへ出します。**楽に届いた最後の番号**を覚えてください。届かないノーツは無理に取らなくて大丈夫です。',
    '6. 目の高さの区間では、黄色のノーツ（両手を合わせる）が体の中心から少しずつ上がります。**真正面、目の高さに来た番号**を覚えてください。', '',
    '## 区間と段階', '',
    '距離は体の中心からの cm で、本体の上限と同じ測り方です。', '',
    '| 区間 | 始まり | 覚える番号 | ' + C.SOLFA.map((s, i) => `${i + 1}（${s}）`).join(' | ') + ' |',
    '|---|---|---|' + C.SOLFA.map(() => '---').join('|') + '|',
    ...t.sections.map((s, i) => `| ${i + 1}. ${s.section.name} | ${mmss(sec(s.startBeat))} | ${s.section.ask} | ` +
      s.section.steps.join(' | ') + ' |'),
    '', `終わり：${mmss(duration)}`, '',
    '- 斜めは 45° の線に沿った距離です（横と縦はその 0.71 倍）。',
    '- 真上・真下は、手を肩幅（体の中心から横に 25cm）に開いた所での高さです。',
    '- 両手は左右対称に動きます。真横・斜めは両手を同時に反対の方向へ伸ばすので、片手のときより少し近くなります。', '',
    '作り直すとき（ffmpeg が必要です）：', '', '```', 'node tools/make-calibration.js', '```', '',
  ];
  const sheetPath = path.join(args.outDir, 'README.md');
  fs.writeFileSync(sheetPath, sheet.join('\n'));
  console.log(`wrote ${sheetPath}`);
}

main();
