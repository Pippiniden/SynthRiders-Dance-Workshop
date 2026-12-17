/*
 * The measuring map: a map of its own with a click track ("ton ton ton"), that finds how far
 * the player reaches and where their eyes are, and turns the result into the main tool's
 * settings. Shared by tools/make-calibration.js (builds the .synth) and the main tool
 * (index.html: reads the numbers the player counted). Runs in the browser and in Node.
 *
 * The map, at a steady tempo, in sections:
 *   1. eye height: a yellow (both-hands) note in front of the face, one step higher each
 *      time. The player notes the one that came straight at the eyes.
 *   2-6. reach: side, diagonal up, up, diagonal down, down. Both hands go out from the ready
 *      spot to a target and back, the target one step farther each time (like trial 10,
 *      finer steps). The player notes the last one that was still comfortable.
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
  // id: the setting it fills (eye, or one of the reach limits)
  const SECTIONS = [
    { id: 'eye', name: '目の高さ', steps: range(0, 8), at: (d) => [0, d],
      ask: '黄色のノーツが真正面（目の高さ）に来たのは何番目か', unit: '体の中心から上へ' },
    { id: 'side', name: '真横', steps: range(60, 10), at: (d) => [d, 0],
      ask: '何番目まで楽に届いたか', unit: '体の中心から横へ' },
    { id: 'diagUp', name: '斜め上', steps: range(50, 10), at: (d) => [d * Math.SQRT1_2, d * Math.SQRT1_2],
      ask: '何番目まで楽に届いたか', unit: '体の中心から斜め45°' },
    { id: 'top', name: '真上（肩幅で）', steps: range(35, 10), at: (d) => [25, d],
      ask: '何番目まで楽に届いたか', unit: '体の中心からの高さ' },
    { id: 'diagDown', name: '斜め下', steps: range(45, 10), at: (d) => [d * Math.SQRT1_2, -d * Math.SQRT1_2],
      ask: '何番目まで楽に届いたか', unit: '体の中心から斜め45°' },
    { id: 'bottom', name: '真下（肩幅で）', steps: range(35, 10), at: (d) => [25, -d],
      ask: '何番目まで楽に届いたか', unit: '体の中心からの低さ' },
  ];
  const sectionIndex = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));

  /*
   * The timeline: [{ section, startBeat, endBeat, hits: [{ beat, kind, stage }], ex }] and the
   * beat the audio ends on. kind: 'home' (back to the ready spot), 'target' (step n out) or
   * 'clap' (the eye note). ex is a dictionary-style expansion in grid units (scale 1).
   */
  function timeline() {
    const g = (cm) => cm / (L.GRID_M * 100);
    const out = [];
    let beat = LEAD_BEATS;
    for (const s of SECTIONS) {
      const hits = [];
      const R = [], B = [];
      if (s.id === 'eye') {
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
  function objects() {
    const t = timeline();
    return L.toObjects(t.sections.map((s) => ({ startBeat: s.startBeat, ex: s.ex, walls: [] })), { x: 1, y: 1, dy: 0 }, 0);
  }

  /*
   * The click track as mono samples (-1..1). Every beat ticks; the notes of the map sound
   * louder: back to the ready spot = a low "ton", step n = the n-th note of the scale.
   * Before each section a two-tone cue rings.
   */
  function renderAudio(sampleRate = 44100) {
    const t = timeline();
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
   * values: { eye, side, diagUp, top, diagDown, bottom } in cm (missing = not measured;
   *   current, or else L.REACH_DEFAULTS, is used for those)
   * Returns { limits, adjust: { spread, height, lift } (%, %, cm), eye (cm), notes }.
   * The reach and the size of the moves keep the proportions of the first player: their
   * limits (L.REACH_DEFAULTS) went with 100% size and no shift, so the size follows the
   * measured reach (across: the side reach; up and down: the mean of the two), and the
   * shift puts the middle of the moves halfway between the top and bottom limits.
   */
  const SLIDERS = { spread: [70, 130], height: [70, 130], lift: [-20, 20] };
  const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
  const round5 = (v) => Math.round(v / 5) * 5;
  function fit(values, current = {}) {
    const ref = L.REACH_DEFAULTS;
    const lim = {};
    for (const id of ['side', 'top', 'bottom', 'diagUp', 'diagDown']) lim[id] = values[id] != null ? values[id] : (current[id] != null ? current[id] : ref[id]);
    const notes = [];
    const rx = lim.side / ref.side;
    const ry = ((lim.top + lim.bottom) / 2) / ((ref.top + ref.bottom) / 2);
    const want = { spread: 100 * rx, height: 100 * ry / rx, lift: (lim.top - lim.bottom) / 2 };
    const adjust = {
      spread: clamp(round5(want.spread), SLIDERS.spread),
      height: clamp(round5(want.height), SLIDERS.height),
      lift: clamp(Math.round(want.lift), SLIDERS.lift),
    };
    if (adjust.spread !== round5(want.spread)) notes.push(`広さは ${Math.round(want.spread)}% になるところを、設定の端（${adjust.spread}%）にしました`);
    if (adjust.height !== round5(want.height)) notes.push(`縦の広さは ${Math.round(want.height)}% になるところを、設定の端（${adjust.height}%）にしました`);
    if (adjust.lift !== Math.round(want.lift)) notes.push(`高さは ${Math.round(want.lift)}cm になるところを、設定の端（${adjust.lift}cm）にしました`);
    return { limits: lim, adjust, eye: values.eye, notes };
  }

  return { BPM, SECTIONS, sectionIndex, SOLFA, STAGE_BEATS, timeline, objects, renderAudio, fit };
});
