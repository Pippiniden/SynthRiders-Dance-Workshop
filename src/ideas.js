/*
 * The ideas page (ideas.html): plays each idea of dictionary/ideas.js with the mannequin, a
 * move beside the one it comes from, and keeps what the player decides (adopt / change /
 * drop, and a note) in this browser. The decisions are copied out as text.
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, I = window.DanceIdeas, L = window.DanceLayout;
  const M = window.DanceMannequin, V = window.DanceFrontView, WV = window.DanceWallView, C = window.IdeaCheck;
  const $ = (id) => document.getElementById(id);
  const COL = { R: '#ff7d9b', L: '#6aa5ff', B: '#f2c14e', W: '#b79cf0' };   // as the move editor
  const VERDICT = { yes: '採用', fix: '直したい', no: '見送り' };
  const FLIP_LEAN = { right: 'left', left: 'right' };
  const KEY = 'dance-ideas';
  const scale = C.scaleOf('Normal', true);
  // as it was before the arms were stretched out (DanceLayout.oneWay), for the items with `before`
  const unstretched = L.limitScale(scale, Object.assign({}, scale.limits, { stretch: 0 }));

  const items = [
    // the ones waiting for a decision come first
    ...I.combos.filter((c) => c.fresh).map((c) => ({ id: c.id, kind: 'combo', fresh: true, data: c, steps: c.steps, from: null })),
    ...I.moves.filter((m) => m.fresh).map((m) => ({ id: m.id, kind: 'move', fresh: true, data: m, steps: [{ move: m.id }], from: D.moveIndex[m.from] })),
    ...I.poses.map((p) => ({ id: `idea_${p.id}`, kind: 'newpose', data: p, steps: [{ pose: p.id, prep: true, beats: 2 }], from: null })),
    ...I.review.flatMap((g) => g.items.map((x) => ({ id: x.id, kind: g.id, data: x, steps: x.steps, from: null }))),
    ...I.moves.filter((m) => !m.fresh).map((m) => ({ id: m.id, kind: 'move', data: m, steps: [{ move: m.id }], from: D.moveIndex[m.from] })),
    ...I.combos.filter((c) => !c.fresh).map((c) => ({ id: c.id, kind: 'combo', data: c, steps: c.steps, from: null })),
  ];
  let decided = {};
  try { decided = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* no storage: this visit only */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(decided)); } catch (e) { $('copied').textContent = 'このブラウザには保存できません。閉じる前に結果をコピーしてください。'; } };
  const of = (it) => decided[it.id] || {};

  // ---- undo and redo: a verdict or a note, with the idea it was for ----------------------
  const hist = { undo: [], redo: [] };
  function changedFrom(was, name) {
    if (was === JSON.stringify(decided)) return;
    hist.undo.push({ was, name, it: S.sel }); hist.redo = []; showHist();
  }
  function travel(from, to) {
    const e = hist[from].pop(); if (!e) return;
    hist[to].push({ ...e, was: JSON.stringify(decided) });
    decided = JSON.parse(e.was); keep(); select(e.it); showHist();
  }
  const histButtons = window.DanceUI.history(() => travel('undo', 'redo'), () => travel('redo', 'undo'));
  const lastName = (list) => { const e = list[list.length - 1]; return e ? `「${e.it.data.name}」の${e.name}` : ''; };
  const showHist = () => histButtons(lastName(hist.undo), lastName(hist.redo));

  const S = { sel: items[0], T: 0, playing: !matchMedia('(prefers-reduced-motion: reduce)').matches, last: 0, shows: [], beat: -1 };
  const bpm = () => Math.min(240, Math.max(50, +$('bpm').value || 120));

  // ---- a list of steps as something to play ---------------------------------------------
  const flip = (steps) => steps.map((s) => (s.rest ? s : { ...s, mirror: !s.mirror, ...(s.lean ? { lean: FLIP_LEAN[s.lean] } : {}) }));
  // three rounds are laid out and the middle one is played, so the hands run on over the loop
  function show(canvas, steps, mirrored, sc = scale) {
    const round = $('answer').checked ? [...steps, ...(mirrored ? flip(steps) : steps)] : steps;
    const ex = D.expandPhrase({ steps: [...round, ...round, ...round] });
    const objects = L.toObjects([{ startBeat: 0, ex, walls: ex.walls }], sc, 0, { bpm: bpm() });
    const view = V.prepare(objects, 60);            // at 60 BPM its seconds are beats
    const beats = ex.beats / 3, one = D.expandPhrase({ steps }).beats;
    return { canvas, view, beats, one, limits: sc.limits };
  }
  const beatsOf = (step) => D.expandPhrase({ steps: [step] }).beats;
  const nameOf = (s) => (s.rest ? '溜め' : (s.pose ? `決め：${D.poseIndex[s.pose].name}` : s.body ? D.bodyIndex[s.body].name : D.moveIndex[s.move].name) + (s.mirror ? '・左右逆' : ''));

  // ---- drawing --------------------------------------------------------------------------
  function draw(sh, T0) {
    const c = sh.canvas, k = Math.min(2, window.devicePixelRatio || 1), size = Math.round(c.clientWidth * k);
    if (!size) return;
    if (c.width !== size || c.height !== size) c.width = c.height = size;
    const g = c.getContext('2d'), U = size / 18, px = (x) => size / 2 + x * U, py = (y) => 7.2 * U - y * U;
    const inRound = T0 % sh.beats, T = inRound + sh.beats, sec = 60 / bpm();
    const part = Math.floor(inRound / sh.one + 1e-9) * sh.one + sh.beats;   // where this time through the idea starts
    g.fillStyle = '#191b22'; g.fillRect(0, 0, size, size);
    g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = U * 0.05;
    g.beginPath(); g.moveTo(0, py(-10.25)); g.lineTo(size, py(-10.25)); g.stroke();
    // walls and the body past them, in seconds
    const walls = sh.view.walls.map((w) => ({ ...w, t: w.t * sec }));
    const near = walls.filter((w) => w.t - T * sec <= 1.2 && w.t - T * sec >= -0.25).sort((a, b) => b.t - a.t);
    near.forEach((w, i) => WV.draw(g, { px, py, U, wall: w.wall, dt: w.t - T * sec, ahead: 1.2, color: COL.W, label: i === near.length - 1 }));
    const s = L.shoulderOf(L.REACH_DEFAULTS), body = { x: L.cm(s.x), y: L.cm(s.y), r: L.cm(s.r) };
    const hands = {}, lean = WV.bodyAt(walls, T * sec), groove = $('groove').checked ? M.grooveAt(T0, { bpm: bpm() }) : null;
    for (const [h, side] of [['R', 1], ['L', -1]]) {
      const rest = M.restWith(M.restOf(body, side), groove), segs = sh.view.handPaths[h];
      hands[h] = M.handAt(segs, T, [rest[0] + lean.x, rest[1] + lean.y]);
    }
    if ($('man').checked) M.draw(g, { px, py, U, shoulder: body, eye: L.headOf(null).y, hands, lean: M.leanWith(lean, L.leanFor(hands.R, hands.L, sh.limits)), groove, colors: { body: '#dfe4f2', R: COL.R, L: COL.L, warn: '#ff6b6b' }, alpha: { body: 0.34, arms: 0.62 } });
    // what is hit: bright now, faint a little before and after
    const list = sh.view.data.filter((o) => !o.wall).map((o) => ({ o, end: o.nodes ? o.nodes[o.nodes.length - 1].t : o.t }))
      .filter(({ o, end }) => o.t <= T + 2.01 && end >= T - 0.75);
    for (const { o, end } of list) {
      const far = T < o.t ? (o.t - T) / 2 : T > end ? (T - end) / 0.75 : 0, hit = T >= o.t && (T - o.t) * sec < 0.12;
      g.globalAlpha = Math.max(0.08, 0.95 * (1 - far));
      g.strokeStyle = g.fillStyle = COL[o.hand];
      if (o.nodes) {
        g.lineWidth = U * 0.2; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(px(o.x), py(o.y));
        for (const n of o.nodes) g.lineTo(px(n.x), py(n.y));
        g.stroke();
      }
      if (T > o.t + 0.3 && !hit) continue;
      g.fillStyle = hit ? '#fff' : COL[o.hand];
      g.beginPath(); g.arc(px(o.x), py(o.y), U * (hit ? 0.62 : 0.44), 0, Math.PI * 2); g.fill();
      if (!hit) {
        g.fillStyle = '#191b22'; g.font = `700 ${U * 0.46}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const count = (((o.t - part) % sh.one) + sh.one) % sh.one + 1;
        if (Math.abs(count - Math.round(count)) < 0.01) g.fillText(String(Math.round(count)), px(o.x), py(o.y) + U * 0.03);
      }
    }
    g.globalAlpha = 1;
    if (!$('man').checked) for (const h of ['R', 'L']) if (sh.view.handPaths[h].length) { g.fillStyle = COL[h]; g.beginPath(); g.arc(px(hands[h][0]), py(hands[h][1]), U * 0.25, 0, Math.PI * 2); g.fill(); }
    // the count
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `600 ${U * 0.75}px system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText(String(Math.floor(T - part + 1e-6) + 1), U * 0.6, U * 1.2);
    if (inRound >= sh.one) { g.font = `${U * 0.6}px system-ui, "Hiragino Sans", sans-serif`; g.fillText(sh.mirrored ? '左右逆' : '2回目', U * 1.7, U * 1.2); }
  }

  // the paths of an idea, small, for the list
  function thumb(canvas, steps) {
    const g = canvas.getContext('2d'), U = canvas.width / 17, px = (x) => canvas.width / 2 + x * U, py = (y) => canvas.height / 2 - y * U;
    const ex = D.expandPhrase({ steps }), objects = L.toObjects([{ startBeat: 0, ex, walls: [] }], scale, 0);
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = U * 0.5;
    const last = {};
    for (const o of objects.sort((a, b) => a.head.tick - b.head.tick)) {
      g.strokeStyle = g.fillStyle = COL[o.hand];
      const from = last[o.hand], z = o.nodes ? o.nodes[o.nodes.length - 1] : o.head;
      if (from) { g.globalAlpha = 0.35; g.beginPath(); g.moveTo(px(from.x), py(from.y)); g.lineTo(px(o.head.x), py(o.head.y)); g.stroke(); g.globalAlpha = 1; }
      if (o.nodes) { g.beginPath(); g.moveTo(px(o.head.x), py(o.head.y)); for (const n of o.nodes) g.lineTo(px(n.x), py(n.y)); g.stroke(); }
      g.beginPath(); g.arc(px(o.head.x), py(o.head.y), U * 0.8, 0, Math.PI * 2); g.fill();
      last[o.hand] = z;
    }
  }

  // ---- the page -------------------------------------------------------------------------
  const visible = () => { const f = $('filter').value; return items.filter((it) => !f || (of(it).v || 'none') === f); };
  function renderList() {
    const box = $('list'), focused = box.contains(document.activeElement); box.textContent = '';
    for (const [kind, title, fresh] of [['move', '新しい動きの候補', true], ['combo', '新しいコンビの候補', true], ['newpose', '新しいポーズの候補'], ...I.review.map((g) => [g.id, g.title]), ['move', '角度を変えた動き'], ['combo', '採用済みのコンビネーション']]) {
      const own = visible().filter((it) => it.kind === kind && !it.fresh === !fresh);
      if (!own.length) continue;
      const h = document.createElement('h3'); h.textContent = `${title} ${own.length}`; box.append(h);
      for (const it of own) {
        const b = document.createElement('button'), c = document.createElement('canvas'), n = document.createElement('span'), v = document.createElement('span');
        c.width = c.height = 104; thumb(c, it.steps); n.textContent = it.data.name;
        if (of(it).v) { v.className = `badge ${of(it).v}`; v.textContent = VERDICT[of(it).v]; }
        b.append(c, n, v); b.setAttribute('aria-current', it === S.sel); b.onclick = () => select(it);
        box.append(b);
        if (it === S.sel && focused) b.focus({ preventScroll: true });
      }
    }
    if (!box.children.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = '該当する候補はありません。'; box.append(p); }
    const done = items.filter((it) => of(it).v);
    $('count').textContent = `決定 ${done.length} / ${items.length}・採用 ${done.filter((it) => of(it).v === 'yes').length}`;
  }
  function renderVerdict() {
    for (const b of $('verdict').children) b.setAttribute('aria-pressed', of(S.sel).v === b.dataset.v);
  }
  function build() {
    const it = S.sel, mirrored = it.data.answer !== false;
    // a move that is the same both ways is danced a second time, not "the other way round"
    const other = (steps) => { const k = (x) => JSON.stringify(D.expandPhrase({ steps: x })); return mirrored && k(steps) !== k(flip(steps)); };
    S.shows = [Object.assign(show($('new'), it.steps, mirrored), { mirrored: other(it.steps) })];
    if (it.from) S.shows.push(Object.assign(show($('old'), [{ move: it.from.id }], mirrored), { mirrored: other([{ move: it.from.id }]) }));
    if (it.data.before) S.shows.push(Object.assign(show($('old'), it.steps, mirrored, unstretched), { mirrored: other(it.steps) }));
    const r = C.check([...it.steps, ...(mirrored ? flip(it.steps) : it.steps)], scale, bpm());
    $('check').className = r.problems.length ? 'hint warn' : 'hint';
    $('check').textContent = r.problems.length ? `要確認：${r.problems.join('、')}` : `チェック：問題なし・手の速さは最大 ${r.vmax.toFixed(1)} m/秒`;
  }
  // for looking at one moment: DanceIdeasPage.at('combo_drop_rise', 2.5)
  window.DanceIdeasPage = { at: (id, T) => { playing(false); select(items.find((it) => it.id === id)); S.T = T; paint(); } };
  function select(it) {
    S.sel = it; S.T = 0; S.beat = -1;
    $('name').textContent = it.data.name; $('desc').textContent = it.data.desc;
    $('style').textContent = `種類：${D.stylesOf(it.data.steps && it.data.steps.length === 1 ? D.moveIndex[it.data.steps[0].move] || D.poseIndex[it.data.steps[0].pose] : it.data).map((k) => D.STYLES[k]).join('・')}`;
    const beside = it.from || it.data.before;
    $('oldFig').hidden = !beside; $('views').classList.toggle('one', !beside);
    if (beside) { $('oldLabel').textContent = it.from ? '元の動き：' : '変更前の腕の範囲'; $('oldName').textContent = it.from ? it.from.name : ''; }
    $('newCap').hidden = !beside;
    $('newCap').textContent = it.from ? `変えた角度：${it.data.angle}` : it.data.before ? '変更後の腕の範囲' : '';
    const ol = $('steps'); ol.textContent = ''; ol.hidden = it.kind !== 'combo';
    if (it.kind === 'combo') { let t = 0; for (const s of it.steps) { const li = document.createElement('li'), n = beatsOf(s) || s.rest; li.style.flex = `${n} 1 0`; li.textContent = nameOf(s); li.dataset.from = t; li.dataset.to = t += n; ol.append(li); } }
    $('memo').value = of(it).memo || '';
    build(); renderList(); renderVerdict(); paint();
  }
  function decide(v) {
    const was = JSON.stringify(decided), d = { ...of(S.sel) }; if (d.v === v) delete d.v; else d.v = v;
    decided[S.sel.id] = d; keep(); changedFrom(was, '判定'); renderList(); renderVerdict();
  }
  function go(n) {
    const list = visible(), i = list.indexOf(S.sel);
    // the one just decided may have left the filtered list: go on from its place in the whole list
    const next = i >= 0 ? list[(i + n + list.length) % list.length] : (n > 0 ? list.find((it) => items.indexOf(it) > items.indexOf(S.sel)) || list[0] : [...list].reverse().find((it) => items.indexOf(it) < items.indexOf(S.sel)) || list[list.length - 1]);
    if (next) select(next);
  }
  function result() {
    const line = (it) => `- ${it.data.name}（${it.id}）${of(it).memo ? `：${of(it).memo.replace(/\s+/g, ' ')}` : ''}`;
    const out = ['フリの候補を決めた結果'];
    for (const [v, title] of [...Object.entries(VERDICT), ['', '未決定']]) {
      const own = items.filter((it) => (of(it).v || '') === v);
      if (own.length) out.push('', `${title}：${own.length}個`, ...own.map(line));
    }
    return out.join('\n');
  }

  // ---- time and sound -------------------------------------------------------------------
  let audio = null;
  function tock(first) {
    if (!audio) return;
    const o = audio.createOscillator(), a = audio.createGain(), t = audio.currentTime;
    o.type = 'square'; o.frequency.value = first ? 1600 : 1100; a.gain.setValueAtTime(0.12, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(a).connect(audio.destination); o.start(t); o.stop(t + 0.06);
  }
  function paint() {
    for (const sh of S.shows) draw(sh, S.T);
    const t = S.T % S.shows[0].one;
    for (const li of $('steps').children) li.classList.toggle('on', t >= +li.dataset.from - 1e-6 && t < +li.dataset.to - 1e-6);
  }
  function tick(now) {
    if (S.playing) {
      S.T += Math.min(0.1, (now - S.last) / 1000) * bpm() / 60;
      const b = Math.floor(S.T);
      if (b !== S.beat) { S.beat = b; if ($('click').checked) tock(b % S.shows[0].one === 0); }
      paint();
    }
    S.last = now; requestAnimationFrame(tick);
  }
  const playing = (on) => { S.playing = on; $('play').textContent = on ? '停止' : '再生'; };

  $('play').onclick = () => playing(!S.playing);
  $('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
  $('verdict').onclick = (e) => { const b = e.target.closest('button'); if (b) { decide(b.dataset.v); if (b.dataset.v === 'fix' && of(S.sel).v) $('memo').focus(); } };
  let typed = null;             // a note typed letter by letter is taken back as one change
  $('memo').oninput = () => { typed = typed || JSON.stringify(decided); decided[S.sel.id] = { ...of(S.sel), memo: $('memo').value.trim() }; keep(); };
  $('memo').onchange = () => { if (typed) changedFrom(typed, 'メモ'); typed = null; };
  $('filter').onchange = renderList;
  $('answer').onchange = () => { build(); paint(); }; $('bpm').onchange = () => { $('bpm').value = bpm(); build(); }; $('man').onchange = $('groove').onchange = paint;
  $('click').onchange = () => { if ($('click').checked) { audio = audio || new AudioContext(); audio.resume(); } };
  $('copy').onclick = async () => {
    const text = result(), box = $('result'); box.value = text; box.hidden = false;
    try { await navigator.clipboard.writeText(text); $('copied').textContent = 'コピーしました。'; } catch (e) { box.select(); $('copied').textContent = 'コピーできませんでした。下の文章を選んでコピーしてください。'; }
  };
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('textarea, select, input[type=number]')) return;
    const v = { 1: 'yes', 2: 'fix', 3: 'no' }[e.key];
    if (v) decide(v);
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === ' ' && !e.target.closest('button, input')) playing(!S.playing);
    else return;
    e.preventDefault();
  });
  addEventListener('resize', paint);
  playing(S.playing); select(S.sel); requestAnimationFrame(tick);
})();
