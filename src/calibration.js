/*
 * The measuring maps: maps of their own with a click track ("ton ton ton"), that find how far
 * the player reaches, and turn the result into the main tool's settings. Shared by
 * tools/make-calibration.js (builds the .synth files) and the main tool (index.html: reads
 * the numbers the player counted). Runs in the browser and in Node.
 *
 * MAPS.measure, for every player, in sections:
 *   1. shoulder height: both hands out to the side (60 cm), one step higher each time. The
 *      player notes the one hit with the hand level with the shoulder.
 *   2-6. reach: side, diagonal up, up, diagonal down, down. Both hands go out from the ready
 *      spot to a target and back, the target one step farther each time (like trial 10,
 *      finer steps). The player notes the last one that was still comfortable.
 * MAPS.eye, a check of where the game puts the eyes on its grid (the head position is
 *   the headset's, so this is about the game, not the player): a yellow (both-hands) note
 *   in front of the face, one step higher each time; twice standing, once with bent knees.
 * Every section has 8 steps. The note of step n sounds the n-th note of the scale
 * (do re mi fa sol la ti do), so the step can be told by ear as well as by counting.
 * Positions are cm from the body center (the same measure as the tool's limits) and the
 * same in every difficulty.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'));
  else root.DanceCalibration = factory(root.DanceLayout);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  const BPM = 90;
  const LEAD_BEATS = 8;          // count-in before the first section
  const REST_BEATS = 8;          // between sections (the cue for the next one rings here)
  const CUE_BEFORE = 4;          // the cue rings this many beats before a section
  const END_BEATS = 4;           // clicks after the last note
  const STAGE_BEATS = 4;         // one step: out (or the clap) and back
  const HOME = [20, -15];        // cm: the ready spot of the right hand (as in trial 10)
  const SOLFA = ['ド', 'レ', 'ミ', 'ファ', 'ソ', 'ラ', 'シ', 'ド'];

  const range = (from, step, n = 8) => Array.from({ length: n }, (_, i) => from + step * i);
  const REACH = 'reach', LADDER = 'ladder';
  // id: the setting it fills; kind: reach = out from the ready spot and back, ladder = one
  // yellow note at a time
  const MEASURE = [
    { id: 'shoulderY', kind: REACH, name: '肩の高さ', steps: range(-24, 8), at: (d) => [60, d],
      ask: '手が肩と同じ高さ（腕が水平）で打てたのは何番目か', unit: '体の中心から上へ（下はマイナス）' },
    { id: 'side', kind: REACH, name: '真横', steps: range(60, 10), at: (d) => [d, 0],
      ask: '何番目まで楽に届いたか', unit: '体の中心から横へ' },
    { id: 'diagUp', kind: REACH, name: '斜め上', steps: range(50, 10), at: (d) => [d * Math.SQRT1_2, d * Math.SQRT1_2],
      ask: '何番目まで楽に届いたか', unit: '体の中心から斜め45°' },
    { id: 'top', kind: REACH, name: '真上（肩幅で）', steps: range(35, 10), at: (d) => [25, d],
      ask: '何番目まで楽に届いたか', unit: '体の中心からの高さ' },
    { id: 'diagDown', kind: REACH, name: '斜め下', steps: range(45, 10), at: (d) => [d * Math.SQRT1_2, -d * Math.SQRT1_2],
      ask: '何番目まで楽に届いたか', unit: '体の中心から斜め45°' },
    { id: 'bottom', kind: REACH, name: '真下（肩幅で）', steps: range(35, 10), at: (d) => [25, -d],
      ask: '何番目まで楽に届いたか', unit: '体の中心からの低さ' },
  ];
  const EYE_STEPS = range(0, 8);
  const EYE = [
    { id: 'eye', kind: LADDER, name: '目の高さ（立って）', steps: EYE_STEPS, at: (d) => [0, d],
      ask: '黄色のノーツが真正面（目の高さ）に来たのは何番目か', unit: '体の中心から上へ' },
    { id: 'eye2', kind: LADDER, name: '目の高さ（もう一度、立って）', steps: EYE_STEPS, at: (d) => [0, d],
      ask: '同じく何番目か（1回目と同じなら確か）', unit: '体の中心から上へ' },
    { id: 'eyeLow', kind: LADDER, name: '目の高さ（膝を曲げて、頭を20cmくらい下げて）', steps: EYE_STEPS, at: (d) => [0, d],
      ask: '同じく何番目か（下がれば、ノーツの高さは遊び始めに決まって動かない）', unit: '体の中心から上へ' },
  ];
  const MAPS = {
    measure: { id: 'measure', file: 'measure', name: 'Measure - Reach and Shoulder', sections: MEASURE },
    eye: { id: 'eye', file: 'eye-check', name: 'Measure - Eye Height', sections: EYE },
  };
  const sectionIndex = Object.fromEntries(MEASURE.concat(EYE).map((s) => [s.id, s]));

  /*
   * The timeline: [{ section, startBeat, endBeat, hits: [{ beat, kind, stage }], ex }] and the
   * beat the audio ends on. kind: 'home' (back to the ready spot), 'target' (step n out) or
   * 'clap' (the eye note). ex is a dictionary-style expansion in grid units (scale 1).
   */
  function timeline(map = MAPS.measure) {
    const g = (cm) => cm / (L.GRID_M * 100);
    const out = [];
    let beat = LEAD_BEATS;
    for (const s of map.sections) {
      const hits = [];
      const R = [], B = [];
      if (s.kind === LADDER) {
        s.steps.forEach((d, i) => {
          const t = i * STAGE_BEATS, [x, y] = s.at(d);
          B.push([t, g(x), g(y)]);
          hits.push({ beat: t, kind: 'clap', stage: i });
        });
      } else {
        R.push([0, g(HOME[0]), g(HOME[1])]);
        hits.push({ beat: 0, kind: 'home' });
        s.steps.forEach((d, i) => {
          const t = i * STAGE_BEATS + STAGE_BEATS / 2, [x, y] = s.at(d);
          R.push([t, g(x), g(y)], [t + STAGE_BEATS / 2, g(HOME[0]), g(HOME[1])]);
          hits.push({ beat: t, kind: 'target', stage: i }, { beat: t + STAGE_BEATS / 2, kind: 'home' });
        });
      }
      const last = Math.max(...hits.map((h) => h.beat));
      const ex = {
        beats: last + 1,
        R: R.length ? [{ kind: 'notes', points: R }] : [],
        L: R.length ? [{ kind: 'notes', points: R.map(([t, x, y]) => [t, -x, y]) }] : [],
        B: B.length ? [{ kind: 'notes', points: B }] : [],
      };
      out.push({ section: s, startBeat: beat, endBeat: beat + last, hits: hits.map((h) => ({ ...h, beat: h.beat + beat })), ex });
      beat += last + REST_BEATS;
    }
    const endBeat = out[out.length - 1].endBeat + END_BEATS;
    return { sections: out, endBeat };
  }

  // writer objects for one difficulty (the same in every difficulty)
  function objects(map) {
    const t = timeline(map);
    return L.toObjects(t.sections.map((s) => ({ startBeat: s.startBeat, ex: s.ex, walls: [] })), { x: 1, y: 1, dy: 0 }, 0);
  }

  /*
   * The click track as mono samples (-1..1). Every beat ticks; the notes of the map sound
   * louder: back to the ready spot = a low "ton", step n = the n-th note of the scale.
   * Before each section a two-tone cue rings.
   */
  function renderAudio(map, sampleRate = 44100) {
    const t = timeline(map);
    const spb = 60 / BPM;
    const n = Math.ceil((t.endBeat * spb + 1.5) * sampleRate);
    const out = new Float32Array(n);
    // a decaying sine with a short attack (a soft "ton" / a bell-like tone)
    const tone = (sec, freq, amp, decay, len = decay * 6) => {
      const i0 = Math.round(sec * sampleRate), m = Math.min(n - i0, Math.round(len * sampleRate));
      const attack = 0.002 * sampleRate;
      for (let i = 0; i < m; i++) {
        const tt = i / sampleRate;
        const env = Math.min(1, i / attack) * Math.exp(-tt / decay);
        out[i0 + i] += amp * env * (Math.sin(2 * Math.PI * freq * tt) + 0.25 * Math.sin(4 * Math.PI * freq * tt));
      }
    };
    const scale = [523.25, 587.33, 659.26, 698.46, 783.99, 880.0, 987.77, 1046.5];   // C5..C6
    const special = new Map();
    for (const s of t.sections) for (const h of s.hits) special.set(h.beat, h);
    for (let b = 0; b <= t.endBeat; b++) {
      const h = special.get(b), sec = b * spb;
      if (!h) { tone(sec, 1200, 0.18, 0.012); tone(sec, 300, 0.12, 0.03); continue; }
      tone(sec, 1200, 0.22, 0.012);
      if (h.kind === 'home') tone(sec, 196, 0.5, 0.06);
      else tone(sec, scale[h.stage], 0.45, 0.16);
    }
    // the cue for the next section: "pin-pon"
    for (const s of t.sections) {
      const sec = (s.startBeat - CUE_BEFORE) * spb;
      tone(sec + spb * 0.5, 1318.5, 0.3, 0.25);
      tone(sec + spb * 1.0, 1046.5, 0.3, 0.35);
    }
    // keep it under full scale
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0.9) for (let i = 0; i < n; i++) out[i] *= 0.9 / peak;
    return out;
  }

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
    if (adjust.spread !== round5(want.spread)) notes.push(`振りの大きさは ${Math.round(want.spread)}% になるところを、設定の端（${adjust.spread}%）にしました`);
    if (adjust.height !== round5(want.height)) notes.push(`縦の大きさは ${Math.round(want.height)}% になるところを、設定の端（${adjust.height}%）にしました`);
    if (adjust.lift !== Math.round(want.lift)) notes.push(`全体の高さは ${Math.round(want.lift)}cm になるところを、設定の端（${adjust.lift}cm）にしました`);
    if (guessed.eye) notes.push(`目の高さは測っていないので、肩から ${EYE_ABOVE_SHOULDER}cm 上の ${values.eye}cm にしました`);
    if (guessed.shoulderY) notes.push(`肩の高さは測っていないので、目から ${EYE_ABOVE_SHOULDER}cm 下の ${values.shoulderY}cm にしました`);
    return { limits: lim, adjust, shoulder: L.shoulderOf(lim), eye: values.eye, guessed, notes };
  }

  return { BPM, MAPS, MEASURE, EYE, sectionIndex, SOLFA, STAGE_BEATS, timeline, objects, renderAudio, fit, EYE_ABOVE_SHOULDER };
});
