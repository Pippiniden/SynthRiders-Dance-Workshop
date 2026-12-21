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
  // shoulderY: the shoulder height (cm from the body center), measured with the measuring
  // map; the first player's limits put it at the body center
  const REACH_DEFAULTS = { side: 105, top: 75, bottom: 75, diagUp: 95, diagDown: 85, opposite: 90, shoulderY: 0 };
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
      if (x > side) { x = side; notes.push('横の上限で狭めました'); }
      // y + dy <= top and -y + dy >= bottom
      const room = (top - bottom) / 2;
      if (y > room) { y = room; notes.push('縦の上限で低くしました'); }
      const dyMax = top - y, dyMin = bottom + y;
      if (dy > dyMax) { dy = dyMax; notes.push('上の上限で高さを下げました'); }
      if (dy < dyMin) { dy = dyMin; notes.push('下の上限で高さを上げました'); }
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

  /*
   * The checks of the dictionary preview, for an expanded phrase or move.
   * Returns { head, eye, fast, gap, vmax, box } (true = problem; box = extent in grid units).
   * scale.eye (grid units, optional): the player's eye height, measured with the measuring
   * map; the head area and the eye band follow it.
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

  // The count of hits pulled in by the limits of the scale (see limitScale) is objects.pulled.
  // how far the shoulders move sideways when the body leans past a wall (a first guess)
  const LEAN_CM = 25;
  function toObjects(items, scale, phaseTick) {
    const tick = (b) => phaseTick + Math.round(b * W.TICKS_PER_BEAT);
    let pulled = 0, ex = null;
    const OTHER = { R: 'L', L: 'R' };
    const pt = (tr, b, x, y, head, hand, t) => {
      let [gx, gy] = D.toGrid(tr, x, y, scale);
      if (scale.limits && !tr.free && tr.lean) {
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
        const [rx, ry] = D.toGrid(tr, x, y, Object.assign({}, scale, { clamp: null }));
        if (Math.hypot(rx - gx, ry - gy) > 1e-6) pulled++;
      }
      return { tick: tick(b), x: gx, y: gy };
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

  return {
    GRID_M, HEAD, EYE_BAND, FAST_MS, BASE_SCALES, cm, headOf,
    placement, handAt, handTracks, endsOf, measure, toObjects, checkWalls, reachFactor, limitScale, REACH_DEFAULTS,
    shoulderOf, armFactor, LEAN_CM,
  };
});
