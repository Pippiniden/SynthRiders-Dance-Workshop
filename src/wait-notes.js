/*
 * Notes for the hand that waits while the other one dances (the para para button). Half of para
 * para is danced with one hand, and a map with nothing for the other left the player asking where
 * to put it (2026-12-28). No dependencies on the page; runs in the browser and in Node.
 *
 *   WaitNotes.fill(objects, { limits, secOfTick, maxSpeed, scale })
 *     objects: DanceLayout.toObjects (kept as they are); limits: the reach (cm), as
 *     DanceLayout.REACH_DEFAULTS; secOfTick: tick -> s; maxSpeed: m/s between two notes
 *     (default 4); scale: for the eye height (scale.eye), optional
 *   -> { objects: the whole map, added: the new notes on their own (for the editor),
 *        rails, taps: how many, missed: places where nothing fits }
 *
 * The rules, those of the test map the player chose (docs/movement-theory.md, 9):
 *  - a rail that does not move, where the hand was last ("the right hand stays, the left ..."),
 *    until it has to leave for its next hit;
 *  - no beat to spare for a rail: single notes with the hits of the other hand. Where the next
 *    hit is far, they lie on the way there;
 *  - the other hand comes to that place, or a wall does: a place near by that is free;
 *  - both hands rest for 2 beats or more before the next hit, or for more than 4 between two
 *    hits of the other hand: nothing.
 * A new note has `wait`: from how many ticks after its head on the hand waits (0: all of it).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'), require('./wall-view.js'), require('./mannequin.js'));
  else root.WaitNotes = factory(root.DanceLayout, root.DanceWallView, root.DanceMannequin);
})(typeof self !== 'undefined' ? self : this, function (L, WV, M) {
  'use strict';
  const BEAT = 64, HALF = BEAT / 2, STEP = 4;   // ticks; STEP: how close the checks are
  const LEAST = 0.6;           // s: a shorter gap is the way to the next hit
  const HOLD = BEAT;           // the shortest rail
  const LONG = 4 * BEAT;       // the other hand rests longer: the waiting hand lets go, too
  const EARLY = 44;            // ticks between a single note and the hits around it, at least
  const LET_GO = 3;            // m/s: a rail ends in time to go on to the next hit this fast
  const SPEEDS = [2.5, 3, 3.4, 4];   // m/s: the slowest of these that finds a place
  const APART = 2, PASS = 1;   // grid units between the hands: both on notes / one on its way
  const FACE = 1.5, SLACK = 1.03;    // grid units; the arm may be this much longer (as the mannequin's)
  const BOTH_GAP = 0.35;       // where the hands meet on a both-hands note (front-view.js)

  function fill(objects, opts) {
    const { limits, secOfTick } = opts, max = opts.maxSpeed || 4, speeds = SPEEDS.filter((v) => v <= max);
    if (!speeds.length) speeds.push(max);
    const sh = L.shoulderOf(limits), sx = L.cm(sh.x), sy = L.cm(sh.y), arm = L.cm(sh.r) * SLACK, head = L.headOf(opts.scale || null);
    const notes = objects.filter((o) => !o.wall);
    const walls = objects.filter((o) => o.wall).map((o) => {
      let x = 0;                                // a center wall: the side the notes around it are on
      if (o.wall === 'center') for (const n of notes) if (Math.abs(secOfTick(n.head.tick) - secOfTick(o.tick)) < 0.6) x += n.head.x;
      return { wall: o.wall, t: secOfTick(o.tick), side: x > 0 ? 1 : -1 };
    });
    const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const speed = (d, a, z) => d * L.GRID_M / Math.max(1e-6, secOfTick(z) - secOfTick(a));

    // ---- where the hands are: { a, z (ticks), pts: [[tick, x, y]], o } of each hand, in time order
    const paths = { R: [], L: [] };
    for (const o of notes) for (const h of o.hand === 'B' ? ['R', 'L'] : [o.hand === 'L' ? 'L' : 'R']) {
      const off = o.hand === 'B' ? (h === 'R' ? BOTH_GAP : -BOTH_GAP) : 0, pts = [o.head, ...(o.nodes || [])].map((p) => [p.tick, p.x + off, p.y]);
      paths[h].push({ a: pts[0][0], z: pts[pts.length - 1][0], pts, o });
    }
    for (const h of ['R', 'L']) paths[h].sort((a, b) => a.a - b.a);
    const dance = { R: paths.R.slice(), L: paths.L.slice() };       // without the notes added here
    const endOf = (s) => s.pts[s.pts.length - 1], xy = (p) => [p[1], p[2]];
    const between = (p, q, t) => { const u = q[0] === p[0] ? 0 : (t - p[0]) / (q[0] - p[0]); return [p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]; };
    // a hand at tick t; on: it is on a note or a rail, else on its way
    function handAt(h, t) {
      const l = paths[h];
      let lo = 0, hi = l.length - 1, i = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (l[m].a <= t + 2) { i = m; lo = m + 1; } else hi = m - 1; }
      if (i < 0) return l.length ? { on: false, p: xy(l[0].pts[0]) } : null;
      const s = l[i];
      if (t > s.z + 2) return { on: false, p: l[i + 1] ? between(endOf(s), l[i + 1].pts[0], t) : xy(endOf(s)) };
      for (let j = 1; j < s.pts.length; j++) if (t <= s.pts[j][0]) return { on: true, p: between(s.pts[j - 1], s.pts[j], Math.max(t, s.pts[j - 1][0])) };
      return { on: true, p: xy(endOf(s)) };
    }
    // may the hand h be at p at tick t? The other hand, the arms with the body leaning, the face, the walls
    function free(h, p, t) {
      const o = handAt(h === 'R' ? 'L' : 'R', t), sec = secOfTick(t), side = h === 'R' ? 1 : -1;
      if (o && dist(p, o.p) < (o.on ? APART : PASS)) return false;
      const wall = WV.bodyAt(walls, sec), other = o && o.p, body = M.leanWith(wall, L.leanFor(h === 'R' ? p : other, h === 'R' ? other : p, limits));
      const far = (q, k) => Math.hypot(q[0] - sx * k - body.x, q[1] - sy - body.y) > arm;
      if (far(p, side) || (o && o.on && !wall.x && !wall.y && far(o.p, -side))) return false;
      if (Math.hypot(p[0] - head.x - wall.x, p[1] - head.y - wall.y) < FACE) return false;
      return !walls.some((w) => Math.abs(w.t - sec) < 0.15 && WV.inside(w.wall, p[0], p[1]));
    }
    const freeFor = (h, p, a, z) => { for (let t = a; t < z; t += STEP) if (!free(h, p, t)) return false; return free(h, p, z); };
    // The free place nearest to `from` (left at t0) for ticks a..z, in time from there and on to `next` (at t1)
    function place(h, from, t0, a, z, next, t1) {
      const k = h === 'R' ? 1 : -1, shift = WV.bodyAt(walls, secOfTick(a)).x;      // past a wall the hand goes along with the body
      const across = Math.min(0, from[0] * k, next[0] * k) - 0.5;                   // not farther to the other side than it has to go
      for (const top of speeds) {
        let best = null, least = Infinity;
        for (let d = 0; d <= 9; d += 0.5) for (let i = 0; i < (d ? 24 : 1); i++) {
          const p = [from[0] + d * Math.cos(i * Math.PI / 12), from[1] + d * Math.sin(i * Math.PI / 12)];
          const cost = d + 0.25 * dist(p, next) + (z > a && Math.abs(p[1] - head.y) <= 0.8 ? 1.5 : 0) + (p[0] * k < 0 ? 1 : 0);
          if (cost >= least) continue;
          if (d && (L.reachFactor(p[0], p[1], limits) < 0.999 || (p[0] - shift) * k < across)) continue;
          if (speed(dist(from, p), t0, a) > top || speed(dist(p, next), z, t1) > top) continue;
          if (freeFor(h, p, a, z)) { best = p; least = cost; }
        }
        if (best) return best;
      }
      return null;
    }

    // ---- the notes ----------------------------------------------------------------------------
    const added = [], longer = new Map();       // longer: a note or rail of the dance -> the rail that goes on from it
    let rails = 0, taps = 0, missed = 0;
    for (const h of ['R', 'L']) {
      const mine = dance[h], others = dance[h === 'R' ? 'L' : 'R'], mineNew = [];
      const put = (p, a, z, on) => {
        const nodes = [];
        for (let t = a + HALF; t < z - 8; t += HALF) nodes.push({ tick: t, x: p[0], y: p[1] });
        if (z > a) nodes.push({ tick: z, x: p[0], y: p[1] });
        const o = { hand: h, head: { tick: a, x: p[0], y: p[1] }, nodes: nodes.length ? nodes : null, wait: 0 };
        added.push(o); if (on) longer.set(on, o);
        if (nodes.length) rails++; else taps++;
        mineNew.push({ a, z, pts: [o.head, ...nodes].map((q) => [q.tick, q.x, q.y]), o });
      };
      for (let i = 0; i + 1 < mine.length; i++) {
        const a = mine[i], b = mine[i + 1];
        if (secOfTick(b.a) - secOfTick(a.z) < LEAST) continue;
        const acts = others.filter((o) => o.z > a.z + STEP && o.a < b.a - STEP);
        if (!acts.length) continue;
        const last = xy(endOf(a)), next = xy(b.pts[0]), both = a.o.hand === 'B', groups = [];
        for (const o of acts) {                 // apart where both hands rest for long
          const g = groups[groups.length - 1];
          if (g && o.a - g.ends <= LONG) { g.acts.push(o); g.ends = Math.max(g.ends, o.z); } else groups.push({ acts: [o], ends: o.z });
        }
        let at = last, since = a.z;             // where the hand is, and since when
        groups.forEach((g, n) => {
          const stop = n < groups.length - 1 || b.a - g.ends >= 2 * BEAT ? g.ends + HALF : Infinity;     // both rest after that
          // 1. where it was last, as long as nothing comes there
          if (!n && g.acts[0].a - a.z < 2 * BEAT) {
            const from = both ? a.z + HALF : a.z;
            let lead = HALF;
            while (lead < b.a - from && speed(dist(last, next), b.a - lead, b.a) > Math.min(LET_GO, max) * 1.05) lead += HALF;
            const most = Math.min(b.a - lead, stop);
            let to = most;
            for (let t = Math.max(from, a.z + STEP); t <= most; t += STEP) if (!free(h, last, t)) { to = from + Math.floor((t - HALF - from) / HALF) * HALF; break; }
            if (to - from >= HOLD) { put(last, from, to, both ? null : a.o); since = to; }
          }
          // 2. what is left: with the hits of the other hand, and on the beats of its rails
          for (let turn = 0; turn < 8; turn++) {
            const fits = (t) => t >= since + EARLY && t <= b.a - EARLY, times = new Set(g.acts.map((o) => o.a).filter(fits));
            for (let t = a.z + BEAT; t <= Math.min(b.a - EARLY, stop); t += BEAT) if (fits(t) && g.acts.some((o) => o.a <= t + 2 && o.z >= t - 2)) times.add(t);
            if (!times.size) break;
            let done = false;
            for (const from of [...times].sort((x, y) => x - y)) {
              let p = null, to = from + Math.floor((Math.min(b.a - HALF, stop) - from) / HALF) * HALF;
              for (; to - from >= HOLD; to -= HALF) if ((p = place(h, at, since, from, to, next, b.a))) break;
              if (!p) { to = from; p = place(h, at, since, from, from, next, b.a); }
              if (p) { put(p, from, to); at = p; since = to; done = true; break; }
            }
            if (!done) { missed++; break; }
          }
        });
      }
      // the other hand has to keep clear of these too
      paths[h] = mine.concat(mineNew).sort((x, y) => x.a - y.a || x.z - y.z);
    }
    // the whole map: a rail that goes on from a note or a rail of the dance is one with it
    const joined = new Set(longer.values()), out = objects.map((o) => {
      const w = longer.get(o);
      return w ? Object.assign({}, o, { nodes: (o.nodes || []).concat(w.nodes), wait: w.head.tick - o.head.tick }) : o;
    }).concat(added.filter((o) => !joined.has(o)));
    const tickOf = (o) => (o.wall ? o.tick : o.head.tick);
    return { objects: out.sort((x, y) => tickOf(x) - tickOf(y)), added, rails, taps, missed };
  }
  return { fill };
});
