/*
 * The map editor: a map made by the main tool (parts kept as parts), a .synth (its notes one
 * by one) or nothing, edited on a timeline with the dictionary's parts, previewed from the
 * front and written back to a .synth.
 *
 * A project: { version, title, artist, mapper, bpm, offset (s, the first downbeat),
 *              limits (cm), eye (cm | null), cover ({ mime, bytes } | null),
 *              diffs: { <difficulty>: { k, scale, items } } }
 *   k: music beats per dance count for new parts; scale: the reach (DanceLayout placement,
 *   without its limits). items: { id, type: 'part', tick, k, step } (a dictionary step from
 *   tick, its counts k beats long) | { id, type: 'obj', obj } (a writer object as it is).
 * The song's audio is kept apart: { name, ext, bytes, rate, channels }.
 * Times are 1/64-beat ticks from the start of the audio, at the project's BPM.
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, W = window.SynthWriter, L = window.DanceLayout, S = window.SongAnalysis;
  const R = window.SynthReader, V = window.DanceFrontView, Store = window.ProjectStore;
  const $ = (s) => document.querySelector(s);
  const TPB = W.TICKS_PER_BEAT;
  const DIFFS = ['Easy', 'Normal', 'Hard', 'Expert', 'Master'];
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const mmss = (s, d = 1) => `${Math.floor(s / 60)}:${(s % 60).toFixed(d).padStart(d ? 3 + d : 2, '0')}`;
  const setStatus = (t) => { $('#status').textContent = t; };

  const ed = {
    project: null, audio: null, buffer: null,
    diff: 'Normal', sel: null,            // sel: an item id
    px: 48, scroll: 0,                    // timeline: pixels per beat, first beat shown
    cache: null,                          // per difficulty: the expanded map (see compute)
    undo: [], redo: [], nextId: 1,
  };

  // ---- the steps -----------------------------------------------------------------------
  const beatsOf = (st) => st.rest || (st.move ? D.moveIndex[st.move].beats * (st.stretch || 1)
    : st.body ? (st.beats || D.bodyIndex[st.body].beats || 1) : st.beats || 1);
  function stepName(st) {
    const base = st.move ? D.moveIndex[st.move].name : st.body ? D.bodyIndex[st.body].name : D.poseIndex[st.pose].name;
    return base + (st.prep ? '（起点から）' : '') + (st.mirror ? '（左右逆）' : '');
  }
  const kindOf = (st) => (st.move ? D.moveIndex[st.move].group : st.body ? 'body' : 'pose');
  const partTicks = (it) => beatsOf(it.step) * it.k * TPB;
  const offsetTick = () => ed.project.offset * ed.project.bpm / 60 * TPB;
  const secOf = (tick) => tick / TPB * 60 / ed.project.bpm;
  const tickOfSec = (s) => s * ed.project.bpm / 60 * TPB;
  const dd = () => ed.project.diffs[ed.diff];
  const newId = () => ed.nextId++;

  // the reach of a difficulty, with the limits (as the main tool builds it)
  function scaleOf(d) {
    const p = ed.project, x = p.diffs[d];
    if (!x.scale) {
      const pl = L.placement(L.BASE_SCALES[d] || L.BASE_SCALES.Normal, {}, p.limits);
      x.scale = { x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX };
    }
    const s = L.limitScale(Object.assign({}, x.scale), p.limits);
    if (p.eye != null) s.eye = L.cm(p.eye);
    return s;
  }

  /*
   * A difficulty's map: the parts in time order, chained like one phrase where they follow
   * each other (so a move's tail gives way to the next, as in the main tool), plus the
   * objects kept as they are. Returns { objects, owner (object -> item), pulled }.
   */
  function compute(d) {
    if (ed.cache && ed.cache[d]) return ed.cache[d];
    const x = ed.project.diffs[d], scale = scaleOf(d);
    const parts = x.items.filter((it) => it.type === 'part').sort((a, b) => a.tick - b.tick);
    const chains = [];
    let cur = null;
    for (const it of parts) {
      const len = partTicks(it);
      if (cur && it.k === cur.k && it.tick >= cur.end - 0.5) {
        const gap = (it.tick - cur.end) / TPB / it.k;
        if (gap > 1e-6) { cur.steps.push({ rest: gap }); cur.u += gap; }
      } else {
        cur = { k: it.k, tick0: it.tick, end: it.tick, steps: [], members: [], u: 0 };
        chains.push(cur);
      }
      cur.steps.push(it.step);
      cur.members.push({ it, u0: cur.u, u1: cur.u + beatsOf(it.step) });
      cur.u += beatsOf(it.step); cur.end = it.tick + len;
    }
    const objects = [], owner = new Map();
    let pulled = 0;
    for (const ch of chains) {
      const ex = D.expandPhrase({ steps: ch.steps });
      const objs = L.toObjects([{ startBeat: ch.tick0 / TPB, ex, walls: ex.walls, beatScale: ch.k }], scale, 0);
      pulled += objs.pulled || 0;
      // the owner of each object, in the order toObjects makes them
      const at = (u, end) => (ch.members.find((m) => (end ? u > m.u0 + 1e-6 && u <= m.u1 + 1e-6 : u >= m.u0 - 1e-6 && u < m.u1 - 1e-6)) || ch.members[ch.members.length - 1]).it;
      const owners = [];
      for (const w of ex.walls) owners.push(at(w.beat));
      for (const h of ['R', 'L', 'B']) {
        for (const tr of ex[h]) {
          if (tr.kind === 'notes' || tr.points.length < 2) for (const p of tr.points) owners.push(at(p[0], !!tr.endHit));
          else owners.push(at(tr.points[0][0]));
        }
      }
      objs.forEach((o, i) => { objects.push(o); owner.set(o, owners[i]); });
    }
    for (const it of x.items) if (it.type === 'obj') { objects.push(it.obj); owner.set(it.obj, it); }
    const res = { objects, owner, pulled, view: V.prepare(objects, ed.project.bpm), problems: L.checkWalls(objects) };
    ed.cache = ed.cache || {};
    ed.cache[d] = res;
    return res;
  }
  const tickOfObj = (o) => (o.wall ? o.tick : o.head.tick);
  const endOfObj = (o) => (o.wall ? o.tick : o.nodes ? o.nodes[o.nodes.length - 1].tick : o.head.tick);

  // ---- edits (with undo) ----------------------------------------------------------------
  const snapshot = () => JSON.stringify({ diffs: ed.project.diffs, bpm: ed.project.bpm });
  function edit(fn, keepRedo) {
    ed.undo.push(snapshot());
    if (ed.undo.length > 200) ed.undo.shift();
    if (!keepRedo) ed.redo = [];
    fn();
    changed();
  }
  function restore(s) {
    const o = JSON.parse(s);
    ed.project.diffs = o.diffs; ed.project.bpm = o.bpm;
    $('#bpm').value = o.bpm;
    if (ed.sel && !findItem(ed.sel)) ed.sel = null;
    changed();
  }
  $('#btnUndo').addEventListener('click', () => { if (ed.undo.length) { ed.redo.push(snapshot()); restore(ed.undo.pop()); } });
  $('#btnRedo').addEventListener('click', () => { if (ed.redo.length) { ed.undo.push(snapshot()); restore(ed.redo.pop()); } });
  const findItem = (id) => dd().items.find((it) => it.id === id) || null;

  let saveTimer = 0;
  function changed() {
    ed.cache = null;
    renderTabs(); renderInspector(); drawAll();
    $('#btnUndo').disabled = !ed.undo.length; $('#btnRedo').disabled = !ed.redo.length;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  }
  async function save() {
    if (!ed.project) return;
    try { await Store.save('current', ed.project); } catch (e) { setStatus(`作業を保存できませんでした（${e.message}）`); }
  }

  // ---- opening ---------------------------------------------------------------------------
  function emptyDiffs(k = 1) {
    const out = {};
    for (const d of DIFFS) out[d] = { k, scale: null, items: [] };
    return out;
  }
  async function open(project, audio, note) {
    stopPlay();
    ed.project = project; ed.audio = audio; ed.sel = null; ed.undo = []; ed.redo = []; ed.cache = null;
    ed.nextId = 1;
    for (const d of DIFFS) {
      project.diffs[d] = project.diffs[d] || { k: 1, scale: null, items: [] };
      for (const it of project.diffs[d].items) ed.nextId = Math.max(ed.nextId, it.id + 1);
    }
    ed.diff = DIFFS.find((d) => project.diffs[d].items.length) || 'Normal';
    ed.buffer = null;
    if (audio) {
      try {
        const ac = ensureAC();
        ed.buffer = await ac.decodeAudioData(audio.bytes.slice(0));
      } catch (e) { note = (note ? note + ' ' : '') + `曲を再生できません（${e.message}）。`; }
    }
    computeEnvelope();
    $('#title').value = project.title || ''; $('#artist').value = project.artist || ''; $('#mapper').value = project.mapper || '';
    $('#bpm').value = project.bpm; $('#offset').value = (+project.offset).toFixed(3);
    $('#songSec').hidden = $('#editSec').hidden = false;
    $('#openSec').open = false;
    P.cursor = 0;
    ed.scroll = Math.max(0, project.offset * project.bpm / 60 - 2);
    setStatus(note || '開きました。');
    renderPalette(); changed();
    await Store.save('current-audio', audio || null);
  }

  // a map handed over by the main tool, or the work saved last time
  async function resume() {
    const p = await Store.load('current');
    if (!p) return false;
    const audio = await Store.load('current-audio');
    await open(p, audio || null, p.handoff ? '譜面工房から受け取りました。' : '保存してあった作業を開きました。');
    if (p.handoff) { delete p.handoff; save(); }
    return true;
  }
  $('#btnResume').addEventListener('click', resume);

  $('#synthFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setStatus('読み込んでいます…');
    let map;
    try { map = await R.read(new Uint8Array(await f.arrayBuffer())); } catch (err) { setStatus(`読み込めませんでした（${err.message}）。`); return; }
    const diffs = emptyDiffs(1);
    for (const d of Object.keys(map.difficulties)) {
      if (!diffs[d]) continue;
      diffs[d].items = map.difficulties[d].map((obj) => ({ id: 0, type: 'obj', obj }));
    }
    let id = 1;
    for (const d of DIFFS) for (const it of diffs[d].items) it.id = id++;
    const project = {
      version: 1, title: map.meta.name || f.name.replace(/\.[^.]+$/, ''), artist: map.meta.artist, mapper: map.meta.mapper,
      bpm: map.meta.bpm, offset: 0, limits: Object.assign({}, L.REACH_DEFAULTS), eye: null,
      cover: map.cover ? { mime: map.cover.mime, bytes: map.cover.bytes } : null, diffs,
    };
    const ext = map.audio ? (map.audio.name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase() : 'ogg';
    const audio = map.audio ? Object.assign({ name: map.audio.name, ext, bytes: map.audio.bytes.buffer.slice(map.audio.bytes.byteOffset, map.audio.bytes.byteOffset + map.audio.bytes.byteLength) }, audioInfo(map.audio.bytes)) : null;
    const skipped = Object.entries(map.skipped).map(([d, n]) => `${d} ${n}個`).join('・');
    const notes = [`${f.name} を開きました。`];
    if (skipped) notes.push(`読めない種類のもの（四角・三角の壁など）を飛ばしました：${skipped}。`);
    if (map.meta.offset) notes.push(`この譜面にはオフセット（${map.meta.offset}）があります。時刻はそのまま読んでいます。`);
    notes.push('1拍目の位置は「曲から測る」で合わせられます。');
    await open(project, audio, notes.join(' '));
  });

  $('#audioFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const bytes = await f.arrayBuffer();
    const ext = (f.name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase();
    setStatus('曲を解析しています…');
    let an;
    try { an = await S.analyzeFile(bytes); } catch (err) { setStatus(`読み込めませんでした（${err.message}）。`); return; }
    const c = an.candidates[0] || { bpm: 120, phase: 0 };
    const grid = S.beatGrid(an.A, an.snd, c.bpm, c.phase, 0, null);
    const art = window.CoverArt.fromAudio(new Uint8Array(bytes));
    const project = {
      version: 1, title: f.name.replace(/\.[^.]+$/, ''), artist: '', mapper: '', bpm: c.bpm, offset: grid.offset,
      limits: Object.assign({}, L.REACH_DEFAULTS), eye: null, cover: art || null, diffs: emptyDiffs(1),
    };
    const info = ext === 'ogg' ? audioInfo(new Uint8Array(bytes)) : { rate: an.buffer.sampleRate, channels: Math.min(2, an.buffer.numberOfChannels) };
    await open(project, Object.assign({ name: f.name, ext, bytes }, info), `${f.name} を開きました（BPM ${c.bpm}）。左の一覧からパーツを入れてください。`);
  });

  // sample rate / channels of an Ogg Vorbis / Opus file (else null: taken from the decoded audio)
  function audioInfo(b) {
    const u8 = b instanceof Uint8Array ? b : new Uint8Array(b);
    for (let i = 0; i < Math.min(u8.length - 20, 4096); i++) {
      if (u8[i] === 1 && String.fromCharCode(...u8.subarray(i + 1, i + 7)) === 'vorbis') {
        return { channels: u8[i + 11], rate: u8[i + 12] | (u8[i + 13] << 8) | (u8[i + 14] << 16) | (u8[i + 15] << 24) };
      }
      if (String.fromCharCode(...u8.subarray(i, i + 8)) === 'OpusHead') return { channels: u8[i + 9], rate: 48000 };
    }
    return { rate: null, channels: null };
  }

  // ---- song settings ----------------------------------------------------------------------
  for (const k of ['title', 'artist', 'mapper']) $('#' + k).addEventListener('input', () => { ed.project[k] = $('#' + k).value; changed(); });
  $('#bpm').addEventListener('change', () => {
    const bpm = +$('#bpm').value;
    if (!(bpm >= 40 && bpm <= 300)) { $('#bpm').value = ed.project.bpm; return; }
    edit(() => { ed.project.bpm = bpm; });
  });
  $('#offset').addEventListener('change', () => { ed.project.offset = Math.max(0, +$('#offset').value || 0); changed(); });
  $('#btnMeasure').addEventListener('click', async () => {
    if (!ed.audio) { setStatus('曲がありません。'); return; }
    setStatus('曲を解析しています…');
    try {
      const an = await S.analyzeFile(ed.audio.bytes.slice(0));
      const grid = S.beatGrid(an.A, an.snd, ed.project.bpm, S.phaseFor(an.A, ed.project.bpm), 0, null);
      ed.project.offset = grid.offset; $('#offset').value = grid.offset.toFixed(3);
      const c = an.candidates[0];
      setStatus(`1拍目の位置を ${grid.offset.toFixed(3)} 秒にしました。` + (c && Math.abs(c.bpm - ed.project.bpm) > 0.5 ? `（曲から測った BPM の候補は ${an.candidates.slice(0, 3).map((x) => x.bpm).join('・')}）` : ''));
      changed();
    } catch (err) { setStatus(`解析できませんでした（${err.message}）。`); }
  });

  // ---- difficulties ------------------------------------------------------------------------
  function renderTabs() {
    const box = $('#tabs'); box.innerHTML = '';
    for (const d of DIFFS) {
      const b = document.createElement('button');
      const n = ed.project.diffs[d].items.length;
      b.innerHTML = `${d}<span class="n">${n ? compute(d).objects.length : '空'}</span>`;
      b.className = d === ed.diff ? 'on' : '';
      b.addEventListener('click', () => { ed.diff = d; ed.sel = null; changed(); });
      box.appendChild(b);
    }
    $('#countLen').value = String(dd().k);
    const cf = $('#copyFrom');
    cf.innerHTML = '<option value="">コピー…</option>' + DIFFS.filter((d) => d !== ed.diff && ed.project.diffs[d].items.length).map((d) => `<option value="${d}">${d} の中身で置き換える</option>`).join('');
  }
  $('#countLen').addEventListener('change', () => { dd().k = +$('#countLen').value; changed(); });
  $('#copyFrom').addEventListener('change', () => {
    const from = $('#copyFrom').value;
    if (!from) return;
    if (dd().items.length && !confirm(`${ed.diff} の中身を ${from} の中身で置き換えます。`)) { $('#copyFrom').value = ''; return; }
    edit(() => {
      const src = ed.project.diffs[from];
      dd().items = JSON.parse(JSON.stringify(src.items)).map((it) => Object.assign(it, { id: newId() }));
      dd().k = src.k; dd().scale = src.scale ? Object.assign({}, src.scale) : null;
      ed.sel = null;
    });
  });

  // ---- palette ------------------------------------------------------------------------------
  function renderPalette() {
    const q = $('#search').value.trim();
    const box = $('#palList'); box.innerHTML = '';
    const hit = (name, id) => !q || name.includes(q) || id.includes(q);
    const add = (title, list) => {
      const shown = list.filter((x) => hit(x.name, x.id));
      if (!shown.length) return;
      const g = document.createElement('div'); g.className = 'grp';
      g.innerHTML = `<b>${title}</b>`;
      for (const x of shown) {
        const b = document.createElement('button'); b.className = 'p';
        b.innerHTML = `<span>${x.name}${x.extra || ''}</span><span class="len">${x.len}</span>`;
        b.title = (x.desc || '') + '\nクリックで入れる（パーツを選んでいるときはその後ろ、ほかは再生位置）';
        b.addEventListener('click', () => insert(x.step()));
        g.appendChild(b);
      }
      box.appendChild(g);
    };
    for (const grp of D.groups) {
      add(grp.name, D.moves.filter((m) => m.group === grp.id).map((m) => ({
        id: m.id, name: m.name, extra: D.previewOnly(m) ? '（試作）' : '', len: `${m.beats}カウント`, desc: m.desc,
        step: () => ({ move: m.id, mirror: $('#insMirror').checked || undefined }),
      })));
    }
    add('ポーズ', D.poses.map((p) => ({
      id: p.id, name: p.name, len: '1カウント', desc: p.desc,
      step: () => {
        const prep = $('#insPrep').checked && !!p.prep;
        return { pose: p.id, beats: prep ? 2 : 1, prep: prep || undefined, mirror: $('#insMirror').checked || undefined };
      },
    })));
    add('ステップ（壁）', D.body.map((b) => ({
      id: b.id, name: b.name, len: '2カウント', desc: b.desc,
      step: () => ({ body: b.id, beats: 2, mirror: $('#insMirror').checked || undefined }),
    })));
  }
  $('#search').addEventListener('input', renderPalette);

  // where a new part goes: after the selected part, else at the play position (on the count grid)
  function snapTick(tick, k) {
    const sn = +$('#snap').value;
    if (!sn) return Math.round(tick);
    const unit = sn * k * TPB, o = offsetTick();
    return Math.round(o + Math.round((tick - o) / unit) * unit);
  }
  function insert(step) {
    const k = dd().k;
    const sel = ed.sel && findItem(ed.sel);
    const tick = sel ? (sel.type === 'part' ? sel.tick + partTicks(sel) : endOfObj(sel.obj) + k * TPB) : snapTick(tickOfSec(songTime()), k);
    const it = { id: newId(), type: 'part', tick: Math.max(0, tick), k, step: JSON.parse(JSON.stringify(step)) };
    edit(() => { dd().items.push(it); ed.sel = it.id; });
    P.cursor = secOf(it.tick + partTicks(it));
    keepInView(it.tick, it.tick + partTicks(it));
    drawAll();
  }

  // ---- inspector ----------------------------------------------------------------------------
  const countLabel = (tick) => {
    const k = dd().k, c = Math.round((tick - offsetTick()) / (k * TPB) * 1000) / 1000;
    const phrase = Math.floor(c / 8), n = c - phrase * 8;
    return `${phrase + 1}-${Math.abs(n - Math.round(n)) < 1e-3 ? Math.round(n) + 1 : (n + 1).toFixed(2)}`;
  };
  function renderInspector() {
    const box = $('#insp');
    const it = ed.sel && findItem(ed.sel);
    if (!it) {
      box.innerHTML = '<p class="hint">タイムラインのパーツかノーツを押すと、ここで直せます。<br>左右逆・起点から・長さ・大きさを変えたり、パーツを「ばらす」とノーツ1つずつになります（ばらしたノーツの位置を動かすのは次の段階で作ります）。</p>';
      return;
    }
    if (it.type === 'obj') {
      const o = it.obj;
      const kind = o.wall ? `壁（${V.WALL_NAMES[o.wall] || o.wall}）` : `${{ R: '右手', L: '左手', B: '両手' }[o.hand]}の${o.nodes ? 'レール' : 'ノーツ'}`;
      box.innerHTML = `<div class="name">${kind}</div><div class="row hint">${mmss(secOf(tickOfObj(o)), 2)}（${countLabel(tickOfObj(o))}カウント目）` +
        (o.wall ? '' : `・横 ${(o.head.x * W.GRID_M * 100).toFixed(0)}cm・縦 ${(o.head.y * W.GRID_M * 100).toFixed(0)}cm`) + '</div>' +
        '<div class="row"><button data-a="del">消す</button></div>';
    } else {
      const st = it.step, pose = st.pose && D.poseIndex[st.pose];
      const lens = st.move ? [1, 2].map((s) => [s, `${D.moveIndex[st.move].beats * s}カウント${s === 2 ? '（ゆっくり）' : ''}`])
        : [1, 2, 4].map((b) => [b, `${b}カウント`]);
      const curLen = st.move ? (st.stretch || 1) : (st.beats || 1);
      box.innerHTML = `<div class="name">${stepName(st)}</div>` +
        `<div class="row hint">${mmss(secOf(it.tick), 2)} から（${countLabel(it.tick)}カウント目）・1カウント ${it.k === 0.5 ? '半拍' : it.k + '拍'}</div>` +
        `<div class="row"><label class="f"><input type="checkbox" data-a="mirror"${st.mirror ? ' checked' : ''}> 左右逆</label>` +
        (pose && pose.prep ? `<label class="f"><input type="checkbox" data-a="prep"${st.prep ? ' checked' : ''}> 起点から</label>` : '') + '</div>' +
        `<div class="row"><label class="f">長さ <select data-a="len">${lens.map(([v, t]) => `<option value="${v}"${v === curLen ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` +
        `<label class="f">大きさ <select data-a="size">${[70, 80, 85, 90, 100, 110, 120].map((v) => `<option value="${v}"${Math.round((st.size || 1) * 100) === v ? ' selected' : ''}>${v}%</option>`).join('')}</select></label></div>` +
        '<div class="row"><button data-a="explode" title="このパーツをノーツ1つずつに分けます">ばらす</button><button data-a="dup">複製</button><button data-a="del">消す</button></div>';
    }
    box.querySelectorAll('[data-a]').forEach((el) => {
      const a = el.dataset.a;
      el.addEventListener(el.tagName === 'BUTTON' ? 'click' : 'change', () => {
        if (a === 'del') return removeSel();
        if (a === 'dup') return duplicateSel();
        if (a === 'explode') return explodeSel();
        edit(() => {
          const st = it.step;
          if (a === 'mirror') { if (el.checked) st.mirror = true; else delete st.mirror; }
          if (a === 'prep') { if (el.checked) { st.prep = true; st.beats = Math.max(2, st.beats || 1); } else delete st.prep; }
          if (a === 'len') { if (st.move) { const v = +el.value; if (v === 1) delete st.stretch; else st.stretch = v; } else st.beats = +el.value; }
          if (a === 'size') { const v = +el.value / 100; if (v === 1) delete st.size; else st.size = v; }
        });
      });
    });
  }
  function removeSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    edit(() => { dd().items = dd().items.filter((x) => x !== it); ed.sel = null; });
  }
  function duplicateSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    const copy = JSON.parse(JSON.stringify(it));
    copy.id = newId();
    if (copy.type === 'part') copy.tick = it.tick + partTicks(it);
    else {
      const dt = Math.max(TPB * dd().k, endOfObj(it.obj) - tickOfObj(it.obj) + TPB * dd().k);
      moveObj(copy.obj, dt);
    }
    edit(() => { dd().items.push(copy); ed.sel = copy.id; });
  }
  // a part -> its notes, each an object of its own (they stay where the part put them)
  function explodeSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it || it.type !== 'part') return;
    const c = compute(ed.diff);
    const mine = c.objects.filter((o) => c.owner.get(o) === it);
    edit(() => {
      dd().items = dd().items.filter((x) => x !== it).concat(mine.map((o) => ({ id: newId(), type: 'obj', obj: JSON.parse(JSON.stringify(o)) })));
      ed.sel = null;
    });
    setStatus(`${stepName(it.step)} を ${mine.length} 個のノーツに分けました。`);
  }
  function moveObj(o, dt) {
    if (o.wall) { o.tick += dt; return; }
    o.head.tick += dt;
    if (o.nodes) for (const n of o.nodes) n.tick += dt;
  }
  function mirrorSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    edit(() => {
      if (it.type === 'part') { if (it.step.mirror) delete it.step.mirror; else it.step.mirror = true; return; }
      const o = it.obj;
      if (o.wall) { o.wall = { right: 'left', left: 'right', angle_right: 'angle_left', angle_left: 'angle_right' }[o.wall] || o.wall; return; }
      o.hand = { R: 'L', L: 'R', B: 'B' }[o.hand];
      o.head.x = -o.head.x;
      if (o.nodes) for (const n of o.nodes) n.x = -n.x;
    });
  }
  function nudgeSel(dir) {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    const sn = +$('#snap').value || 0.25;
    const dt = Math.round(dir * sn * (it.type === 'part' ? it.k : dd().k) * TPB);
    edit(() => { if (it.type === 'part') it.tick = Math.max(0, it.tick + dt); else moveObj(it.obj, dt); });
  }

  // ---- timeline -------------------------------------------------------------------------
  const tl = $('#timeline'), ov = $('#overview'), view = $('#view');
  const LANES = { ruler: [0, 22], env: [22, 40], parts: [42, 84], R: [86, 118], L: [120, 152], B: [154, 186], wall: [188, 210] };
  const tlX = (tick) => (tick / TPB - ed.scroll) * ed.px;
  const tlTick = (x) => (x / ed.px + ed.scroll) * TPB;
  let env = null;
  function computeEnvelope() {
    env = null;
    if (!ed.buffer) return;
    const ch = ed.buffer.getChannelData(0), n = Math.ceil(ed.buffer.duration * 50), step = Math.floor(ch.length / n) || 1;
    env = new Float32Array(n);
    let mx = 1e-6;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j += 4) s += ch[j] * ch[j];
      env[i] = Math.sqrt(s / (step / 4)); mx = Math.max(mx, env[i]);
    }
    for (let i = 0; i < n; i++) env[i] /= mx;
  }
  const songLen = () => (ed.buffer ? ed.buffer.duration : Math.max(60, ...dd().items.map((it) => secOf(it.type === 'part' ? it.tick + partTicks(it) : endOfObj(it.obj)) + 4)));
  function fitCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w };
  }
  const COLORS = () => ({ R: cssVar('--right'), L: cssVar('--left'), B: cssVar('--both'), wall: cssVar('--wall') });
  function drawTimeline() {
    if (!ed.project) return;
    const { g, w } = fitCanvas(tl, 230), H = 230;
    g.clearRect(0, 0, w, H);
    const p = ed.project, k = dd().k, c = compute(ed.diff);
    const b0 = ed.scroll, b1 = ed.scroll + w / ed.px;
    // lanes
    g.fillStyle = '#f3f1ec';
    for (const ln of ['parts', 'B', 'wall']) g.fillRect(0, LANES[ln][0], w, LANES[ln][1] - LANES[ln][0]);
    g.fillStyle = '#9aa0a6'; g.font = '11px system-ui'; g.textAlign = 'left';
    // count grid: a line per count, darker per phrase (8 counts), numbers per phrase
    const o = p.offset * p.bpm / 60, cw = k;            // beats
    const c0 = Math.floor((b0 - o) / cw) - 1, c1 = Math.ceil((b1 - o) / cw) + 1;
    const showCounts = cw * ed.px >= 6;
    for (let n = c0; n <= c1; n++) {
      const x = (o + n * cw - b0) * ed.px;
      const phrase = ((n % 8) + 8) % 8 === 0;
      if (!phrase && !showCounts) continue;
      g.fillStyle = phrase ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.08)';
      g.fillRect(Math.round(x), LANES.env[0], 1, H - LANES.env[0]);
      if (phrase) { g.fillStyle = '#6a6f76'; g.fillText(String(n / 8 + 1), x + 3, 14); }
      else if (cw * ed.px >= 18) { g.fillStyle = '#b3b7bc'; g.fillText(String((((n % 8) + 8) % 8) + 1), x + 2, 14); }
    }
    // loudness
    if (env) {
      g.fillStyle = 'rgba(194,65,12,.25)';
      const [y0, y1] = LANES.env, hh = y1 - y0;
      for (let x = 0; x < w; x += 2) {
        const s = ((x / ed.px + b0) * 60 / p.bpm), i = Math.floor(s * 50);
        if (i < 0 || i >= env.length) continue;
        const v = env[i] * hh; g.fillRect(x, y1 - v, 2, v);
      }
    }
    g.fillStyle = '#6a6f76'; g.font = '11px system-ui';
    for (const [ln, t] of [['parts', 'パーツ'], ['R', '右手'], ['L', '左手'], ['B', '両手'], ['wall', '壁']]) g.fillText(t, 4, LANES[ln][0] + 12);
    // parts
    const parts = dd().items.filter((it) => it.type === 'part');
    const [py0, py1] = LANES.parts;
    for (const it of parts) {
      const x0 = tlX(it.tick), x1 = tlX(it.tick + partTicks(it));
      if (x1 < 0 || x0 > w) continue;
      g.fillStyle = cssVar('--' + kindOf(it.step)) || '#ccc';
      g.globalAlpha = 0.85; g.fillRect(x0 + 1, py0 + 2, Math.max(2, x1 - x0 - 2), py1 - py0 - 4); g.globalAlpha = 1;
      if (it.id === ed.sel) { g.strokeStyle = cssVar('--accent'); g.lineWidth = 2.5; g.strokeRect(x0 + 1, py0 + 2, Math.max(2, x1 - x0 - 2), py1 - py0 - 4); }
      g.save(); g.beginPath(); g.rect(x0 + 2, py0, Math.max(0, x1 - x0 - 4), py1 - py0); g.clip();
      g.fillStyle = '#1f2328'; g.font = '12px system-ui';
      g.fillText(stepName(it.step), x0 + 5, py0 + 18);
      g.fillStyle = '#4b5057'; g.font = '10px system-ui';
      g.fillText(countLabel(it.tick), x0 + 5, py0 + 33);
      g.restore();
    }
    // notes: a dot per hit (higher in its lane when higher up), a line for a rail
    const col = COLORS();
    const sel = ed.sel && findItem(ed.sel);
    const yIn = (ln, y) => { const [a, b] = LANES[ln]; const u = Math.max(0, Math.min(1, (y + 6) / 12)); return b - 4 - u * (b - a - 8); };
    for (const ob of c.objects) {
      const t0 = tickOfObj(ob), t1 = endOfObj(ob);
      if (tlX(t1) < -10 || tlX(t0) > w + 10) continue;
      const own = c.owner.get(ob), on = sel && own === sel;
      if (ob.wall) {
        g.fillStyle = col.wall; g.fillRect(tlX(t0) - 2, LANES.wall[0] + 3, 5, LANES.wall[1] - LANES.wall[0] - 6);
        if (on) { g.strokeStyle = cssVar('--accent'); g.lineWidth = 2; g.strokeRect(tlX(t0) - 4, LANES.wall[0] + 1, 9, LANES.wall[1] - LANES.wall[0] - 2); }
        continue;
      }
      const ln = ob.hand === 'L' ? 'L' : ob.hand === 'B' ? 'B' : 'R';
      g.strokeStyle = g.fillStyle = col[ln];
      g.globalAlpha = own && own.type === 'obj' ? 1 : 0.8;
      if (ob.nodes) {
        g.lineWidth = 3; g.beginPath(); g.moveTo(tlX(t0), yIn(ln, ob.head.y));
        for (const n of ob.nodes) g.lineTo(tlX(n.tick), yIn(ln, n.y));
        g.stroke();
      }
      g.beginPath(); g.arc(tlX(t0), yIn(ln, ob.head.y), 4.5, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      if (on) { g.strokeStyle = cssVar('--accent'); g.lineWidth = 2; g.beginPath(); g.arc(tlX(t0), yIn(ln, ob.head.y), 7.5, 0, Math.PI * 2); g.stroke(); }
    }
    // the play position
    const xc = tlX(tickOfSec(songTime()));
    g.fillStyle = cssVar('--accent'); g.fillRect(xc - 1, 0, 2, H);
  }
  function drawOverview() {
    if (!ed.project) return;
    const { g, w } = fitCanvas(ov, 22);
    g.clearRect(0, 0, w, 22);
    const len = songLen(), x = (s) => s / len * w;
    if (env) { g.fillStyle = 'rgba(194,65,12,.25)'; for (let i = 0; i < w; i++) { const v = env[Math.floor(i / w * env.length)] * 20; g.fillRect(i, 21 - v, 1, v); } }
    const c = compute(ed.diff);
    g.fillStyle = 'rgba(31,35,40,.55)';
    for (const o of c.objects) g.fillRect(x(secOf(tickOfObj(o))), 2, 1, 5);
    const a = ed.scroll * 60 / ed.project.bpm, b = (ed.scroll + tl.clientWidth / ed.px) * 60 / ed.project.bpm;
    g.strokeStyle = '#6a6f76'; g.lineWidth = 1; g.strokeRect(x(a) + 0.5, 0.5, Math.max(2, x(b) - x(a)), 21);
    g.fillStyle = cssVar('--accent'); g.fillRect(x(songTime()) - 1, 0, 2, 22);
  }
  function drawFront() {
    if (!ed.project) return;
    const c = compute(ed.diff), it = ed.sel && findItem(ed.sel);
    const marked = it ? new Set(c.objects.filter((o) => c.owner.get(o) === it)) : null;
    V.draw(view, c.view, { T: songTime(), limits: ed.project.limits, eye: ed.project.eye, mannequin: $('#mannequin').checked, colors: COLORS(), marked });
  }
  function drawStats() {
    const c = compute(ed.diff);
    const notes = c.objects.filter((o) => !o.wall), walls = c.objects.length - notes.length;
    const rails = notes.filter((o) => o.nodes).length;
    const ts = notes.map((o) => secOf(o.head.tick)), span = ts.length > 1 ? Math.max(...ts) - Math.min(...ts) : 0;
    $('#stats').textContent = `${ed.diff}：ノーツ ${notes.length}（うちレール ${rails}）・壁 ${walls}` + (span ? `・1秒あたり ${(notes.length / span).toFixed(2)}` : '') +
      `・パーツ ${dd().items.filter((x) => x.type === 'part').length}・ばらのノーツ ${dd().items.filter((x) => x.type === 'obj').length}`;
    const msgs = [];
    const parts = dd().items.filter((x) => x.type === 'part').sort((a, b) => a.tick - b.tick);
    const over = [];
    for (let i = 1; i < parts.length; i++) {
      const prev = parts[i - 1];
      if (parts[i].tick < prev.tick + partTicks(prev) - 0.5) over.push(`${countLabel(parts[i].tick)}（${stepName(prev.step)} と ${stepName(parts[i].step)}）`);
    }
    if (over.length) msgs.push(['warn', `重なっているパーツがあります：${over.slice(0, 5).join('、')}${over.length > 5 ? ` ほか ${over.length - 5} か所` : ''}。重なったところは両方のノーツが出ます。`]);
    if (c.pulled) msgs.push(['warn', `上限の外に出るノーツ ${c.pulled} 個を、体の中心へ寄せて書き出します。`]);
    for (const pr of c.problems || []) msgs.push(['warn', `壁のルール違反：${pr}`]);
    $('#msgs').innerHTML = msgs.map(([cl, t]) => `<li class="${cl}">${t}</li>`).join('');
  }
  function drawAll() { if (!ed.project) return; drawTimeline(); drawOverview(); drawFront(); drawStats(); $('#clock').textContent = mmss(songTime()); }
  $('#mannequin').addEventListener('change', drawFront);
  window.addEventListener('resize', drawAll);

  function keepInView(t0, t1) {
    const w = tl.clientWidth / ed.px, a = t0 / TPB, b = t1 / TPB;
    if (a < ed.scroll || b > ed.scroll + w) ed.scroll = Math.max(0, a - w * 0.25);
  }

  // what is under the pointer: a part, a note (its item), or nothing
  function hitTest(x, y) {
    const c = compute(ed.diff), tick = tlTick(x);
    if (y >= LANES.parts[0] && y <= LANES.parts[1]) {
      const it = dd().items.filter((i) => i.type === 'part').find((i) => tick >= i.tick && tick < i.tick + partTicks(i));
      return it ? { it, part: true } : null;
    }
    let best = null, bd = 9;
    for (const o of c.objects) {
      const ln = o.wall ? 'wall' : o.hand === 'L' ? 'L' : o.hand === 'B' ? 'B' : 'R';
      if (y < LANES[ln][0] || y > LANES[ln][1]) continue;
      const d = Math.abs(tlX(tickOfObj(o)) - x);
      const onRail = o.nodes && tick >= tickOfObj(o) && tick <= endOfObj(o);
      const dist = onRail ? Math.min(d, 4) : d;
      if (dist < bd) { bd = dist; best = o; }
    }
    return best ? { it: c.owner.get(best) } : null;
  }
  let drag = null;
  tl.addEventListener('pointerdown', (e) => {
    if (!ed.project) return;
    const r = tl.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const h = y < LANES.parts[0] ? null : hitTest(x, y);
    if (!h) {
      ed.sel = null; seek(secOf(tlTick(x)));
      renderInspector(); drawAll();
      return;
    }
    ed.sel = h.it.id; renderInspector();
    // show it in the front view: the play position goes to its start (while stopped)
    if (!P.src) P.cursor = secOf(h.it.type === 'part' ? h.it.tick : tickOfObj(h.it.obj)) - 0.05;
    drawAll();
    tl.setPointerCapture(e.pointerId);
    drag = { x0: x, it: h.it, base: snapshot(), orig: h.it.type === 'part' ? h.it.tick : JSON.parse(JSON.stringify(h.it.obj)), moved: false };
  });
  tl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = tl.getBoundingClientRect(), x = e.clientX - r.left;
    const dtRaw = (x - drag.x0) / ed.px * TPB;
    if (!drag.moved && Math.abs(x - drag.x0) < 4) return;
    drag.moved = true;
    const it = drag.it, k = it.type === 'part' ? it.k : dd().k;
    const sn = +$('#snap').value, unit = sn ? sn * k * TPB : 1;
    const dt = Math.round(dtRaw / unit) * unit;
    if (it.type === 'part') it.tick = Math.max(0, Math.round(drag.orig + dt));
    else { it.obj = JSON.parse(JSON.stringify(drag.orig)); moveObj(it.obj, Math.round(dt)); }
    ed.cache = null; drawAll();
  });
  tl.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.moved) { ed.undo.push(drag.base); ed.redo = []; changed(); }
    drag = null;
  });
  tl.addEventListener('wheel', (e) => {
    if (!ed.project) return;
    e.preventDefault();
    const r = tl.getBoundingClientRect(), x = e.clientX - r.left;
    if (e.ctrlKey || e.metaKey) {
      const at = x / ed.px + ed.scroll;
      ed.px = Math.max(6, Math.min(400, ed.px * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      ed.scroll = Math.max(0, at - x / ed.px);
    } else {
      ed.scroll = Math.max(0, ed.scroll + (e.deltaX || e.deltaY) / ed.px);
    }
    drawAll();
  }, { passive: false });
  ov.addEventListener('pointerdown', (e) => {
    if (!ed.project) return;
    const r = ov.getBoundingClientRect(), s = (e.clientX - r.left) / r.width * songLen();
    ed.scroll = Math.max(0, s * ed.project.bpm / 60 - tl.clientWidth / ed.px / 2);
    seek(s);
  });

  document.addEventListener('keydown', (e) => {
    if (!ed.project || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox') return;
    if (e.key === ' ') { e.preventDefault(); P.src ? stopPlay() : play(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $(e.shiftKey ? '#btnRedo' : '#btnUndo').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); $('#btnRedo').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); return; }
    if (e.key.toLowerCase() === 'm' && !e.ctrlKey) { mirrorSel(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (ed.sel) nudgeSel(dir);
      else seek(Math.max(0, songTime() + dir * dd().k * 60 / ed.project.bpm));
    }
    if (e.key === 'Escape') { ed.sel = null; renderInspector(); drawAll(); }
  });

  // ---- playback ---------------------------------------------------------------------------
  const P = { ac: null, src: null, t0: 0, cursor: 0, raf: 0 };
  function ensureAC() { if (!P.ac) P.ac = new (window.AudioContext || window.webkitAudioContext)(); return P.ac; }
  function songTime() { return P.src ? P.ac.currentTime - P.t0 : P.cursor; }
  function play(from = P.cursor) {
    if (!ed.buffer) { setStatus('曲がないので再生できません。'); return; }
    stopPlay(true);
    const ac = ensureAC();
    const s = ac.createBufferSource(); s.buffer = ed.buffer; s.connect(ac.destination);
    s.start(0, Math.max(0, from)); P.src = s; P.t0 = ac.currentTime - from;
    s.onended = () => { if (P.src === s) { P.src = null; P.cursor = 0; $('#btnPlay').textContent = '再生'; drawAll(); } };
    $('#btnPlay').textContent = '停止';
    loop();
  }
  function stopPlay(keep) {
    if (P.src) { const s = P.src; P.src = null; if (!keep) P.cursor = P.ac.currentTime - P.t0; try { s.stop(); } catch (e) { /* already stopped */ } }
    $('#btnPlay').textContent = '再生';
  }
  function seek(t) { P.cursor = Math.max(0, t); if (P.src) play(P.cursor); else drawAll(); }
  $('#btnPlay').addEventListener('click', () => (P.src ? stopPlay() : play()));
  function loop() {
    cancelAnimationFrame(P.raf);
    const step = () => {
      // keep the play position on the timeline
      const w = tl.clientWidth / ed.px, b = tickOfSec(songTime()) / TPB;
      if (b > ed.scroll + w * 0.85) ed.scroll = b - w * 0.15;
      drawAll();
      if (P.src) P.raf = requestAnimationFrame(step);
    };
    step();
  }

  // ---- export ---------------------------------------------------------------------------
  async function songAudio() {
    const a = ed.audio;
    if (!a) throw new Error('曲がありません');
    if (a.ext === 'ogg') return { bytes: new Uint8Array(a.bytes), rate: a.rate || ed.buffer.sampleRate, channels: a.channels || Math.min(2, ed.buffer.numberOfChannels) };
    if (!a.ogg) {
      setStatus('曲を OGG に変換しています…');
      const bytes = await window.OggEncode.encode(ed.buffer, { onProgress: (p) => setStatus(`曲を OGG に変換しています…${Math.round(p * 100)}%`) });
      a.ogg = { bytes, rate: ed.buffer.sampleRate, channels: Math.min(2, ed.buffer.numberOfChannels) };
    }
    return a.ogg;
  }
  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  $('#btnExport').addEventListener('click', async () => {
    const btn = $('#btnExport');
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    try {
      const p = ed.project, title = (p.title || '').trim() || 'Dance Map';
      const difficulties = {};
      for (const d of DIFFS) {
        const objs = compute(d).objects;
        if (objs.some((o) => !o.wall)) difficulties[d] = objs.slice().sort((a, b) => tickOfObj(a) - tickOfObj(b));
      }
      if (!Object.keys(difficulties).length) { setStatus('ノーツのある難易度がありません。'); return; }
      const song = await songAudio();
      const cover = await window.CoverArt.toPng(p.cover, title);
      const meta = {
        name: title, artist: (p.artist || '').trim() || 'Unknown', mapper: (p.mapper || '').trim(),
        bpm: p.bpm, audioName: 'song.ogg', audioRate: song.rate, audioChannels: song.channels,
        coverName: 'cover.png', coverBase64: base64(cover),
      };
      const zip = W.buildSynth({ meta, difficulties, audio: song.bytes, cover, durationSeconds: ed.buffer ? ed.buffer.duration : songLen() });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([zip], { type: 'application/octet-stream' }));
      a.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.synth`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      setStatus(`${a.download} を書き出しました（${Object.keys(difficulties).join('・')}）。`);
    } catch (err) {
      setStatus(`書き出せませんでした（${err.message}）。`);
    } finally { delete btn.dataset.busy; }
  });

  // ---- start ------------------------------------------------------------------------------
  window.DanceEditor = ed;   // for checking from the browser console
  (async () => {
    try {
      const p = await Store.load('current');
      $('#btnResume').disabled = !p;
      if (p && (p.handoff || new URLSearchParams(location.search).has('resume'))) await resume();
      else if (p) $('#btnResume').textContent = `保存してある作業を開く（${p.title || '無題'}）`;
    } catch (e) { setStatus(`ブラウザの保存領域が使えません（${e.message}）。`); }
  })();
})();
