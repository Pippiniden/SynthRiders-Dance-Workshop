/*
 * Beats <-> seconds <-> ticks, for songs whose tempo changes too.
 *
 * A map file has one BPM, and notes sit at ticks of it (1/64 beat). So a song with uneven beats
 * keeps its map in beats (64 ticks each, evenly spaced) while it is made, and only when it is
 * played or written is every tick moved to the time its beat really has in the song.
 *
 *   const m = TempoMap.make({ bpm, offset, times });   // times: the second of beat 0, 1, 2, ...
 *                                                      // (none: every beat is 60 / bpm long)
 *   m.sec(beat), m.beat(sec)         beats from the first downbeat (can be fractions)
 *   m.secOfTick(t), m.tickOfSec(s)   the map's ticks; beat 0 is at offset, rounded to a tick
 *   m.toFile(objects)                writer objects at the ticks of an even BPM, to export
 *   m.range()                        [slow, fast] BPM, over 8 beats
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TempoMap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TPB = 64;

  function make({ bpm, offset, times }) {
    const secOfEven = (t) => t / TPB * 60 / bpm, evenOfSec = (s) => s * bpm / 60 * TPB;
    if (!times || times.length < 2) {
      return {
        steady: true, sec: (b) => offset + b * 60 / bpm, beat: (s) => (s - offset) * bpm / 60,
        secOfTick: secOfEven, tickOfSec: evenOfSec, toFile: (objects) => objects, range: () => [bpm, bpm],
      };
    }
    const n = times.length, zero = Math.round(evenOfSec(offset));
    // before the first and after the last beat the tempo there goes on
    const sec = (b) => { const i = Math.max(0, Math.min(n - 2, Math.floor(b))); return times[i] + (b - i) * (times[i + 1] - times[i]); };
    const beat = (s) => {
      let a = 0, z = n - 2;
      while (a < z) { const m = (a + z + 1) >> 1; if (times[m] <= s) a = m; else z = m - 1; }
      return a + (s - times[a]) / (times[a + 1] - times[a]);
    };
    const secOfTick = (t) => sec((t - zero) / TPB), fileTick = (t) => evenOfSec(secOfTick(t));
    return {
      steady: false, sec, beat, secOfTick, tickOfSec: (s) => zero + beat(s) * TPB,
      toFile: (objects) => objects.map((o) => (o.wall !== undefined ? Object.assign({}, o, { tick: Math.round(fileTick(o.tick)) }) : Object.assign({}, o, {
        head: Object.assign({}, o.head, { tick: Math.round(fileTick(o.head.tick)) }),
        nodes: o.nodes && o.nodes.map((p) => Object.assign({}, p, { tick: fileTick(p.tick) })),
      }))),
      range: () => {
        const v = [];
        for (let i = 0; i + 8 < n; i++) v.push(480 / (times[i + 8] - times[i]));
        v.sort((a, b) => a - b);
        return v.length ? [v[Math.floor(v.length * 0.05)], v[Math.floor(v.length * 0.95)]] : [bpm, bpm];
      },
    };
  }
  return { make };
});
