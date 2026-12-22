/*
 * Measures a finished map by the dance theory of docs/dance-system.md (rule M1): how regular
 * its rhythm is, how much stronger the loud parts are danced, how the hands sway, and how the
 * notes sit on the low and high sounds of the song. It only describes a map, for comparing one
 * with another of the same song; a higher number is not a better dance.
 *
 * Everything is in beats of the music (not dance counts), so difficulties can be compared too.
 * Runs in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'), require('./synth-writer.js'));
  else root.DanceMeasure = factory(root.DanceLayout, root.SynthWriter);
})(typeof self !== 'undefined' ? self : this, function (L, W) {
  'use strict';

  const TPB = W.TICKS_PER_BEAT, CM = L.GRID_M * 100;
  const STEP = TPB / 8;            // the hands are looked at every eighth of a beat
  const STRONG = 0.5;              // a sound this strong (0..1, see SongAnalysis soundAccents) counts as strong
  const MIN_SLOTS = 8;             // fewer strong (or weak) places than this say nothing

  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const share = (n, of) => (of ? n / of : null);

  // where a hand is at any tick, for ticks asked in rising order; null if it has no notes
  function path(objects, hand) {
    const pts = [];
    for (const o of objects) {
      if (o.wall || (o.hand !== hand && o.hand !== 'B')) continue;
      pts.push(o.head, ...(o.nodes || []));
    }
    if (!pts.length) return null;
    pts.sort((a, b) => a.tick - b.tick);
    let i = 0;
    return (t) => {
      while (i < pts.length - 1 && pts[i + 1].tick <= t) i++;
      const a = pts[i], b = pts[i + 1];
      if (!b || t <= a.tick) return [a.x * CM, a.y * CM];
      const u = (t - a.tick) / (b.tick - a.tick);
      return [(a.x + (b.x - a.x) * u) * CM, (a.y + (b.y - a.y) * u) * CM];
    };
  }

  /*
   * objects: DanceLayout.toObjects; phrases, danceStep: of the composed map; phaseTick: the
   * tick of beat 0; song: what compose() took (bpm or times, and low / hi per half beat if known).
   * Returns (null where there is nothing to say):
   *   rhythm: { same, top, kinds, bars }  bars of 4 beats danced: share with the rhythm of the
   *                                       bar before, share of the commonest one, how many kinds
   *   speed: [quiet, normal, loud]        cm a second, the mean of the two hands
   *   contrast                            loud / normal
   *   change                              how much the speed goes up and down inside a phrase
   *                                       (standard deviation / mean, beat by beat)
   *   sway                                cm to each side, of the middle of the hands, in a 4-beat swing
   *   low, hi: { strong, weak }           share of the strong / weak half beats that have a note
   */
  function measure({ objects, phrases, danceStep, phaseTick, song }) {
    const danced = phrases.filter((p) => p.kind !== 'rest' && p.kind !== 'wall')
      .map((p) => ({ level: p.level, from: phaseTick + Math.round(p.start * TPB), beats: Math.round(p.beats * danceStep) }));
    const heads = new Set(objects.filter((o) => !o.wall).map((o) => o.head.tick));

    // the rhythm of each 4 beats: which quarter beats have a note
    const kinds = new Map();
    let bars = 0, same = 0, pairs = 0;
    for (const p of danced) {
      let before = null;
      for (let b = 0; b + 4 <= p.beats; b += 4) {
        let key = '';
        for (let i = 0; i < 16; i++) key += heads.has(p.from + b * TPB + i * TPB / 4) ? '1' : '0';
        bars++; kinds.set(key, (kinds.get(key) || 0) + 1);
        // the bar before may belong to the phrase before, when nothing lies between
        const prev = before != null ? before : p.after;
        if (prev != null) { pairs++; if (prev === key) same++; }
        before = key;
      }
      const next = danced.find((q) => q.from === p.from + p.beats * TPB);
      if (next) next.after = before;
    }

    const secAt = (b) => (song.times && b + 1 < song.times.length ? song.times[b + 1] - song.times[b] : 60 / song.bpm), hands = ['R', 'L'].map((h) => path(objects, h));
    const byLevel = [[], [], []], change = [];
    let swayRe = 0, swayN = 0;
    for (const p of danced) {
      const n = p.beats * 8, at = hands.map((f) => f && Array.from({ length: n + 1 }, (_, i) => f(p.from + i * STEP)));
      const beats = [];
      for (const a of at) {
        if (!a) continue;
        for (let b = 0; b < p.beats; b++) {
          let s = 0;
          for (let i = b * 8; i < b * 8 + 8; i++) s += Math.hypot(a[i + 1][0] - a[i][0], a[i + 1][1] - a[i][1]);
          beats.push(s / secAt(Math.round((p.from - phaseTick) / TPB) + b));
        }
      }
      const m = mean(beats);
      if (m == null) continue;
      if (byLevel[p.level]) byLevel[p.level].push(m);
      if (m > 0) change.push(Math.sqrt(mean(beats.map((v) => (v - m) ** 2))) / m);
      if (at[0] && at[1]) {
        for (let b = 0; b + 4 <= p.beats; b += 4) {
          const x = Array.from({ length: 32 }, (_, i) => (at[0][b * 8 + i][0] + at[1][b * 8 + i][0]) / 2), mid = mean(x);
          let re = 0, im = 0;
          x.forEach((v, i) => { re += (v - mid) * Math.cos(Math.PI * i / 16); im += (v - mid) * Math.sin(Math.PI * i / 16); });
          swayRe += Math.hypot(re, im) / 16; swayN++;
        }
      }
    }
    const speed = byLevel.map(mean);

    // notes on the strong and on the weak half beats of a sound
    const onSound = (v) => {
      if (!v) return null;
      const n = { strong: 0, weak: 0 }, hit = { strong: 0, weak: 0 };
      for (const p of danced) {
        const s0 = Math.round((p.from - phaseTick) / TPB * 2);
        for (let i = 0; i < p.beats * 2; i++) {
          if (!(s0 + i < v.length)) break;
          const k = v[s0 + i] >= STRONG ? 'strong' : 'weak';
          n[k]++; if (heads.has(p.from + i * TPB / 2)) hit[k]++;
        }
      }
      if (n.strong < MIN_SLOTS || n.weak < MIN_SLOTS) return null;
      return { strong: hit.strong / n.strong, weak: hit.weak / n.weak };
    };

    return {
      rhythm: bars ? { same: share(same, pairs), top: Math.max(...kinds.values()) / bars, kinds: kinds.size, bars } : null,
      speed, contrast: speed[1] && speed[2] != null ? speed[2] / speed[1] : null,
      change: mean(change), sway: swayN ? swayRe / swayN : null,
      low: onSound(song.low), hi: onSound(song.hi),
    };
  }

  return { measure, STRONG };
});
