/*
 * テンポと拍の取り方の試作（docs/task-tempo.md の「方法A」）。前の方法・試作・本体（今の
 * src/audio-analysis.js）を、合成曲（正解つき）と手元の曲で比べる。本体では使わない確認用で、ブラウザで動かす。
 * リポジトリの一番上でサーバーを立てて index.html を開き、コンソールで次のように読み込む。
 *   document.head.append(Object.assign(document.createElement('script'), { src: 'tools/tempo-proto.js' }))
 *   await proto.summary()           合成曲52曲の結果のまとめ（指示書の表）
 *   await proto.summary(true)       同じ52曲を、半拍前の音から始まるようにした場合（最初の音の手がかりが逆になる）
 *   await proto.synthetic(1)        前半36曲の1曲ずつの結果。後半16曲は proto.synthetic(2, 301)
 *   await proto.songs(['曲名'])     out/songs/曲名.mp3 の結果（曲はリポジトリに入れない）
 */
(() => {
  const S = SongAnalysis, SR = 22050;
  // ---- 合成曲 -------------------------------------------------------------------------
  let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (x, t, dur, f) => { const a = Math.round(t * SR), n = Math.round(dur * SR); for (let i = 0; i < n && a + i < x.length; i++) if (a + i >= 0) x[a + i] += f(i / SR); };
  const kick = (x, t, g = 1) => add(x, t, 0.25, (s) => g * 0.9 * Math.exp(-s * 18) * Math.sin(2 * Math.PI * (50 * s + 3 * (1 - Math.exp(-s * 40)))));
  const snare = (x, t, g = 1) => add(x, t, 0.2, (s) => g * (0.55 * Math.exp(-s * 22) * (rnd() * 2 - 1) + 0.3 * Math.exp(-s * 25) * Math.sin(2 * Math.PI * 190 * s)));
  const hat = (x, t, g = 1, d = 60) => { let p = 0; add(x, t, 0.12, (s) => { const v = rnd() * 2 - 1, o = v - p; p = v; return g * 0.22 * Math.exp(-s * d) * o; }); };
  const tone = (x, t, dur, f, g) => add(x, t, dur, (s) => g * Math.min(1, s * 200) * Math.exp(-s * 2.2 / dur) * (Math.sin(2 * Math.PI * f * s) + 0.4 * Math.sin(4 * Math.PI * f * s) + 0.25 * Math.sin(6 * Math.PI * f * s)));
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12), ROOT = [45, 41, 48, 43];
  // 1小節（4拍）の中の位置で書く：k キック、s スネア、h ハイハット、b ベース、o 裏のオープンハット
  const K = {
    '四つ打ち・裏ハット強': { bpm: [124, 128, 138], k: [0, 1, 2, 3], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], hg: 2.2, hd: 18, b: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
    '四つ打ち・裏ベース': { bpm: [128, 140, 155], k: [0, 1, 2, 3], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], hg: 1.6, hd: 25, b: [0.5, 1.5, 2.5, 3.5], bg: 1.5 },
    'ロック・スネア強': { bpm: [95, 118, 132], k: [0, 2, 2.5], s: [1, 3], sg: 1.7, h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], b: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
    '速い2ビート': { bpm: [176, 184, 190], k: [0, 2], s: [1, 3], sg: 1.5, h: [0, 1, 2, 3], b: [0, 1, 2, 3] },
    'ブレイクビーツ': { bpm: [165, 170, 174], k: [0, 2.5], s: [1, 3], h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], b: [0, 1.5, 2.5] },
    'はねる（3連）': { bpm: [92, 100, 112], k: [0, 2, 1.6667], s: [1, 3], h: [0, 0.6667, 1, 1.6667, 2, 2.6667, 3, 3.6667], b: [0, 0.6667, 2, 2.6667] },
    'ヒップホップ': { bpm: [88, 93, 98], k: [0, 0.75, 2.5], s: [1, 3], h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], b: [0, 0.75, 2.5] },
    '半分のスネア': { bpm: [136, 140, 146], k: [0, 1.5, 3.5], s: [2], sg: 1.5, h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 3.75], b: [0, 1.5, 3.5] },
    'レゲトン': { bpm: [90, 95, 100], k: [0, 1, 2, 3], s: [0.75, 1.5, 2.75, 3.5], sg: 1.2, h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], b: [0, 1.5, 2, 3.5] },
    '裏打ち（スカ）': { bpm: [130, 144, 152], k: [0, 2], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], hg: 1.5, b: [0, 1, 2, 3], c: [0.5, 1.5, 2.5, 3.5] },
    'ドラム無し・分散和音': { bpm: [108, 120, 134], b: [0, 2], a: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
    '16分の打ち込み': { bpm: [126, 150, 160], k: [0, 1, 2, 3], s: [1, 3], h: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75], b: [0, 0.75, 1.5, 2, 2.75, 3.5], a: [0, 0.25, 0.75, 1, 1.5, 1.75, 2.25, 2.5, 3, 3.5] },
  };
  const K2 = {
    '試 ディスコ': { bpm: [112, 122], k: [0, 1, 2, 3], s: [1, 3], h: [0, 0.5, 0.75, 1, 1.5, 1.75, 2, 2.5, 2.75, 3, 3.5, 3.75], hg: 1.6, b: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
    '試 食う和音': { bpm: [116, 135], k: [0, 2, 3.5], s: [1, 3], sg: 1.3, h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], b: [0, 1, 1.5, 2, 3], c: [0, 1.5, 3.5] },
    '試 ドラムンベース': { bpm: [168, 172], k: [0, 1.5, 2.5], s: [1, 3], sg: 1.3, h: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], hg: 1.4, b: [0, 2.5] },
    '試 シャッフルロック': { bpm: [126, 144], k: [0, 2], s: [1, 3], sg: 1.4, h: [0, 0.6667, 1, 1.6667, 2, 2.6667, 3, 3.6667], b: [0, 0.6667, 1, 1.6667, 2, 2.6667, 3, 3.6667] },
    '試 トラップ': { bpm: [142, 150], k: [0, 2.5, 3], s: [2], sg: 1.6, h: [0, 0.5, 1, 1.25, 1.5, 2, 2.5, 3, 3.25, 3.5], hg: 1.5, b: [0, 2.5] },
    '試 ハウス・裏スタブ': { bpm: [120, 126], k: [0, 1, 2, 3], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], hg: 1.9, hd: 20, b: [0.75, 1.5, 2.75, 3.5], bg: 1.3, c: [0.5, 1.5, 2.5, 3.5] },
    '試 マーチ': { bpm: [104, 120], k: [0, 2], s: [0.5, 1, 1.5, 2.5, 3, 3.25, 3.5], b: [0, 1, 2, 3] },
    '試 キック無し裏ハット': { bpm: [110, 128], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], hg: 2, b: [0, 2] },
  };
  function synth(p, bpm, sd, pickup) {
    seed = sd; const q = 60 / bpm, t0 = 0.4 + rnd() * 1.2, sec = 56, x = new Float32Array(sec * SR), bars = Math.floor((sec - t0 - 1) / q / 4);
    for (let b = 0; b < bars; b++) {
      const at = (u) => t0 + (b * 4 + u) * q + (rnd() - 0.5) * 0.008, r = ROOT[b % 4], drums = b >= 2 && !(b % 16 >= 14 && b % 16 < 15), v = () => 0.8 + 0.4 * rnd();
      if (drums) {
        for (const u of p.k || []) kick(x, at(u), v());
        for (const u of p.s || []) snare(x, at(u), (p.sg || 1) * v());
        for (const u of p.h || []) hat(x, at(u), (p.hg || 1) * v(), p.hd || 60);
        if (b % 8 === 7) for (const u of [3, 3.25, 3.5, 3.75]) snare(x, at(u), 0.7 * v());      // フィル
      }
      for (const u of p.b || []) tone(x, at(u), q * 0.45, N(r - 12), 0.2 * (p.bg || 1) * v());
      for (const u of p.c || [0]) for (const m of [12, 16, 19]) tone(x, at(u), p.c ? q * 0.3 : q * 3.6, N(r + m), 0.05);
      for (const u of p.a || []) tone(x, at(u), q * 0.4, N(r + [12, 16, 19, 24][Math.floor(rnd() * 4)]), 0.12 * v());
      for (let u = 0; u < 4; u += [0.5, 1, 1.5][Math.floor(rnd() * 3)]) tone(x, at(u), q * 0.5, N(69 + [0, 3, 5, 7, 10][Math.floor(rnd() * 5)]), 0.09);      // 気まぐれな旋律
    }
    if (pickup) tone(x, t0 - q / 2, q * 0.45, N(69), 0.3);      // 半拍前から始まる旋律（弱起）
    return { x, t0, bpm };
  }
  function wav(x) {
    const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b), w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, x.length * 2, true);
    let m = 0; for (const s of x) m = Math.max(m, Math.abs(s)); for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, 30000 * x[i] / m, true); return b;
  }

  // ---- 新しい方法 ----------------------------------------------------------------------
  // くり返しの強さ：ずらして重ねたときの似かた（1 = 同じ）
  function acfOf(e) {
    const n = e.length, o = new Float32Array(n); let m = 0, v = 0;
    for (let i = 2; i < n - 2; i++) { o[i] = (e[i - 2] + 2 * e[i - 1] + 3 * e[i] + 2 * e[i + 1] + e[i + 2]) / 9; m += o[i]; }
    m /= n; for (let i = 0; i < n; i++) { o[i] -= m; v += o[i] * o[i]; } v /= n;
    const memo = new Map(), one = (l) => { if (!memo.has(l)) { let s = 0; for (let t = 0; t + l < n; t++) s += o[t] * o[t + l]; memo.set(l, s / Math.max(1, n - l) / (v || 1)); } return memo.get(l); };
    return (lag) => { let b = -1; for (let l = Math.floor(lag - 1); l <= Math.ceil(lag + 1); l++) if (l > 0 && l < n * 0.8) b = Math.max(b, one(l)); return b; };
  }
  function better(an, opt = {}) {
    const A = an.A, acf = ['low', 'hi', 'full'].map((k) => acfOf(A.env[k]));
    const list = [], push = (bpm) => { if (bpm < 65 || bpm > 200 || list.some((c) => Math.abs(c.bpm - bpm) / bpm < 0.01)) return; const r = S.refineBpm(A, bpm, 0.006); list.push({ bpm: r.bpm, phase: r.phase }); };
    for (const c of S.roughTempos(A).slice(0, 4)) for (const k of [1, 2, 1 / 2, 3 / 2, 2 / 3, 4 / 3, 3 / 4]) push(c.bpm * k);
    for (const c of list) {
      const P = 60 / c.bpm * A.fps, r = (k) => acf.reduce((s, f) => s + f(P * k), 0) / 3;
      c.rep = [r(1), r(2), r(4), r(8)];
      c.pri = Math.exp(-0.5 * Math.pow(Math.log2(c.bpm / 125) / 0.9, 2));
      c.score = (0.15 * c.rep[0] + 0.15 * c.rep[1] + 0.35 * c.rep[2] + 0.35 * c.rep[3]) * c.pri;
    }
    list.sort((a, b) => b.score - a.score);
    const best = list[0]; best.half = halfOf(A, best);
    return { list, best };
  }
  // 拍を半拍ずらすべきか：低音の立ち上がりと、和音の変わり目が、拍の上と裏のどちらに多いか（+ = 今のまま）
  function halfOf(A, c) {
    const p = 60 / c.bpm, t0 = S.phaseToSec(A, c.phase, c.bpm), K = Math.floor((A.dur - t0) / p * 2) - 2, lo = [[], []], ch = [[], []];
    const chAt = (a, b) => { const v = new Float64Array(12); const f0 = Math.max(0, Math.ceil((a * SR - 2048) / 2048)), f1 = Math.max(f0 + 1, Math.ceil((b * SR - 2048) / 2048)); for (let f = f0; f < f1 && f < A.T2; f++) for (let k = 0; k < 12; k++) v[k] += A.chroma[f * 12 + k]; let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return v.map((x) => x / n); };
    for (let i = 2; i < K; i++) {
      const t = t0 + i * p / 2, f = (t - A.tc) * A.fps; let m = 0;
      for (let j = Math.floor(f - 3); j <= Math.ceil(f + 3); j++) m = Math.max(m, A.env.low[j] || 0);
      lo[i % 2].push(m);
      const a = chAt(t - p, t), b = chAt(t, t + p); let s = 0; for (let k = 0; k < 12; k++) s += a[k] * b[k]; ch[i % 2].push(1 - s);
    }
    const d = ([a, b]) => { const mu = (v) => v.reduce((s, x) => s + x, 0) / v.length, ma = mu(a), mb = mu(b), sd = Math.sqrt((mu(a.map((x) => (x - ma) ** 2)) + mu(b.map((x) => (x - mb) ** 2))) / 2) || 1; return (ma - mb) / sd; };
    // 小節（半拍×8）の中の位置ごとの平均。z でそろえる
    const cls = (v2) => { const all = [], c8 = Array.from({ length: 8 }, () => []); for (let i = 0; i < v2[0].length + v2[1].length; i++) { const v = v2[i % 2][i >> 1]; if (v == null) continue; all.push(v); c8[i % 8].push(v); } const mu = all.reduce((s, x) => s + x, 0) / all.length, sd = Math.sqrt(all.reduce((s, x) => s + (x - mu) ** 2, 0) / all.length) || 1; return c8.map((a) => +((a.reduce((s, x) => s + x, 0) / a.length - mu) / sd).toFixed(2)); };
    return { low: d(lo), ch: d(ch), lo8: cls(lo), ch8: cls(ch) };
  }
  // 低音だけで決める（w は和音の変わり目の重み。足しても、はっきり良くはならなかった）
  const HALF = (h, w = 0, th = -0.25) => h.low + w * h.ch < th;

  // ---- 比べる -------------------------------------------------------------------------
  const tempoOf = (b, bpm) => { const r = b / bpm; return Math.abs(r - 1) < 0.01 ? '◎' : Math.abs(r - 2) < 0.02 || Math.abs(r - 0.5) < 0.005 ? '倍半' : '×'; };
  // 拍の位置のずれ（正しい拍を0として、-0.5〜0.5拍）。曲の真ん中の拍で見る
  const phaseOf = (off, b, tr) => { const p = 60 / b, t = off + Math.round((28 - off) / p) * p, u = (t - tr.t0) / (60 / tr.bpm); return u - Math.round(u); };
  window.proto = {
    async synthetic(set = 1, off = 11, pickup = false) {
      const rows = []; let sd = off;
      for (const [name, p] of Object.entries(set === 1 ? K : K2)) for (const bpm of p.bpm) {
        const tr = synth(p, bpm, sd++ * 7919, pickup), an = await S.analyzeFile(wav(tr.x)), c = S.roughTempos(an.A)[0], m = an.candidates[0], n = better(an), h = n.best.half;
        const t1 = S.phaseToSec(an.A, c.phase, c.bpm), t2 = S.phaseToSec(an.A, n.best.phase, n.best.bpm);
        rows.push({ name, bpm, old: c.bpm, oldT: tempoOf(c.bpm, bpm), oldP: phaseOf(t1, c.bpm, tr), now: n.best.bpm, nowT: tempoOf(n.best.bpm, bpm), nowP: phaseOf(t2, n.best.bpm, tr), nowH: phaseOf(t2 + (HALF(h) ? 30 / n.best.bpm : 0), n.best.bpm, tr), half: h,
          main: m.bpm, mainT: tempoOf(m.bpm, bpm), mainP: phaseOf(S.phaseToSec(an.A, m.phase, m.bpm), m.bpm, tr), moved: m.half, unsure: m.unsure, low: m.low });
      }
      return rows;
    },
    // 指示書の表：テンポ（正しい・倍か半分・間違い）と、テンポ（倍・半分を含む）も拍の位置も合う曲の数
    async summary(pickup = false) {
      const rows = [...await this.synthetic(1, 11, pickup), ...await this.synthetic(2, 301, pickup)], out = { 曲数: rows.length };
      for (const [label, b, t, ph] of [['前の方法', 'old', 'oldT', 'oldP'], ['方法Aの試作', 'now', 'nowT', 'nowH'], ['本体', 'main', 'mainT', 'mainP']]) {
        const n = (v) => rows.filter((r) => r[t] === v).length;
        // 拍が合う：ずれが0.1拍より小さい。倍のテンポは半拍ごとに拍があるので、半拍の位置でもよい
        const fits = (r) => { const u = Math.abs(r[ph]); return r[t] !== '×' && (r[b] > r.bpm * 1.5 ? Math.min(u, Math.abs(u - 0.5)) : u) < 0.1; };
        out[label] = { 正しい: n('◎'), 倍か半分: n('倍半'), 間違い: n('×'), 拍も合う: rows.filter(fits).length, ...(b === 'main' ? { 注意あり: rows.filter((r) => r.unsure).length, 外れて注意なし: rows.filter((r) => !fits(r) && !r.unsure).length } : {}), 外れ: [...new Set(rows.filter((r) => !fits(r)).map((r) => r.name))] };
      }
      return out;
    },
    async songs(names) {
      const out = {};
      for (const nm of names) { const an = await S.analyzeFile(await (await fetch('out/songs/' + encodeURIComponent(nm + '.mp3'))).arrayBuffer()), n = better(an); out[nm] = { old: S.roughTempos(an.A)[0].bpm, main: an.candidates.slice(0, 4), now: n.list.slice(0, 4).map((c) => [c.bpm, +c.score.toFixed(2)]), half: n.best.half, shift: HALF(n.best.half) }; }
      return out;
    },
  };
})();
