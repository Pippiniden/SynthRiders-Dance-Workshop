/*
 * 手元の曲をまとめて解析し、テンポ・拍のずれ・音の抜ける所・低音と高音の位置と、作った譜面の特徴を出す
 * （docs/task-tempo.md の6曲の確認用）。本体では使わない。曲は out/songs/ に置く（リポジトリには入れない）。
 * リポジトリの一番上でサーバーを立てて index.html を開き、コンソールで次のように読み込む。
 *   document.head.append(Object.assign(document.createElement('script'), { src: 'tools/tempo-songs.js' }))
 * 終わると window.outDone が true になり、window.out に曲ごとの結果が入る。
 */
(async () => {
  const S = SongAnalysis, C = DanceComposer, L = DanceLayout, M = DanceMeasure, out = window.out = {}, r2 = (v) => v == null ? null : Math.round(v * 100) / 100;
  const names = ['BIG BLUE[DX]', 'MUTE CITY[DX]', 'Vampire Killer', 'THME OF SOLID SNAKE', 'Green Hill Zone', 'モンキーラップ'];
  for (const name of names) try {
    const an = await S.analyzeFile(await (await fetch('out/songs/' + encodeURIComponent(name + '.mp3'))).arrayBuffer());
    const c = an.candidates[0], g = S.beatGrid(an.A, an.snd, c.bpm, c.phase), p = 60 / c.bpm, A = an.A;
    const e = A.env.combS, P = p * A.fps;
    // 16拍ごとに、拍の位置が全体の拍からどれだけずれるか（ms）
    const drift = [];
    for (let b = 0; b + 16 <= g.F.K; b += 16) {
      if (g.F.silent[b] || g.F.silent[b + 15]) { drift.push(null); continue; }
      let best = -1, bo = 0, sum = 0, n = 0;
      for (let o = -P / 2; o < P / 2; o += 0.5) { let s = 0; for (let i = 0; i < 16; i++) s += e[Math.round((g.offset + (b + i) * p - A.tc) * A.fps + o)] || 0; sum += s; n++; if (s > best) { best = s; bo = o; } }
      drift.push([Math.round(bo / A.fps * 1000), r2(best / (sum / n))]);
    }
    // 拍単位の音量で、急に抜ける所と戻る所
    const loud = g.F.loud, gaps = [];
    for (let k = 4; k < g.F.K - 1; k++) {
      let m = 0; for (let j = k - 4; j < k; j++) m += loud[j] / 4;
      if (!g.F.silent[k - 1] && m - loud[k] >= 7) { let q = k; while (q < g.F.K && m - loud[q] >= 5) q++; gaps.push({ sec: r2(g.offset + k * p), beat: k, len: q - k, db: r2(loud[k] - m) }); k = q; }
    }
    const { low, hi } = g.accents, both = Array.from(low, (v, i) => v + hi[i]);
    // 前後2拍より目立って強い音
    const hits = both.map((v, i) => { const a = []; for (let j = i - 4; j <= i + 4; j++) if (j !== i && both[j] != null) a.push(both[j]); return { i, v, d: v - a.reduce((s, x) => s + x, 0) / (a.length || 1) }; }).filter((h) => h.v > 1.2).sort((a, b) => b.d - a.d);
    const strong = (v) => r2(v.filter((x, i) => !g.F.silent[i >> 1] && x >= 0.5).length / v.filter((x, i) => !g.F.silent[i >> 1]).length);
    const pat = (v) => Array.from({ length: 8 }, (_, k) => { const a = Array.from(v).filter((x, i) => i % 8 === k && !g.F.silent[i >> 1]); return r2(a.reduce((s, x) => s + x, 0) / a.length); });
    const song = { bpm: g.bpm, firstBeat: g.offset, beats: g.F.K, energy: g.F.energy, loud: g.F.loud, silent: g.F.silent, lag: g.LG.lag, endBeat: g.endBeat, edges: g.edges, low, hi };
    const maps = {};
    for (const diff of ['Normal', 'Expert']) {
      const lim = L.REACH_DEFAULTS, scale = L.limitScale(L.placement(L.BASE_SCALES[diff], {}, lim), lim), ms = [];
      for (let seed = 1; seed <= 4; seed++) {
        const comp = C.compose(song, { difficulty: diff, scale, seed, walls: true, leadIn: 2 }), ph = Math.round(g.offset * g.bpm / 60 * 64), objects = L.toObjects([comp.item], scale, ph);
        ms.push(M.measure({ objects, phrases: comp.phrases, danceStep: comp.danceStep, phaseTick: ph, song }));
        if (seed === 1) maps[diff + '_ph'] = comp.phrases.map((q) => `${Math.round(g.offset + q.start * p)}s:${q.kind}${q.level}`).join(' ');
      }
      const a = (f) => { const v = ms.map(f).filter((x) => x != null); return v.length ? r2(v.reduce((s, x) => s + x, 0) / v.length) : null; };
      maps[diff] = { same: a((m) => m.rhythm.same), contrast: a((m) => m.contrast), low: [a((m) => m.low && m.low.strong), a((m) => m.low && m.low.weak)], hi: [a((m) => m.hi && m.hi.strong), a((m) => m.hi && m.hi.weak)] };
    }
    out[name] = { dur: r2(an.buffer.duration), snd: [r2(an.snd.start), r2(an.snd.end)], cands: an.candidates.map((x) => [x.bpm, r2(x.score)]), offset: r2(g.offset), drift, gaps, lowShare: strong(Array.from(low)), hiShare: strong(Array.from(hi)), lowPat: pat(low), hiPat: pat(hi),
      hits: hits.slice(0, 12).map((h) => [r2(g.offset + h.i * p / 2), h.i % 8 / 2 + 1, r2(h.d)]), repeat: r2(Array.from(g.LG.lag).filter((x) => x).length / g.LG.nb), maps };
  } catch (err) { out[name] = String(err.stack); }
  window.outDone = true;
})();
