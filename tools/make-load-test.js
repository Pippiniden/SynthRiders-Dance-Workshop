#!/usr/bin/env node
/*
 * Test maps for what makes a move tiring: is it the speed of the hand, or turning back after a
 * short way? A click track and notes only, no song. Every part runs with the right hand, then the
 * left. Two files with the same parts: A in the order below, B with each group the other way
 * round, to tell a tired arm (or getting used to it) from a hard part.
 *
 *   node tools/make-load-test.js [--out-dir out]
 *   node tools/make-load-test.js --check     checks the places and speeds, writes nothing
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const L = require('../src/layout.js');
const W = require('../src/synth-writer.js');
const Ogg = require('../src/ogg-encode.js');

const BPM = 150, RATE = 44100, T = W.TICKS_PER_BEAT, SEC = 60 / BPM / T;   // SEC: seconds per tick
const CM = L.GRID_M * 100;
const LEAD = 8 * T, REST = 8 * T, GROUP_REST = 14 * T, END = 4 * T;        // ticks

// cm, right hand. UP and LOW: the double punch (jd_double_punch) on Hard, 54 cm in half a beat
const UP = [52.2, 71.9], LOW = [36.8, 20.1], WAY = [LOW[0] - UP[0], LOW[1] - UP[1]];
const below = (k) => [UP[0] + WAY[0] * k, UP[1] + WAY[1] * k];               // k: ways down from UP
const HALF = T / 2;                                                        // 0.2 s
const RADIUS = Math.hypot(...WAY) / Math.SQRT2, MID = [62, 15];            // four notes a turn, 54 cm apart
const turn = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([x, y]) => [MID[0] + RADIUS * x, MID[1] + RADIUS * y]);

// n notes, `gap` ticks apart, over and over through `spots`
const run = (spots, gap, n) => Array.from({ length: n }, (_, i) => [i * gap, spots[i % spots.length]]);
// `cycles` times: punches (low, then up) from each of `starts` (in punches), one punch per 2 x gap
const bursts = (starts, count, length, cycles, gap = HALF) => {
  const out = [];
  for (let c = 0; c < cycles; c++) for (const s of starts) for (let i = 0; i < count; i++) {
    const t = (c * length + s + i) * 2 * gap;
    out.push([t, LOW], [t + gap, UP]);
  }
  return out;
};
// a part: notes of one hand [[tick, [x, y]]], and how long until the other hand starts
const GROUPS = [
  { id: 1, name: '往復の長さ（手の速さは同じ）', parts: [
    { name: '長い往復 108cm・0.4秒', notes: run([below(2), UP], 2 * HALF, 12), length: 12 * 2 * HALF },
    { name: '中くらいの往復 81cm・0.3秒', notes: run([below(1.5), UP], 1.5 * HALF, 16), length: 16 * 1.5 * HALF },
    { name: '短い往復 54cm・0.2秒', notes: run([LOW, UP], HALF, 24), length: 24 * HALF },
  ] },
  { id: 2, name: '往復と円（速さもノーツの間隔も同じ）', parts: [
    { name: '円 54cm・0.2秒', notes: run(turn, HALF, 24), length: 24 * HALF },
    { name: '短い往復 54cm・0.2秒', notes: run([LOW, UP], HALF, 24), length: 24 * HALF },
  ] },
  { id: 3, name: '続ける回数（速さは同じ）', parts: [
    { name: '8拍に2回', notes: bursts([0], 2, 8, 2), length: 16 * T },
    { name: '8拍に2回と2回', notes: bursts([0, 4], 2, 8, 2), length: 16 * T },
    { name: '8拍に4回続けて', notes: bursts([0], 4, 8, 2), length: 16 * T },
    { name: '8拍に6回続けて', notes: bursts([0], 6, 8, 2), length: 16 * T },
  ] },
  // the half beat in whole ticks, so the tempos are not round: 120, 137, 160, 178, 200
  { id: 4, name: 'テンポ（2回突いて2拍休む）', parts: [40, 35, 30, 27, 24].map((gap) => (
    { name: `${Math.round(30 / (gap * SEC))} BPM 相当`, notes: bursts([0], 2, 4, 3, gap), length: 24 * gap })) },
];

function plan(reversed) {
  const objects = [], bells = [], ticks = [], parts = [];
  let at = LEAD;
  for (const g of GROUPS) {
    const list = g.parts.map((p, i) => Object.assign({ no: `${g.id}-${i + 1}`, bells: i + 1, group: g }, p));
    if (reversed) list.reverse();
    for (const p of list) {
      // bells: which part of its group it is
      for (let i = 0; i < p.bells; i++) bells.push(at - 5 * T + i * HALF);
      ['R', 'L'].forEach((hand, h) => {
        for (const [t, [x, y]] of p.notes) objects.push({ hand, head: { tick: at + h * p.length + t, x: (hand === 'L' ? -x : x) / CM, y: y / CM }, nodes: null });
      });
      const gap = p.notes[1][0] - p.notes[0][0];
      for (const o of p.notes) ticks.push([at + o[0], o[1] === UP], [at + p.length + o[0], o[1] === UP]);
      parts.push({ no: p.no, name: p.name, group: g.name, tick: at, gap });
      at += 2 * p.length + REST;
    }
    at += GROUP_REST - REST;
  }
  objects.sort((a, b) => a.head.tick - b.head.tick);
  return { objects, bells, ticks, parts, end: at - GROUP_REST + END };
}

function renderAudio(p) {
  const n = Math.ceil((p.end * SEC + 1.5) * RATE), out = new Float32Array(n);
  const tone = (tick, freq, amp, decay) => {
    const i0 = Math.round(tick * SEC * RATE), m = Math.min(n - i0, Math.round(decay * 6 * RATE));
    for (let i = 0; i < m; i++) out[i0 + i] += amp * Math.min(1, i / (0.002 * RATE)) * Math.exp(-i / RATE / decay) * Math.sin(2 * Math.PI * freq * i / RATE);
  };
  for (const t of p.bells) tone(t, 1046.5, 0.45, 0.2);
  // a sound for every note, higher for the punch up; the rests are silent but for the bells
  for (const [t, up] of p.ticks) tone(t, up ? 660 : 330, up ? 0.45 : 0.25, 0.05);
  return out;
}

// what must hold: [] = fine
function problems(p) {
  const bad = new Set(), head = L.headOf(null), sh = L.shoulderOf(L.REACH_DEFAULTS), last = {};
  for (const o of p.objects) {
    const { x, y, tick } = o.head, a = last[o.hand];
    if (Math.hypot(Math.abs(x) * CM - sh.x, y * CM - sh.y) > sh.r + 1) bad.add(`out of reach at tick ${tick}`);
    if (!Number.isInteger(tick)) bad.add(`not a whole tick: ${tick}`);
    if (a) {
      if (tick <= a.tick) bad.add(`two hits at tick ${tick}`);
      if (Math.hypot(x - a.x, y - a.y) * L.GRID_M / ((tick - a.tick) * SEC) > 4) bad.add(`too fast at tick ${tick}`);
      for (let k = 0; k <= 10; k++) if (Math.hypot(a.x + (x - a.x) * k / 10 - head.x, a.y + (y - a.y) * k / 10 - head.y) < head.r) bad.add(`in front of the face at tick ${tick}`);
    }
    last[o.hand] = o.head;
  }
  return [...bad];
}
// m/s, the straight way between two notes in a run
const speed = (notes) => { let v = 0; for (let i = 1; i < notes.length; i++) v = Math.max(v, Math.hypot(notes[i][1][0] - notes[i - 1][1][0], notes[i][1][1] - notes[i - 1][1][1]) / 100 / ((notes[i][0] - notes[i - 1][0]) * SEC)); return v; };

async function main() {
  const argv = process.argv.slice(2), check = argv.includes('--check'), oi = argv.indexOf('--out-dir');
  if (argv.some((a, i) => a !== '--check' && a !== '--out-dir' && i !== oi + 1) || (oi >= 0 && !argv[oi + 1])) { console.error('usage: node tools/make-load-test.js [--out-dir dir] | --check'); process.exit(1); }
  const dir = oi >= 0 ? argv[oi + 1] : path.join(__dirname, '..', 'out');
  const clock = (tick, up = Math.round) => { const s = up(tick * SEC); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  let failed = false;
  for (const [name, reversed] of [['Load Test A', false], ['Load Test B', true]]) {
    const p = plan(reversed), bad = problems(p);
    failed = failed || bad.length > 0;
    console.log(`${name}: ${clock(p.end)}, ${p.objects.length} notes, ${bad.length ? bad.join(', ') : 'ok'}`);
    for (const x of p.parts) console.log(`  ${clock(x.tick)} ${x.no} ${x.name}  ${speed(GROUPS[+x.no[0] - 1].parts[+x.no[2] - 1].notes).toFixed(1)} m/s`);
    if (check || bad.length) continue;
    const pcm = renderAudio(p), audio = await Ogg.encode({ sampleRate: RATE, channels: [pcm] });
    const meta = { name, artist: 'Dance Workshop', mapper: 'SynthRiders Dance Workshop', bpm: BPM, audioName: 'song.ogg', audioRate: RATE, audioChannels: 1, coverName: '', coverBase64: '' };
    const difficulties = Object.fromEntries(['Easy', 'Normal', 'Hard', 'Expert'].map((d) => [d, p.objects]));
    const zip = W.buildSynth({ meta, difficulties, audio, cover: null, durationSeconds: pcm.length / RATE, deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }) });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.synth`), zip);
    console.log(`  wrote ${path.join(dir, `${name}.synth`)} (${(zip.length / 1024).toFixed(0)} KB)`);
  }
  if (failed) process.exit(1);
}

main();
