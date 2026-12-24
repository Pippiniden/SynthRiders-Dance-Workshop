/*
 * The settings that fit a player: from the height, from lengths taken with a tape measure
 * (fitBody), or from the reach in cm (fit). Shared by the main tool (index.html) and the
 * tools that build test maps. Runs in the browser and in Node.
 * Positions are cm from the body center (the same measure as the tool's limits).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'));
  else root.DanceCalibration = factory(root.DanceLayout);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  // the right hand d cm out in each direction of the reach limits
  const DIRS = {
    side: (d) => [d, 0],
    diagUp: (d) => [d * Math.SQRT1_2, d * Math.SQRT1_2],
    top: (d) => [25, d],
    diagDown: (d) => [d * Math.SQRT1_2, -d * Math.SQRT1_2],
    bottom: (d) => [25, -d],
  };

  /*
   * From the measured values to the tool's settings.
   * values: { shoulderY, side, diagUp, top, diagDown, bottom, eye } in cm (missing = not
   *   measured; current, or else L.REACH_DEFAULTS, is used for those)
   * Returns { limits (with shoulderY), adjust: { spread, height, lift } (%, %, cm),
   *   shoulder: { x, y, r } (cm, see DanceLayout.shoulderOf), eye (cm or undefined),
   *   guessed: { eye, shoulderY } (true when inferred from the other), notes }.
   * The eye and the shoulder are about EYE_ABOVE_SHOULDER apart: when only one of them was
   * measured, the other is inferred from it.
   * The reach and the size of the moves keep the proportions of the first player: their
   * limits (L.REACH_DEFAULTS) went with 100% size and no shift, so the size follows the
   * measured reach (across: the side reach; up and down: the mean of the two), and the
   * shift puts the middle of the moves at the shoulder (where the arms turn), or halfway
   * between the top and bottom reach when the shoulder was not measured.
   */
  const SLIDERS = { spread: [70, 130], height: [70, 130], lift: [-20, 20] };
  // cm from the shoulder up to the eyes (the one player who measured both: eye 32, shoulder 8)
  const EYE_ABOVE_SHOULDER = 24;
  const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
  const round5 = (v) => Math.round(v / 5) * 5;
  function fit(values, current = {}) {
    const ref = L.REACH_DEFAULTS;
    const guessed = { eye: false, shoulderY: false };
    values = Object.assign({}, values);
    if (values.shoulderY == null && values.eye != null) { values.shoulderY = values.eye - EYE_ABOVE_SHOULDER; guessed.shoulderY = true; }
    else if (values.eye == null && values.shoulderY != null) { values.eye = values.shoulderY + EYE_ABOVE_SHOULDER; guessed.eye = true; }
    const pick = (id) => (values[id] != null ? values[id] : (current[id] != null ? current[id] : ref[id]));
    const lim = {};
    for (const id of ['side', 'top', 'bottom', 'diagUp', 'diagDown', 'shoulderY']) lim[id] = pick(id);
    const notes = [];
    const rx = lim.side / ref.side;
    const ry = ((lim.top + lim.bottom) / 2) / ((ref.top + ref.bottom) / 2);
    const lift = values.shoulderY != null ? values.shoulderY : (lim.top - lim.bottom) / 2;
    const want = { spread: 100 * rx, height: 100 * ry / rx, lift };
    const adjust = {
      spread: clamp(round5(want.spread), SLIDERS.spread),
      height: clamp(round5(want.height), SLIDERS.height),
      lift: clamp(Math.round(want.lift), SLIDERS.lift),
    };
    if (adjust.spread !== round5(want.spread)) notes.push(`振りの大きさは設定の上限・下限の ${adjust.spread}%。計算では ${Math.round(want.spread)}%`);
    if (adjust.height !== round5(want.height)) notes.push(`縦の大きさは設定の上限・下限の ${adjust.height}%。計算では ${Math.round(want.height)}%`);
    if (adjust.lift !== Math.round(want.lift)) notes.push(`全体の高さは設定の上限・下限の ${adjust.lift}cm。計算では ${Math.round(want.lift)}cm`);
    if (guessed.eye) notes.push(`目の高さは測定なし。肩より ${EYE_ABOVE_SHOULDER}cm 上の ${values.eye}cm を使用`);
    if (guessed.shoulderY) notes.push(`肩の高さは測定なし。目より ${EYE_ABOVE_SHOULDER}cm 下の ${values.shoulderY}cm を使用`);
    return { limits: lim, adjust, shoulder: L.shoulderOf(lim), eye: values.eye, guessed, notes };
  }

  /*
   * The same settings from the lengths of the body, taken with a tape measure.
   * body: { arm: from the shoulder to the middle of the fist, width: between the shoulders,
   *   eyeDrop: from the eyes down to the shoulders (cm), stretch: % }
   * BODY.first is the average adult. The world means (men 171 cm, women 159 cm: NCD-RisC 2016,
   * born 1996) are those of the young adults of the AIST anthropometric database 1991-92 (171.4
   * and 159.1), so its means are used as they are: arm = upper limb (C6) less the hand beyond the
   * grip (C11 - C12) 59.1, or grip reach (C3) less the back to the shoulder (C16) 60.6; width =
   * D7 37.9; eyeDrop = B2 - B19 20.8.
   * A tape measures bones; in play the shoulders and the body go along, most to the side and
   * down, least upwards. How much is taken from the limits that felt right (L.REACH_DEFAULTS):
   * the average body gets just those, and another arm gets the same share of its own length
   * around its own shoulder. stretch makes that share larger or smaller.
   * The game sets its height by the headset, so the eyes are taken to be at the same spot of the
   * grid for everybody: EYE_IN_GAME, from the one player whose eyes were measured in the game.
   */
  const EYE_IN_GAME = 32;
  const BODY = {
    first: { arm: 60, width: 38, eyeDrop: 21, stretch: 100 },
    range: { arm: [40, 85], width: [24, 56], eyeDrop: [10, 35], stretch: [80, 120] },
  };
  // The three lengths from the height alone: the average body made larger or smaller as a whole.
  // Against the means of the men (171.4 cm) and the women (159.1 cm) of the same database this is
  // off by less than 2 cm (arm), and by less than 1 cm for the other two.
  const HEIGHT = { first: 165, range: [120, 210] };
  const fromHeight = (h) => Object.fromEntries(['arm', 'width', 'eyeDrop'].map((k) => [k, Math.round(BODY.first[k] * h / HEIGHT.first * 2) / 2]));
  const LIMIT_RANGE = { side: [60, 135], top: [30, 105], bottom: [30, 105], diagUp: [50, 125], diagDown: [40, 115] };   // the sliders
  const REACHES = Object.keys(LIMIT_RANGE);
  const shoulderAt = (body, eye) => [body.width / 2, eye - body.eyeDrop];
  // how far out from the shoulder a hand was in each direction, in arm lengths of the average body
  const OUT = Object.fromEntries(REACHES.map((id) => {
    const [x, y] = DIRS[id](L.REACH_DEFAULTS[id]), [sx, sy] = shoulderAt(BODY.first, EYE_IN_GAME);
    return [id, Math.hypot(x - sx, y - sy) / BODY.first.arm];
  }));
  function bodyValues(body, eye = EYE_IN_GAME) {
    const [sx, sy] = shoulderAt(body, eye), out = { shoulderY: Math.round(sy), eye };
    for (const id of REACHES) {
      // the point of the direction's line (from + d * way) that is r away from the shoulder
      const at = DIRS[id], from = at(0), way = at(1).map((v, i) => v - from[i]);
      const r = body.arm * OUT[id] * body.stretch / 100, px = sx - from[0], py = sy - from[1];
      const along = px * way[0] + py * way[1], off2 = px * px + py * py - along * along;
      out[id] = clamp(round5(along + Math.sqrt(Math.max(0, r * r - off2))), LIMIT_RANGE[id]);
    }
    return out;
  }
  const fitBody = (body, eye) => fit(bodyValues(body, eye));

  return { fit, fitBody, bodyValues, fromHeight, HEIGHT, BODY, EYE_IN_GAME, EYE_ABOVE_SHOULDER };
});
