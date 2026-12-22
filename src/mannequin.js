/*
 * A see-through mannequin for the front views: the player seen from behind (right hand on
 * the right), with arms that bend to reach where the hands are. Used by the main tool's
 * front view (index.html) and the dictionary preview, to see whether the notes make the
 * poses they are meant to.
 *
 * All positions are grid units (1 unit = 13.65 cm), the body center at (0, 0).
 * The body: the right shoulder { x, y, r } (r: the arm, shoulder to hand, as
 * DanceLayout.shoulderOf finds it) and the eye height.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DanceMannequin = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GRID_CM = 13.65;
  const cm = (v) => v / GRID_CM;
  const UPPER = 0.45;               // share of the arm above the elbow (the rest: forearm and hand)
  // The view is flat, but the hands are in front of the body: each hand is taken to be this
  // share of the arm in front of its shoulder, or as far as the arm still reaches. So a hand
  // close to its shoulder bends the arm (the ready pose), one far out straightens it (T).
  const DEPTH = 0.55;
  const POLE = [0.6, -1, -0.4];     // where an elbow points: out (right arm), down, back
  const OVER = 0.02;                // share of the arm a hand may be beyond reach before it shows

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  /*
   * One arm: shoulder s and hand h ([x, y]), arm length len, side 1 (right) / -1 (left).
   * Returns { elbow, hand, over }: the hand where the arm can put it, and how far (grid
   * units) the asked spot is beyond reach (0 when it can be reached).
   */
  function arm(s, h, len, side) {
    const dx = h[0] - s[0], dy = h[1] - s[1], d = Math.hypot(dx, dy);
    if (d >= len) {
      const k = d > 0 ? len / d : 0;
      return { elbow: [s[0] + dx * k * UPPER, s[1] + dy * k * UPPER], hand: [s[0] + dx * k, s[1] + dy * k], over: d - len };
    }
    const D = Math.min(len, Math.hypot(d, DEPTH * len)), z = Math.sqrt(D * D - d * d);
    const u = [dx / D, dy / D, z / D];
    const a = UPPER * len, b = len - a;
    const along = (a * a - b * b + D * D) / (2 * D), out = Math.sqrt(Math.max(0, a * a - along * along));
    const p = [POLE[0] * side, POLE[1], POLE[2]], pu = dot(p, u);
    let n = [p[0] - pu * u[0], p[1] - pu * u[1], p[2] - pu * u[2]];
    const nl = Math.hypot(n[0], n[1], n[2]);
    n = nl > 1e-6 ? n.map((v) => v / nl) : [side, 0, 0];
    return { elbow: [s[0] + u[0] * along + n[0] * out, s[1] + u[1] * along + n[1] * out], hand: [h[0], h[1]], over: 0 };
  }

  // where a hand rests when it has nothing to do: in front of the body, a little above the waist
  const restOf = (shoulder, side) => [shoulder.x * 0.8 * side, shoulder.y - 0.55 * shoulder.r];

  /*
   * The hand at time T from its hits. segs: [{ t0, t1, pts: [{ t, x, y }] }] sorted by t0
   * (a note: one point; a rail: its points). On a rail the hand follows it; between hits it
   * moves smoothly from one to the next. Across a long gap it goes back to rest and comes
   * out again just in time. rest: [x, y]. Times in seconds.
   */
  const REST_GAP = 1.5, OUT = 0.45, IN = 0.55;
  const ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
  const mix = (a, b, u) => { const e = ease(u); return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e]; };
  function onSeg(seg, T) {
    const p = seg.pts;
    if (p.length === 1 || T <= p[0].t) return [p[0].x, p[0].y];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      if (T <= b.t) { const u = b.t > a.t ? (T - a.t) / (b.t - a.t) : 1; return [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u]; }
    }
    const z = p[p.length - 1]; return [z.x, z.y];
  }
  function handAt(segs, T, rest) {
    if (!segs || !segs.length) return rest;
    let lo = 0, hi = segs.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (segs[m].t0 <= T) { i = m; lo = m + 1; } else hi = m - 1; }
    const first = (s) => [s.pts[0].x, s.pts[0].y];
    if (i < 0) return mix(rest, first(segs[0]), 1 - (segs[0].t0 - T) / IN);
    const seg = segs[i];
    if (T <= seg.t1) return onSeg(seg, T);
    const a = onSeg(seg, seg.t1), next = segs[i + 1];
    if (!next) return mix(a, rest, (T - seg.t1) / OUT);
    const gap = next.t0 - seg.t1, b = first(next);
    if (gap <= REST_GAP) return mix(a, b, (T - seg.t1) / gap);
    if (T - seg.t1 < OUT) return mix(a, rest, (T - seg.t1) / OUT);
    return mix(rest, b, 1 - (next.t0 - T) / IN);
  }

  // ---- drawing ------------------------------------------------------------------
  // The body and the arms are drawn whole on a layer, then laid over at one opacity, so the
  // joints do not show darker where the strokes overlap.
  let layer = null;
  function layerFor(g) {
    const c = g.canvas;
    if (!layer) layer = document.createElement('canvas');
    if (layer.width !== c.width || layer.height !== c.height) { layer.width = c.width; layer.height = c.height; }
    const lg = layer.getContext('2d');
    lg.setTransform(1, 0, 0, 1, 0, 0); lg.clearRect(0, 0, layer.width, layer.height);
    lg.setTransform(g.getTransform());
    lg.lineCap = 'round'; lg.lineJoin = 'round';
    return lg;
  }
  function lay(g, alpha) {
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = alpha; g.drawImage(layer, 0, 0); g.restore();
  }

  /*
   * o: { px, py: grid -> canvas, U: canvas px per grid unit, shoulder: { x, y, r } (right),
   *      eye: eye height, hands: { R: [x, y] | null, L: ... } (null: the arm hangs down),
   *      colors: { body, R, L, warn }, alpha: { body, arms } (optional),
   *      lean: { x, y } (optional): the shoulders off their standing place, as they are when the
   *      body gets past a wall (DanceWallView.bodyAt); the feet stay }
   * Returns { R: over, L: over }: how far each hand was asked to go beyond reach (grid units).
   */
  function draw(g, o) {
    const { px, py, U, shoulder: sh } = o;
    const w = (c) => c / GRID_CM * U;       // cm -> canvas px
    const al = Object.assign({ body: 0.18, arms: 0.45 }, o.alpha || {});
    const line = (lg, a, b, width) => { lg.lineWidth = w(width); lg.beginPath(); lg.moveTo(px(a[0]), py(a[1])); lg.lineTo(px(b[0]), py(b[1])); lg.stroke(); };
    const dotAt = (lg, p, r) => { lg.beginPath(); lg.arc(px(p[0]), py(p[1]), w(r), 0, Math.PI * 2); lg.fill(); };

    // body: legs, torso, neck, head
    let lg = layerFor(g);
    lg.strokeStyle = lg.fillStyle = o.colors.body;
    const lx = o.lean ? o.lean.x : 0, ly = o.lean ? o.lean.y : 0;
    const sx = sh.x, sy = sh.y, foot = sy - cm(140), hx = lx * 0.3, hipY = sy - cm(52) + ly * 0.85;
    // the legs bend by what the hips go down: the knees go out
    for (const k of [1, -1]) {
      const hip = [sx * 0.45 * k + hx, hipY], ft = [sx * 0.5 * k, foot];
      if (ly > -cm(2)) { line(lg, hip, ft, 15); continue; }
      const knee = [(hip[0] + ft[0]) / 2 + k * Math.sqrt(-ly) * cm(26), (hipY + foot) / 2];
      line(lg, hip, knee, 15); line(lg, knee, ft, 14);
    }
    // [width, height from the shoulders, how much of the lean]
    const torso = [[1, cm(2), 1], [0.75, -cm(30), 0.6], [0.7, -cm(45), 0.4], [0.8, -cm(55), 0.3]];
    const ty = (dy, f) => sy + dy + ly * (0.85 + 0.15 * f);
    lg.beginPath();
    torso.forEach(([fx, dy, f], i) => (i ? lg.lineTo(px(sx * fx + lx * f), py(ty(dy, f))) : lg.moveTo(px(sx * fx + lx * f), py(ty(dy, f)))));
    for (let i = torso.length - 1; i >= 0; i--) { const [fx, dy, f] = torso[i]; lg.lineTo(px(-sx * fx + lx * f), py(ty(dy, f))); }
    lg.closePath(); lg.fill();
    for (const k of [1, -1]) dotAt(lg, [sx * k + lx, sy + ly], 6);
    const headY = Math.max(o.eye + cm(2), sy + cm(22)) + ly, headX = lx * 1.25;
    line(lg, [lx, sy + ly], [headX, headY - cm(8)], 11);
    lg.beginPath(); lg.ellipse(px(headX), py(headY), w(8.5), w(11.5), 0, 0, Math.PI * 2); lg.fill();
    lay(g, al.body);

    // arms
    lg = layerFor(g);
    const over = { R: 0, L: 0 }, misses = [];
    for (const [h, k] of [['R', 1], ['L', -1]]) {
      const s = [sx * k + lx, sy + ly], want = o.hands[h] || [sx * k * 1.05 + lx, sy + ly - 0.97 * sh.r];
      const a = arm(s, want, sh.r, k);
      lg.strokeStyle = lg.fillStyle = o.colors[h];
      line(lg, s, a.elbow, 10); line(lg, a.elbow, a.hand, 8);
      dotAt(lg, a.elbow, 5); dotAt(lg, a.hand, 6);
      if (a.over > OVER * sh.r) { over[h] = a.over; misses.push([a.hand, want]); }
    }
    lay(g, al.arms);

    // a spot the arm cannot reach: a dashed line from the hand to it
    if (misses.length) {
      g.save(); g.strokeStyle = o.colors.warn; g.lineWidth = 2.5; g.setLineDash([5, 4]);
      for (const [a, b] of misses) {
        g.beginPath(); g.moveTo(px(a[0]), py(a[1])); g.lineTo(px(b[0]), py(b[1])); g.stroke();
      }
      g.restore();
    }
    return over;
  }

  return { arm, restOf, handAt, draw, UPPER, DEPTH };
});
