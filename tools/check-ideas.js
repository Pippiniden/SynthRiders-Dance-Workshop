/*
 * Checks the ideas of dictionary/ideas.js, and the moves, combinations and poses adopted from
 * them (sets 'angle', 'jdc' and 'web', D.combos, daggers and bow), against the dictionary's rules:
 * Easy, Normal and Hard reach, with the shoulder measured and not, BPM 100 and 130, each danced as on the page (a move and its mirror, twice; a
 * combination twice, then its mirror).
 *   node tools/check-ideas.js
 */
'use strict';
require('../dictionary/dance-dictionary.js');
require('../dictionary/ideas.js');
const { check, scaleOf } = require('../src/idea-check.js');
const I = globalThis.DanceIdeas, D = globalThis.DanceDictionary;
// alternating moves, danced again as they are (a mirror would hit the spot just hit)
const AS_IS = new Set(['low_punch', 'fan_punch', 'rising_punch', 'l_switch', 'bow_switch', 's_switch', 'stack_slash', 'prayer_up', 'claw_pull', 'head_open']);
const asIs = (x) => x.answer === false || AS_IS.has(x.id);
const flip = (steps) => steps.map((s) => ({ ...s, mirror: !s.mirror, ...(s.lean ? { lean: s.lean === 'right' ? 'left' : 'right' } : {}) }));
let bad = 0;
const run = (name, steps) => {
  const found = new Map(); let vmax = 0;
  for (const d of ['Easy', 'Normal', 'Hard']) for (const fitted of [false, true]) for (const bpm of [100, 130]) {
    const r = check(steps, scaleOf(d, fitted), bpm); vmax = Math.max(vmax, r.vmax);
    for (const p of r.problems) found.set(p, (found.get(p) || []).concat(`${d}/${bpm}${fitted ? '/肩合わせ' : ''}`));
  }
  if (found.size) bad++;
  console.log(`${found.size ? 'NG' : 'ok'} ${vmax.toFixed(1)} m/s  ${name}${[...found].map(([p, w]) => `\n     ${p}（${w.join(' ')}）`).join('')}`);
};
for (const id of ['daggers', 'bow', ...D.poses.filter((p) => p.set === 'web').map((p) => p.id), ...I.poses.map((p) => p.id)]) { const s = [{ pose: id, prep: true, beats: 2 }]; run(`${D.poseIndex[id].name}（ポーズ）`, [...s, ...flip(s), ...s, ...flip(s)]); }
for (const m of [...I.moves, ...D.moves.filter((x) => ['angle', 'jdc', 'web'].includes(x.set) && !D.tooAlike(x))]) { const s = [{ move: m.id }], a = asIs(m) ? s : flip(s); run(m.name, [...s, ...a, ...s, ...a]); }
for (const c of [...I.combos, ...D.combos]) { run(c.name, [...c.steps, ...c.steps, ...(asIs(c) ? c.steps : flip(c.steps))]); }
process.exitCode = bad ? 1 : 0;
