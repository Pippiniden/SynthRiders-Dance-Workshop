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
  // Two ways of holding an arm that the hand alone does not tell (after photos of the poses),
  // both with the fist close to the body:
  //  fold: the fist up in front of its own shoulder, the elbow straight down (daggers)
  //  bow: the fist back at its own chest at shoulder height while the other arm is straight out to
  //       its side, the elbow out to the side (drawing a bow)
  const PLAIN = { pole: POLE, depth: DEPTH };
  const FOLD = { pole: [-0.1, -1, -0.2], depth: 0.3 }, BOW = { pole: [1, 0.05, -0.2], depth: 0.3 };
  const blend = (a, b, u) => ({ pole: a.pole.map((v, i) => v + (b.pole[i] - v) * u), depth: a.depth + (b.depth - a.depth) * u });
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
   * After a hit with `wait` (DanceFrontView.prepare with opts.wait) the hand waits while the other
   * one dances: 'stay' is where it was, going along with the body (gv: the groove), or 'rest'.
   */
  const REST_GAP = 1.5, OUT = 0.45, IN = 0.55, WAIT_IN = 0.4;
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
  function handAt(segs, T, rest, gv) {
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
    if (seg.wait) {
      const at = mix(a, seg.wait === 'stay' ? restWith(a, gv) : rest, (T - seg.t1) / OUT);
      return mix(at, b, 1 - (next.t0 - T) / Math.min(WAIT_IN, gap));
    }
    if (gap <= REST_GAP) return mix(a, b, (T - seg.t1) / gap);
    if (T - seg.t1 < OUT) return mix(a, rest, (T - seg.t1) / OUT);
    return mix(rest, b, 1 - (next.t0 - T) / IN);
  }

  // is the hand waiting now (seg.wait), not yet on its way to its next hit?
  const waitingAt = (segs, T) => (segs || []).some((s, i) => s.wait && T > s.t1 + 0.08 && T < segs[i + 1].t0 - WAIT_IN);

  /*
   * The groove (docs/dance-system.md, N1): what the body does with the beat, whatever the hands
   * do. People moving freely to music bounce up and down once a beat and sway from side to side
   * once in four (Toiviainen & Carlson 2022). The knees bend on the beat, the "down" of street
   * dance: the way of keeping time that stays easy when the music is fast.
   * beat: from a downbeat (can be a fraction). opts: { bpm, sizes: [[from beat, size], ...] in
   * rising order (1 = normal; default 1 everywhere), from, to (beats; still outside them) }
   * Returns { x, y, nod } in cm: the weight to a side, the body down (y <= 0), the head
   * further down, a little after the body.
   */
  const BOUNCE = 4, SWING = 4, NOD = 1.2, NOD_LATE = 0.08;
  const HALF_FROM = 150;            // BPM: faster than this the body keeps every second beat
  function grooveAt(beat, opts) {
    const o = opts || {}, slow = o.bpm > HALF_FROM ? 2 : 1, b = beat / slow;
    let size = 1;
    if (o.sizes && o.sizes.length) {
      let i = 0;
      while (i < o.sizes.length - 1 && o.sizes[i + 1][0] <= beat) i++;
      const before = i ? o.sizes[i - 1][1] : o.sizes[0][1];
      size = before + (o.sizes[i][1] - before) * ease(beat - o.sizes[i][0]);     // over a beat, not at once
    }
    if (o.from != null) size *= ease(beat - o.from + 1);
    if (o.to != null) size *= ease(o.to + 1 - beat);
    const down = (t) => Math.pow((1 + Math.cos(2 * Math.PI * t)) / 2, 1.3);      // 1 on the beat, 0 between
    return { x: SWING * size * Math.cos(Math.PI * b / 2), y: -BOUNCE * size * down(b), nod: -NOD * size * down(b - NOD_LATE) };
  }
  // where a hand rests (restOf), going along with the body
  const restWith = (rest, gv) => (gv ? [rest[0] + cm(gv.x), rest[1] + cm(gv.y)] : rest);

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
    if (!layer.width || !layer.height) return;   // a page opened behind another can have no size yet
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = alpha; g.drawImage(layer, 0, 0); g.restore();
  }

  // ---- the body as drawn ----------------------------------------------------------
  // An adult of about 176 cm, 7.5 heads tall. All cm. `shoulder` (from the reach limits) is the
  // center of the reach circle: up to 30 cm from the body center and a 77 cm arm, because the
  // shoulder blade and the body go along with a reaching arm. Drawn as it is, that made the
  // shoulders much too wide. So the joints are drawn where a body has them, and a far reach is
  // made up as a body does: the shoulder goes along, the hand opens out, and only what is still
  // missing stretches the arm.
  const SHOULDER = 18.5, UPPER_CM = 31, FORE_CM = 27, PALM = 7, FINGERS = 15;
  const GIRDLE = 7;                 // how far a shoulder goes along with its arm
  const SWAY = 0.08, SWAY_MAX = 6;  // the upper body goes a little to where the hands are
  const HIP = [8.6, -54], ANKLE = [13, -132], THIGH = 39.5;
  const HEAD_UP = [22, 25.5];       // the middle of the head above the shoulders, least and most
  // the right half of the back, top to bottom: [x, y from the shoulders, share of the lean]
  const BACK = [[5.2, 15, 1.1], [5.6, 10, 1.05], [9.5, 7.2, 1], ['shoulder', 5.6, 1], ['shoulder', -3, 1], [17, -12, 0.9],
    [15.6, -22, 0.75], [13.8, -33, 0.55], [15.4, -43, 0.4], [17.6, -53, 0.3], [16.6, -61, 0.3], [8, -64, 0.3], [0, -64, 0.3]];

  // the elbow (cm) between the shoulder s and the wrist t, in front of the body as arm() has it
  // hold: how the arm is held, see PLAIN
  function elbowOf(s, t, up, fore, side, hold = PLAIN) {
    const { depth, pole } = hold;
    const len = up + fore, dx = t[0] - s[0], dy = t[1] - s[1], d = Math.min(Math.hypot(dx, dy), len);
    const D = Math.max(Math.abs(up - fore) + 0.1, Math.min(len, Math.hypot(d, depth * len))), z = Math.sqrt(Math.max(0, D * D - d * d));
    const u = [dx / D, dy / D, z / D], along = (up * up - fore * fore + D * D) / (2 * D), out = Math.sqrt(Math.max(0, up * up - along * along));
    const p = [pole[0] * side, pole[1], pole[2]], pu = dot(p, u);
    const n = [p[0] - pu * u[0], p[1] - pu * u[1], p[2] - pu * u[2]], nl = Math.hypot(n[0], n[1], n[2]) || 1;
    return [s[0] + u[0] * along + n[0] / nl * out, s[1] + u[1] * along + n[1] / nl * out];
  }

  // how the arm of hand h (cm) is held, from where the hand and the other one (o) are.
  // s, so: their shoulders
  function holdOf(s, h, so, o, side) {
    const near = (d, full, none) => ease((none - Math.abs(d)) / (none - full));      // 1 within full, 0 from none on
    const out = (h[0] - s[0]) * side, up = h[1] - s[1];
    const hold = blend(PLAIN, FOLD, near(out, 10, 18) * near(up - 12, 6, 10));
    if (!o) return hold;
    const far = ease((-(o[0] - so[0]) * side - 38) / 16);
    return blend(hold, BOW, near(up, 6, 18) * ease((6 - out) / 6) * far * near(o[1] - so[1], 12, 30));
  }

  // an arm as drawn, from the standing shoulder s to the hand h (cm): { s, elbow, wrist, tip }
  function drawnArm(s, h, side, hold) {
    const reach = UPPER_CM + FORE_CM + FINGERS;
    const d0 = Math.hypot(h[0] - s[0], h[1] - s[1]) || 1e-6;
    // the shoulder goes along when the arm is nearly straight; up more than down
    const go = GIRDLE * ease((d0 - 0.65 * reach) / (0.4 * reach)), uy = (h[1] - s[1]) / d0;
    const j = [s[0] + (h[0] - s[0]) / d0 * go * 0.8, s[1] + uy * go * (uy > 0 ? 1 : 0.3)];
    const d = Math.hypot(h[0] - j[0], h[1] - j[1]);
    const open = ease((d / reach - 0.7) / 0.3), palm = PALM + (FINGERS - PALM) * open;   // the palm on the note, or the fingertips
    // the hand goes on from the forearm; seen from its end (the arm pointing forward) it is short
    const e0 = elbowOf(j, h, UPPER_CM, FORE_CM + PALM, side, hold), fx = h[0] - e0[0], fy = h[1] - e0[1], fl = Math.hypot(fx, fy) || 1e-6;
    const f = Math.max(0.45, Math.min(1, fl / FORE_CM)), dir = [fx / fl, fy / fl];
    const wrist = [h[0] - dir[0] * palm * f, h[1] - dir[1] * palm * f];
    const k = Math.max(1, Math.hypot(wrist[0] - j[0], wrist[1] - j[1]) / (UPPER_CM + FORE_CM));
    return { s: j, elbow: elbowOf(j, wrist, UPPER_CM * k, FORE_CM * k, side, hold), wrist, tip: [wrist[0] + dir[0] * FINGERS * f, wrist[1] + dir[1] * FINGERS * f], dir };
  }

  /*
   * o: { px, py: grid -> canvas, U: canvas px per grid unit, shoulder: { x, y, r } (right),
   *      eye: eye height, hands: { R: [x, y] | null, L: ... } (null: the arm hangs down),
   *      colors: { body, R, L, warn }, alpha: { body, arms } (optional),
   *      lean: { x, y } (optional): the shoulders off their standing place, as they are when the
   *      body gets past a wall (DanceWallView.bodyAt); the feet stay,
   *      groove: grooveAt() (optional). It only moves the drawn body: the hands stay on the
   *      notes and what can be reached is judged without it }
   * Returns { R: over, L: over }: how far each hand was asked to go beyond reach (grid units).
   */
  function draw(g, o) {
    const { px, py, U, shoulder: sh } = o;
    const al = Object.assign({ body: 0.18, arms: 0.45 }, o.alpha || {});
    // cm around the body center -> canvas
    const w = (c) => cm(c) * U, X = (c) => px(cm(c)), Y = (c) => py(cm(c));
    const sy = sh.y * GRID_CM, lx0 = o.lean ? o.lean.x * GRID_CM : 0, ly0 = o.lean ? o.lean.y * GRID_CM : 0;
    // the groove gives way while the body gets past a wall
    const calm = o.groove ? Math.max(0, 1 - Math.hypot(lx0, ly0) / 12) : 0;
    const gx = calm ? o.groove.x * calm : 0, ly = ly0 + (calm ? o.groove.y * calm : 0), nod = calm ? o.groove.nod * calm : 0;
    // a limb: a chain of circles [x, y, r] joined by their outside lines
    const limb = (lg, pts) => pts.forEach(([x, y, r], i) => {
      lg.beginPath(); lg.arc(X(x), Y(y), w(r), 0, Math.PI * 2); lg.fill();
      if (!i) return;
      const [x0, y0, r0] = pts[i - 1], d = Math.hypot(x - x0, y - y0);
      if (d <= Math.abs(r - r0)) return;
      const a = Math.atan2(y - y0, x - x0), t = Math.acos((r0 - r) / d);
      lg.beginPath();
      [[x0, y0, r0, t], [x, y, r, t], [x, y, r, -t], [x0, y0, r0, -t]].forEach(([cx, cy, q, s], n) => lg[n ? 'lineTo' : 'moveTo'](X(cx + q * Math.cos(a + s)), Y(cy + q * Math.sin(a + s))));
      lg.closePath(); lg.fill();
    });
    const mid = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

    // where the hands are: the reach (and what is beyond it) as the limits have it
    const over = { R: 0, L: 0 }, misses = [], want = {};
    for (const [h, k] of [['R', 1], ['L', -1]]) {
      if (!o.hands[h]) continue;
      const a = arm([sh.x * k + cm(lx0), sh.y + cm(ly0)], o.hands[h], sh.r, k);
      want[h] = [a.hand[0] * GRID_CM, a.hand[1] * GRID_CM];
      if (a.over > OVER * sh.r) { over[h] = a.over; misses.push([a.hand, o.hands[h]]); }
    }
    const sway = ((want.R ? want.R[0] - lx0 : 0) + (want.L ? want.L[0] - lx0 : 0)) / 2 * SWAY;
    const lx = lx0 + Math.max(-SWAY_MAX, Math.min(SWAY_MAX, sway));
    const arms = {}, at = (k) => [SHOULDER * k + lx + gx, sy + ly];
    for (const [h, k, other] of [['R', 1, 'L'], ['L', -1, 'R']]) {
      const s = at(k);
      arms[h] = drawnArm(s, want[h] || [s[0] + 7 * k, s[1] - 64], k, want[h] ? holdOf(s, want[h], at(-k), want[other], k) : PLAIN);
    }

    // body: legs, back, neck, head
    let lg = layerFor(g);
    lg.strokeStyle = lg.fillStyle = o.colors.body;
    const hx = lx * 0.3 + gx, foot = sy + ANKLE[1];
    for (const k of [1, -1]) {
      const hip = [HIP[0] * k + hx, sy + HIP[1] + ly * 0.85], an = [ANKLE[0] * k, foot], d = Math.hypot(hip[0] - an[0], hip[1] - an[1]);
      // the legs bend by what the hips go down: the knees go out (and forward, not seen here)
      // (half as much out for the groove: a small dip bends them mostly forward)
      const bend = (len) => Math.sqrt(Math.max(0, THIGH * THIGH - len * len / 4));
      const still = bend(Math.hypot(hip[0] - gx - an[0], sy + HIP[1] + ly0 * 0.85 - an[1]));
      const kn = mid(hip, an, 0.5); kn[0] += k * (0.7 * still + 0.35 * (bend(d) - still));
      const calf = mid(kn, an, 0.3);
      limb(lg, [[...hip, 8.3], [...mid(hip, kn, 0.3), 8.1], [...kn, 5.5], [calf[0] + 0.6 * k, calf[1], 5.7], [...an, 3.5], [an[0] + 2.2 * k, an[1] - 5, 3.8], [an[0] + 5 * k, an[1] - 5.6, 3]]);
    }
    const side = (k) => BACK.map(([x, y, f]) => (x === 'shoulder'
      ? [arms[k > 0 ? 'R' : 'L'].s[0], arms[k > 0 ? 'R' : 'L'].s[1] + y]
      : [x * k + lx * f + gx, sy + y + ly * (0.85 + 0.15 * Math.min(1, f))]));
    const out = side(1).concat(side(-1).reverse()), n = out.length;
    lg.beginPath();
    for (let i = 0; i <= n; i++) {       // smooth through the middles of the outline's sides
      const p = out[i % n], m = mid(p, out[(i + 1) % n], 0.5);
      if (i) lg.quadraticCurveTo(X(p[0]), Y(p[1]), X(m[0]), Y(m[1])); else lg.moveTo(X(m[0]), Y(m[1]));
    }
    lg.closePath(); lg.fill();
    const headY = Math.max(sy + HEAD_UP[0], Math.min(sy + HEAD_UP[1], o.eye * GRID_CM)) + ly + nod, headX = lx * 1.2 + gx;
    limb(lg, [[lx * 1.05 + gx, sy + ly + 6, 6], [headX, headY - 7, 5.2]]);
    // the head from behind: round above, narrower at the jaw, 23 cm high, with the ears
    lg.beginPath(); lg.moveTo(X(headX), Y(headY + 11.5));
    for (const k of [1, -1]) {
      const c = (a, b, d, e, x, y) => lg.bezierCurveTo(X(headX + a * k), Y(headY + b), X(headX + d * k), Y(headY + e), X(headX + x * k), Y(headY + y));
      if (k > 0) { c(5, 11.5, 7.8, 8, 7.8, 2.5); c(7.8, -4, 5.5, -11.5, 0, -11.5); }
      else { c(5.5, -11.5, 7.8, -4, 7.8, 2.5); c(7.8, 8, 5, 11.5, 0, 11.5); }
    }
    lg.closePath(); lg.fill();
    for (const k of [1, -1]) { lg.beginPath(); lg.ellipse(X(headX + 7.8 * k), Y(headY - 0.5), w(1.3), w(3), 0, 0, Math.PI * 2); lg.fill(); }
    lay(g, al.body);

    // arms
    lg = layerFor(g);
    for (const [h, k] of [['R', 1], ['L', -1]]) {
      const { s, elbow, wrist, tip, dir } = arms[h], bulge = mid(elbow, wrist, 0.25), palm = mid(wrist, tip, 0.45);
      lg.strokeStyle = lg.fillStyle = o.colors[h];
      limb(lg, [[...s, 6.2], [...mid(s, elbow, 0.45), 5.2], [...elbow, 4.1], [...bulge, 4.3], [...wrist, 2.7], [...palm, 4], [...tip, 2]]);
      const thumb = [dir[1] * k, -dir[0] * k].map((v) => -v);      // on the inner side of a raised hand
      limb(lg, [[...mid(wrist, tip, 0.2), 2], [palm[0] + thumb[0] * 5 + dir[0] * 1.5, palm[1] + thumb[1] * 5 + dir[1] * 1.5, 1.4]]);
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

  // the lean past a wall (DanceWallView.bodyAt) and the one of the arms (DanceLayout.leanFor,
  // grid units) together: the farther one when they go the same way
  const leanWith = (wall, arms) => ({ x: wall.x * arms > 0 ? Math.sign(arms) * Math.max(Math.abs(wall.x), Math.abs(arms)) : wall.x || arms, y: wall.y });

  return { arm, restOf, restWith, handAt, waitingAt, WAIT_IN, grooveAt, draw, leanWith, UPPER, DEPTH };
});
