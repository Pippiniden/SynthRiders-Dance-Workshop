#!/usr/bin/env node
/*
 * The test map of src/reach-test.js as a file, the same as the button in 体に合わせる writes, with
 * the places in cm and a check of them.
 *
 *   node tools/make-reach-test.js [--height 165] [--arm cm] [--width cm] [--eye-drop cm]
 *                                 [--stretch %] [--out-dir out]
 *   node tools/make-reach-test.js --check     checks many bodies, writes nothing
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const L = require('../src/layout.js');
const K = require('../src/calibration.js');
const T = require('../src/reach-test.js');

const usage = () => { console.error('usage: node tools/make-reach-test.js [--height cm] [--arm cm] [--width cm] [--eye-drop cm] [--stretch %] [--out-dir dir] | --check'); process.exit(1); };

// what must hold for every body: [] = fine
function problems(p) {
  const bad = [], head = L.headOf(null), hands = { R: [], L: [] };
  for (const o of p.objects) for (const n of [o.head].concat(o.nodes || [])) {
    if (![n.x, n.y, n.tick].every(Number.isFinite)) bad.push('a point that is no number');
    if (Math.hypot(n.x - head.x, n.y - head.y) < head.r) bad.push(`in front of the face at tick ${n.tick}`);
    hands[o.hand].push(n);
  }
  for (const [h, list] of Object.entries(hands)) for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i], d = Math.hypot(a.x - b.x, a.y - b.y) * L.GRID_M;
    if (b.tick <= a.tick) bad.push(`${h}: two hits at tick ${b.tick}`);
    else if (d / ((b.tick - a.tick) / 64 * 60 / T.BPM) > 4) bad.push(`${h}: too fast at tick ${b.tick}`);
  }
  for (const r of p.objects.filter((o) => o.nodes)) if (r.nodes.some((n) => Math.hypot(n.x - r.head.x, n.y - r.head.y) > 1e-6)) bad.push(`a rail that moves at tick ${r.head.tick}`);
  for (const s of p.sections) {
    const way = T.SECTIONS.find((x) => x.id === s.id).way, out = (q) => q[0] * way[0] + q[1] * way[1];
    for (const k of ['one', 'both']) for (let i = 1; i < s.stages.length; i++) if (out(s.stages[i][k]) < out(s.stages[i - 1][k]) - 1) bad.push(`${s.name}: farther is nearer`);
  }
  return [...new Set(bad)];
}

async function main() {
  const v = {}, KEYS = { '--height': 'height', '--arm': 'arm', '--width': 'width', '--eye-drop': 'eyeDrop', '--stretch': 'stretch', '--out-dir': 'outDir' };
  let check = false;
  for (let a = process.argv.slice(2); a.length;) {
    const k = a.shift();
    if (k === '--check') { check = true; continue; }
    if (!KEYS[k] || !a.length) usage();
    v[KEYS[k]] = k === '--out-dir' ? a.shift() : +a.shift();
    if (k !== '--out-dir' && !Number.isFinite(v[KEYS[k]])) usage();
  }
  if (check) {
    let bad = 0, n = 0;
    for (let h = K.HEIGHT.range[0]; h <= K.HEIGHT.range[1]; h += 5) for (const stretch of [80, 100, 120]) {
      const p = T.plan(Object.assign(K.fromHeight(h), { stretch })), list = problems(p); n++;
      if (list.length) { bad++; console.log(`${h}cm ${stretch}%: ${list.join(', ')}`); }
      const same = T.sameSpots(p);
      if (same.length) console.log(`${h}cm ${stretch}%: same spot: ${same.map((s) => s.name + s.sounds.join('=')).join(' ')}`);
    }
    console.log(bad ? `${bad} of ${n} bodies with problems` : `all ok (${n} bodies)`);
    process.exit(bad ? 1 : 0);
  }
  const height = v.height || K.HEIGHT.first, body = Object.assign({ stretch: K.BODY.first.stretch }, K.fromHeight(height));
  for (const k of ['arm', 'width', 'eyeDrop', 'stretch']) if (v[k] != null) body[k] = v[k];
  const r = await T.build(body, { height, deflateRaw: (b) => zlib.deflateRawSync(b, { level: 9 }) }), list = problems(r.plan);
  const dir = v.outDir || path.join(__dirname, '..', 'out'), file = path.join(dir, `${r.title}.synth`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, r.zip);
  const xy = (q) => `${Math.round(q[0])},${Math.round(q[1])}`, sec = (b) => { const t = Math.round(b * 60 / T.BPM); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  for (const s of r.plan.sections) console.log(`${sec(s.beat)} ${s.name}: ${s.stages.map((x, i) => `${T.STAGES[i].sound} ${xy(x.one)} / ${xy(x.both)}`).join('  ')}`);
  console.log(`end ${sec(r.plan.endBeat)}, ${r.plan.objects.length} objects, ${list.length ? list.join(', ') : 'ok'}\nwrote ${file} (${(r.zip.length / 1024).toFixed(0)} KB)`);
  if (list.length) process.exit(1);
}

main();
