/*
 * The front view of a map, as the player sees it: the reach limits, the area in front of
 * the face, the notes coming in the next moment and the mannequin. Shared by the main tool
 * and the editor. Browser only.
 *
 *   const v = DanceFrontView.prepare(objects, bpm);       // writer objects (grid, ticks); or
 *                                     // a function tick -> s (TempoMap) in place of bpm
 *   DanceFrontView.draw(canvas, v, { T, limits, eye, mannequin, groove, colors, marked });
 */
(function (root) {
  'use strict';
  const L = root.DanceLayout, M = root.DanceMannequin, WV = root.DanceWallView;
  // where the mannequin's hands meet on a both-hands note: half a hand to each side
  const BOTH_GAP = 0.35;
  const AHEAD = 1.2, FLASH = 0.3;
  const WALL_ON_DARK = '#b79cf0';      // the page's wall color, light enough for the dark view
  const WALL_NAMES = { right: '右の壁 → 左へ傾ける', left: '左の壁 → 右へ傾ける', crouch: 'しゃがむ壁', center: '中央の壁', angle_right: '斜めの壁', angle_left: '斜めの壁' };

  // objects -> { data: [{ hand, t, x, y, nodes, src } | { wall, t, src }], handPaths, walls }
  function prepare(objects, bpm) {
    const sec = typeof bpm === 'function' ? bpm : (t) => t / 64 * 60 / bpm;
    const data = objects.map((o) => (o.wall
      ? { wall: o.wall, t: sec(o.tick), src: o }
      : { hand: o.hand, t: sec(o.head.tick), x: o.head.x, y: o.head.y, nodes: o.nodes && o.nodes.map((n) => ({ t: sec(n.tick), x: n.x, y: n.y })), src: o }));
    // each hand's hits, for the mannequin (a both-hands note is a hit of each hand)
    const handPaths = { R: [], L: [] };
    for (const o of data) {
      if (o.wall) continue;
      for (const h of o.hand === 'B' ? ['R', 'L'] : o.hand === 'L' ? ['L'] : ['R']) {
        const off = o.hand === 'B' ? (h === 'R' ? BOTH_GAP : -BOTH_GAP) : 0;
        const pts = [{ t: o.t, x: o.x, y: o.y }, ...(o.nodes || [])].map((p) => ({ t: p.t, x: p.x + off, y: p.y }));
        handPaths[h].push({ t0: pts[0].t, t1: pts[pts.length - 1].t, pts });
      }
    }
    for (const h of ['R', 'L']) handPaths[h].sort((a, b) => a.t0 - b.t0);
    // the walls, and for a center wall the side the notes around it are on
    const walls = data.filter((o) => o.wall).map((o) => {
      let x = 0;
      if (o.wall === 'center') for (const n of data) if (!n.wall && Math.abs(n.t - o.t) < 0.6) x += n.x;
      return { wall: o.wall, t: o.t, side: x > 0 ? 1 : -1 };
    });
    return { data, handPaths, walls };
  }

  /*
   * opts: { T (s), limits (cm, as DanceLayout.REACH_DEFAULTS), eye (cm or null = default),
   *         mannequin (bool), groove (DanceMannequin.grooveAt(), optional), colors: { R, L, B }, marked (Set of writer objects drawn
   *         with a ring: a selection), ahead (s, default 1.2) }
   */
  function draw(canvas, v, opts) {
    const g = canvas.getContext('2d'), W2 = canvas.width, U = W2 / 20, cx = W2 / 2, cy = W2 / 2 + U;
    const px = (x) => cx + x * U, py = (y) => cy - y * U;
    const col = opts.colors, ahead = opts.ahead || AHEAD;
    g.fillStyle = '#191b22'; g.fillRect(0, 0, W2, canvas.height);
    // the reach limits: a box with its corners cut by the diagonal limits
    const lm = opts.limits || L.REACH_DEFAULTS;
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.setLineDash([6, 6]); g.lineWidth = 1.5;
    const sx = L.cm(lm.side), ty = L.cm(lm.top), by = L.cm(lm.bottom);
    const du = L.cm(lm.diagUp) * Math.SQRT2, dd = L.cm(lm.diagDown) * Math.SQRT2;
    const ux = Math.min(sx, Math.max(0, du - ty)), uy = Math.min(ty, Math.max(0, du - sx));
    const lx = Math.min(sx, Math.max(0, dd - by)), ly = Math.min(by, Math.max(0, dd - sx));
    const oct = [[-ux, ty], [ux, ty], [sx, uy], [sx, -ly], [lx, -by], [-lx, -by], [-sx, -ly], [-sx, uy]];
    g.beginPath(); oct.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y)))); g.closePath(); g.stroke();
    const head = L.headOf(opts.eye != null ? { eye: L.cm(opts.eye) } : null);
    g.beginPath(); g.arc(px(head.x), py(head.y), head.r * U, 0, Math.PI * 2); g.stroke();
    // the reach of each arm around its shoulder
    const sh = L.shoulderOf(lm);
    g.strokeStyle = 'rgba(255,255,255,.08)';
    for (const k of [1, -1]) { g.beginPath(); g.arc(px(L.cm(sh.x) * k), py(L.cm(sh.y)), L.cm(sh.r) * U, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
    if (!v) return;
    const T = opts.T;
    // the walls coming, the nearest one on top; under the body and the notes
    const coming = v.walls.filter((w) => w.t >= T - 0.25 && w.t <= T + ahead).sort((a, b) => b.t - a.t);
    coming.forEach((w, i) => WV.draw(g, { px, py, U, wall: w.wall, dt: w.t - T, ahead, color: WALL_ON_DARK, label: i === coming.length - 1 }));
    // the mannequin, under the notes: the hands where the hits put them now
    if (opts.mannequin && M) {
      const body = { x: L.cm(sh.x), y: L.cm(sh.y), r: L.cm(sh.r) };
      const gv = opts.groove, rest = (k) => M.restWith(M.restOf(body, k), gv);
      const hands = { R: M.handAt(v.handPaths.R, T, rest(1)), L: M.handAt(v.handPaths.L, T, rest(-1)) };
      M.draw(g, {
        px, py, U, shoulder: body, eye: head.y, groove: gv, hands,
        colors: { body: '#dfe4f2', R: col.R, L: col.L, warn: '#ff6b6b' }, lean: M.leanWith(WV.bodyAt(v.walls, T), L.leanFor(hands.R, hands.L, lm)),
      });
    }
    // the next note of each hand gets a white outline, so the order is clear when dense
    const next = {};
    for (const o of v.data) {
      if (o.wall || o.t < T) continue;
      if (!next[o.hand] || o.t < next[o.hand].t) next[o.hand] = o;
    }
    const flashes = [], cursors = [], rings = [];
    for (const o of v.data) {
      if (o.wall) continue;
      const end = o.nodes ? o.nodes[o.nodes.length - 1].t : o.t;
      if (end < T - FLASH || o.t > T + ahead) continue;
      const c = col[o.hand] || col.R;
      if (opts.marked && opts.marked.has(o.src)) rings.push(o);
      if (o.nodes && end >= T - 0.05) {
        const pts = [{ t: o.t, x: o.x, y: o.y }, ...o.nodes];
        g.strokeStyle = c; g.globalAlpha = 0.75; g.lineWidth = 5; g.beginPath();
        let first = true;
        for (const n of pts) {
          if (n.t < T - 0.05 || n.t > T + ahead) continue;
          first ? g.moveTo(px(n.x), py(n.y)) : g.lineTo(px(n.x), py(n.y)); first = false;
        }
        g.stroke(); g.globalAlpha = 1;
        // while the rail is being followed: where the hand should be now
        if (T >= o.t && T <= end) {
          let i = 0;
          while (i < pts.length - 2 && pts[i + 1].t < T) i++;
          const a = pts[i], b = pts[i + 1], u = b.t > a.t ? (T - a.t) / (b.t - a.t) : 1;
          cursors.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, col: c });
        }
      }
      if (o.t >= T - 0.02) {
        const near = 1 - Math.min(1, Math.max(0, (o.t - T) / ahead));
        g.fillStyle = c; g.globalAlpha = 0.25 + 0.75 * near;
        g.beginPath(); g.arc(px(o.x), py(o.y), 6 + 16 * near, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        if (next[o.hand] === o) {
          g.strokeStyle = '#fff'; g.lineWidth = 3;
          g.beginPath(); g.arc(px(o.x), py(o.y), 9 + 16 * near, 0, Math.PI * 2); g.stroke();
        }
      } else if (T - o.t < FLASH) flashes.push({ o, col: c, age: (T - o.t) / FLASH });
    }
    // the moment a note is reached: a white flash and a ring that opens out
    for (const { o, col: c, age } of flashes) {
      g.globalAlpha = 1 - age;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(px(o.x), py(o.y), 22 * (1 - 0.4 * age), 0, Math.PI * 2); g.fill();
      g.strokeStyle = c; g.lineWidth = 4; g.beginPath(); g.arc(px(o.x), py(o.y), 22 + 30 * age, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
    }
    for (const c of cursors) {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(px(c.x), py(c.y), 11, 0, Math.PI * 2); g.fill();
      g.fillStyle = c.col; g.beginPath(); g.arc(px(c.x), py(c.y), 7, 0, Math.PI * 2); g.fill();
    }
    // the selection: a dashed yellow ring
    g.strokeStyle = '#ffe066'; g.lineWidth = 2; g.setLineDash([4, 4]);
    for (const o of rings) { g.beginPath(); g.arc(px(o.x), py(o.y), 28, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
  }

  root.DanceFrontView = { prepare, draw, WALL_NAMES };
})(typeof self !== 'undefined' ? self : this);
