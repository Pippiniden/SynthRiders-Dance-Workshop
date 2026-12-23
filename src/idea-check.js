/*
 * The dictionary's rules (docs/dictionary.md) checked on a list of steps, for the ideas page
 * (ideas.html) and tools/check-ideas.js. Returns { vmax, problems: [text] }.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(globalThis.DanceDictionary, require('./layout.js'));
  else root.IdeaCheck = factory(root.DanceDictionary, root.DanceLayout);
})(typeof self !== 'undefined' ? self : this, function (D, L) {
  'use strict';
  const SAME = 0.3, RAIL_EXIT_S = 0.4, CLAP_CM = 60, AGAIN_BEATS = 2, CM = L.GRID_M * 100;   // as the move editor and the composer
  const JA = { R: '右手', L: '左手' };
  // fitted: the shoulder line of the dictionary at the player's shoulder, as in a map for someone
  // who has measured it (an arm straight out is then level); else as in a map without measuring
  const scaleOf = (difficulty, fitted) => L.limitScale(L.placement(L.BASE_SCALES[difficulty], fitted ? { shoulder: L.REACH_DEFAULTS.shoulderY } : {}, L.REACH_DEFAULTS), L.REACH_DEFAULTS);

  function check(steps, scale, bpm) {
    const ex = D.expandPhrase({ steps }), m = L.measure(ex, scale, bpm), sp = 60 / bpm, out = new Set();
    if (m.head) out.add('顔の前を通る');
    if (m.eye) out.add('目の高さの線がある');
    if (m.gap) out.add('両手が近すぎる');
    if (m.fast) out.add('手が速すぎる');
    const place = (tr, p) => D.toGrid(tr, p[1], p[2], scale);
    for (const h of ['R', 'L']) {
      // what the hand meets, in order: { t0, t1, a, z, rail }
      const hits = L.handTracks(ex, h).flatMap((tr) => (tr.kind === 'rail'
        ? [{ t0: tr.points[0][0], t1: tr.points[tr.points.length - 1][0], a: place(tr, tr.points[0]), z: place(tr, tr.points[tr.points.length - 1]), rail: true }]
        : tr.points.map((p) => ({ t0: p[0], t1: p[0], a: place(tr, p), z: place(tr, p), end: tr.endHit }))))
        .sort((a, b) => a.t0 - b.t0);
      for (let i = 1; i < hits.length; i++) {
        const a = hits[i - 1], b = hits[i], dt = b.t0 - a.t1, d = Math.hypot(a.z[0] - b.a[0], a.z[1] - b.a[1]);
        if (d < SAME && dt > 1e-6 && dt <= AGAIN_BEATS && !(a.rail || a.end)) out.add(`${JA[h]}が同じ場所を続けて叩く`);
        if ((a.rail || a.end) && d >= SAME && dt * sp < RAIL_EXIT_S) out.add(`${JA[h]}の線のあと、次まで短い`);
      }
    }
    const yellowRails = ex.B.filter((tr) => tr.kind === 'rail');
    if (ex.R.length && ex.L.length) for (const tr of ex.B) for (const p of tr.kind === 'notes' && !tr.endHit ? tr.points : []) {
      if (yellowRails.some((r) => r.points[0][0] <= p[0] && r.points[r.points.length - 1][0] >= p[0])) continue;
      const a = L.handAt(L.handTracks(ex, 'R'), p[0] - 1, scale), b = L.handAt(L.handTracks(ex, 'L'), p[0] - 1, scale);
      const near = ex.B.some((q) => q !== tr && Math.abs(q.points[0][0] - p[0]) <= 1.01);   // both hands moving on together
      if (!near && Math.hypot(a[0] - b[0], a[1] - b[1]) * CM < CLAP_CM) out.add('手拍子の前に手が開いていない');
    }
    const objects = L.toObjects([{ startBeat: 0, ex, walls: ex.walls }], scale, 0, { bpm });
    if (L.checkWalls(objects).length) out.add('壁の決まりに合わない');
    return { vmax: m.vmax, problems: [...out] };
  }
  return { check, scaleOf };
});
