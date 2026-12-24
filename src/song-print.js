/*
 * The "print" of a song: enough to tell whether another file holds the same song and how much
 * later it starts, but not to hear it. It goes in the maps that are shared without their song
 * (share-map.js), and merge.html compares it with the song the player has.
 *
 *   const p = await SongPrint.make(audio, { onProgress });   // an AudioBuffer, or { sampleRate, channels }
 *   SongPrint.pack(p) -> { step, n, data }                   // for JSON
 *   SongPrint.unpack(o) -> p, or null when it is not one
 *   SongPrint.match(p, q) -> { kind, lag, r, parts }
 *
 * The print holds, every 10 ms and in four bands (bass to treble), how much louder the sound just
 * got, in 16 steps. Pitches, words and tones are not in it.
 *
 * match: `lag` (s) is how much later the same moment comes in q than in p: q starts with that much
 * more silence. kind: 'same' | 'partly' (some of p is not in q: another edit) | 'other'.
 * parts: p in pieces of 10 s, [{ from, to, state: 'fit' | 'off' | 'missing' | 'still' }], where
 * 'missing' is past the end of q and 'still' has too little sound to tell.
 *
 * Runs in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SongPrint = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const STEP = 0.01;
  const BANDS = [[20, 200], [200, 800], [800, 3000], [3000, 9000]];
  const TOP = 15, PER_BEL = 10;       // a rise of 1.5 bel (15 dB) or more is the top step
  const PIECE = 1000;                 // steps: 10 s
  const LONGEST = 100 * 60 * 30;      // steps: a print of more than 30 minutes is not one of ours

  // ---- making it ---------------------------------------------------------------------------
  // one 2nd order filter (Butterworth, the usual cookbook formulas) as [b0, b1, b2, a1, a2]
  function filter(kind, hz, sr) {
    const w = 2 * Math.PI * Math.min(hz, sr * 0.45) / sr, c = Math.cos(w), al = Math.sin(w) * Math.SQRT1_2, a0 = 1 + al;
    const b = kind === 'low' ? (1 - c) / 2 : (1 + c) / 2;
    return [b / a0, (kind === 'low' ? 2 : -2) * b / a0, b / a0, -2 * c / a0, (1 - al) / a0];
  }

  async function make(audio, opts = {}) {
    const sr = audio.sampleRate;
    const ch = audio.channels || Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    const n = Math.floor(ch[0].length / sr / STEP), k = 1 / ch.length;
    const bands = BANDS.map(() => new Uint8Array(n));
    const st = BANDS.map(([lo, hi]) => ({ h: filter('high', lo, sr), l: filter('low', hi, sr), z: new Float64Array(4), last: null }));
    for (let i = 0; i < n; i++) {
      const from = Math.round(i * STEP * sr), to = Math.round((i + 1) * STEP * sr);
      for (let b = 0; b < st.length; b++) {
        const { h, l, z } = st[b];
        let z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3], sum = 0;
        for (let j = from; j < to; j++) {
          let x = ch[0][j];
          for (let c = 1; c < ch.length; c++) x += ch[c][j];
          x *= k;
          const y = h[0] * x + z0; z0 = h[1] * x - h[3] * y + z1; z1 = h[2] * x - h[4] * y;
          const v = l[0] * y + z2; z2 = l[1] * y - l[3] * v + z3; z3 = l[2] * y - l[4] * v;
          sum += v * v;
        }
        z[0] = z0; z[1] = z1; z[2] = z2; z[3] = z3;
        const e = Math.log10(sum / (to - from) + 1e-7);
        if (st[b].last != null) bands[b][i] = Math.max(0, Math.min(TOP, Math.round((e - st[b].last) * PER_BEL)));
        st[b].last = e;
      }
      if (i % 2000 === 1999) { if (opts.onProgress) opts.onProgress(i / n); await new Promise((r) => setTimeout(r, 0)); }
    }
    return { step: STEP, n, bands };
  }

  // ---- as text -----------------------------------------------------------------------------
  function pack(p) {
    const b = new Uint8Array(Math.ceil(p.n * p.bands.length / 2));
    let i = 0;
    for (const band of p.bands) for (const v of band) { b[i >> 1] |= i & 1 ? v << 4 : v; i++; }
    let s = '';
    for (let j = 0; j < b.length; j += 0x8000) s += String.fromCharCode(...b.subarray(j, j + 0x8000));
    return { step: p.step, n: p.n, data: btoa(s) };
  }
  function unpack(o) {
    if (!o || o.step !== STEP || !Number.isInteger(o.n) || o.n < 1 || o.n > LONGEST || typeof o.data !== 'string') return null;
    let s;
    try { s = atob(o.data); } catch (e) { return null; }
    if (s.length !== Math.ceil(o.n * BANDS.length / 2)) return null;
    let i = 0;
    const next = () => { const v = s.charCodeAt(i >> 1); return i++ & 1 ? v >> 4 : v & 15; };
    return { step: STEP, n: o.n, bands: BANDS.map(() => Uint8Array.from({ length: o.n }, next)) };
  }

  // ---- comparing ---------------------------------------------------------------------------
  function fft(re, im, back) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = (back ? 2 : -2) * Math.PI / len, half = len >> 1;
      const cs = Float64Array.from({ length: half }, (_, i) => Math.cos(a * i)), sn = Float64Array.from({ length: half }, (_, i) => Math.sin(a * i));
      for (let i = 0; i < n; i += len) for (let j = 0; j < half; j++) {
        const p = i + j, q = p + half, xr = re[q] * cs[j] - im[q] * sn[j], xi = re[q] * sn[j] + im[q] * cs[j];
        re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi;
      }
    }
  }
  // spread over the steps next to it (two files are cut at different moments), around zero
  function soft(p) {
    return p.bands.map((b) => {
      const o = new Float32Array(p.n);
      let mean = 0;
      for (let i = 0; i < p.n; i++) { o[i] = (b[i - 1] || 0) + 2 * b[i] + (b[i + 1] || 0); mean += o[i] / p.n; }
      for (let i = 0; i < p.n; i++) o[i] -= mean;
      return o;
    });
  }
  // how alike the steps from..to of a are to b, `lag` steps later: -1..1
  function alike(a, b, lag, from, to) {
    let xy = 0, xx = 0, yy = 0;
    for (let k = 0; k < a.length; k++) {
      const p = a[k], q = b[k], hi = Math.min(to, p.length, q.length - lag);
      for (let i = Math.max(from, 0, -lag); i < hi; i++) { const u = p[i], v = q[i + lag]; xy += u * v; xx += u * u; yy += v * v; }
    }
    return xx && yy ? xy / Math.sqrt(xx * yy) : 0;
  }

  // A piece this alike is the same music. Six real songs: a poor copy of the same song never came
  // under 0.60, another song played at the same tempo never over 0.47.
  const FIT = 0.53;
  const AS_GOOD = 0.95, APART = 30;   // a song that loops fits at several places: the nearest that is as good

  function match(p, q) {
    const a = soft(p), b = soft(q), N = 2 ** Math.ceil(Math.log2(p.n + q.n + 1));
    // all lags at once
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k < a.length; k++) {
      const ar = new Float64Array(N), ai = new Float64Array(N);     // both in one transform: a real, b imaginary
      ar.set(a[k]); ai.set(b[k]);
      fft(ar, ai);
      for (let i = 0; i < N; i++) {
        const j = (N - i) & (N - 1);
        const xr = (ar[i] + ar[j]) / 2, xi = (ai[i] - ai[j]) / 2, yr = (ai[i] + ai[j]) / 2, yi = (ar[j] - ar[i]) / 2;
        re[i] += xr * yr + xi * yi; im[i] += xr * yi - xi * yr;
      }
    }
    fft(re, im, true);
    const at = (lag) => re[(lag + N) & (N - 1)];
    let top = -Infinity, lag = 0;
    for (let l = 1 - p.n; l < q.n; l++) if (at(l) > top) { top = at(l); lag = l; }
    for (let l = 0; l < Math.abs(lag) - APART; l++) {
      const s = at(l) >= at(-l) ? l : -l;
      if (at(s) >= top * AS_GOOD && at(s) >= at(s - 1) && at(s) >= at(s + 1)) { lag = s; break; }
    }
    const l = at(lag - 1), m = at(lag), r = at(lag + 1), bend = l - 2 * m + r;
    const fine = lag + (bend < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / bend)) : 0);

    // piece by piece: is it the same all the way?
    const parts = [], power = [];
    for (let from = 0; from < p.n; from += PIECE) {
      const to = Math.min(p.n, from + PIECE);
      let e = 0;
      for (const band of a) for (let i = from; i < to; i++) e += band[i] * band[i];
      parts.push({ from: from * STEP, to: to * STEP }); power.push(e / (to - from));
    }
    const usual = power.slice().sort((x, y) => x - y)[power.length >> 1];
    parts.forEach((part, i) => {
      const from = Math.round(part.from / STEP), to = Math.round(part.to / STEP), has = Math.min(to, q.n - lag) - Math.max(from, -lag);
      part.r = 0;
      if (power[i] < usual * 0.1 || to - from < 200) part.state = 'still';
      else if (has < (to - from) / 2) part.state = 'missing';
      else {
        for (let d = -3; d <= 3; d++) part.r = Math.max(part.r, alike(a, b, lag + d, from, to));
        part.state = part.r >= FIT ? 'fit' : 'off';
      }
    });
    const told = parts.filter((x) => x.state !== 'still'), fit = told.filter((x) => x.state === 'fit').length;
    const kind = fit && fit === told.length ? 'same' : fit >= Math.max(2, told.length * 0.2) ? 'partly' : 'other';
    return { kind, lag: fine * STEP, r: alike(a, b, lag, 0, p.n), parts };
  }

  return { STEP, make, pack, unpack, match };
});
