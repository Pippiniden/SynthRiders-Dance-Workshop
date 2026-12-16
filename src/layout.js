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

  // Reach per difficulty, as in the Quest trials (Easy = the reach of the first trial).
  const BASE_SCALES = {
    Easy: { x: 6.5, y: 4 },
    Normal: { x: 7.5, y: 4.6 },
    Hard: { x: 8, y: 4.9 },
    Expert: { x: 8, y: 4.9 },
  };

  /*
   * The scale for one difficulty after the player's adjustments, kept inside the limits.
   * adjust: { spread (x1 = as is), height (x1), lift (cm, + = up) }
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
    return { x, y, dy, notes };
  }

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

  // first and last hit of each hand: { R: { t, x, y }, L: ... } (null if the hand has none)
  function endsOf(ex, scale) {
    const out = { first: {}, last: {} };
    for (const h of ['R', 'L']) {
      const pts = [];
      for (const tr of handTracks(ex, h)) {
        const a = tr.points[0], z = tr.points[tr.points.length - 1];
        pts.push([a[0], ...D.toGrid(tr, a[1], a[2], scale)], [z[0], ...D.toGrid(tr, z[1], z[2], scale)]);
      }
      pts.sort((a, b) => a[0] - b[0]);
      out.first[h] = pts.length ? { t: pts[0][0], x: pts[0][1], y: pts[0][2] } : null;
      const z = pts[pts.length - 1];
      out.last[h] = pts.length ? { t: z[0], x: z[1], y: z[2] } : null;
    }
    return out;
  }

  /*
   * The checks of the dictionary preview, for an expanded phrase or move.
   * Returns { head, eye, fast, gap, vmax, box } (true = problem; box = extent in grid units).
   */
  function measure(ex, scale, bpm) {
    const step = 1 / 24, secPerBeat = 60 / bpm;
    const res = { head: false, eye: false, fast: false, gap: false, vmax: 0, box: { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity } };
    const active = { R: new Map(), L: new Map() };
    const on = (h, g, t) => {
      if (Math.hypot(g[0] - HEAD.x, g[1] - HEAD.y) < HEAD.r) res.head = true;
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
          if (g[1] >= EYE_BAND.from && g[1] <= EYE_BAND.to) inEye++;
        }
        if (n && inEye / n > EYE_SHARE) res.eye = true;
      }
    }
    for (const h of ['R', 'L']) {
      const tracks = handTracks(ex, h);
      if (!tracks.length) continue;
      let prev = null;
      for (let t = 0; t <= ex.beats + 1e-9; t += step) {
        const g = handAt(tracks, t, scale);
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
  function toObjects(items, scale, phaseTick) {
    const tick = (b) => phaseTick + Math.round(b * W.TICKS_PER_BEAT);
    const pt = (tr, b, x, y) => { const [gx, gy] = D.toGrid(tr, x, y, scale); return { tick: tick(b), x: gx, y: gy }; };
    const objects = [];
    for (const it of items) {
      const k = it.beatScale || 1;
      const at = (b) => it.startBeat + b * k;
      for (const w of it.walls || []) objects.push({ wall: w.wall, tick: tick(at(w.beat)) });
      for (const hand of ['R', 'L', 'B']) {
        for (const tr of it.ex[hand]) {
          if (tr.kind === 'notes' || tr.points.length < 2) {
            for (const p of tr.points) objects.push({ hand, head: pt(tr, at(p[0]), p[1], p[2]), nodes: null });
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
          const nodes = times.map((t) => { const [x, y] = D.railAt(tr, t); return pt(tr, at(t), x, y); });
          objects.push({ hand, head: nodes[0], nodes: nodes.slice(1) });
        }
      }
    }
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
    GRID_M, HEAD, EYE_BAND, FAST_MS, BASE_SCALES, cm,
    placement, handAt, handTracks, endsOf, measure, toObjects, checkWalls,
  };
});
