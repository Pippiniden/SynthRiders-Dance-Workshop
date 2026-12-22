/*
 * Checks how well the beats of a song whose tempo changes are followed (SongAnalysis.trackBeats),
 * on problems with a known answer: songs of one steady tempo, checked by ear, whose onsets are
 * stretched and squeezed in time. Browser only: open index.html from a local server, then in the
 * console (songs are read from out/songs/, which is not in the repository):
 *
 *   await new Promise((r) => { const s = document.createElement('script'); s.src = 'tools/tempo-warp.js'; s.onload = r; document.head.append(s); });
 *   await tempoWarp.run(['Vampire Killer', ...]);   // default: the 11 steady songs of docs/task-tempo.md
 *
 * -> per way of changing: how many songs have 90% of the beats within 35 ms, followed from the
 * song's right tempo (good) and from the one found in the changed song (found, with noticed: how many
 * are seen to change), and per song the share of the beats that are right / half a beat off (%), and
 * right from the tempo found.
 */
(function (root) {
  'use strict';
  const STEADY = ['BIG BLUE[DX]', 'Green Hill Zone', 'MUTE CITY[DX]', 'THME OF SOLID SNAKE', 'Vampire Killer', 'トキメキ☆ボムラッシュ', 'ボーナスゲーム', 'メタ・クリスタル', 'モンキーラップ', '戦場(スマブラDX)', '洞窟大作戦'];
  // how many times the usual tempo, at t seconds of a song of d seconds
  const WAYS = {
    一定: () => 1,
    '途中で1.18倍': (t, d) => (t < d * 0.45 ? 1 : 1.18),
    '2つを行き来': (t) => (Math.floor(t / 22) % 2 ? 1.045 : 1),
    ゆれ: (t) => 1 + 0.012 * Math.sin(t / 3.1) + 0.010 * Math.sin(t / 7.7 + 1),
    だんだん速く: (t, d) => 0.92 + 0.2 * t / d,
    大きく3段: (t, d) => (t < d * 0.35 ? 0.9 : t < d * 0.6 ? 1 : 1.2),
  };
  function warp(an, way) {
    const A = an.A, c = an.candidates[0], h = 1 / A.fps, src = [];
    for (let i = 0, u = 0; u < A.dur - 0.05; i++) { src.push(u); u += h * way(i * h, A.dur); }
    const env = {}, bend = (e) => Float32Array.from(src, (u) => { const x = u * A.fps, i = x | 0; return (e[i] || 0) * (1 - x + i) + (e[i + 1] || 0) * (x - i); });
    for (const k of ['combS', 'low', 'hi', 'full', 'drum']) env[k] = bend(A.env[k]);
    const to = (x) => { let j = 0; while (j + 2 < src.length && src[j + 1] < x) j++; return (j + (x - src[j]) / (src[j + 1] - src[j])) * h; };   // where a frame time went
    const truth = [];
    for (let b = root.SongAnalysis.phaseToSec(A, c.phase, c.bpm); b < an.snd.end && b - A.tc < src[src.length - 1]; b += 60 / c.bpm) if (b >= A.tc) truth.push(to(b - A.tc));
    return { bpm: c.bpm, truth, from: an.snd.start, A: { env, fps: A.fps, tc: 0, dur: src.length * h, T: src.length, rmsDb: bend(A.rmsDb), rmsT: (t) => t * h, first: to(an.snd.start + 0.02 - A.tc) } };
  }
  function score(times, w) {
    let ok = 0, half = 0, n = 0, j = 0;
    for (let i = 1; i < w.truth.length - 1; i++) {
      const t = w.truth[i], p = (w.truth[i + 1] - w.truth[i - 1]) / 2;
      if (t < w.from || t > w.truth[w.truth.length - 1] - 1) continue;
      while (j + 1 < times.length && Math.abs(times[j + 1] - t) <= Math.abs(times[j] - t)) j++;
      const d = Math.abs(times[j] - t);
      n++; if (d < 0.035) ok++; else if (Math.abs(d - p / 2) < 0.05) half++;
    }
    return [ok / n, half / n];
  }
  async function run(names = STEADY) {
    const S = root.SongAnalysis, out = Object.fromEntries(Object.keys(WAYS).map((k) => [k, { good: 0, found: 0, noticed: 0, of: 0, songs: {} }]));
    for (const name of names) {
      const an = await S.analyzeFile(await (await fetch(`out/songs/${encodeURIComponent(name)}.mp3`)).arrayBuffer());
      for (const [k, way] of Object.entries(WAYS)) {
        const w = warp(an, way), r = S.trackBeats(w.A, w.bpm), [ok, half] = r ? score(r.times, w) : [0, 0];
        out[k].of++; if (ok >= 0.9) out[k].good++;
        // as the page does it: the tempo is found first
        const c = S.detectTempo(w.A), moves = S.tempoMisfit(w.A, c[0].bpm) > 0;
        const bpm = (moves ? S.pickFollowed(w.A, c, S.soundRange(w.A, -32)) : c)[0].bpm, f = S.trackBeats(w.A, bpm), all = f ? score(f.times, w)[0] : 0;
        if (moves) out[k].noticed++; if (all >= 0.9) out[k].found++;
        out[k].songs[name] = `${Math.round(ok * 100)} / ${Math.round(half * 100)}, ${bpm}: ${Math.round(all * 100)}`;
      }
    }
    return out;
  }
  root.tempoWarp = { run, STEADY };
})(window);
