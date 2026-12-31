/*
 * Placing dictionary tracks on the Synth Riders grid: reach (scale), height offset,
 * limits, checks, and conversion to synth-writer objects. Shared by the main tool
 * (index.html) and tools/make-trial.js. Runs in the browser and in Node.
 *
 * A "scale" is { x, y, dy }: grid units per body unit across and up, plus a vertical
 * shift in grid units (see DanceDictionary.toGrid). 1 grid unit = 0.1365 m.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    require('../dictionary/dance-dictionary.js');
    module.exports = factory(globalThis.DanceDictionary, require('./synth-writer.js'));
  } else root.DanceLayout = factory(root.DanceDictionary, root.SynthWriter);
})(typeof self !== 'undefined' ? self : this, function (D, W) {
  'use strict';

  const GRID_M = 0.1365;
  const HEAD = { x: 0, y: 2, r: 1.5 };            // area in front of the face, grid units (provisional)
  const EYE_BAND = { from: HEAD.y - 0.8, to: HEAD.y + 0.8 };  // rails here run along the line of sight
  const EYE_SHARE = 0.5;                          // a rail mostly inside the band is hard to see
  const FAST_MS = 6;                              // m/s; waack at ~5.5 m/s played fine on Quest
  const MIN_HAND_GAP = 1;                         // grid units between the hands while both are on notes
  const cm = (v) => v / (GRID_M * 100);           // centimetres -> grid units
  // default reach limits (cm from the body center): the 4th step of the reach trial
  // (trial 10), which was comfortable on Quest for the first player
  // opposite: the limits in % while the other hand reaches the opposite way (Quest: one hand
  // far out is fine, the body leans that way; both hands far out in opposite directions,
  // above all on rails, cannot lean both ways)
  // stretch: how much (%) an arm is stretched out while the hands do not pull to both sides
  // (see oneWay); 0 = never, the hands stay where the dictionary and the scale put them
  // shoulderY: the shoulder height (cm from the body center), from the player's
  // lengths (src/calibration.js); the first player's limits put it at the body center
  const REACH_DEFAULTS = { side: 105, top: 75, bottom: 75, diagUp: 95, diagDown: 85, opposite: 90, stretch: 100, shoulderY: 0 };
  const OPPOSITE_FROM_CM = 40;   // both hands at least this far from the body center
  const UP_DOWN_X = 25;          // cm: the up / down reach is measured with the hands this far out

  /*
   * Each hand reaches around its shoulder, not around the body center: a circle per hand.
   * The limits (side / top / bottom / diagonals) are measured on the hand's own side, so the
   * circle mostly matters across the body (the right hand far out on the left).
   * From the limits (cm): the shoulder height (limits.shoulderY, or else halfway between the
   * top and bottom reach), its distance from the center (side reach minus the arm), and the
   * arm: the farthest of the measured points from the shoulder, so the circle never cuts a
   * spot that was comfortable. Returns { x, y, r } in cm for the right shoulder.
   */
  function shoulderOf(limits) {
    const y = limits.shoulderY != null ? limits.shoulderY : (limits.top - limits.bottom) / 2;
    const r0 = (limits.top + limits.bottom) / 2;
    const x = Math.min(40, Math.max(15, limits.side - Math.sqrt(Math.max(0, r0 * r0 - y * y))));
    const d = limits.diagUp * Math.SQRT1_2;
    const pts = [[limits.side, 0], [UP_DOWN_X, limits.top], [UP_DOWN_X, -limits.bottom], [d, d]];
    const r = Math.max(...pts.map(([px, py]) => Math.hypot(px - x, py - y)));
    return { x, y, r };
  }

  // the factor (<= 1) that brings a point (grid units) of a hand inside its shoulder's circle,
  // moving it toward the body center. hand: 'R' / 'L' ('B': both hands must reach it)
  function armFactor(gx, gy, hand, limits) {
    const sh = shoulderOf(limits), r = cm(sh.r);
    const sides = hand === 'B' ? [1, -1] : [hand === 'L' ? -1 : 1];
    let f = 1;
    for (const k of sides) {
      const sx = cm(sh.x) * k, sy = cm(sh.y);
      if (Math.hypot(gx - sx, gy - sy) <= r) continue;
      const pp = gx * gx + gy * gy, ps = gx * sx + gy * sy, ss = sx * sx + sy * sy;
      if (ss >= r * r || pp === 0) continue;            // the center itself is out of reach
      f = Math.min(f, (ps + Math.sqrt(ps * ps - pp * (ss - r * r))) / pp);
    }
    return f;
  }

  // Reach per difficulty, as in the Quest trials (Easy = the reach of the first trial).
  const BASE_SCALES = {
    Easy: { x: 6.5, y: 4 },
    Normal: { x: 7.5, y: 4.6 },
    Hard: { x: 8, y: 4.9 },
    Expert: { x: 8, y: 4.9 },
    Master: { x: 8, y: 4.9 },
  };

  /*
   * The scale for one difficulty after the player's adjustments, kept inside the limits.
   * adjust: { spread (x1 = as is), height (x1), lift (cm, + = up),
   *           shoulder (cm, optional: the measured shoulder height, see DanceDictionary.gridY) }
   * limits: { side, top, bottom } in cm from the body centre (bottom is a positive number).
   * Dictionary shapes stay within |x| <= 1 and |y| <= 1 (body units), so the reach is
   * capped so that +-1 lands inside the limits; the lift is capped the same way.
   */
  function placement(base, adjust = {}, limits = null) {
    const spread = adjust.spread || 1, height = adjust.height || 1;
    let x = base.x * spread, y = base.y * spread * height, dy = cm(adjust.lift || 0);
    const notes = [];
    if (limits) {
      const side = cm(limits.side), top = cm(limits.top), bottom = -cm(limits.bottom);
      if (x > side) { x = side; notes.push('振りの横幅は「真横」の届く距離までに制限'); }
      // y + dy <= top and -y + dy >= bottom
      const room = (top - bottom) / 2;
      if (y > room) { y = room; notes.push('振りの縦幅は「真上」「真下」の届く距離までに制限'); }
      const dyMax = top - y, dyMin = bottom + y;
      if (dy > dyMax) { dy = dyMax; notes.push('振りの高さは「真上」の届く距離までに制限'); }
      if (dy < dyMin) { dy = dyMin; notes.push('振りの高さは「真下」の届く距離までに制限'); }
    }
    // the measured shoulder: its height, and its distance from the center as shoulderOf finds it
    const shoulderY = adjust.shoulder != null ? cm(adjust.shoulder) : null;
    const shoulderX = adjust.shoulder != null ? cm(shoulderOf(Object.assign({}, limits || REACH_DEFAULTS, { shoulderY: adjust.shoulder })).x) : null;
    return { x, y, dy, shoulderY, shoulderX, notes };
  }

  // the area in front of the face: HEAD, moved to the measured eye height if there is one
  const headOf = (scale) => (scale && scale.eye != null ? Object.assign({}, HEAD, { y: scale.eye }) : HEAD);

  // ---- hand positions ----------------------------------------------------------
  const handTracks = (ex, h) => ex[h].concat(ex.B);

  // where the hand is at beat t (grid units): on a rail, or between its hits
  function handAt(tracks, t, scale) {
    for (const tr of tracks) {
      if (tr.kind === 'rail' && t >= tr.points[0][0] && t <= tr.points[tr.points.length - 1][0]) {
        const [x, y] = D.railAt(tr, t); return D.toGrid(tr, x, y, scale);
      }
    }
    const keys = [];
    for (const tr of tracks) {
      const pts = tr.kind === 'rail' ? [tr.points[0], tr.points[tr.points.length - 1]] : tr.points;
      for (const p of pts) keys.push([p[0], ...D.toGrid(tr, p[1], p[2], scale)]);
    }
    if (!keys.length) return null;
    keys.sort((a, b) => a[0] - b[0]);
    if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (t <= b[0]) {
        const u = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
        return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      }
    }
    const z = keys[keys.length - 1];
    return [z[1], z[2]];
  }

  // handAt for many times in rising order: the hits are placed and sorted once instead of at
  // every call (measure() asks 24 times a beat, and composing a map calls it thousands of times)
  function handSampler(tracks, scale) {
    const rails = [], keys = [];
    for (const tr of tracks) {
      const a = tr.points[0], z = tr.points[tr.points.length - 1];
      if (tr.kind === 'rail') rails.push({ tr, from: a[0], to: z[0] });
      for (const p of tr.kind === 'rail' ? [a, z] : tr.points) keys.push([p[0], ...D.toGrid(tr, p[1], p[2], scale)]);
    }
    keys.sort((a, b) => a[0] - b[0]);
    let i = 0;
    return (t) => {
      for (const r of rails) {
        if (t >= r.from && t <= r.to) { const [x, y] = D.railAt(r.tr, t); return D.toGrid(r.tr, x, y, scale); }
      }
      if (!keys.length) return null;
      if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
      while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
      const a = keys[i], b = keys[i + 1];
      if (!b) return [a[1], a[2]];
      const u = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    };
  }

  // first and last hit of each hand: { R: { t, x, y }, L: ... } (null if the hand has none)
  function endsOf(ex, scale) {
    const out = { first: {}, last: {} };
    for (const h of ['R', 'L']) {
      const pts = [];
      for (const tr of handTracks(ex, h)) {
        const a = tr.points[0], z = tr.points[tr.points.length - 1];
        const rail = tr.kind === 'rail' && tr.points.length > 1;
        pts.push([a[0], ...D.toGrid(tr, a[1], a[2], scale), false], [z[0], ...D.toGrid(tr, z[1], z[2], scale), rail]);
      }
      pts.sort((a, b) => a[0] - b[0]);
      out.first[h] = pts.length ? { t: pts[0][0], x: pts[0][1], y: pts[0][2] } : null;
      const z = pts[pts.length - 1];
      // hit: the hand ends on a plain note (not the end of a rail)
      // rail: the hand ends following a rail (also when its end note is the last point)
      const rail = pts.some((p) => p[3] && Math.abs(p[0] - z[0]) < 1e-6);
      out.last[h] = pts.length ? { t: z[0], x: z[1], y: z[2], hit: !z[3], rail } : null;
    }
    return out;
  }

  // Turning back again and again after a short time tires the arm, whatever the way or the speed
  // (Load Test on Quest, 2026-12-24: a circle at the same speed and spacing was much easier, four
  // punches in a row were hard, two at the most). A turn: the way changes by over 120 degrees. It
  // is quick if the hand came from the turn before and goes on to the next within TURN_S seconds
  // each: a slow way in or out is a rest. Two punches (down, up, down, up) have two quick turns.
  // 0.2 s was played as hard; 0.3 s is not known, so the line is between them.
  const TURN_S = 0.25, MAX_TURNS = 2;
  // the longest row of quick turns a hand makes, at bpm
  function turnsOf(ex, scale, bpm) {
    let worst = 0;
    for (const h of ['R', 'L']) {
      const pts = handTracks(ex, h).flatMap((tr) => tr.points.map((p) => [p[0], ...D.toGrid(tr, p[1], p[2], scale)])).sort((a, b) => a[0] - b[0]);
      if (pts.length < 4) continue;
      const at = [pts[0][0]];                    // beats: the first point, every turn, the last point
      let way = null;
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][1] - pts[i - 1][1], dy = pts[i][2] - pts[i - 1][2], d = Math.hypot(dx, dy);
        if (d < 1e-6) continue;                  // staying in place
        const now = [dx / d, dy / d];
        if (way && way[0] * now[0] + way[1] * now[1] < -0.5) at.push(pts[i - 1][0]);
        way = now;
      }
      at.push(pts[pts.length - 1][0]);
      const quick = (i) => (at[i] - at[i - 1]) * 60 / bpm <= TURN_S + 1e-3;
      for (let i = 1, row = 0; i + 1 < at.length; i++) { row = quick(i) && quick(i + 1) ? row + 1 : 0; worst = Math.max(worst, row); }
    }
    return worst;
  }

  /*
   * The checks of the dictionary preview, for an expanded phrase or move.
   * Returns { head, eye, fast, gap, vmax, box } (true = problem; box = extent in grid units).
   * scale.eye (grid units, optional): the player's eye height
   * (src/calibration.js); the head area and the eye band follow it.
   */
  function measure(ex, scale, bpm) {
    const step = 1 / 24, secPerBeat = 60 / bpm;
    const head = headOf(scale), band = { from: head.y - 0.8, to: head.y + 0.8 };
    const res = { head: false, eye: false, fast: false, gap: false, vmax: 0, box: { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity } };
    const active = { R: new Map(), L: new Map() };
    const on = (h, g, t) => {
      if (Math.hypot(g[0] - head.x, g[1] - head.y) < head.r) res.head = true;
      const b = res.box;
      b.x0 = Math.min(b.x0, g[0]); b.x1 = Math.max(b.x1, g[0]); b.y0 = Math.min(b.y0, g[1]); b.y1 = Math.max(b.y1, g[1]);
      if (active[h]) active[h].set(Math.round(t * 24), g);
    };
    for (const h of ['R', 'L', 'B']) {
      for (const tr of ex[h]) {
        if (tr.kind === 'notes') { tr.points.forEach((p) => on(h, D.toGrid(tr, p[1], p[2], scale), p[0])); continue; }
        const t0 = tr.points[0][0], t1 = tr.points[tr.points.length - 1][0];
        let n = 0, inEye = 0;
        for (let t = t0; t <= t1 + 1e-9; t += step) {
          const g = D.toGrid(tr, ...D.railAt(tr, t), scale);
          on(h, g, t); n++;
          if (g[1] >= band.from && g[1] <= band.to) inEye++;
        }
        if (n && inEye / n > EYE_SHARE) res.eye = true;
      }
    }
    for (const h of ['R', 'L']) {
      const tracks = handTracks(ex, h);
      if (!tracks.length) continue;
      let prev = null;
      const at = handSampler(tracks, scale);
      for (let t = 0; t <= ex.beats + 1e-9; t += step) {
        const g = at(t);
        if (prev) res.vmax = Math.max(res.vmax, Math.hypot(g[0] - prev[0], g[1] - prev[1]) * GRID_M / (step * secPerBeat));
        prev = g;
      }
    }
    res.fast = res.vmax > FAST_MS;
    res.turns = turnsOf(ex, scale, bpm);
    for (const [k, a] of active.R) {
      const b = active.L.get(k);
      if (b && Math.hypot(a[0] - b[0], a[1] - b[1]) < MIN_HAND_GAP) res.gap = true;
    }
    return res;
  }

  // ---- conversion to writer objects ---------------------------------------------
  /*
   * items: [{ startBeat, ex, walls, beatScale? }] -> writer objects in grid units and ticks.
   * beatScale stretches the item's beats (2 = one dance beat every two music beats).
   */
  /*
   * The reach limits as an octagon around the body center (cm): side, top, bottom and the
   * two diagonals (diagUp / diagDown: distance along the 45-degree line). The box of
   * side / top / bottom alone left its corners far out of reach: at side 105 and top 75 the
   * corner is 129 cm away, while about 95 cm was comfortable on Quest.
   * Returns the factor (<= 1) that brings a point (grid units) onto the octagon.
   */
  function reachFactor(gx, gy, limits) {
    const x = Math.abs(gx) * GRID_M * 100, y = gy * GRID_M * 100;
    let f = 1;
    const cap = (v, lim) => { if (lim > 0 && v > lim) f = Math.min(f, lim / v); };
    cap(x, limits.side);
    cap(y, limits.top);
    cap(-y, limits.bottom);
    cap((x + y) / Math.SQRT2, limits.diagUp);
    cap((x - y) / Math.SQRT2, limits.diagDown);
    return f;
  }

  // A scale that keeps every point inside the limits (cm), pulling points beyond them in
  // toward the body center. Used for composing too, so the checks (same spot, speed) see
  // the positions the player will get.
  function limitScale(scale, limits) {
    if (!limits) return scale;
    return Object.assign({}, scale, { limits, clamp: (gx, gy) => { const f = reachFactor(gx, gy, limits); return f < 1 ? [gx * f, gy * f] : [gx, gy]; } });
  }

  // A hand point pulled in further while the other hand reaches the opposite way
  // (limits.opposite, see REACH_DEFAULTS). other: the other hand at that moment (grid).
  function oppositeClamp(gx, gy, other, limits) {
    const pct = limits.opposite;
    if (!other || !(pct > 0 && pct < 100)) return [gx, gy];
    const far = cm(OPPOSITE_FROM_CM);
    if (Math.hypot(gx, gy) < far || Math.hypot(other[0], other[1]) < far) return [gx, gy];
    if (gx * other[0] + gy * other[1] >= 0) return [gx, gy];        // not opposite ways
    const k = pct / 100, lim = {};
    for (const key of ['side', 'top', 'bottom', 'diagUp', 'diagDown']) lim[key] = limits[key] * k;
    const f = reachFactor(gx, gy, lim);
    return f < 1 ? [gx * f, gy * f] : [gx, gy];
  }

  // how far the shoulders move sideways when the body leans past a wall (a first guess)
  const LEAN_CM = 25;

  /*
   * One arm out, or both arms to the same side (the K, a bow, both hands swung across): the
   * body leans along, so the arms can be stretched right out. Both arms out to both sides
   * (the T, the high V) cannot lean two ways and keep the closer limits (Quest).
   * r, l: the hands (grid units; null = that hand has nothing to do). Returns
   *   free: 1 = one way, 0 = pulling to both sides, in between a smooth change
   *   lean: how far the shoulders go along on their own (grid units, + = right)
   *   most: how far they can go when a hand needs it (both hands on one side: the trunk turns)
   */
  const PULL_CM = [10, 30];      // both hands past their shoulders by this much: free 1 .. 0
  const LEAN_ONE = 10;           // cm the shoulders follow an arm that is out
  const SIDE_ONE = 40, SIDE_BOTH = 35;   // cm the hands are out on a side for all of the lean
  const REST_X = 20;             // cm: a hand with nothing to do hangs about here
  const clamp1 = (v) => Math.max(0, Math.min(1, v));
  function oneWay(r, l, limits) {
    const sh = shoulderOf(limits).x, xr = r ? r[0] / cm(1) : REST_X, xl = l ? l[0] / cm(1) : -REST_X;
    const pull = Math.min(xr - sh, -xl - sh), mean = (xr + xl) / 2;
    const free = clamp1((PULL_CM[1] - pull) / (PULL_CM[1] - PULL_CM[0]));
    const both = xr * xl > 0 ? Math.min(Math.abs(xr), Math.abs(xl)) : 0;
    const lean = Math.sign(mean) * LEAN_ONE * clamp1(Math.abs(mean) / SIDE_ONE) * free;
    const most = Math.sign(mean) * Math.max(Math.abs(lean), LEAN_CM * clamp1(both / SIDE_BOTH) * free);
    return { free, lean: cm(lean), most: cm(most) };
  }

  // The factor that brings a point inside the reach with the shoulders moved sideways by s
  // (grid units), toward the body center moved along: { x, y, f }
  function reachFrom(gx, gy, hand, limits, s) {
    const f = Math.min(reachFactor(gx - s, gy, limits), armFactor(gx - s, gy, hand, limits));
    return { x: s + (gx - s) * f, y: gy * f, f };
  }
  // inside the reach standing or with the shoulders moved by up to s, whichever is nearer
  function reachWith(gx, gy, hand, limits, s) {
    const a = reachFrom(gx, gy, hand, limits, 0);
    if (a.f >= 1 || !s) return [a.x, a.y];
    const b = reachFrom(gx, gy, hand, limits, s);
    return Math.hypot(gx - a.x, gy - a.y) <= Math.hypot(gx - b.x, gy - b.y) ? [a.x, a.y] : [b.x, b.y];
  }

  // An arm that is nearly straight is stretched right out: from STRETCH_FROM[0] of its length
  // on it goes farther, from [1] on to its full length with the shoulders along (lean). An arm
  // that is meant to be bent stays, and a small dance (Easy, quiet parts) stays smaller.
  const STRETCH_FROM = [0.7, 0.9];
  function stretched(gx, gy, hand, limits, lean) {
    const sh = shoulderOf(limits), sx = cm(sh.x) * (hand === 'L' ? -1 : 1), sy = cm(sh.y), r = cm(sh.r);
    const dx = gx - sx, dy = gy - sy, d = Math.hypot(dx, dy);
    const u = clamp1((d / r - STRETCH_FROM[0]) / (STRETCH_FROM[1] - STRETCH_FROM[0])) * clamp1(limits.stretch / 100);
    if (!u) return [gx, gy];
    const t = reachFrom(sx + lean + dx / d * r, sy + dy / d * r, hand, limits, lean);
    // only ever outward
    if ((t.x - gx) * dx + (t.y - gy) * dy <= 0) return [gx, gy];
    return [gx + (t.x - gx) * u, gy + (t.y - gy) * u];
  }

  // How far the shoulders lean for these hands (grid units), for drawing the body: as oneWay,
  // and on up to its most if a hand is still out of reach
  function leanFor(r, l, limits) {
    if (!limits.stretch) return 0;
    const w = oneWay(r, l, limits), sh = shoulderOf(limits), len = cm(sh.r);
    let s = w.lean;
    for (const [p, k] of [[r, 1], [l, -1]]) {
      if (!p || !w.most) continue;
      const room = Math.sqrt(Math.max(0, len * len - (p[1] - cm(sh.y)) ** 2)), dir = Math.sign(w.most);
      const need = (p[0] - cm(sh.x) * k) * dir - room;
      if (need > s * dir) s = Math.min(need, Math.abs(w.most)) * dir;
    }
    return s;
  }

  /*
   * A stretched note or rail goes back (half, then all of the way) to where it would be without
   * stretching if it would pass in front of the face, bring the hands too close together, or
   * make the hand faster than KEEP_MS on the rail or on the way to its neighbours, and did not
   * before. Notes and rails of a hand
   * that touch go back together. A point has its place without stretching in nx, ny (removed
   * here). objects: in any order; bpm: music beats per minute.
   */
  const KEEP_MS = 5;             // m/s; the composer keeps the ways between moves below 4
  function settle(objects, scale, bpm) {
    const list = objects.filter((o) => !o.wall).map((o) => ({ o, pts: [o.head].concat(o.nodes || []), back: 0 })).filter((s) => s.pts[0].nx != null);
    const head = headOf(scale), sec = 60 / bpm / W.TICKS_PER_BEAT, parent = new Map();
    const at = (p, back) => (back ? [p.x + (p.nx - p.x) * back, p.y + (p.ny - p.y) * back] : [p.x, p.y]);
    const root = (s) => { while (parent.has(s)) s = parent.get(s); return s; };
    const back = (s) => root(s).back;
    const speed = (a, b, ka, kb) => { const p = at(a, ka), q = at(b, kb); return Math.hypot(q[0] - p[0], q[1] - p[1]) * GRID_M / (Math.abs(b.tick - a.tick) * sec); };
    const faceHit = (s, k) => s.pts.some((p, i) => {
      const a = at(p, k), b = i + 1 < s.pts.length ? at(s.pts[i + 1], k) : a, dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy;
      const u = n ? clamp1(((head.x - a[0]) * dx + (head.y - a[1]) * dy) / n) : 0;
      return Math.hypot(a[0] + dx * u - head.x, a[1] + dy * u - head.y) < head.r;
    });
    const rows = ['R', 'L'].map((h) => list.filter((s) => s.o.hand === h || s.o.hand === 'B').sort((a, b) => a.pts[0].tick - b.pts[0].tick));
    const end = (s) => s.pts[s.pts.length - 1];
    // where a hand is on its note or rail at a tick
    const along = (s, t, k) => {
      const i = Math.max(1, s.pts.findIndex((p) => p.tick >= t)), a = s.pts[i - 1], b = s.pts[i];
      if (!b || b.tick === a.tick) return at(a, k);
      const p = at(a, k), q = at(b, k), u = clamp1((t - a.tick) / (b.tick - a.tick));
      return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
    };
    // the notes and rails of the two hands that sound together, with the ticks to look at
    const pairs = [], left = list.filter((s) => s.o.hand === 'L').sort((a, b) => a.pts[0].tick - b.pts[0].tick);
    let from = 0;
    for (const a of list.filter((s) => s.o.hand === 'R').sort((x, y) => x.pts[0].tick - y.pts[0].tick)) {
      while (from < left.length && end(left[from]).tick < a.pts[0].tick) from++;
      for (let i = from; i < left.length && left[i].pts[0].tick <= end(a).tick; i++) {
        const b = left[i], t0 = Math.max(a.pts[0].tick, b.pts[0].tick), t1 = Math.min(end(a).tick, end(b).tick);
        if (t0 > t1) continue;
        const ts = []; for (let t = t0; t < t1; t += 4) ts.push(t); ts.push(t1);
        pairs.push([a, b, ts]);
      }
    }
    const close = (a, b, ts, ka, kb) => ts.some((t) => { const p = along(a, t, ka), q = along(b, t, kb); return Math.hypot(p[0] - q[0], p[1] - q[1]) < MIN_HAND_GAP; });
    for (const row of rows) for (let i = 1; i < row.length; i++) {
      const a = root(row[i - 1]), b = root(row[i]);
      if (a !== b && row[i].pts[0].tick <= end(row[i - 1]).tick) parent.set(b, a);
    }
    for (let round = 0; round < 6; round++) {
      const bad = new Set();
      for (const s of list) {
        const k = back(s);
        if (k >= 1) continue;
        if (faceHit(s, k) && !faceHit(s, 1)) bad.add(root(s));
        for (let i = 1; i < s.pts.length; i++) {
          const v = speed(s.pts[i - 1], s.pts[i], k, k);
          if (v > KEEP_MS && v > speed(s.pts[i - 1], s.pts[i], 1, 1) + 1e-6) { bad.add(root(s)); break; }
        }
      }
      for (const row of rows) for (let i = 1; i < row.length; i++) {
        const a = row[i - 1], b = row[i], ka = back(a), kb = back(b);
        if ((ka >= 1 && kb >= 1) || b.pts[0].tick <= end(a).tick) continue;
        const v = speed(end(a), b.pts[0], ka, kb);
        if (v > KEEP_MS && v > speed(end(a), b.pts[0], 1, 1) + 1e-6) { bad.add(root(a)); bad.add(root(b)); }
      }
      for (const [a, b, ts] of pairs) {
        const ka = back(a), kb = back(b);
        if ((ka < 1 || kb < 1) && close(a, b, ts, ka, kb) && !close(a, b, ts, 1, 1)) { bad.add(root(a)); bad.add(root(b)); }
      }
      if (!bad.size) break;
      for (const s of bad) s.back = Math.min(1, s.back + 0.5);
    }
    for (const s of list) {
      const k = back(s);
      for (const p of s.pts) { const [x, y] = at(p, k); p.x = x; p.y = y; delete p.nx; delete p.ny; }
    }
    return objects;
  }

  // The count of hits pulled in by the limits of the scale (see limitScale) is objects.pulled.
  // opts: { bpm (music beats per minute, for settle; default 128),
  //         settle: false = the caller puts more objects together and calls settle() itself }
  function toObjects(items, scale, phaseTick, opts = {}) {
    const tick = (b) => phaseTick + Math.round(b * W.TICKS_PER_BEAT);
    let pulled = 0, ex = null;
    const OTHER = { R: 'L', L: 'R' }, plain = Object.assign({}, scale, { clamp: null });
    const pt = (tr, b, x, y, head, hand, t) => {
      let [gx, gy] = D.toGrid(tr, x, y, scale), pull = false, near = null;
      if (scale.limits && !tr.free && !tr.lean && scale.limits.stretch) {
        const lim = scale.limits, [rx, ry] = D.toGrid(tr, x, y, plain);
        const other = OTHER[hand] ? handAt(handTracks(ex, OTHER[hand]), t, plain) : [rx, ry];
        const w = oneWay(hand === 'L' ? other : [rx, ry], hand === 'L' ? [rx, ry] : other, lim);
        // both ways: the closer limits, as measured with both arms out
        let q = OTHER[hand] ? oppositeClamp(gx, gy, other, lim) : [gx, gy];
        const f = armFactor(q[0], q[1], hand, lim); q = [q[0] * f, q[1] * f];
        near = q;
        // close: a pose with an arm straight up keeps the closer limits too (chosen on the ideas page)
        if (w.free > 0 && !tr.close) {
          let p = reachWith(rx, ry, hand, lim, w.most);
          pull = Math.hypot(p[0] - rx, p[1] - ry) > 1e-6;
          // shapes (a pivot) keep their form; a yellow note is met by both hands
          if (OTHER[hand] && !tr.pivot) p = stretched(p[0], p[1], hand, lim, w.lean);
          q = [q[0] + (p[0] - q[0]) * w.free, q[1] + (p[1] - q[1]) * w.free];
        }
        if ((w.free < 1 || tr.close) && Math.hypot(q[0], q[1]) < Math.hypot(rx, ry) - 1e-6) pull = true;
        [gx, gy] = q;
      } else if (scale.limits && !tr.free && tr.lean) {
        // the body leans toward the wall's far side: the reach moves with it (LEAN_CM). A
        // note the hand reaches either way, standing or leaning, is kept where it is reached
        // best (the hand on the other side still has its standing reach).
        const s = tr.lean * cm(LEAN_CM);
        const fs = armFactor(gx, gy, hand, scale.limits), fl = armFactor(gx - s, gy, hand, scale.limits);
        if (fs < 1 && fl < 1) {
          const a = [gx * fs, gy * fs], b = [s + (gx - s) * fl, gy * fl];
          [gx, gy] = Math.hypot(a[0], a[1]) >= Math.hypot(b[0], b[1]) ? a : b;
        }
      } else if (scale.limits && !tr.free) {
        if (OTHER[hand] && scale.limits.opposite) {
          const other = handAt(handTracks(ex, OTHER[hand]), t, scale);
          [gx, gy] = oppositeClamp(gx, gy, other, scale.limits);
        }
        const f = armFactor(gx, gy, hand, scale.limits);
        if (f < 1) { gx *= f; gy *= f; }
      }
      if (head && scale.limits) {
        const [rx, ry] = D.toGrid(tr, x, y, plain);
        if (scale.limits.stretch && !tr.free && !tr.lean ? pull : Math.hypot(rx - gx, ry - gy) > 1e-6) pulled++;
      }
      return near ? { tick: tick(b), x: gx, y: gy, nx: near[0], ny: near[1] } : { tick: tick(b), x: gx, y: gy };
    };
    const objects = [];
    for (const it of items) {
      const k = it.beatScale || 1;
      const at = (b) => it.startBeat + b * k;
      ex = it.ex;
      for (const w of it.walls || []) objects.push({ wall: w.wall, tick: tick(at(w.beat)) });
      for (const hand of ['R', 'L', 'B']) {
        for (const tr of it.ex[hand]) {
          if (tr.kind === 'notes' || tr.points.length < 2) {
            for (const p of tr.points) objects.push({ hand, head: pt(tr, at(p[0]), p[1], p[2], true, hand, p[0]), nodes: null });
            continue;
          }
          const t0 = tr.points[0][0], t1 = tr.points[tr.points.length - 1][0];
          const times = [];
          if (tr.interp === 'linear') {
            // keep the corners sharp: extra nodes just before and after each corner
            tr.points.forEach((p, i) => {
              const isCorner = i > 0 && i < tr.points.length - 1;
              if (isCorner) times.push(p[0] - 1 / 16);
              times.push(p[0]);
              if (isCorner) times.push(p[0] + 1 / 16);
            });
          } else {
            // smooth rails: one node every quarter beat
            for (let t = t0; t < t1 - 1e-6; t += 0.25) times.push(t);
            times.push(t1);
          }
          const nodes = times.map((t, i) => { const [x, y] = D.railAt(tr, t); return pt(tr, at(t), x, y, i === 0, hand, t); });
          objects.push({ hand, head: nodes[0], nodes: nodes.slice(1) });
        }
      }
    }
    objects.pulled = pulled;
    if (opts.settle !== false) settle(objects, scale, opts.bpm || (items[0] && items[0].bpm) || 128);
    return objects;
  }

  /*
   * The wall rules (from the Quest trials), checked on finished objects:
   *  - a wall needs a note within 2 beats (a map with only walls left seems to end there)
   *  - two walls of the same kind in a row need a hit between them (a reason to come back)
   *  - the map ends with a note
   * Returns a list of problems (empty = fine).
   */
  const WALL_NOTE_BEATS = 2;
  function checkWalls(objects) {
    const notes = objects.filter((o) => !o.wall).map((o) => o.head.tick).sort((a, b) => a - b);
    const walls = objects.filter((o) => o.wall).sort((a, b) => a.tick - b.tick);
    const problems = [];
    const near = (t) => notes.some((n) => Math.abs(n - t) <= WALL_NOTE_BEATS * W.TICKS_PER_BEAT);
    walls.forEach((w, i) => {
      if (!near(w.tick)) problems.push(`wall ${w.wall} at tick ${w.tick} has no note within ${WALL_NOTE_BEATS} beats`);
      const next = walls[i + 1];
      if (next && next.wall === w.wall && !notes.some((n) => n > w.tick && n < next.tick)) {
        problems.push(`two ${w.wall} walls in a row (ticks ${w.tick}, ${next.tick}) with no hit between them`);
      }
    });
    if (walls.length && notes.length && walls[walls.length - 1].tick >= notes[notes.length - 1]) {
      problems.push('the last object is a wall; the map must end with a note');
    }
    return problems;
  }

  return { MAX_TURNS,
    GRID_M, HEAD, EYE_BAND, FAST_MS, BASE_SCALES, cm, headOf,
    placement, handAt, handTracks, endsOf, measure, toObjects, checkWalls, reachFactor, limitScale, REACH_DEFAULTS,
    shoulderOf, armFactor, LEAN_CM, oneWay, leanFor, settle,
  };
});
