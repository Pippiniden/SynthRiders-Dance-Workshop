/*
 * The move editor (moves.html): makes one short move for the dictionary by hand. The front view
 * plays the move with the mannequin while notes are placed; rails are drawn as lines, arcs
 * around the shoulder, circles or freehand; places for the next note are suggested; walls are
 * shown as shapes with the body getting past them. The dictionary's own expansion and the
 * layout checks are used, so what is seen is what the map will have.
 *
 * The move: { name, beats, bpm, ev: [event] }, in body coordinates and beats, as the dictionary:
 *   { id, hand: 'R'|'L'|'B', kind: 'note', t, x, y }
 *   { id, hand, kind: 'rail', shape: 'line'|'arc'|'free', t, len, p: [[x, y, u]...] }  u: 0..1 (free)
 *       arc: p = start, a point halfway, end
 *   { id, hand, kind: 'rail', shape: 'circle', t, len, c: { x, y, r, a, dir, turns } }  a: degrees
 *   { id, hand: 'W', kind: 'wall', t, wall }
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, L = window.DanceLayout, W = window.SynthWriter;
  const M = window.DanceMannequin, V = window.DanceFrontView, WV = window.DanceWallView;
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // a move being made stays where it is drawn: no stretching of the arms here (DanceLayout.oneWay)
  const REACH = Object.assign({}, L.REACH_DEFAULTS, { stretch: 0 });
  const r3 = (v) => Math.round(v * 1000) / 1000, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const CM = L.GRID_M * 100;
  const HAND_JA = { R: '右手', L: '左手', B: '両手', W: '壁' }, OTHER = { R: 'L', L: 'R', B: 'B' };
  const SHAPE_JA = { line: '直線', arc: '弧', free: 'なぞった線', circle: '円' };
  const WALL_JA = { left: '左の壁', center: '中央の壁', right: '右の壁', angle_left: '左の斜め', crouch: 'しゃがむ', angle_right: '右の斜め' };
  const WALL_FLIP = { right: 'left', left: 'right', angle_right: 'angle_left', angle_left: 'angle_right' };
  // colors on the dark view (lighter than on the page)
  const COL = { R: '#ff7d9b', L: '#6aa5ff', B: '#f2c14e', W: '#b79cf0' };
  // the rules of the composer (src/composer.js): how fast a hand may go in all and on average
  // from one hit to the next, how far it moves at least, the time after a rail
  const HAND_MS = 6, JOIN_MS = 4, NEAR_CM = 20, RAIL_EXIT_S = 0.4, SAME = 0.3;

  // ---- state, undo -------------------------------------------------------------------
  let nid = 1;
  const S = { mv: null, sel: null, hand: 'R', tool: 'note', T: 0, play: null, undo: [], redo: [], cache: null, drag: null };
  const byId = (id) => S.mv.ev.find((e) => e.id === id) || null;
  const endT = (e) => e.t + (e.kind === 'rail' ? e.len : 0);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const say = window.DanceUI.status($('#status'));
  const opt = (id) => +$('#' + id).value;
  // saved: the kept moves as well, for what changes that list (saving over one, deleting one)
  const snapshot = (saved) => JSON.stringify({ mv: S.mv, ...(saved ? { saved: read(KEY, []) } : {}) });
  function changedFrom(was, name) { S.undo.push({ was, name }); if (S.undo.length > 100) S.undo.shift(); S.redo = []; changed(); }
  function edit(name, fn) { const was = snapshot(); fn(); changedFrom(was, name); }
  function changed() { S.cache = null; if (S.sel && !byId(S.sel)) S.sel = null; draft(); render(); }
  function travel(from, to, done) {
    const e = S[from].pop(); if (!e) return;
    const was = JSON.parse(e.was); S[to].push({ was: snapshot(was.saved), name: e.name });
    if (S.play) stop();
    S.mv = was.mv; if (was.saved) { write(KEY, was.saved); savedList(); }
    S.T = Math.min(S.T, S.mv.beats - 0.25); fields(); changed(); say(`「${e.name}」を${done}。`);
  }
  const histButtons = window.DanceUI.history(() => travel('undo', 'redo', '元に戻しました'), () => travel('redo', 'undo', 'やり直しました'));
  const lastName = (list) => (list.length ? list[list.length - 1].name : '');

  // ---- events -> dictionary tracks -> what the player gets ---------------------------------
  const circlePts = (c, t, len) => {
    const n = Math.max(4, Math.round(8 * c.turns)), out = [];
    for (let i = 0; i <= n; i++) { const a = (c.a + c.dir * 360 * c.turns * i / n) * Math.PI / 180; out.push([r3(t + len * i / n), r3(c.x + c.r * Math.cos(a)), r3(c.y + c.r * Math.sin(a))]); }
    return out;
  };
  function trackOf(e) {
    if (e.kind === 'note') return { kind: 'notes', points: [[e.t, e.x, e.y]] };
    if (e.shape === 'circle') return { kind: 'rail', interp: 'smooth', points: circlePts(e.c, e.t, e.len), pivot: [e.c.x, e.c.y] };
    if (e.shape === 'arc') {
      const [a, m, b] = e.p, q = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2], pts = [];
      for (let i = 0; i <= 4; i++) { const u = i / 4, v = 1 - u; pts.push([r3(e.t + e.len * u), r3(v * v * a[0] + 2 * u * v * q[0] + u * u * b[0]), r3(v * v * a[1] + 2 * u * v * q[1] + u * u * b[1])]); }
      return { kind: 'rail', interp: 'smooth', points: pts };
    }
    const n = e.p.length - 1;
    const tr = { kind: 'rail', interp: e.shape === 'line' ? 'linear' : e.interp || 'smooth', points: e.p.map((p, i) => [r3(e.t + e.len * (p[2] != null ? p[2] : i / n)), p[0], p[1]]) };
    return e.pivot ? Object.assign(tr, { pivot: e.pivot }) : tr;
  }
  // the move as the dictionary writes it: a hand's notes together, then its rails
  function dictMove(mv) {
    const out = { id: '__edit', group: 'hit', set: 'custom', name: mv.name || 'フリ', source: 'original', beats: mv.beats, level: 2, energy: 'mid', quality: [] };
    for (const h of ['R', 'L', 'B']) {
      const ev = mv.ev.filter((e) => e.hand === h).sort((a, b) => a.t - b.t);
      const ns = ev.filter((e) => e.kind === 'note').map((e) => [e.t, e.x, e.y]);
      out[h] = (ns.length ? [{ kind: 'notes', points: ns }] : []).concat(ev.filter((e) => e.kind === 'rail').map(trackOf));
    }
    const walls = mv.ev.filter((e) => e.kind === 'wall').sort((a, b) => a.t - b.t).map((e) => ({ beat: e.t, wall: e.wall }));
    if (walls.length) out.walls = walls;
    return out;
  }
  const secPerBeat = () => 60 / S.mv.bpm;
  function expand(steps) { D.moveIndex.__edit = dictMove(S.mv); try { return D.expandPhrase({ steps }); } finally { delete D.moveIndex.__edit; } }
  function comp() {
    if (S.cache) return S.cache;
    const lim = REACH, d = $('#diff').value || 'Normal', scale = L.limitScale(L.placement(L.BASE_SCALES[d], {}, lim), lim);
    const both = $('#answer').checked, ex = expand(both ? [{ move: '__edit' }, { move: '__edit', mirror: true }] : [{ move: '__edit' }]);
    const objects = L.toObjects([{ startBeat: 0, ex, walls: ex.walls }], scale, 0);
    const c = { scale, ex, both, objects, beats: ex.beats, view: V.prepare(objects, S.mv.bpm), one: both ? expand([{ move: '__edit' }]) : ex };
    c.checks = checks(c);
    return (S.cache = c);
  }
  const grid = (e, x, y) => D.toGrid(trackOf(e), x, y, comp().scale);
  const plain = (x, y) => D.toGrid(null, x, y, comp().scale);
  const body = (g) => { const s = comp().scale; return [r3(g[0] / s.x), r3((g[1] - (s.dy || 0)) / s.y)]; };
  const shoulder = (hand) => { const s = L.shoulderOf(L.REACH_DEFAULTS); return [L.cm(s.x) * (hand === 'L' ? -1 : hand === 'B' ? 0 : 1), L.cm(s.y)]; };
  // the points of an event in the grid, first to last
  const ptsOf = (e) => trackOf(e).points.map((p) => [p[0], ...grid(e, p[1], p[2])]);

  // ---- checks ----------------------------------------------------------------------------
  function checks(c) {
    const out = [], warn = (text, t) => out.push({ text, t }), one = c.one, sp = secPerBeat();
    const m = L.measure(one, c.scale, S.mv.bpm), head = L.headOf(c.scale);
    const evs = S.mv.ev.filter((e) => e.kind !== 'wall').slice().sort((a, b) => a.t - b.t);
    const g2 = (e) => { const tr = trackOf(e); return tr.points.map((p) => [p[0], ...D.toGrid(tr, p[1], p[2], c.scale)]); };
    if (!evs.length) return [{ text: 'ノーツがありません', t: null, info: true }];
    if (m.head) { const e = evs.find((x) => g2(x).some((p) => Math.hypot(p[1] - head.x, p[2] - head.y) < head.r)); warn('顔の前を通っています', e ? e.t : 0); }
    if (m.eye) warn('線が目の高さを通っています', (evs.find((x) => x.kind === 'rail') || evs[0]).t);
    if (m.gap) warn('両手の間隔が狭すぎます', null);
    if (m.vmax > HAND_MS) warn(`手が速すぎます：${m.vmax.toFixed(1)} m/秒・上限 ${HAND_MS} m/秒`, null);
    for (const h of ['R', 'L']) {
      const own = evs.filter((e) => e.hand === h || e.hand === 'B');
      for (let i = 1; i < own.length; i++) {
        const a = own[i - 1], b = own[i], pa = g2(a).pop(), pb = g2(b)[0], dt = b.t - endT(a), d = Math.hypot(pa[1] - pb[1], pa[2] - pb[2]);
        if (dt < -1e-6) warn(`${HAND_JA[h]}の線に次の動きが重なっています`, b.t);
        else if (d < SAME && dt > 1e-6 && a.kind === 'note' && b.kind === 'note') warn(`${HAND_JA[h]}が同じ場所を続けて叩いています`, b.t);
        else if (a.kind === 'rail' && d >= SAME && dt * sp < RAIL_EXIT_S - 0.01) warn(`${HAND_JA[h]}の線が途中で切れます：次まで ${(dt * sp).toFixed(2)}秒・必要 ${RAIL_EXIT_S}秒`, b.t);
      }
    }
    for (const e of evs) if (e.hand === 'B' && e.kind === 'note') {
      const a = L.handAt(L.handTracks(one, 'R'), e.t - 1, c.scale), b = L.handAt(L.handTracks(one, 'L'), e.t - 1, c.scale);
      const open = one.R.length && one.L.length && e.t >= 1 ? Math.hypot(a[0] - b[0], a[1] - b[1]) * CM : 0;
      if (open < 60) warn('手拍子の1拍前に、両手の間隔が60cm未満です', e.t);
    }
    const walls = S.mv.ev.filter((e) => e.kind === 'wall').sort((a, b) => a.t - b.t);
    walls.forEach((w, i) => {
      if (!evs.some((e) => Math.abs(e.t - w.t) <= 2)) warn('壁の前後2拍にノーツがありません', w.t);
      const n = walls[i + 1];
      if (n && n.wall === w.wall && !evs.some((e) => e.t > w.t && e.t < n.t)) warn('同じ壁が続いています。間にノーツを入れてください', n.t);
      const touch = evs.find((e) => g2(e).some((p) => Math.abs(p[0] - w.t) <= 0.26 && WV.inside(w.wall, p[1], p[2])));
      if (touch) warn(`${WALL_JA[w.wall]}と${HAND_JA[touch.hand]}が重なっています`, w.t);
    });
    if (walls.length && walls[walls.length - 1].t > Math.max(...evs.map(endT))) warn('最後が壁です。ノーツで終えてください', walls[walls.length - 1].t);
    if (c.objects.pulled) out.push({ text: `届く範囲を超えるノーツ ${c.objects.pulled}個は、内側へ寄せて表示`, t: null, info: true });
    // danced again the other way round, as the composer answers a move
    const v2 = L.measure(expand([{ move: '__edit' }, { move: '__edit', mirror: true }, { move: '__edit' }]), c.scale, S.mv.bpm).vmax;
    if (v2 > HAND_MS && m.vmax <= HAND_MS) warn(`左右逆を続けたときに、手が速すぎます：${v2.toFixed(1)} m/秒`, null);
    if (!out.some((x) => !x.info)) out.unshift({ text: `問題なし・手の速さは最大 ${m.vmax.toFixed(1)} m/秒`, t: null, info: true });
    return out;
  }

  // ---- where the hand comes from, and where it could go next ---------------------------------
  // the hand's last place before beat t: { t, g (grid), from (grid, the place before), ev }
  function before(hand, t) {
    const own = S.mv.ev.filter((e) => (e.hand === hand || e.hand === 'B' || hand === 'B') && e.kind !== 'wall' && endT(e) <= t + 1e-6 && e.t < t - 1e-6).sort((a, b) => endT(a) - endT(b));
    const e = own[own.length - 1];
    if (!e) return null;
    const p = ptsOf(e), z = p[p.length - 1], q = own[own.length - 2];
    const from = p.length > 1 ? [p[p.length - 2][1], p[p.length - 2][2]] : q ? ptsOf(q).pop().slice(1) : null;
    const first = q && p.length === 1 ? (own[own.length - 3] ? ptsOf(own[own.length - 3]).pop().slice(1) : null) : null;
    return { t: endT(e), g: [z[1], z[2]], from, first, ev: e };
  }
  const turn = (p, c, deg) => { const a = deg * Math.PI / 180, x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]; };
  // the center of the circle through three points (null when they are nearly on a line)
  function center(a, b, c) {
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) < 1.5) return null;
    const s = (p) => p[0] * p[0] + p[1] * p[1];
    return [(s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d];
  }
  function reachable(g, hand) {
    const lim = L.REACH_DEFAULTS, head = L.headOf(comp().scale);
    return L.reachFactor(g[0], g[1], lim) > 0.97 && L.armFactor(g[0], g[1], hand, lim) > 0.97 && Math.hypot(g[0] - head.x, g[1] - head.y) > head.r + 0.2;
  }
  const speedRadius = (p, t) => JOIN_MS * (t - p.t) * secPerBeat() / L.GRID_M;
  // { g, name }: going on the same way, round the same circle, 45 degrees round the shoulder
  // (the step one hand takes most, docs/simai-analysis.md), the mirror of the other hand, home
  function next(hand, t) {
    const out = [], p = before(hand, t), k = hand === 'L' ? -1 : 1;
    // nothing to suggest where the hand is busy already
    if (S.mv.ev.some((e) => e.hand === hand && e.kind !== 'wall' && e.t <= t + 1e-6 && (endT(e) > t + 1e-6 || Math.abs(e.t - t) < 1e-6))) return out;
    const places = () => { for (const [x, y, n] of [[0.95, 0.2, '横'], [0.72, 0.85, '斜め上'], [0.65, -0.7, '斜め下'], [0.3, 0.05, '胸の前'], [0.3, 1, '真上']]) if (out.length < 5) add(plain(hand === 'B' ? 0 : x * k, y), n); };
    const add = (g, name) => {
      if (!g || !reachable(g, hand) || out.some((o) => Math.hypot(o.g[0] - g[0], o.g[1] - g[1]) < 1.1)) return;
      if (p && (Math.hypot(p.g[0] - g[0], p.g[1] - g[1]) * CM < NEAR_CM || Math.hypot(p.g[0] - g[0], p.g[1] - g[1]) > speedRadius(p, t))) return;
      out.push({ g, name });
    };
    if (hand !== 'B') {
      const o = S.mv.ev.find((e) => e.hand === OTHER[hand] && e.kind !== 'wall' && Math.abs(e.t - t) < 1e-6);
      if (o) { const q = ptsOf(o)[0]; add([-q[1], q[2]], '鏡'); }
    }
    if (!p) { places(); return out; }
    if (p.ev.shape === 'circle') { const c = plain(p.ev.c.x, p.ev.c.y); add(turn(p.g, c, 90 * p.ev.c.dir), '円の続き'); add(turn(p.g, c, 180), '円の反対'); }
    if (p.from) {
      const c = p.first && center(p.first, p.from, p.g);
      if (c) { let a = Math.atan2(p.g[1] - c[1], p.g[0] - c[0]) - Math.atan2(p.from[1] - c[1], p.from[0] - c[0]); a = Math.atan2(Math.sin(a), Math.cos(a)); add(turn(p.g, c, a * 180 / Math.PI), '円の続き'); }
      const dx = p.g[0] - p.from[0], dy = p.g[1] - p.from[1], d = Math.hypot(dx, dy), go = Math.min(4, Math.max(2, d));
      if (d > 0.3) add([p.g[0] + dx / d * go, p.g[1] + dy / d * go], 'まっすぐ');
    }
    const sh = shoulder(hand);
    add(turn(p.g, sh, 45), 'となり'); add(turn(p.g, sh, -45), 'となり');
    add(plain(hand === 'B' ? 0 : 0.28 * k, 0.05), '胸へ戻る');
    if (out.length < 3) places();
    return out.slice(0, 5);
  }

  // ---- putting things in -------------------------------------------------------------------
  const mirrorEv = (e) => {
    const o = clone(e);
    if (o.kind === 'wall') o.wall = WALL_FLIP[o.wall] || o.wall;
    else { o.hand = OTHER[o.hand]; if (o.kind === 'note') o.x = -o.x; else if (o.c) { o.c.x = -o.c.x; o.c.a = 180 - o.c.a; o.c.dir = -o.c.dir; } else { o.p.forEach((p) => { p[0] = -p[0]; }); if (o.pivot) o.pivot[0] = -o.pivot[0]; } }
    return o;
  };
  function put(e, advance) {
    edit({ note: 'ノーツを置く', rail: '線を引く', wall: '壁を置く' }[e.kind], () => {
      const list = [e];
      if ($('#sym').checked && (e.hand === 'R' || e.hand === 'L')) list.push(mirrorEv(e));
      for (const x of list) {
        x.id = nid++;
        S.mv.ev = S.mv.ev.filter((o) => !(o.hand === x.hand && Math.abs(o.t - x.t) < 1e-3));   // one thing of a hand at a time
        S.mv.ev.push(x);
      }
      S.sel = list[0].id;
      if (advance && !S.play) { const t = S.T + advance; S.T = t >= S.mv.beats - 1e-6 ? 0 : r3(t); }
    });
  }
  const snapG = (g) => [Math.round(g[0] * 4) / 4, Math.round(g[1] * 4) / 4];
  // a place on the view: at a suggestion close by, else on the quarter grid
  function snap(g, hand, t, first) {
    if ($('#guide').checked && !S.play) {
      const p = before(hand, t);
      if (first && p && Math.abs(p.t - t) < 1e-6 && Math.hypot(p.g[0] - g[0], p.g[1] - g[1]) < 1) return p.g;   // a rail going on from the last
      for (const s of next(hand, t)) if (Math.hypot(s.g[0] - g[0], s.g[1] - g[1]) < 0.75) return s.g;
    }
    return snapG(g);
  }
  // halfway along the way an arm takes from a to b: round the shoulder
  function armMid(a, b, hand) {
    const s = shoulder(hand), ra = Math.hypot(a[0] - s[0], a[1] - s[1]), rb = Math.hypot(b[0] - s[0], b[1] - s[1]);
    const a0 = Math.atan2(a[1] - s[1], a[0] - s[0]);
    let d = Math.atan2(b[1] - s[1], b[0] - s[0]) - a0; d = Math.atan2(Math.sin(d), Math.cos(d));
    const m = [s[0] + (ra + rb) / 2 * Math.cos(a0 + d / 2), s[1] + (ra + rb) / 2 * Math.sin(a0 + d / 2)], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.hypot(m[0] - c[0], m[1] - c[1]);
    // a flat arc bows out a little so it reads as one; a deep one stays within half its width
    if (h < chord * 0.12) { const n = [-(b[1] - a[1]) / (chord || 1), (b[0] - a[0]) / (chord || 1)], k = n[0] * (c[0] - s[0]) + n[1] * (c[1] - s[1]) >= 0 ? 1 : -1; return [c[0] + n[0] * k * chord * 0.2, c[1] + n[1] * k * chord * 0.2]; }
    const f = Math.min(1, chord * 0.5 / h); return [c[0] + (m[0] - c[0]) * f, c[1] + (m[1] - c[1]) * f];
  }
  // a stroke as points evenly along it, a little smoothed
  function stroke(pts, len) {
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = at[at.length - 1], n = clamp(Math.round(total / 1.6), 2, Math.max(4, len * 4)), out = [];
    for (let i = 0, j = 0; i <= n; i++) {
      const d = total * i / n; while (j < at.length - 2 && at[j + 1] < d) j++;
      const u = at[j + 1] > at[j] ? (d - at[j]) / (at[j + 1] - at[j]) : 0; out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * u, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * u]);
    }
    return out.map((p, i) => (i && i < n ? [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4] : p));
  }
  // the event a drag on the view stands for (also drawn while dragging)
  function made(d) {
    const hand = S.hand, t = d.t, len = Math.min(opt('len'), Math.max(0.25, S.mv.beats - t)), base = { hand, kind: 'rail', t, len };
    if (S.tool === 'note') { const [x, y] = body(d.b); return { hand, kind: 'note', t, x, y }; }
    if (S.tool === 'line') return { ...base, shape: 'line', p: [body(d.a), body(d.b)] };
    if (S.tool === 'arc') return { ...base, shape: 'arc', p: [body(d.a), body(armMid(d.a, d.b, hand)), body(d.b)] };
    if (S.tool === 'free') { const p = stroke(d.path, len), n = p.length - 1; return { ...base, shape: 'free', p: p.map((q, i) => [...body(q), r3(i / n)]) }; }
    if (S.tool === 'circle') {
      // from the center out: the size, and where on it the hand starts
      const s = comp().scale, far = Math.hypot(d.raw[0] - d.a[0], d.raw[1] - d.a[1]), c = body(d.a), p = before(hand, t);
      const from = far > 0.8 ? d.raw : p ? p.g : [d.a[0], d.a[1] - 1], r = far > 0.8 ? clamp(far, L.cm(30), 5) : L.cm(36);
      const dir = opt('dir') * (hand === 'L' ? -1 : 1);
      return { ...base, shape: 'circle', c: { x: c[0], y: c[1], r: r3(r / s.x), a: Math.round(Math.atan2(from[1] - d.a[1], from[0] - d.a[0]) * 180 / Math.PI / 15) * 15, dir, turns: opt('turns') } };
    }
    return null;
  }

  // ---- the front view --------------------------------------------------------------------
  const view = $('#view'), g = view.getContext('2d');
  let U = 40, cx = 0, cy = 0;
  const px = (x) => cx + x * U, py = (y) => cy - y * U;
  function fit(c, h) {
    const k = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * k), hh = Math.round((h || c.clientHeight) * k);
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    return k;
  }
  const dot = (p, r, fill, line, lw = 2) => { g.beginPath(); g.arc(px(p[0]), py(p[1]), r * U, 0, Math.PI * 2); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = lw * U / 40; g.stroke(); } };
  const way = (pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(px(p[0]), py(p[1])) : g.moveTo(px(p[0]), py(p[1])))); };
  // a rail as drawn: the real curve
  function curve(e) { const tr = trackOf(e), s = comp().scale, a = tr.points[0][0], z = tr.points[tr.points.length - 1][0], out = []; for (let i = 0; i <= 40; i++) { const [x, y] = D.railAt(tr, a + (z - a) * i / 40); out.push(D.toGrid(tr, x, y, s)); } return out; }
  // the points of a rail that can be dragged: [name, grid]
  function handles(e) {
    if (!e || e.kind !== 'rail') return [];
    if (e.c) { const p = ptsOf(e)[0]; return [['c', plain(e.c.x, e.c.y)], ['r', [p[1], p[2]]]]; }
    return e.p.map((p, i) => [i, grid(e, p[0], p[1])]);
  }
  function drawView() {
    fit(view); U = view.width / 17; cx = view.width / 2; cy = 7 * U;
    const c = comp(), T = S.T, sp = secPerBeat(), Ts = T * sp, lim = L.REACH_DEFAULTS, head = L.headOf(c.scale), hand = S.hand;
    g.fillStyle = '#191b22'; g.fillRect(0, 0, view.width, view.height);
    g.setLineDash([U * 0.15, U * 0.15]); g.lineWidth = U * 0.04; g.strokeStyle = 'rgba(255,255,255,.22)';
    const edge = []; for (let a = 0; a <= 360; a += 5) { const x = 20 * Math.cos(a * Math.PI / 180), y = 20 * Math.sin(a * Math.PI / 180), f = L.reachFactor(x, y, lim); edge.push([x * f, y * f]); }
    way(edge); g.stroke(); dot([head.x, head.y], head.r, null, 'rgba(255,255,255,.3)', 1.5); g.setLineDash([]);
    // walls: coming while playing; stopped, the one at this beat stands there
    const walls = c.view.walls.filter((w) => w.t - Ts <= 1.2 && w.t - Ts >= -0.25).sort((a, b) => b.t - a.t);
    walls.forEach((w, i) => WV.draw(g, { px, py, U, wall: w.wall, dt: w.t - Ts, ahead: 1.2, color: COL.W, label: i === walls.length - 1 }));
    const guide = $('#guide').checked && !S.play && S.tool !== 'select' && S.tool !== 'wall' && !S.drag;
    const p = guide || S.drag ? before(hand, T) : null;
    // as far as the hand gets by this beat
    if (p && !S.play && S.tool !== 'select' && S.tool !== 'wall') { const r = speedRadius(p, T); if (r > 0.3 && r < 9) { g.setLineDash([U * 0.2, U * 0.14]); dot(p.g, r, 'rgba(110,210,150,.07)', 'rgba(110,210,150,.65)', 2); g.setLineDash([]); } }
    const sh = L.shoulderOf(lim), bd = { x: L.cm(sh.x), y: L.cm(sh.y), r: L.cm(sh.r) }, lean = WV.bodyAt(c.view.walls, Ts);
    // the body moves with the beat only while playing: it stands still to place notes on
    const groove = S.play && $('#groove').checked ? M.grooveAt(S.play.beat, { bpm: S.mv.bpm }) : null;
    const hands = {}; for (const [h, k] of [['R', 1], ['L', -1]]) { const rest = M.restWith(M.restOf(bd, k), groove); hands[h] = M.handAt(c.view.handPaths[h], Ts, [rest[0] + lean.x, rest[1] + lean.y]); }
    if ($('#man').checked) M.draw(g, { px, py, U, shoulder: bd, eye: head.y, hands, lean, groove, colors: { body: '#dfe4f2', R: COL.R, L: COL.L, warn: '#ff6b6b' }, alpha: { body: 0.2, arms: 0.45 } });
    // the way each hand goes: a beat back and a beat ahead
    for (const h of ['R', 'L']) {
      const seg = c.view.handPaths[h]; if (!seg.length) continue;
      const a = Math.max(seg[0].t0, Ts - sp), z = Math.min(seg[seg.length - 1].t1, Ts + sp), way2 = [];
      for (let i = 0; i <= 30 && z > a; i++) way2.push(M.handAt(seg, a + (z - a) * i / 30, M.restOf(bd, h === 'R' ? 1 : -1)));
      g.fillStyle = COL[h]; g.globalAlpha = 0.5; for (const q of way2) { g.beginPath(); g.arc(px(q[0]), py(q[1]), U * 0.05, 0, 7); g.fill(); } g.globalAlpha = 1;
    }
    // everything in the move: bright near this beat, faint far from it, with its beat
    const evs = S.mv.ev.filter((e) => e.kind !== 'wall');
    const mirrored = c.both && T >= S.mv.beats, list = mirrored ? evs.map((e) => Object.assign(mirrorEv(e), { t: e.t + S.mv.beats })) : evs;
    for (const e of list) {
      const far = T < e.t ? e.t - T : T > endT(e) ? T - endT(e) : 0, al = far < 0.02 ? 1 : clamp(0.85 - far * 0.3, 0.22, 0.85), col = COL[e.hand], P = ptsOf(e), on = e.id === S.sel && !mirrored;
      g.globalAlpha = al;
      if (e.kind === 'rail') { g.strokeStyle = col; g.lineWidth = U * 0.2; g.lineCap = g.lineJoin = 'round'; way(curve(e)); g.stroke(); const z = P[P.length - 1]; dot([z[1], z[2]], 0.2, '#191b22', col, 3); }
      const q = [P[0][1], P[0][2]], hit = Math.abs(T - e.t) * sp < 0.09;
      dot(q, hit ? 0.62 : 0.44, hit ? '#fff' : col, hit ? col : null, 5);
      g.globalAlpha = Math.max(al, 0.5); g.fillStyle = '#191b22'; g.font = `700 ${U * 0.42}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(r3(e.t - (mirrored ? S.mv.beats : 0) + 1)), px(q[0]), py(q[1]) + U * 0.03); g.globalAlpha = 1;
      if (on) { g.setLineDash([U * 0.12, U * 0.1]); dot(q, 0.72, null, '#ffe066', 2.5); g.setLineDash([]); }
    }
    const sel = S.sel && !S.play && S.tool === 'select' && byId(S.sel);
    for (const [k, q] of handles(sel)) dot(q, 0.27, k === 'c' ? '#191b22' : '#ffe066', '#ffe066', 2.5);
    if (guide) for (const s of next(hand, T)) {
      g.setLineDash([U * 0.12, U * 0.1]); dot(s.g, 0.5, 'rgba(255,255,255,.08)', 'rgba(255,255,255,.85)', 2); g.setLineDash([]);
      g.fillStyle = 'rgba(255,255,255,.92)'; g.font = `${U * 0.42}px system-ui, "Hiragino Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.name, px(s.g[0]), py(s.g[1]) + U * 0.82);
    }
    if (S.drag && S.drag.make) { const e = made(S.drag); if (e) { g.globalAlpha = 0.95; if (e.kind === 'rail') { g.strokeStyle = COL[e.hand]; g.lineWidth = U * 0.2; g.lineCap = 'round'; way(curve(e)); g.stroke(); } const q = ptsOf(e)[0]; dot([q[1], q[2]], 0.5, COL[e.hand], '#fff', 3); g.globalAlpha = 1; } }
    for (const h of ['R', 'L']) if (S.play && c.view.handPaths[h].length) dot(hands[h], 0.2, '#fff', COL[h], 4);
  }

  const at = (e) => { const r = view.getBoundingClientRect(), k = view.width / r.width; return [((e.clientX - r.left) * k - cx) / U, (cy - (e.clientY - r.top) * k) / U]; };
  const beatNow = () => { const s = opt('step'); let t = Math.round((S.T % S.mv.beats) / s) * s; if (t >= S.mv.beats) t = 0; return r3(t); };
  function nearest(q) {
    let best = null, bd = 1;
    for (const e of S.mv.ev) {
      if (e.kind === 'wall') continue;
      const pts = e.kind === 'rail' ? curve(e) : ptsOf(e).map((p) => [p[1], p[2]]), far = Math.min(1, Math.abs(e.t - S.T) * 0.12);
      for (const p of pts) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]) + far; if (d < bd) { bd = d; best = e; } }
    }
    return best;
  }
  view.addEventListener('pointerdown', (e) => {
    const q = at(e); e.preventDefault(); view.setPointerCapture(e.pointerId);
    if (S.tool === 'note' && S.play) { const t = beatNow(), [x, y] = body(snapG(q)); put({ hand: S.hand, kind: 'note', t, x, y }); return; }
    if (S.play) stop();
    if (S.tool === 'wall') { say('下の絵を押すと、壁が入ります。'); return; }
    if (S.tool === 'select') {
      const cur = S.sel && byId(S.sel), h = handles(cur).find(([, p]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.7), hit = h ? cur : nearest(q);
      S.sel = hit ? hit.id : null;
      if (hit) S.drag = { sel: hit.id, h: h ? h[0] : null, a: q, orig: clone(hit), base: snapshot() };
      render(); return;
    }
    const t = beatNow(); S.T = t;
    const a = snap(q, S.hand, t, S.tool !== 'note' && S.tool !== 'circle');
    S.drag = { make: true, t, a: S.tool === 'circle' ? snapG(q) : a, b: a, raw: q, path: [a, a] }; drawView();
  });
  view.addEventListener('pointermove', (e) => {
    const d = S.drag; if (!d) return;
    const q = at(e);
    if (d.make) {
      d.raw = q; const l = d.path[d.path.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.15) { if (d.path.length === 2 && d.path[0] === d.path[1]) d.path.pop(); d.path.push(q); }
      d.b = S.tool === 'note' ? snap(q, S.hand, d.t) : Math.hypot(q[0] - d.a[0], q[1] - d.a[1]) < 0.6 ? d.a : snapG(q); drawView(); return;
    }
    const ev = byId(d.sel); if (!ev) return;
    const s = comp().scale, dx = Math.round((q[0] - d.a[0]) * 4) / 4 / s.x, dy = Math.round((q[1] - d.a[1]) * 4) / 4 / s.y, o = d.orig;
    if (!dx && !dy && !d.moved) return; d.moved = true;
    if (ev.kind === 'note') { ev.x = r3(o.x + dx); ev.y = r3(o.y + dy); }
    else if (ev.c && d.h === 'r') { const c = plain(ev.c.x, ev.c.y); ev.c.r = r3(clamp(Math.hypot(q[0] - c[0], q[1] - c[1]), 1, 5.5) / s.x); ev.c.a = Math.round(Math.atan2(q[1] - c[1], q[0] - c[0]) * 180 / Math.PI / 15) * 15; }
    else if (ev.c) { ev.c.x = r3(o.c.x + dx); ev.c.y = r3(o.c.y + dy); }
    else { ev.p = o.p.map((p, i) => (d.h == null || d.h === i ? [r3(p[0] + dx), r3(p[1] + dy), ...p.slice(2)] : p)); if (ev.pivot && d.h == null) ev.pivot = [o.pivot[0] + dx, o.pivot[1] + dy]; }
    S.cache = null; drawView();
  });
  function drop() {
    const d = S.drag; S.drag = null; if (!d) return;
    if (d.make) { const e = made(d); if (e) put(e, e.kind === 'note' ? opt('step') : e.len); return; }
    if (d.moved) changedFrom(d.base, d.h == null ? '移動' : '線の形');
  }
  view.addEventListener('pointerup', drop);
  view.addEventListener('pointercancel', () => { const d = S.drag; S.drag = null; if (d && d.base && d.moved) S.mv = JSON.parse(d.base).mv; S.cache = null; render(); });

  // ---- the beats ------------------------------------------------------------------------
  const tl = $('#tl'), tg = tl.getContext('2d'), LANES = ['R', 'L', 'B', 'W'], PAD = 44, RULER = 24, LH = 33;
  const tw = () => tl.clientWidth - PAD - 14, tx = (b) => PAD + b / S.mv.beats * tw(), tb = (x) => (x - PAD) / tw() * S.mv.beats;
  function drawTl() {
    const k = fit(tl), w = tl.clientWidth, h = tl.clientHeight, col = { R: css('--right'), L: css('--left'), B: css('--both'), W: css('--wall') };
    tg.setTransform(k, 0, 0, k, 0, 0); tg.fillStyle = '#fcfbf8'; tg.fillRect(0, 0, w, h);
    LANES.forEach((l, i) => { const y = RULER + i * LH; if (S.hand === l) { tg.fillStyle = '#fdf1e9'; tg.fillRect(0, y, w, LH); } tg.fillStyle = col[l]; tg.font = '600 13px system-ui, "Hiragino Sans", sans-serif'; tg.textBaseline = 'middle'; tg.textAlign = 'left'; tg.fillText(HAND_JA[l], 7, y + LH / 2); });
    tg.textAlign = 'center';
    for (let b = 0; b <= S.mv.beats + 1e-6; b += 0.5) { const whole = Math.abs(b % 1) < 1e-6; tg.strokeStyle = whole ? '#cfcac0' : '#ece8df'; tg.lineWidth = 1; tg.beginPath(); tg.moveTo(tx(b), RULER - (whole ? 6 : 0)); tg.lineTo(tx(b), h); tg.stroke(); if (whole && b < S.mv.beats) { tg.fillStyle = '#62676e'; tg.font = '12px system-ui'; tg.fillText(b + 1, tx(b), 10); } }
    for (const e of S.mv.ev) {
      const y = RULER + LANES.indexOf(e.hand) * LH + LH / 2, x = tx(e.t), on = e.id === S.sel; tg.fillStyle = col[e.hand];
      if (e.kind === 'rail') { tg.globalAlpha = 0.45; tg.fillRect(x, y - 5, tx(e.t + e.len) - x, 10); tg.globalAlpha = 1; tg.fillRect(tx(e.t + e.len) - 3, y - 9, 5, 18); }
      if (e.kind === 'wall') tg.fillRect(x - 4, y - 12, 8, 24); else { tg.beginPath(); tg.arc(x, y, 8, 0, 7); tg.fill(); }
      if (on) { tg.strokeStyle = css('--accent'); tg.lineWidth = 2; tg.strokeRect(x - 12, y - 14, Math.max(24, tx(endT(e)) - x + 18), 28); }
    }
    const T = S.T % S.mv.beats; tg.fillStyle = css('--accent'); tg.fillRect(tx(T) - 1, RULER - 4, 2, h); tg.beginPath(); tg.moveTo(tx(T) - 6, RULER - 7); tg.lineTo(tx(T) + 6, RULER - 7); tg.lineTo(tx(T), RULER); tg.fill();
  }
  let td = null;
  const tlAt = (e) => { const r = tl.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const snapT = (b) => { const s = opt('step'); return r3(Math.round(b / s) * s); };
  const seek = (b) => { S.T = clamp(b, 0, S.mv.beats - Math.min(opt('step'), S.mv.beats)); if (S.play) start(S.T); };
  tl.addEventListener('pointerdown', (e) => {
    const [x, y] = tlAt(e), lane = LANES[Math.floor((y - RULER) / LH)]; e.preventDefault(); tl.setPointerCapture(e.pointerId);
    const own = y > RULER ? S.mv.ev.filter((v) => v.hand === lane) : [], tail = own.find((v) => v.kind === 'rail' && Math.abs(tx(endT(v)) - x) < 11 && x > tx(v.t) + 10);
    const hit = tail || own.find((v) => x > tx(v.t) - 13 && x < tx(endT(v)) + 13);
    if (hit) { S.sel = hit.id; if (!S.play) S.T = clamp(hit.t, 0, S.mv.beats - 0.01); td = { id: hit.id, tail: !!tail, x, t: hit.t, len: hit.len, base: snapshot() }; if (S.tool !== 'select' && S.tool !== 'wall') setTool('select'); }
    else { if (lane && lane !== 'W') S.hand = lane; if (lane === 'W') setTool('wall'); S.sel = null; seek(snapT(tb(x))); td = { seek: true }; }
    render();
  });
  tl.addEventListener('pointermove', (e) => {
    if (!td) return; const [x] = tlAt(e);
    if (td.seek) { seek(snapT(tb(x))); render(); return; }
    const v = byId(td.id), db = tb(x) - tb(td.x); if (!v || (!td.moved && Math.abs(x - td.x) < 5)) return; td.moved = true;
    if (td.tail) v.len = clamp(snapT(td.t + td.len + db) - td.t, 0.25, S.mv.beats - td.t);
    else { v.t = clamp(snapT(td.t + db), 0, S.mv.beats - (v.len || 0.25)); S.T = v.t; }
    S.cache = null; render();
  });
  tl.addEventListener('pointerup', () => { if (td && td.moved) changedFrom(td.base, td.tail ? '長さ' : '移動'); td = null; });

  // ---- playing ----------------------------------------------------------------------------
  let ac = null, ticked = -1;
  const span = () => (comp().both ? 2 : 1) * S.mv.beats;
  // S.play.beat: the beat since the start, going on over the loop (S.T starts again)
  function start(from) { S.play = { t0: performance.now() - from * secPerBeat() * 1000, beat: from }; ticked = Math.ceil(from - 1e-6) - 1; $('#play').textContent = '止める'; if ($('#click').checked && !ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac && ac.state === 'suspended') ac.resume(); }
  function stop() { S.play = null; $('#play').textContent = '再生'; S.T = beatNow(); }
  function tick(b) { if (!ac || !$('#click').checked) return; const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime; o.type = 'square'; o.frequency.value = b % 4 === 0 ? 2000 : 1400; v.gain.setValueAtTime(0.12, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o.connect(v); v.connect(ac.destination); o.start(t); o.stop(t + 0.06); }
  function loop(now) {
    if (S.play) {
      const total = (now - S.play.t0) / 1000 / secPerBeat(), b = Math.floor(total);
      if (b > ticked) { ticked = b; tick(b % span()); }
      S.play.beat = Math.max(0, total); S.T = S.play.beat % span(); drawView(); drawTl(); clock();
    }
    requestAnimationFrame(loop);
  }
  const clock = () => { const T = S.T % S.mv.beats; $('#clock').textContent = `${S.play ? Math.floor(T) + 1 : r3(T + 1)} / ${S.mv.beats}拍${S.T >= S.mv.beats ? '・左右逆' : ''}`; };
  $('#play').addEventListener('click', () => { S.play ? stop() : start(S.T >= S.mv.beats ? 0 : S.T); render(); });
  const go = (d) => { if (S.play) stop(); const s = opt('step') * d, n = S.mv.beats; S.T = r3((beatNow() + s + n) % n); render(); };
  $('#prev').addEventListener('click', () => go(-1)); $('#next').addEventListener('click', () => go(1));

  // ---- the panels ----------------------------------------------------------------------------
  const HINT = { select: 'ノーツや線をドラッグで動かします。黄色い点は線の形を変えます。', note: '押した所に入り、次の拍へ進みます。', line: '始まりから終わりへドラッグします。動かさずに離すと、止まる線になります。', arc: '始まりから終わりへドラッグします。肩を中心にした弧になります。', circle: '中心を押し、広げて離します。離した所が回り始めです。', free: '手が通る線をなぞります。', wall: '絵を押すと、今の拍に入ります。' };
  const EDIT_JA = { 拍: '拍の位置', 横: '位置', 縦: '位置', 半径cm: '半径', 量: '回る量', 向き: '回る向き', 種類: '壁の種類' };
  function setTool(t) { S.tool = t; if (t === 'wall' || t === 'select') S.drag = null; }
  function render() {
    $$('#hands button').forEach((b) => b.classList.toggle('on', b.dataset.hand === S.hand)); $$('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === S.tool));
    $$('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(S.tool); }); $('#toolHint').textContent = HINT[S.tool];
    histButtons(lastName(S.undo), lastName(S.redo));
    const c = comp(); $('#checks').replaceChildren(...c.checks.map((x) => {
      const li = document.createElement('li'); if (!x.info) li.className = 'warn'; li.append(x.text);
      if (x.t != null) { const b = document.createElement('button'); b.textContent = `${r3(x.t + 1)}拍目`; b.addEventListener('click', () => { if (S.play) stop(); S.T = clamp(x.t, 0, S.mv.beats - 0.01); render(); }); li.append(' ', b); }
      return li;
    }));
    renderSel(); drawView(); drawTl(); clock();
  }
  function renderSel() {
    const e = S.sel && byId(S.sel), box = $('#sel'); $('#selBox').hidden = !e; if (!e || box.contains(document.activeElement) && document.activeElement.type === 'number' && box.dataset.id === String(e.id)) return;
    box.dataset.id = e.id; box.replaceChildren();
    const row = () => { const d = document.createElement('div'); d.className = 'row'; box.append(d); return d; };
    const num = (r, label, v, st, fn) => { const l = document.createElement('label'), i = document.createElement('input'); l.className = 'f'; i.type = 'number'; i.step = st; i.value = Math.round(v * 100) / 100; i.addEventListener('change', () => { if (isFinite(i.valueAsNumber)) edit(EDIT_JA[label] || label, () => fn(i.valueAsNumber)); }); l.append(label, i); r.append(l); };
    const btn = (r, label, fn) => { const b = document.createElement('button'); b.textContent = label; b.addEventListener('click', fn); r.append(b); };
    const list = (r, label, items, v, fn) => { const l = document.createElement('label'), s = document.createElement('select'); l.className = 'f'; for (const [val, t] of items) s.add(new Option(t, val, false, String(val) === String(v))); s.addEventListener('change', () => edit(EDIT_JA[label] || label, () => fn(s.value))); l.append(label, s); r.append(l); };
    const a = row(), n = document.createElement('b'); n.textContent = e.kind === 'wall' ? WALL_JA[e.wall] : `${HAND_JA[e.hand]}の${e.kind === 'note' ? 'ノーツ' : e.shape === 'line' && Math.hypot(e.p[0][0] - e.p[1][0], e.p[0][1] - e.p[1][1]) < 0.02 ? '止まる線' : SHAPE_JA[e.shape]}`; a.append(n);
    num(a, '拍', e.t + 1, 0.25, (v) => { e.t = clamp(v - 1, 0, S.mv.beats - 0.25); }); if (e.len) num(a, '長さ', e.len, 0.25, (v) => { e.len = clamp(v, 0.25, S.mv.beats - e.t); });
    if (e.kind === 'note') { const q = plain(e.x, e.y), s = comp().scale, r = row(); num(r, '横', Math.round(q[0] * CM), 5, (v) => { e.x = r3(v / CM / s.x); }); num(r, '縦', Math.round(q[1] * CM), 5, (v) => { e.y = r3((v / CM - (s.dy || 0)) / s.y); }); r.append('cm'); }
    if (e.c) { const r = row(), k = e.hand === 'L' ? -1 : 1; list(r, '向き', [[-1, '外回り'], [1, '内回り']], e.c.dir * k, (v) => { e.c.dir = v * k; }); list(r, '量', [[0.5, '半周'], [0.75, '4分の3'], [1, '1周'], [2, '2周']], e.c.turns, (v) => { e.c.turns = +v; }); num(r, '半径cm', Math.round(e.c.r * comp().scale.x * CM), 5, (v) => { e.c.r = r3(clamp(v, 15, 75) / CM / comp().scale.x); }); }
    const b = row(); btn(b, '消す', () => edit('消す', () => { S.mv.ev = S.mv.ev.filter((x) => x !== e); }));
    if (e.kind !== 'wall') { if (e.hand !== 'B') btn(b, '反対の手へ', () => edit('反対の手へ', () => { Object.assign(e, mirrorEv(e)); })); if (e.kind === 'rail') btn(b, '逆になぞる', () => edit('逆になぞる', () => turnBack(e))); }
    else list(b, '種類', Object.entries(WALL_JA), e.wall, (v) => { e.wall = v; });
    btn(b, '後ろに複製', () => edit('複製', () => { const o = clone(e), d = Math.max(opt('step'), e.len || 0); o.id = nid++; o.t = r3(Math.min(e.t + d, S.mv.beats - (e.len || 0.25))); S.mv.ev.push(o); S.sel = o.id; S.T = o.t; }));
  }
  // the same way back
  function turnBack(e) { if (e.c) { e.c.a = e.c.a + e.c.dir * 360 * e.c.turns; e.c.dir = -e.c.dir; } else e.p = e.p.slice().reverse().map((p) => (p[2] != null ? [p[0], p[1], r3(1 - p[2])] : p)); }

  const OPS = {
    flip: () => { S.mv.ev = S.mv.ev.map(mirrorEv); },
    clear: () => { S.mv.ev = []; S.T = 0; },
    // from the end to the start. A hit on beat b comes as long before the end as it was after the start
    reverse: () => { const z = Math.max(...S.mv.ev.map(endT)); for (const e of S.mv.ev) { e.t = r3(z - endT(e)); if (e.kind === 'rail') turnBack(e); } },
    mirrorTo: () => copyTo(0), canon: () => copyTo(1),
  };
  function copyTo(late) {
    const h = S.hand; S.mv.ev = S.mv.ev.filter((e) => e.hand !== OTHER[h]);
    for (const e of S.mv.ev.filter((x) => x.hand === h)) { const o = mirrorEv(e); o.id = nid++; o.t = r3(e.t + late); if (o.t + (o.len || 0) <= S.mv.beats + 1e-6 && o.t < S.mv.beats) S.mv.ev.push(o); }
  }
  $$('[data-op]').forEach((b) => b.addEventListener('click', () => {
    if (!S.mv.ev.length) return; if ((b.dataset.op === 'mirrorTo' || b.dataset.op === 'canon') && (S.hand === 'B' || !S.mv.ev.some((e) => e.hand === S.hand))) { say('写す動きのある手を、右手か左手から選んでください。'); return; }
    edit(b.textContent, OPS[b.dataset.op]); say(`「${b.textContent}」を適用しました。`);
  }));
  $$('#hands button').forEach((b) => b.addEventListener('click', () => { S.hand = b.dataset.hand; render(); }));
  $$('#tools button').forEach((b) => b.addEventListener('click', () => { setTool(b.dataset.tool); render(); }));
  for (const id of ['turns', 'dir', 'len', 'step', 'guide', 'man', 'groove', 'sym']) $('#' + id).addEventListener('change', render);
  for (const id of ['diff', 'answer']) $('#' + id).addEventListener('change', () => { S.cache = null; if (S.T >= S.mv.beats) S.T = 0; render(); });
  $('#beats').addEventListener('change', () => edit('全体の長さ', () => { S.mv.beats = opt('beats'); const n = S.mv.ev.length; S.mv.ev = S.mv.ev.filter((e) => e.t < S.mv.beats && endT(e) <= S.mv.beats); if (S.mv.ev.length < n) say(`長さからはみ出た ${n - S.mv.ev.length}個を消しました。`); S.T = Math.min(S.T, S.mv.beats - 0.25); }));
  $('#bpm').addEventListener('change', () => { const v = opt('bpm'); if (v >= 40 && v <= 300) edit('BPM', () => { const b = S.T; S.mv.bpm = v; if (S.play) start(b); }); });
  $('#click').addEventListener('change', () => { if ($('#click').checked && !ac) ac = new (window.AudioContext || window.webkitAudioContext)(); });
  let typed = null;             // a name typed letter by letter is taken back as one change
  $('#name').addEventListener('input', () => { typed = typed || snapshot(); S.mv.name = $('#name').value; draft(); });
  $('#name').addEventListener('change', () => { if (typed) changedFrom(typed, 'フリの名前'); typed = null; });
  function fields() { $('#name').value = S.mv.name || ''; if (![...$('#beats').options].some((o) => +o.value === S.mv.beats)) $('#beats').add(new Option(S.mv.beats)); $('#beats').value = S.mv.beats; $('#bpm').value = S.mv.bpm; }

  // the walls to pick, drawn small
  for (const k of Object.keys(WALL_JA)) {
    const b = document.createElement('button'), c = document.createElement('canvas'); c.width = 136; c.height = 116; b.append(c, WALL_JA[k]); $('#walls').append(b);
    const q = c.getContext('2d'), u = 7.6, X = (x) => 68 + x * u, Y = (y) => 56 - y * u, s = L.shoulderOf(L.REACH_DEFAULTS), bd = { x: L.cm(s.x), y: L.cm(s.y), r: L.cm(s.r) }, lean = WV.bodyAt([{ wall: k, t: 0 }], 0);
    WV.draw(q, { px: X, py: Y, U: u, wall: k, dt: 0, ahead: 1, color: COL.W, label: false });
    M.draw(q, { px: X, py: Y, U: u, shoulder: bd, eye: 2, hands: { R: null, L: null }, lean, colors: { body: '#fff', R: '#fff', L: '#fff', warn: '#fff' }, alpha: { body: 0.8, arms: 0.8 } });
    b.addEventListener('click', () => { if (S.play) stop(); put({ hand: 'W', kind: 'wall', t: beatNow(), wall: k }); say(`${r3(S.T + 1)}拍目に${WALL_JA[k]}を入れました。`); });
  }

  // ---- keeping, opening, handing over -----------------------------------------------------------
  const KEY = 'dance-moves', DRAFT = 'dance-move-draft';
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const draft = () => write(DRAFT, S.mv);
  function valid(m) {
    if (!m || !Array.isArray(m.ev) || !(m.beats > 0 && m.beats <= 64)) return null;
    const ok = (v) => typeof v === 'number' && isFinite(v);
    const ev = m.ev.filter((e) => ok(e.t) && (e.kind === 'wall' ? WALL_JA[e.wall] : HAND_JA[e.hand] && (e.kind === 'note' ? ok(e.x) && ok(e.y) : ok(e.len) && e.len > 0 && (e.c ? ['x', 'y', 'r', 'a', 'dir', 'turns'].every((k) => ok(e.c[k])) : Array.isArray(e.p) && e.p.length > 1 && e.p.every((p) => ok(p[0]) && ok(p[1]))))));
    return { name: String(m.name || '').slice(0, 60), beats: m.beats, bpm: clamp(+m.bpm || 128, 40, 300), ev: ev.map((e) => Object.assign(clone(e), { id: nid++, hand: e.kind === 'wall' ? 'W' : e.hand })) };
  }
  function open(m, text) { const v = valid(m); if (!v) { say('データを開けませんでした。フリのデータではありません。'); return false; } if (S.play) stop(); const was = S.mv && snapshot(); S.mv = v; S.sel = null; S.T = 0; fields(); if (was) changedFrom(was, 'フリを開く'); else changed(); if (text) say(text); return true; }
  // a move of the dictionary as events
  function fromDict(id) {
    const m = D.moveIndex[id], r = D.resolveMove(m), ev = [];
    for (const h of ['R', 'L', 'B']) for (const t of r[h]) {
      if (t.kind === 'notes') for (const p of t.points) ev.push({ hand: h, kind: 'note', t: p[0], x: p[1], y: p[2] });
      else { const a = t.points[0][0], len = r3(t.points[t.points.length - 1][0] - a), line = t.points.length === 2 && !t.pivot && t.interp === 'linear'; ev.push({ hand: h, kind: 'rail', shape: line ? 'line' : 'free', interp: t.interp, t: a, len, p: t.points.map((p) => (line ? [p[1], p[2]] : [p[1], p[2], r3((p[0] - a) / len)])), ...(t.pivot ? { pivot: t.pivot.slice() } : {}) }); }
    }
    for (const w of m.walls || []) ev.push({ hand: 'W', kind: 'wall', t: w.beat, wall: w.wall });
    return { name: m.name, beats: m.beats, bpm: S.mv ? S.mv.bpm : 128, ev };
  }
  function savedList() { const l = read(KEY, []); $('#saved').replaceChildren(new Option(l.length ? '保存したフリを開く…' : '保存したフリはありません', ''), ...l.map((m, i) => new Option(`${m.name}・${m.beats}拍`, i))); $('#del').disabled = true; return l; }
  $('#save').addEventListener('click', () => {
    if (!S.mv.ev.length) { say('ノーツがないため保存できません。'); return; }
    const was = snapshot(true), l = read(KEY, []), name = (S.mv.name || '').trim() || `フリ ${l.length + 1}`, i = l.findIndex((m) => m.name === name); S.mv.name = name; $('#name').value = name;
    if (i >= 0) l[i] = clone(S.mv); else l.push(clone(S.mv)); const ok = write(KEY, l); savedList(); if (ok) changedFrom(was, '保存'); say(ok ? `「${name}」を${i >= 0 ? '上書き' : ''}保存しました。` : '保存できませんでした。「データをコピー」で書き出してください。');
  });
  $('#saved').addEventListener('change', () => { const i = $('#saved').value, m = read(KEY, [])[i]; if (i !== '' && m) { open(m, `「${m.name}」を開きました。`); $('#del').disabled = false; } });
  $('#del').addEventListener('click', () => { const i = +$('#saved').value, l = read(KEY, []); if ($('#saved').value === '' || !l[i]) return; const was = snapshot(true), [m] = l.splice(i, 1); write(KEY, l); savedList(); changedFrom(was, '保存したフリを消す'); say(`保存した「${m.name}」を消しました。`); });
  $('#dict').replaceChildren(new Option('辞書の動きから始める…', ''), ...D.groups.map((q) => { const o = document.createElement('optgroup'); o.label = q.name; o.append(...D.moves.filter((m) => m.group === q.id).map((m) => new Option(`${m.name}・${m.beats}拍`, m.id))); return o; }));
  $('#dict').addEventListener('change', () => { const id = $('#dict').value; if (id) open(fromDict(id), `辞書の「${D.moveIndex[id].name}」を開きました。`); $('#dict').value = ''; });
  async function copy(text, done) { try { await navigator.clipboard.writeText(text); say(done); } catch (e) { $('#paste').value = text; $('#paste').closest('details').open = true; $('#paste').select(); say('コピーできませんでした。下の欄の文字を選んでコピーしてください。'); } }
  // as it is written in dictionary/dance-dictionary.js
  function dictText() {
    const m = dictMove(S.mv), tr = (t) => { const p = JSON.stringify(t.points).replace(/,/g, ', '), i = t.interp === 'linear' ? ", 'linear'" : ''; return t.kind === 'notes' ? `notes(${p})` : t.pivot ? `shape(${p}, ${JSON.stringify(t.pivot)}${i})` : `rail(${p}${i})`; };
    const line = ['R', 'L', 'B'].filter((h) => m[h].length).map((h) => `      ${h}: ${m[h].length > 1 ? `[${m[h].map(tr).join(',\n        ')}]` : tr(m[h][0])}`);
    if (m.walls) line.push(`      walls: ${JSON.stringify(m.walls)}`);
    return `    { id: 'custom_${Date.now().toString(36)}', group: '${S.mv.ev.some((e) => e.c) ? 'circle' : S.mv.ev.some((e) => e.kind === 'rail' && e.len >= 1) ? 'trace' : 'hit'}', set: 'candidate', name: ${JSON.stringify(m.name)}, source: 'original', beats: ${m.beats}, level: 2, energy: 'mid',\n      desc: '',\n${line.join(',\n')} },`;
  }
  $('#copyDict').addEventListener('click', () => copy(dictText(), '辞書の形でコピーしました。'));
  $('#copyData').addEventListener('click', () => copy(JSON.stringify({ name: S.mv.name, beats: S.mv.beats, bpm: S.mv.bpm, ev: S.mv.ev.map(({ id, ...e }) => e) }), 'データをコピーしました。「データを貼り付けて開く」で読み込めます。'));
  $('#load').addEventListener('click', () => { let m = null; try { m = JSON.parse($('#paste').value); } catch (e) { /* said below */ } open(m, '開きました。'); });

  // A map to try on Quest, as the trial maps are laid out (docs/dictionary.md): the move three
  // times, the second mirrored, two beats of rest between, and the ready pose to end on a note; with a
  // click on every beat.
  async function buildTrial() {
    const bpm = S.mv.bpm, sp = 60 / bpm, gap = 2, lead = Math.ceil(3 / sp / 4) * 4, lim = REACH, difficulties = {};
    const ex = [false, true, false].map((mirror) => expand([{ move: '__edit', mirror }])), len = S.mv.beats + gap;
    for (const d of ['Easy', 'Normal', 'Hard']) {
      const scale = L.limitScale(L.placement(L.BASE_SCALES[d], {}, lim), lim);
      const items = ex.map((x, i) => ({ startBeat: lead + i * len, ex: x, walls: x.walls }));
      items.push({ startBeat: lead + 3 * len, ex: D.expandItem('pose', 'neutral'), walls: [] });
      difficulties[d] = L.toObjects(items, scale, 0);
    }
    const total = lead + 3 * len + 4, rate = 44100, pcm = new Float32Array(Math.ceil(total * sp * rate));
    for (let b = 0; b < total; b++) for (let i = 0, a = Math.round(b * sp * rate); i < rate * 0.05 && a + i < pcm.length; i++) pcm[a + i] = 0.5 * Math.sign(Math.sin(2 * Math.PI * (b % 4 ? 1400 : 2000) * i / rate)) * Math.exp(-i / rate * 90);
    const audio = await window.OggEncode.encode({ sampleRate: rate, channels: [pcm] });
    const ascii = /^[\x20-\x7e]+$/.test(S.mv.name || '') ? S.mv.name : 'Move', title = `Trial - ${ascii}`, cover = await window.CoverArt.toPng(null, title);
    let s = ''; for (let i = 0; i < cover.length; i += 0x8000) s += String.fromCharCode(...cover.subarray(i, i + 0x8000));
    const meta = { name: title, artist: 'Dance Workshop', mapper: 'Dance Workshop', bpm, audioName: 'click.ogg', audioRate: rate, audioChannels: 1, coverName: 'cover.png', coverBase64: btoa(s) };
    return { name: `${title}.synth`, bytes: W.buildSynth({ meta, difficulties, audio, cover, durationSeconds: total * sp }) };
  }
  $('#synth').addEventListener('click', async () => {
    if (!S.mv.ev.some((e) => e.kind !== 'wall')) { say('ノーツがないため書き出せません。'); return; }
    const b = $('#synth'); b.disabled = true; say('譜面を作成中…', 'busy');
    try {
      const f = await buildTrial(), hosted = window.claude && window.claude.use;
      if (hosted) { const dl = await window.claude.use('downloads'); if (!dl) throw new Error('この画面からは保存できません'); await dl.save({ filename: f.name, data: new Blob([f.bytes], { type: 'application/octet-stream' }) }); }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f.bytes], { type: 'application/octet-stream' })); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
      say(`${f.name} を書き出しました。左右を替えて3回くり返します。`);
    } catch (err) { say(`書き出せませんでした：${err.message || err}`); }
    b.disabled = false;
  });

  document.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox') return;
    const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
    if (cmd) return;            // undo and redo are in src/ui.js
    if (k === ' ' && e.target.tagName !== 'BUTTON') $('#play').click(); else if (k === 'arrowleft') go(-1); else if (k === 'arrowright') go(1);
    else if ((k === 'delete' || k === 'backspace') && S.sel) edit('消す', () => { S.mv.ev = S.mv.ev.filter((x) => x.id !== S.sel); }); else return;
    e.preventDefault();
  });

  // ---- start: the last draft, or a small move with every kind of thing in it ------------------------
  const SAMPLE = { name: '片手を止めて回し、指して決める', beats: 4, bpm: 120, ev: [
    { hand: 'L', kind: 'rail', shape: 'line', t: 0, len: 2, p: [[-0.65, 0.75], [-0.65, 0.75]] },
    { hand: 'R', kind: 'rail', shape: 'circle', t: 0, len: 2, c: { x: 0.55, y: -0.25, r: 0.34, a: 180, dir: -1, turns: 1 } },
    { hand: 'W', kind: 'wall', t: 3, wall: 'left' },
    { hand: 'R', kind: 'note', t: 3, x: 0.9, y: 0.55 }, { hand: 'L', kind: 'note', t: 3, x: 0.35, y: -0.45 } ] };
  if (window.claude) $('#links').hidden = true;      // the other pages are not there when shown on its own
  $('#diff').value = 'Normal'; $('#step').value = '1';
  savedList();
  if (!open(read(DRAFT, null) || SAMPLE)) open(SAMPLE);
  S.undo = []; render();
  let seen = 0; new ResizeObserver(() => { if (view.clientWidth !== seen) { seen = view.clientWidth; render(); } }).observe(view);
  requestAnimationFrame(loop);
  window.MoveEditor = { S, comp, dictMove, dictText, buildTrial, open, fromDict, next, made };    // for checking from the console
})();
