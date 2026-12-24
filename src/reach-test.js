/*
 * The test map for the lengths of the body (src/calibration.js): does the farthest spot the
 * lengths give really take a fully stretched arm? A map of its own with a click track, built
 * from the numbers in the boxes. Runs in the browser and in Node.
 *
 * Five directions (SECTIONS). In each, three distances (STAGES): the one of the numbers, one
 * nearer and one farther. "Nearer" is not a guess but the very place a smaller 体の伸び gives, so
 * the distance that felt right is the value to put in. At each distance: the right arm, the left
 * arm, both. Every reach is a rail that stays in place for a while (time to look at the elbow),
 * then a note at the ready spot.
 *
 * The places are the ones of the real maps: a hand sent out to the full length of the arm goes
 * through DanceLayout.toObjects with the same limits, so one arm is stretched right out with the
 * body along, and both arms out to both sides stay closer. Every difficulty is the same.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'), require('./calibration.js'), require('./synth-writer.js'), require('./ogg-encode.js'));
  else root.DanceReachTest = factory(root.DanceLayout, root.DanceCalibration, root.SynthWriter, root.OggEncode);
})(typeof self !== 'undefined' ? self : this, function (L, K, W, Ogg) {
  'use strict';

  const BPM = 90, RATE = 44100;
  const LEAD = 8, REST = 8, CUE = 5;      // beats: before the first section, between two, the cue before each
  const REACH = 4, HOLD = 1.5, BACK = 3;  // beats: one reach, how long the hand stays out, when it is back
  const END = 4;
  const HOME = [20, -15];                 // cm: the ready spot of the right hand
  const HANDS = [['R'], ['L'], ['R', 'L']];
  // step: added to 体の伸び (%); tone: the note that sounds (Hz: do, mi, so)
  const STAGES = [
    { id: 'near', step: -10, sound: 'ド', tone: 523.25 },
    { id: 'now', step: 0, sound: 'ミ', tone: 659.26 },
    { id: 'far', step: 10, sound: 'ソ', tone: 783.99 },
  ];
  // way: from the shoulder out, the right hand
  const Q = Math.SQRT1_2;
  const SECTIONS = [
    { id: 'side', name: '真横', way: [1, 0] },
    { id: 'diagUp', name: '斜め上', way: [Q, Q] },
    { id: 'top', name: '真上', way: [0, 1] },
    { id: 'diagDown', name: '斜め下', way: [Q, -Q] },
    { id: 'bottom', name: '真下', way: [0, -1] },
  ];
  const CM = L.GRID_M * 100;

  // one reach: its objects, starting at a beat
  function reach(way, hands, limits, beat) {
    // no higher and no lower than the limits, or the hand would be pulled in to the body's middle
    // instead of staying above or below the shoulder
    const sh = L.shoulderOf(limits), y = Math.max(-limits.bottom, Math.min(limits.top, sh.y + sh.r * way[1]));
    const p = [(sh.x + sh.r * way[0]) / CM, y / CM];
    const ex = { beats: REACH, R: [], L: [], B: [] };
    for (const h of hands) {
      const k = h === 'L' ? -1 : 1;
      ex[h] = [{ kind: 'rail', points: [[0, k * p[0], p[1]], [HOLD, k * p[0], p[1]]] }];
    }
    const out = L.toObjects([{ startBeat: beat, ex, walls: [] }], L.limitScale({ x: 1, y: 1, dy: 0 }, limits), 0, { bpm: BPM });
    // at the very edge of the reach, rounding moves the points of a rail by up to 1 cm: hold it still
    for (const o of out) for (const n of o.nodes) { n.x = o.head.x; n.y = o.head.y; }
    return out.concat(hands.map((h) => home(h, beat + BACK)));
  }
  const home = (hand, beat) => ({ hand, head: { tick: beat * W.TICKS_PER_BEAT, x: HOME[0] * (hand === 'L' ? -1 : 1) / CM, y: HOME[1] / CM }, nodes: null });

  /*
   * body: { arm, width, eyeDrop, stretch } as for K.fitBody; opts: { eye, opposite, stretch }, the
   * settings of the main tool that change where a stretched arm goes (missing = the defaults).
   * Returns { objects, sounds: [{ beat, tone | 'home' | 'cue' }], endBeat,
   *   sections: [{ id, name, beat, stages: [{ id, one: [x, y], both: [x, y] }] }] } (cm, right hand)
   */
  function plan(body, opts = {}) {
    const arms = { opposite: opts.opposite != null ? opts.opposite : L.REACH_DEFAULTS.opposite, stretch: opts.stretch != null ? opts.stretch : L.REACH_DEFAULTS.stretch };
    const limits = STAGES.map((s) => Object.assign({}, K.fitBody(Object.assign({}, body, { stretch: body.stretch + s.step }), opts.eye).limits, arms));
    const objects = [], sounds = [], sections = [];
    let beat = LEAD;
    for (const s of SECTIONS) {
      const sec = { id: s.id, name: s.name, beat, stages: [] };
      objects.push(home('R', beat - 1), home('L', beat - 1));
      sounds.push({ beat: beat - CUE, tone: 'cue' }, { beat: beat - 1, tone: 'home' });
      STAGES.forEach((stage, i) => {
        const at = HANDS.map((hands) => {
          const list = reach(s.way, hands, limits[i], beat);
          objects.push(...list);
          sounds.push({ beat, tone: stage.tone }, { beat: beat + BACK, tone: 'home' });
          beat += REACH;
          const h = list.find((o) => o.hand === 'R' && o.nodes);
          return h && [h.head.x * CM, h.head.y * CM];
        });
        sec.stages.push({ id: stage.id, one: at[0], both: at[2] });
      });
      sections.push(sec);
      beat += REST;
    }
    objects.sort((a, b) => a.head.tick - b.head.tick);
    return { objects, sounds, sections, endBeat: beat - REST + END };
  }

  // Directions where two of the distances are the same place, as a setting is at its end:
  // [{ name, sounds: ['ミ', 'ソ'] }]
  function sameSpots(p) {
    const out = [];
    for (const s of p.sections) for (let i = 1; i < s.stages.length; i++) {
      const a = s.stages[i - 1].one, b = s.stages[i].one;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) out.push({ name: s.name, sounds: [STAGES[i - 1].sound, STAGES[i].sound] });
    }
    return out;
  }

  // the click track, mono: a tick on every beat, a low knock at the ready spot, do / mi / so for
  // the three distances, two bells before each section
  function renderAudio(p) {
    const spb = 60 / BPM, n = Math.ceil((p.endBeat * spb + 1.5) * RATE), out = new Float32Array(n);
    const tone = (beat, freq, amp, decay) => {
      const i0 = Math.round(beat * spb * RATE), m = Math.min(n - i0, Math.round(decay * 6 * RATE)), attack = 0.002 * RATE;
      for (let i = 0; i < m; i++) {
        const t = i / RATE;
        out[i0 + i] += amp * Math.min(1, i / attack) * Math.exp(-t / decay) * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(4 * Math.PI * freq * t));
      }
    };
    for (let b = 0; b <= p.endBeat; b++) { tone(b, 1200, 0.18, 0.012); tone(b, 300, 0.12, 0.03); }
    for (const s of p.sounds) {
      if (s.tone === 'cue') { tone(s.beat, 1318.5, 0.3, 0.25); tone(s.beat + 0.5, 1046.5, 0.3, 0.35); } else if (s.tone === 'home') tone(s.beat, 196, 0.5, 0.06);
      else tone(s.beat, s.tone, 0.45, 0.3);
    }
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    if (peak > 0.9) for (let i = 0; i < n; i++) out[i] *= 0.9 / peak;
    return out;
  }

  // The name in the game, and of the file: other numbers make another file. English, as Synth
  // Riders shows little Japanese.
  const title = (height, body) => `Reach Test ${height}cm A${body.arm} W${body.width} E${body.eyeDrop} S${body.stretch}`;

  /*
   * The whole file. opts: those of plan, and { height, cover: PNG bytes, coverBase64, deflateRaw,
   * onProgress(0..1) }. Returns { zip, title, plan }.
   */
  let sound = null;                       // the click track is the same for all numbers
  async function build(body, opts = {}) {
    const p = plan(body, opts), name = title(opts.height, body);
    if (!sound) {
      const pcm = renderAudio(p);
      sound = { bytes: await Ogg.encode({ sampleRate: RATE, channels: [pcm] }, { onProgress: opts.onProgress }), seconds: pcm.length / RATE };
    }
    const meta = { name, artist: 'Dance Workshop', mapper: 'SynthRiders Dance Workshop', bpm: BPM, audioName: 'song.ogg', audioRate: RATE, audioChannels: 1, coverName: opts.cover ? 'cover.png' : '', coverBase64: opts.coverBase64 || '' };
    const difficulties = Object.fromEntries(['Easy', 'Normal', 'Hard', 'Expert'].map((d) => [d, p.objects]));
    return { zip: W.buildSynth({ meta, difficulties, audio: sound.bytes, cover: opts.cover || null, durationSeconds: sound.seconds, deflateRaw: opts.deflateRaw }), title: name, plan: p };
  }

  return { BPM, STAGES, SECTIONS, plan, sameSpots, renderAudio, title, build };
});
