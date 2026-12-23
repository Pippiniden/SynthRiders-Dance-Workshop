/*
 * How walls look in the front views, and how the body moves to get past them. Shared by the
 * main tool, the editor and the move editor (the front view and the mannequin). Browser only,
 * except bodyAt() and inside(), which also run in Node.
 *
 * All positions are grid units, seen from the player, the body center at (0, 0).
 * The shapes are a drawing aid, not measured: what is known from Quest is which way each kind
 * is dodged (docs/dictionary.md, "壁") and which side the slanted ones are open to (a recording:
 * angle_right runs from the upper left to the lower right and leaves the lower left free). The
 * real walls are bands of a certain width; here they go on to the side of the view.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DanceWallView = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const cm = (v) => v / 13.65;
  const flip = (pts) => pts.map(([x, y]) => [-x, y]);
  // poly: the wall; edge: the side of it the player has to clear (drawn strong);
  // body: where the shoulders go (cm); arrow: which way, for the label
  const right = { poly: [[-0.7, 6.4], [7.6, 6.4], [7.6, -6.6], [-0.7, -6.6]], edge: [[-0.7, 6.4], [-0.7, -6.6]], body: [-25, -4], arrow: '←', text: '左へ傾ける' };
  const slantRight = { poly: [[-2.6, 6.4], [7.6, 6.4], [7.6, -6.6], [2.2, -6.6]], edge: [[-2.6, 6.4], [2.2, -6.6]], body: [-17, -12], arrow: '↙', text: '左下へ斜めに' };
  const mirrored = (k, arrow, text) => ({ poly: flip(k.poly), edge: flip(k.edge), body: [-k.body[0], k.body[1]], arrow, text });
  const KINDS = {
    right, left: mirrored(right, '→', '右へ傾ける'),
    angle_right: slantRight, angle_left: mirrored(slantRight, '↘', '右下へ斜めに'),
    crouch: { poly: [[-7.6, 6.4], [7.6, 6.4], [7.6, 0.6], [-7.6, 0.6]], edge: [[-7.6, 0.6], [7.6, 0.6]], body: [0, -38], arrow: '↓', text: 'しゃがむ' },
    center: { poly: [[-0.8, 6.4], [0.8, 6.4], [0.8, -6.6], [-0.8, -6.6]], edge: null, body: [-22, -4], arrow: '↔', text: '左右どちらかへ' },
  };

  const IN = 0.5, HOLD = 0.12, OUT = 0.5;       // s: into the dodge, past the wall, back up
  const ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
  // how far into the dodge of a wall at time t the body is at time T, 0..1
  const dodge = (t, T) => (T < t ? ease(1 - (t - T) / IN) : ease(1 - (T - t - HOLD) / OUT));

  /*
   * Where the shoulders are at time T: { x, y } off their standing place (grid units).
   * walls: [{ wall, t (s), side }], side (center walls): the side the body goes, +1 / -1.
   */
  function bodyAt(walls, T) {
    let x = 0, y = 0, sum = 0;
    for (const w of walls || []) {
      const k = KINDS[w.wall], u = k ? dodge(w.t, T) : 0;
      if (!u) continue;
      const dx = w.wall === 'center' ? Math.abs(k.body[0]) * (w.side || -1) : k.body[0];
      x += dx * u; y += k.body[1] * u; sum += u;
    }
    const n = Math.max(1, sum);
    return { x: cm(x / n), y: cm(y / n) };
  }

  // is a point inside the wall's shape?
  function inside(wall, x, y) {
    const p = KINDS[wall] && KINDS[wall].poly;
    if (!p) return false;
    let hit = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit;
    }
    return hit;
  }

  /*
   * One wall coming at the player: small and faint far away, full size as it passes.
   * o: { px, py (grid -> canvas), U, wall, dt (s until it passes, < 0 after), ahead (s),
   *      color, label (bool, default true), side (center walls) }
   */
  function draw(g, o) {
    const k = KINDS[o.wall];
    if (!k || o.dt > o.ahead || o.dt < -0.25) return;
    const near = 1 - Math.max(0, o.dt) / o.ahead, s = 0.55 + 0.45 * near * near;
    const alpha = o.dt < 0 ? 1 + o.dt / 0.25 : 0.35 + 0.65 * near;
    const at = ([x, y]) => [o.px(x * s), o.py(y * s)];
    const path = (pts, close) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = at(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (close) g.closePath(); };
    g.save();
    g.fillStyle = g.strokeStyle = o.color;
    path(k.poly, true);
    g.globalAlpha = 0.2 * alpha; g.fill();
    // slanted lines across it, so it reads as a wall and the notes behind stay visible
    g.save(); g.clip(); g.globalAlpha = 0.3 * alpha; g.lineWidth = Math.max(1, o.U * 0.07);
    const xs = k.poly.map((p) => p[0]), ys = k.poly.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), h = Math.max(...ys) - y0;
    g.beginPath();
    for (let x = x0 - h; x < x1; x += 0.9) { const a = at([x, y0]), b = at([x + h, y0 + h]); g.moveTo(...a); g.lineTo(...b); }
    g.stroke(); g.restore();
    g.globalAlpha = alpha; g.lineJoin = 'round';
    g.lineWidth = Math.max(1, o.U * 0.06); path(k.poly, true); g.stroke();
    if (k.edge) { g.lineWidth = Math.max(2, o.U * 0.2); path(k.edge); g.stroke(); }
    if (o.label !== false) {
      g.globalAlpha = Math.max(0, alpha); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `600 ${o.U * 0.8}px system-ui, "Hiragino Sans", sans-serif`;
      const x = o.px(0), y = o.py(6.1), text = `${k.arrow} ${k.text}`, w = g.measureText(text).width / 2 + o.U * 0.5;
      g.fillStyle = 'rgba(25,27,34,.82)'; g.fillRect(x - w, y - o.U * 0.6, w * 2, o.U * 1.2);
      g.fillStyle = o.color; g.fillText(text, x, y);
    }
    g.restore();
  }

  return { KINDS, bodyAt, inside, draw };
});
