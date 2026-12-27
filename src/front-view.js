/*
 * The front view of a map, as the player sees it: the reach limits, the area in front of
 * the face, the notes coming in the next moment and the mannequin. Shared by the main tool
 * and the editor. Browser only.
 *
 *   const v = DanceFrontView.prepare(objects, bpm);       // writer objects (grid, ticks); or
 *                                     // a function tick -> s (TempoMap) in place of bpm
 *                                     // ({ wait: limits } after it: see waits())
 *   DanceFrontView.draw(canvas, v, { T, limits, eye, mannequin, groove, colors, marked });
 *   DanceFrontView.drawTop(canvas, v, { ...the same, map });     // from above: left-right and time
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
  function prepare(objects, bpm, opts) {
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
    if (opts && opts.wait && M) waits(handPaths, opts.wait);
    // the walls, and for a center wall the side the notes around it are on
    const walls = data.filter((o) => o.wall).map((o) => {
      let x = 0;
      if (o.wall === 'center') for (const n of data) if (!n.wall && Math.abs(n.t - o.t) < 0.6) x += n.x;
      return { wall: o.wall, t: o.t, side: x > 0 ? 1 : -1 };
    });
    return { data, handPaths, walls };
  }

  /*
   * Where a hand waits while the other one dances (para para: "the right hand stays, the left ..."):
   * where it was last, or in front of the waist when the body cannot reach both that and what the
   * other hand does. Marks the hits it waits after (`wait`, see DanceMannequin.handAt).
   */
  function waits(paths, limits) {
    const sh = L.shoulderOf(limits), x = L.cm(sh.x), y = L.cm(sh.y), r = L.cm(sh.r);
    const over = (p, k, lean) => Math.hypot(p[0] - x * k - lean, p[1] - y) > r * 1.03;
    const both = (h, mine, other) => { const R = h === 'R' ? mine : other, l = h === 'R' ? other : mine, lean = L.leanFor(R, l, limits); return over(R, 1, lean) || over(l, -1, lean); };
    for (const [h, k] of [['R', 1], ['L', -1]]) {
      const mine = paths[h], others = paths[h === 'R' ? 'L' : 'R'], rest = M.restOf({ x, y, r }, k);
      let from = 0;
      for (let i = 0; i < mine.length - 1; i++) {
        const a = mine[i], b = mine[i + 1];
        if (b.t0 - a.t1 < M.WAIT_IN * 1.5) continue;
        while (from < others.length && others[from].t1 <= a.t1 + 0.05) from++;
        const at = [];
        for (let j = from; j < others.length && others[j].t0 < b.t0 - 0.05; j++) for (const p of others[j].pts) if (p.t > a.t1 && p.t < b.t0) at.push([p.x, p.y]);
        if (!at.length) continue;
        const z = a.pts[a.pts.length - 1], stay = [z.x, z.y];
        a.wait = at.some((o) => both(h, stay, o) && !both(h, rest, o)) ? 'rest' : 'stay';
      }
    }
  }

  /*
   * opts: { T (s), limits (cm, as DanceLayout.REACH_DEFAULTS), eye (cm or null = default),
   *         mannequin (bool), groove (DanceMannequin.grooveAt(), optional), colors: { R, L, B }, marked (Set of writer objects drawn
   *         with a ring: a selection), ahead (s, default 1.2) }
   */
  // white dots, not the dashes in red of an arm out of reach, nor the full ring of the next note
  function waitRing(g, x, y, r) {
    g.save(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = Math.max(3, r * 0.24); g.lineCap = 'round'; g.setLineDash([0.1, r * Math.PI / 5]);
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.restore();
  }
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
      const hands = { R: M.handAt(v.handPaths.R, T, rest(1), gv), L: M.handAt(v.handPaths.L, T, rest(-1), gv) };
      M.draw(g, {
        px, py, U, shoulder: body, eye: head.y, groove: gv, hands,
        colors: { body: '#dfe4f2', R: col.R, L: col.L, warn: '#ff6b6b' }, lean: M.leanWith(WV.bodyAt(v.walls, T), L.leanFor(hands.R, hands.L, lm)),
      });
      // a hand that waits: a dotted ring around it
      for (const h of ['R', 'L']) if (M.waitingAt(v.handPaths[h], T)) waitRing(g, px(hands[h][0]), py(hands[h][1]), U * 0.75);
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

  /*
   * The same moment from above: left and right as in the front view, the time to come going up.
   * The player is at the bottom and every note comes down to one line; the depth of the hands is
   * not in a map, so the hands stay on that line. A higher note is drawn bigger (closer to the eye).
   * opts: as draw(), and map (TempoMap, optional): lines on the beats, thick at the bars.
   * The canvas takes the shape of its box.
   */
  const TOP_AHEAD = 2.4, TOP_LINE = 0.8;       // s shown above the line; where the line is
  const wallSpan = (kind) => {                 // left and right end of a wall a little above the center
    const p = WV.KINDS[kind].poly, xs = [], y = 1;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])); });
    return [Math.min(...xs), Math.max(...xs)];
  };
  function drawTop(canvas, v, opts) {
    const w0 = canvas.clientWidth, h0 = canvas.clientHeight;
    if (!w0 || !h0) return;
    const W = 640, H = Math.round(640 * h0 / w0);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const g = canvas.getContext('2d'), U = W / 17, line = H * TOP_LINE, T = opts.T, col = opts.colors;
    const px = (x) => W / 2 + x * U, py = (t) => line - (t - T) / TOP_AHEAD * line, size = (y) => U * Math.max(0.32, 0.5 + y * 0.045);
    g.fillStyle = '#191b22'; g.fillRect(0, 0, W, H);
    if (opts.map) {
      const last = Math.floor(opts.map.beat(T + TOP_AHEAD));
      for (let b = Math.max(0, Math.ceil(opts.map.beat(T))); b <= last; b++) {
        const y = py(opts.map.sec(b)), bar = b % 4 === 0;
        g.fillStyle = `rgba(255,255,255,${bar ? 0.26 : 0.09})`; g.fillRect(0, y - (bar ? 1 : 0.5), W, bar ? 2 : 1);
      }
    }
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(px(0) - 0.5, 0, 1, line);
    g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, line - 1.5, W, 3);
    if (!v) return;
    // walls: where they block, as a band across
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${U * 0.6}px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif`;
    for (const o of v.walls) {
      if (o.t < T - 0.1 || o.t > T + TOP_AHEAD || !WV.KINDS[o.wall]) continue;
      const [a, b] = wallSpan(o.wall), y = py(o.t);
      g.globalAlpha = 0.6; g.fillStyle = WALL_ON_DARK; g.fillRect(px(a), y - U * 0.45, (b - a) * U, U * 0.9);
      g.globalAlpha = 1; g.fillStyle = '#191b22'; g.fillText(WV.KINDS[o.wall].text, px(Math.max(-5, Math.min(5, (a + b) / 2))), y);
    }
    // the way each hand goes from note to note
    g.lineWidth = 2;
    for (const h of ['R', 'L']) {
      g.strokeStyle = col[h]; g.globalAlpha = 0.35; g.beginPath();
      const ps = v.handPaths[h];
      for (let i = 1; i < ps.length; i++) {
        const a = ps[i - 1].pts[ps[i - 1].pts.length - 1], b = ps[i].pts[0];
        if (b.t < T || a.t > T + TOP_AHEAD || b.t - a.t > 2) continue;
        const u = a.t < T ? (T - a.t) / (b.t - a.t) : 0;      // from the line on
        g.moveTo(px(a.x + (b.x - a.x) * u), py(a.t + (b.t - a.t) * u)); g.lineTo(px(b.x), py(b.t));
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    // the player: the shoulders, the head and an arm to each hand on the line
    if (opts.mannequin && M) {
      const lm = opts.limits || L.REACH_DEFAULTS, sh = L.shoulderOf(lm), body = { x: L.cm(sh.x), y: L.cm(sh.y), r: L.cm(sh.r) };
      const rest = (k) => M.restWith(M.restOf(body, k), opts.groove);
      const hands = { R: M.handAt(v.handPaths.R, T, rest(1), opts.groove), L: M.handAt(v.handPaths.L, T, rest(-1), opts.groove) };
      const lean = M.leanWith(WV.bodyAt(v.walls, T), L.leanFor(hands.R, hands.L, lm)).x + L.cm(opts.groove ? opts.groove.x : 0);
      const y = line + Math.min(H - line, U * 4) * 0.5;
      g.lineCap = 'round';
      for (const [h, k] of [['R', 1], ['L', -1]]) {
        g.strokeStyle = 'rgba(223,228,242,.55)'; g.lineWidth = U * 0.42;
        g.beginPath(); g.moveTo(px(lean + body.x * k), y); g.lineTo(px(hands[h][0]), line); g.stroke();
        g.fillStyle = col[h]; g.beginPath(); g.arc(px(hands[h][0]), line, U * 0.3, 0, Math.PI * 2); g.fill();
        if (M.waitingAt(v.handPaths[h], T)) waitRing(g, px(hands[h][0]), line, U * 0.55);
      }
      g.fillStyle = 'rgba(223,228,242,.6)'; g.beginPath(); g.ellipse(px(lean), y, (body.x + 0.35) * U, U * 0.62, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#dfe4f2'; g.beginPath(); g.arc(px(lean), y, U * 0.62, 0, Math.PI * 2); g.fill();
      g.lineCap = 'butt';
    }
    // the notes, the farthest first
    const seen = v.data.filter((o) => !o.wall && o.t <= T + TOP_AHEAD && (o.nodes ? o.nodes[o.nodes.length - 1].t : o.t) >= T - FLASH);
    for (const o of seen) {
      if (!o.nodes) continue;
      const pts = [{ t: o.t, x: o.x }, ...o.nodes];
      g.strokeStyle = col[o.hand] || col.R; g.globalAlpha = 0.8; g.lineWidth = U * 0.26; g.lineJoin = 'round'; g.beginPath();
      let on = false;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (b.t <= T || b.t <= a.t) continue;
        if (!on) { const u = a.t < T ? (T - a.t) / (b.t - a.t) : 0; g.moveTo(px(a.x + (b.x - a.x) * u), py(a.t + (b.t - a.t) * u)); on = true; }
        g.lineTo(px(b.x), py(b.t));
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    for (const o of seen.slice().sort((a, b) => b.t - a.t || a.y - b.y)) {
      const c = col[o.hand] || col.R, r = size(o.y);
      if (o.t >= T - 0.02) {
        g.fillStyle = c; g.beginPath(); g.arc(px(o.x), py(o.t), r, 0, Math.PI * 2); g.fill();
        if (opts.marked && opts.marked.has(o.src)) { g.strokeStyle = '#ffe066'; g.lineWidth = 3; g.stroke(); }
      } else if (T - o.t < FLASH) {
        const age = (T - o.t) / FLASH;
        g.globalAlpha = 1 - age; g.strokeStyle = '#fff'; g.lineWidth = 4;
        g.beginPath(); g.arc(px(o.x), line, r * (1 + 1.4 * age), 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
      }
    }
  }

  root.DanceFrontView = { prepare, draw, drawTop, WALL_NAMES };
})(typeof self !== 'undefined' ? self : this);
