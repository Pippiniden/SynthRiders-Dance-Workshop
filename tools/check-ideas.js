/*
 * Checks the ideas of dictionary/ideas.js, and the moves and combinations adopted from them
 * (set 'angle' and D.combos), against the dictionary's rules: Easy, Normal and
 * Hard reach, BPM 100 and 130, each danced as on the page (a move and its mirror, twice; a
 * combination twice, then its mirror).
 *   node tools/check-ideas.js
 */
'use strict';
require('../dictionary/dance-dictionary.js');
require('../dictionary/ideas.js');
const { check, scaleOf } = require('../src/idea-check.js');
const I = globalThis.DanceIdeas, D = globalThis.DanceDictionary;
// alternating moves, danced again as they are (a mirror would hit the spot just hit)
const AS_IS = new Set(['low_punch', 'fan_punch', 'rising_punch']);
const asIs = (x) => x.answer === false || AS_IS.has(x.id);
const flip = (steps) => steps.map((s) => ({ ...s, mirror: !s.mirror, ...(s.lean ? { lean: s.lean === 'right' ? 'left' : 'right' } : {}) }));
let bad = 0;
const run = (name, steps) => {
  const found = new Map(); let vmax = 0;
  for (const d of ['Easy', 'Normal', 'Hard']) for (const bpm of [100, 130]) {
    const r = check(steps, scaleOf(d), bpm); vmax = Math.max(vmax, r.vmax);
    for (const p of r.problems) found.set(p, (found.get(p) || []).concat(`${d}/${bpm}`));
  }
  if (found.size) bad++;
  console.log(`${found.size ? 'NG' : 'ok'} ${vmax.toFixed(1)} m/s  ${name}${[...found].map(([p, w]) => `\n     ${p}（${w.join(' ')}）`).join('')}`);
};
for (const m of [...I.moves, ...D.moves.filter((x) => x.set === 'angle')]) { const s = [{ move: m.id }], a = asIs(m) ? s : flip(s); run(m.name, [...s, ...a, ...s, ...a]); }
for (const c of [...I.combos, ...D.combos]) { run(c.name, [...c.steps, ...c.steps, ...(asIs(c) ? c.steps : flip(c.steps))]); }
process.exitCode = bad ? 1 : 0;
