/*
 * Plays a song slower or faster without changing its pitch, for the previews only (the song in
 * the exported map is never touched). Shared by the main tool and the editor.
 *
 *   const s = SlowPlay.start(ac, buffer, { from, rate, out, onended });
 *   s.time()       the place in the song now (s)
 *   s.at(t)        when the place t of the song sounds, on the clock of ac (for the clicks)
 *   s.stop()
 *
 * At rate 1 the song is played as it is. Otherwise it is cut in short pieces that overlap, laid
 * out closer or farther apart, each moved a little so that it goes on from the one before (WSOLA).
 * The pieces are made about two seconds ahead while the song plays, so a change of speed or a jump
 * is heard at once and a long song takes no extra memory. The joins between the buffers are exact
 * only when ac runs at the sample rate of the buffer.
 *
 * stretcher() has no Web Audio in it and also runs in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SlowPlay = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RATES = [0.5, 0.75, 1, 1.25, 1.5];
  const HOP_S = 0.025;        // a piece is two hops long and each hop crosses from one piece to the next
  const SEEK_S = 0.0125;      // how far a piece may be moved, each way: a full wave of a 40 Hz bass
  const COARSE = 4;           // the search looks at every 4th sample first
  const CHUNK_HOPS = 10;      // hops per buffer
  const AHEAD = 2.2;          // s made ahead: a hidden tab only wakes up once a second
  const FIRST = 0.04;         // s before the first sound, to make the first buffers

  /*
   * channels: [Float32Array], sr: their sample rate, from: s, rate
   * next(hops) -> [Float32Array] (one per channel), the next hops * hop samples of the stretched song
   */
  function stretcher(channels, sr, from, rate) {
    const hop = Math.round(sr * HOP_S), seek = Math.round(sr * SEEK_S), n = channels[0].length;
    const mono = (i) => { let v = 0; for (const c of channels) v += i >= 0 && i < n ? c[i] : 0; return v; };
    const fade = Float32Array.from({ length: hop }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / hop));
    // the middle of piece k sounds one hop after its start: put it where the song should be then
    const ideal = (k) => Math.round(from * sr + (k + 1) * hop * rate) - hop;
    const want = new Float32Array(hop), have = new Float32Array(hop + 2 * seek);
    let k = 0, pos = ideal(-1);

    // the start of piece k: near its ideal place, where it looks most like what would follow `pos`
    function place() {
      const mid = ideal(k), go = pos + hop;
      for (let i = 0; i < hop; i++) want[i] = mono(go + i);
      for (let i = 0; i < have.length; i++) have[i] = mono(mid - seek + i);
      const like = (d, step) => {
        let xy = 0, yy = 1e-9;
        for (let i = 0; i < hop; i += step) { const y = have[d + i]; xy += want[i] * y; yy += y * y; }
        return xy / Math.sqrt(yy);
      };
      let best = seek, top = like(seek, COARSE) + 1e-6;        // equally good: stay in the middle
      for (let d = 0; d <= 2 * seek; d += COARSE) { const v = like(d, COARSE); if (v > top) { top = v; best = d; } }
      let fine = best; top = -Infinity;
      for (let d = Math.max(0, best - COARSE + 1); d <= Math.min(2 * seek, best + COARSE - 1); d++) { const v = like(d, 2); if (v > top) { top = v; fine = d; } }
      return mid - seek + fine;
    }

    function next(hops) {
      const out = channels.map(() => new Float32Array(hops * hop));
      for (let h = 0; h < hops; h++) {
        const at = place(), old = pos + hop;
        channels.forEach((c, ci) => {
          const o = out[ci];
          for (let i = 0; i < hop; i++) {
            const a = old + i, b = at + i;
            o[h * hop + i] = (a >= 0 && a < n ? c[a] : 0) * (1 - fade[i]) + (b >= 0 && b < n ? c[b] : 0) * fade[i];
          }
        });
        pos = at; k++;
      }
      return out;
    }
    return { hop, next };
  }

  function start(ac, buffer, o) {
    const from = Math.max(0, o.from || 0), rate = o.rate || 1, out = o.out || ac.destination;
    let over = false;
    const done = () => { if (!over) { over = true; clearInterval(timer); if (o.onended) o.onended(); } };
    let timer = 0, t0, sources = [];

    if (rate === 1) {
      const s = ac.createBufferSource();
      s.buffer = buffer; s.connect(out); s.onended = done;
      t0 = ac.currentTime; s.start(0, from); sources.push(s);
    } else {
      const sr = buffer.sampleRate, channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      const st = stretcher(channels, sr, from, rate), len = CHUNK_HOPS * st.hop / sr;
      const count = Math.ceil((buffer.duration - from) / rate / len);
      let n = 0;
      t0 = ac.currentTime + FIRST;
      const fill = (until) => {
        for (; n < count && t0 + n * len < until; n++) {
          const pcm = st.next(CHUNK_HOPS), b = ac.createBuffer(pcm.length, pcm[0].length, sr), s = ac.createBufferSource();
          pcm.forEach((c, i) => b.copyToChannel(c, i));
          const last = n === count - 1;
          s.buffer = b; s.connect(out);
          s.onended = () => { sources = sources.filter((x) => x !== s); if (last) done(); };
          s.start(t0 + n * len); sources.push(s);
        }
        if (count <= 0) setTimeout(done, 0);
      };
      fill(t0 + 0.3);                                // enough to start; the rest right after
      setTimeout(() => { if (!over) fill(ac.currentTime + AHEAD); }, 0);
      timer = setInterval(() => fill(ac.currentTime + AHEAD), 200);
    }
    return {
      rate,
      time: () => from + Math.max(0, ac.currentTime - t0) * rate,
      at: (t) => t0 + (t - from) / rate,
      stop() { over = true; clearInterval(timer); for (const s of sources) { try { s.stop(); } catch (e) { /* already stopped */ } } sources = []; },
    };
  }

  // the choices of a speed <select>
  const options = () => RATES.map((r) => `<option value="${r}"${r === 1 ? ' selected' : ''}>${r}倍</option>`).join('');

  return { RATES, options, stretcher, start };
});
