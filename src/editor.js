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
 * The work file (作業を保存): a zip of dance-project.json (the project, the cover in base64,
 * audio: { name, ext, rate, channels, file }) and the song.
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
  const setStatus = window.DanceUI.status($('#status'));

  const ed = {
    project: null, audio: null, buffer: null,
    diff: 'Normal', sel: null,            // sel: an item id
    px: 48, scroll: 0,                    // timeline: pixels per beat, first beat shown
    cache: null,                          // per difficulty: the expanded map (see compute)
    undo: [], redo: [], nextId: 1,
    range: null,                          // { a, b } ticks: chosen on the ruler
    clip: null,                           // { len, items }: copied, ticks from 0
  };
  const HAND = { R: '右手', L: '左手', B: '両手' };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // ---- the steps -----------------------------------------------------------------------
  const beatsOf = (st) => st.rest || (st.move ? D.moveIndex[st.move].beats * (st.stretch || 1)
    : st.body ? (st.beats || D.bodyIndex[st.body].beats || 1) : st.beats || 1);
  function stepName(st) {
    const base = st.move ? D.moveIndex[st.move].name : st.body ? D.bodyIndex[st.body].name : D.poseIndex[st.pose].name;
    return base + (st.prep ? '・起点から' : '') + (st.mirror ? '・左右逆' : '');
  }
  const kindOf = (st) => (st.move ? D.moveIndex[st.move].group : st.body ? 'body' : 'pose');
  const partTicks = (it) => beatsOf(it.step) * it.k * TPB;
  const offsetTick = () => ed.project.offset * ed.project.bpm / 60 * TPB;
  // project.times: when each beat starts, in a song whose tempo changes (src/tempo-map.js)
  let map = null, mapOf = null;
  const timeMap = () => {
    const p = ed.project;
    if (!mapOf || mapOf.bpm !== p.bpm || mapOf.offset !== p.offset || mapOf.times !== p.times) {
      mapOf = { bpm: p.bpm, offset: p.offset, times: p.times }; map = window.TempoMap.make(mapOf);
    }
    return map;
  };
  const secOf = (tick) => timeMap().secOfTick(tick);
  const tickOfSec = (s) => timeMap().tickOfSec(s);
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
      const objs = L.toObjects([{ startBeat: ch.tick0 / TPB, ex, walls: ex.walls, beatScale: ch.k }], scale, 0, { settle: false });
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
    L.settle(objects, scale, ed.project.bpm);
    for (const it of x.items) if (it.type === 'obj') { objects.push(it.obj); owner.set(it.obj, it); }
    const res = { objects, owner, pulled, view: V.prepare(objects, timeMap().secOfTick), problems: L.checkWalls(objects) };
    res.checks = checksOf(res, scale, x.k);
    ed.cache = ed.cache || {};
    ed.cache[d] = res;
    return res;
  }
  /*
   * Checks of a map, each at a note: between two parts (or notes of their own) the main tool's
   * rules (hand speed up to 4 m/s, not the same spot twice in a row), and anywhere: notes in
   * front of the face, the two hands closer than a grid unit at the same time, notes of their
   * own out of the arms' reach. Inside a part the dictionary's own checks hold.
   * -> [{ tick, kind, text, o }]
   */
  const STEP_SPEED = 4;                    // m/s, the main tool's maxSpeed default
  const BOTH_GAP = 0.35;
  function checksOf(c, scale, k) {
    const out = [], head = L.headOf(scale), lim = ed.project.limits;
    const add = (o, kind, text) => out.push({ tick: o.head.tick, kind, text, o });
    const notes = c.objects.filter((o) => !o.wall);
    const sameSpot = 0.3;                  // grid units, as the composer's transition()
    for (const h of ['R', 'L']) {
      const seq = [];
      for (const o of notes) {
        if (o.hand !== h && o.hand !== 'B') continue;
        const off = o.hand === 'B' ? (h === 'R' ? BOTH_GAP : -BOTH_GAP) : 0, e = o.nodes ? o.nodes[o.nodes.length - 1] : o.head;
        seq.push({ o, t0: o.head.tick, x0: o.head.x + off, y0: o.head.y, t1: e.tick, x1: e.x + off, y1: e.y });
      }
      // (a rail for a waiting hand, WaitNotes, goes on from the note at its head)
      seq.sort((a, b) => a.t0 - b.t0 || (a.o.wait != null) - (b.o.wait != null));
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1], b = seq[i], ia = c.owner.get(a.o), ib = c.owner.get(b.o);
        if (ia === ib && ib.type === 'part') continue;
        const dist = Math.hypot(b.x0 - a.x1, b.y0 - a.y1), dt = secOf(b.t0) - secOf(a.t1);
        if (dt <= 1e-6) { if (b.t0 < a.t1 - 1e-6 || dist > 0.5) add(b.o, 'overlap', `${HAND[h]}のノーツが重なっています`); continue; }
        const v = dist * W.GRID_M / dt;
        if (v > STEP_SPEED) add(b.o, 'fast', `${HAND[h]}の移動が速すぎます：${v.toFixed(1)} m/秒`);
        // (a rail's end may be gone on from within a count: the next head marks where it ends)
        else if (dist < sameSpot && b.o.wait == null && !(a.o.nodes && (b.t0 - a.t1) <= k * TPB + 1e-6)) add(b.o, 'same', `${HAND[h]}が同じ場所を続けて叩いています`);
      }
    }
    const byTick = new Map();
    for (const o of notes) {
      if (Math.hypot(o.head.x - head.x, o.head.y - head.y) < head.r) add(o, 'head', '顔の前にノーツがあります');
      if (c.owner.get(o).type === 'obj' && o.wait == null && L.armFactor(o.head.x, o.head.y, o.hand, lim) < 0.999) add(o, 'reach', `${HAND[o.hand]}が届きません`);
      if (o.hand !== 'B') { const k = o.head.tick, m = byTick.get(k) || {}; m[o.hand] = o; byTick.set(k, m); }
    }
    for (const m of byTick.values()) if (m.R && m.L && Math.hypot(m.R.head.x - m.L.head.x, m.R.head.y - m.L.head.y) < 1) add(m.L, 'gap', '右手と左手が近すぎます');
    return out.sort((a, b) => a.tick - b.tick);
  }
  const tickOfObj = (o) => (o.wall ? o.tick : o.head.tick);
  const endOfObj = (o) => (o.wall ? o.tick : o.nodes ? o.nodes[o.nodes.length - 1].tick : o.head.tick);

  // ---- edits (with undo) ----------------------------------------------------------------
  const FIELDS = ['title', 'artist', 'mapper', 'bpm', 'offset'];
  const snapshot = () => JSON.stringify(Object.assign({ diffs: ed.project.diffs }, ...FIELDS.map((k) => ({ [k]: ed.project[k] }))));
  // was: the work before the change; name: what the change is, for the button and the message
  function changedFrom(was, name) {
    if (was === snapshot()) { changed(); return; }
    ed.undo.push({ was, name, diff: ed.diff });
    if (ed.undo.length > 200) ed.undo.shift();
    ed.redo = [];
    ed.project.touched = true;          // the main tool asks before it puts another map here
    changed();
  }
  function edit(name, fn) { const was = snapshot(); fn(); changedFrom(was, name); }
  function showFields() {
    for (const k of ['title', 'artist', 'mapper', 'bpm']) $('#' + k).value = ed.project[k] || '';
    $('#offset').value = (+ed.project.offset).toFixed(3);
  }
  function travel(from, to, done) {
    if (!ed.project || !ed[from].length) return;
    const e = ed[from].pop();
    ed[to].push(Object.assign({}, e, { was: snapshot() }));
    Object.assign(ed.project, JSON.parse(e.was)); ed.diff = e.diff; halfMoved = null;
    showFields();
    if (ed.sel && !findItem(ed.sel)) ed.sel = null;
    changed(); setStatus(`「${e.name}」を${done}。`);
  }
  const histButtons = window.DanceUI.history(() => travel('undo', 'redo', '元に戻しました'), () => travel('redo', 'undo', 'やり直しました'));
  const lastName = (list) => (list.length ? list[list.length - 1].name : '');
  const findItem = (id) => dd().items.find((it) => it.id === id) || null;

  let saveTimer = 0;
  function changed() {
    ed.cache = null;
    renderTabs(); renderInspector(); renderRange(); drawAll();
    histButtons(lastName(ed.undo), lastName(ed.redo));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  }
  async function save() {
    if (!ed.project) return;
    try { await Store.save('current', ed.project); } catch (e) { setStatus(`作業を保存できませんでした：${e.message}`); }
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
      } catch (e) { note = (note || '') + '曲の音声を読み込めないため、再生できません。'; }
    }
    computeEnvelope();
    showFields();
    for (const id of ['bpm', 'offset', 'btnMeasure', 'btnHalf']) $('#' + id).disabled = !!project.times;
    $('#timesNote').hidden = !project.times;
    $('#songSec').hidden = $('#editSec').hidden = false;
    $('#openSec').open = false;
    document.body.classList.add('opened');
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
    await open(p, audio || null, p.handoff ? '譜面工房の譜面を開きました。' : '保存した作業を開きました。');
    if (p.handoff) { delete p.handoff; save(); }
    return true;
  }
  $('#btnResume').addEventListener('click', resume);

  // One work at a time is kept in the browser: ask before another takes its place.
  const replacing = async () => {
    let p = ed.project;
    if (!p) { try { p = await Store.load('current'); } catch (e) { /* no storage */ } }
    return !p || !p.touched || confirm(`編集中の「${p.title || '無題'}」を閉じて、別のものを開きます。残す場合は、先に「作業を保存」を押してください。`);
  };
  for (const [id, open] of [['synthFile', openMap], ['audioFile', openSong]]) $('#' + id).addEventListener('change', (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) open(f);
  });
  window.DanceUI.files(([f]) => (/\.(synth|zip)$/i.test(f.name) ? openMap : openSong)(f));

  async function openMap(f) {
    if (!await replacing()) return;
    setStatus('読み込んでいます…');
    let map;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const files = await R.unzip(bytes);
      if (files[WORK_FILE]) { await openWork(files, f.name); return; }
      if (files[window.ShareMap.ENTRY]) { setStatus('曲なしの譜面です。「曲を合わせる」で曲を入れてから開いてください。', 'warn'); return; }
      map = await R.read(bytes);
    } catch (err) { setStatus(`譜面を読み込めませんでした：${err.message}`); return; }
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
    if (skipped) notes.push(`四角や三角の壁など、扱えないものを除きました：${skipped}。`);
    if (map.meta.offset) notes.push(`譜面のオフセット ${map.meta.offset} は反映していません。`);
    notes.push('目盛りと拍のずれは「曲から測る」で合わせます。');
    await open(project, audio, notes.join(''));
  }

  async function openSong(f) {
    if (!await replacing()) return;
    const bytes = await f.arrayBuffer();
    const ext = (f.name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase();
    setStatus('曲を解析しています…');
    let an;
    try { an = await S.analyzeFile(bytes); } catch (err) { setStatus(`曲を読み込めませんでした：${err.message}`); return; }
    const c = an.candidates[0] || { bpm: 120, phase: 0, unsure: true };
    // a song one tempo does not fit: its beats are followed one by one
    const tr = S.tempoMisfit(an.A, c.bpm) ? S.trackBeats(an.A, c.bpm) : null;
    const grid = S.beatGrid(an.A, an.snd, c.bpm, c.phase, 0, null, tr && tr.times);
    const art = window.CoverArt.fromAudio(new Uint8Array(bytes));
    const project = {
      version: 1, title: f.name.replace(/\.[^.]+$/, ''), artist: '', mapper: '', bpm: c.bpm, offset: grid.offset, times: grid.times,
      limits: Object.assign({}, L.REACH_DEFAULTS), eye: null, cover: art || null, diffs: emptyDiffs(1),
    };
    const info = ext === 'ogg' ? audioInfo(new Uint8Array(bytes)) : { rate: an.buffer.sampleRate, channels: Math.min(2, an.buffer.numberOfChannels) };
    await open(project, Object.assign({ name: f.name, ext, bytes }, info), `${f.name} を開きました。BPM は ${c.bpm} です。` + (tr ? '' : misfitNote(an.A, c.bpm) + (c.unsure ? HALF_NOTE : '')));
  }

  // ---- the work file: the project (parts as parts), the song and the cover in one zip -----
  const WORK_FILE = 'dance-project.json';
  const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
  const download = window.ShareMap.save;
  $('#btnSaveWork').addEventListener('click', () => {
    if (!ed.project) return;
    const p = ed.project, a = ed.audio;
    const proj = clone(Object.assign({}, p, { cover: null, handoff: undefined }));
    proj.cover = p.cover ? { mime: p.cover.mime, base64: base64(bytesOf(p.cover.bytes)) } : null;
    proj.audio = a ? { name: a.name, ext: a.ext, rate: a.rate || null, channels: a.channels || null, file: `song.${a.ext}` } : null;
    const files = [{ name: WORK_FILE, data: new TextEncoder().encode(JSON.stringify(proj)) }];
    if (a) files.push({ name: `song.${a.ext}`, data: bytesOf(a.bytes) });
    const name = download(W.makeZip(files), `${(p.title || '').trim() || 'dance'}.dance-work.zip`);
    setStatus(`${name} に保存しました。`);
  });
  async function openWork(files, fname) {
    const proj = JSON.parse(new TextDecoder().decode(files[WORK_FILE]));
    const am = proj.audio, ab = am && files[am.file];
    delete proj.audio;
    proj.cover = proj.cover ? { mime: proj.cover.mime, bytes: Uint8Array.from(atob(proj.cover.base64), (ch) => ch.charCodeAt(0)) } : null;
    const audio = ab ? { name: am.name, ext: am.ext, rate: am.rate, channels: am.channels, bytes: ab.buffer.slice(ab.byteOffset, ab.byteOffset + ab.byteLength) } : null;
    await open(proj, audio, `${fname} を開きました。` + (am && !ab ? '曲は入っていません。' : ''));
  }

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
  // typed letter by letter, taken back as one change
  let typed = null;
  for (const [k, name] of [['title', '曲名'], ['artist', 'アーティスト'], ['mapper', '譜面作者']]) {
    $('#' + k).addEventListener('input', () => { typed = typed || snapshot(); ed.project[k] = $('#' + k).value; changed(); });
    $('#' + k).addEventListener('change', () => { if (typed) changedFrom(typed, name); typed = null; });
  }
  $('#bpm').addEventListener('change', () => {
    const bpm = +$('#bpm').value;
    if (!(bpm >= 40 && bpm <= 300)) { $('#bpm').value = ed.project.bpm; return; }
    edit('BPM', () => { ed.project.bpm = bpm; });
  });
  $('#offset').addEventListener('change', () => edit('1拍目の位置', () => { ed.project.offset = Math.max(0, +$('#offset').value || 0); }));
  const misfitNote = (A, bpm) => { const v = S.tempoMisfit(A, bpm); return v ? `この BPM では、曲の約${Math.round(v * 10) * 10}%で拍がずれます。` : ''; };
  const HALF_NOTE = '拍が半拍ずれている可能性があります。目盛りが拍と拍の間にあるときは「半拍ずらす」を押してください。';
  // half a beat later; pressed again at the same place, back to where it was
  let halfMoved = null;
  $('#btnHalf').addEventListener('click', () => {
    const p = ed.project, half = 30 / p.bpm, back = halfMoved != null && Math.abs(p.offset - halfMoved) < 1e-6 && p.offset >= half;
    edit('半拍ずらす', () => { p.offset += back ? -half : half; });
    halfMoved = back ? null : p.offset; $('#offset').value = p.offset.toFixed(3);
    setStatus(`1拍目の位置を ${p.offset.toFixed(3)} 秒にしました。`);
  });
  $('#btnMeasure').addEventListener('click', async () => {
    if (!ed.audio) { setStatus('曲がありません。'); return; }
    setStatus('曲を解析しています…');
    try {
      const an = await S.analyzeFile(ed.audio.bytes.slice(0));
      const beat = S.phaseFor(an.A, ed.project.bpm), grid = S.beatGrid(an.A, an.snd, ed.project.bpm, beat.phase, 0, null);
      edit('曲から測る', () => { ed.project.offset = grid.offset; }); halfMoved = null; $('#offset').value = grid.offset.toFixed(3);
      const c = an.candidates[0];
      setStatus(`1拍目の位置を ${grid.offset.toFixed(3)} 秒にしました。` + (c && Math.abs(c.bpm - ed.project.bpm) > 0.5 ? `曲から測った BPM は ${an.candidates.slice(0, 3).map((x) => x.bpm).join('、')} です。` : '') + misfitNote(an.A, ed.project.bpm) + (beat.unsure ? HALF_NOTE : ''));
    } catch (err) { setStatus(`曲を解析できませんでした：${err.message}`); }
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
    cf.innerHTML = '<option value="">ほかの難易度から…</option>' + DIFFS.filter((d) => d !== ed.diff && ed.project.diffs[d].items.length).map((d) => `<option value="${d}">${d} からコピー</option>`).join('');
  }
  $('#countLen').addEventListener('change', () => edit('1カウントの長さ', () => { dd().k = +$('#countLen').value; }));
  $('#copyFrom').addEventListener('change', () => {
    const from = $('#copyFrom').value;
    if (!from) return;
    edit(`${from} からコピー`, () => {
      const src = ed.project.diffs[from];
      dd().items = JSON.parse(JSON.stringify(src.items)).map((it) => Object.assign(it, { id: newId() }));
      dd().k = src.k; dd().scale = src.scale ? Object.assign({}, src.scale) : null;
      ed.sel = null;
    });
    setStatus(`${ed.diff} を ${from} と同じ譜面に置き換えました。`);
  });

  // ---- palette ------------------------------------------------------------------------------
  function renderPalette() {
    const q = $('#search').value.trim();
    const box = $('#palList'); box.innerHTML = '';
    const hit = (name, id) => !q || name.includes(q) || id.includes(q);
    // "fits the gap": counts from where a part goes to the next part
    let gap = Infinity;
    if ($('#insFit').checked && ed.project) {
      const at = insertAt(), next = dd().items.filter((it) => it.type === 'part' && it.tick >= at - 0.5).map((it) => it.tick);
      if (next.length) gap = (Math.min(...next) - at) / (dd().k * TPB);
      $('#gapInfo').textContent = gap === Infinity ? '' : `${Math.round(gap * 100) / 100}カウント`;
    } else $('#gapInfo').textContent = '';
    const add = (title, list) => {
      const shown = list.filter((x) => hit(x.name, x.id) && x.counts() <= gap + 1e-6);
      if (!shown.length) return;
      const g = document.createElement('div'); g.className = 'grp';
      g.innerHTML = `<b>${title}</b>`;
      for (const x of shown) {
        const b = document.createElement('button'); b.className = 'p';
        b.innerHTML = `<span>${x.name}${x.extra || ''}</span><span class="len">${x.len}</span>`;
        b.title = x.desc || '';
        b.addEventListener('click', () => insert(x.step()));
        g.appendChild(b);
      }
      box.appendChild(g);
    };
    // "the other hand too": the move, then the same move mirrored right after it
    const answer = $('#insAnswer').checked;
    for (const grp of D.groups) {
      add(grp.name, D.moves.filter((m) => m.group === grp.id).map((m) => ({
        id: m.id, name: m.name, extra: (D.oneHand(m.id) ? ' ✋' : '') + (D.tooAlike(m) ? '・似た動きあり' : D.comboOnly(m) ? '・コンビ用' : D.previewOnly(m) ? '・試作' : ''), len: `${m.beats * (answer ? 2 : 1)}カウント`,
        desc: `${m.desc}\n${D.stylesOf(m).map((k) => D.STYLES[k]).join('・')}${D.oneHand(m.id) ? '　✋ 片手だけの動き' : ''}`, counts: () => m.beats * (answer ? 2 : 1),
        step: () => {
          const mirror = $('#insMirror').checked;
          return answer ? [{ move: m.id, mirror: mirror || undefined }, { move: m.id, mirror: !mirror || undefined }] : { move: m.id, mirror: mirror || undefined };
        },
      })));
    }
    // a combination goes in as its parts, one after another
    const LEAN_FLIP = { right: 'left', left: 'right' };
    add('コンビネーション', D.combos.map((c) => ({
      id: c.id, name: c.name, len: '8カウント', desc: c.desc, counts: () => 8,
      step: () => ($('#insMirror').checked ? c.steps.map((st) => (st.rest ? st : { ...st, mirror: !st.mirror || undefined, ...(st.lean ? { lean: LEAN_FLIP[st.lean] } : {}) })) : c.steps),
    })));
    add('ポーズ', D.poses.map((p) => ({
      id: p.id, name: p.name, len: '1カウント', desc: p.desc, counts: () => ($('#insPrep').checked && p.prep ? 2 : 1),
      step: () => {
        const prep = $('#insPrep').checked && !!p.prep;
        return { pose: p.id, beats: prep ? 2 : 1, prep: prep || undefined, mirror: $('#insMirror').checked || undefined };
      },
    })));
    add('壁のステップ', D.body.map((b) => ({
      id: b.id, name: b.name, len: '2カウント', desc: b.desc, counts: () => 2,
      step: () => ({ body: b.id, beats: 2, mirror: $('#insMirror').checked || undefined }),
    })));
  }
  for (const q of ['#search', '#insFit', '#insPrep', '#insAnswer']) $(q).addEventListener(q === '#search' ? 'input' : 'change', renderPalette);

  // where a new part goes: after the selected part, else at the play position (on the count grid)
  function snapTick(tick, k) {
    const sn = +$('#snap').value;
    if (!sn) return Math.round(tick);
    const unit = sn * k * TPB, o = offsetTick();
    return Math.round(o + Math.round((tick - o) / unit) * unit);
  }
  function insertAt() {
    const k = dd().k, sel = ed.sel && findItem(ed.sel);
    return sel ? (sel.type === 'part' ? sel.tick + partTicks(sel) : endOfObj(sel.obj) + k * TPB) : snapTick(tickOfSec(songTime()), k);
  }
  // one step, or several one after another (a move and its answer by the other hand)
  function insert(steps) {
    const k = dd().k, list = Array.isArray(steps) ? steps : [steps];
    let tick = Math.max(0, insertAt());
    const t0 = tick, add = [];
    for (const step of list) {
      if (step.rest) { tick += step.rest * k * TPB; continue; }
      const it = { id: newId(), type: 'part', tick, k, step: JSON.parse(JSON.stringify(step)) };
      add.push(it); tick += partTicks(it);
    }
    // ending on a rest: nothing stays selected, so the next one goes in after the rest
    edit('パーツを入れる', () => { dd().items.push(...add); ed.sel = list[list.length - 1].rest ? null : add[add.length - 1].id; });
    P.cursor = secOf(tick);
    keepInView(t0, tick);
    drawAll();
  }

  // ---- inspector ----------------------------------------------------------------------------
  const countLabel = (tick) => {
    const k = dd().k, c = Math.round((tick - offsetTick()) / (k * TPB) * 1000) / 1000;
    const phrase = Math.floor(c / 8), n = c - phrase * 8;
    return `${phrase + 1}-${Math.abs(n - Math.round(n)) < 1e-3 ? Math.round(n) + 1 : (n + 1).toFixed(2)}`;
  };
  function renderInspector() {
    if ($('#insFit').checked) renderPalette();
    renderRange();       // the copy / delete buttons follow the selection too
    const box = $('#insp');
    const it = ed.sel && findItem(ed.sel);
    if (!it) {
      box.innerHTML = '<p class="hint">タイムラインのパーツやノーツを押すと、ここに編集項目が出ます。</p>';
      return;
    }
    if (it.type === 'obj') {
      const o = it.obj;
      const kind = o.wall ? V.WALL_NAMES[o.wall] || o.wall : `${{ R: '右手', L: '左手', B: '両手' }[o.hand]}の${o.nodes ? 'レール' : 'ノーツ'}`;
      const cmOf = (g) => Math.round(g * W.GRID_M * 100);
      box.innerHTML = `<div class="name">${kind}</div><div class="row hint">${mmss(secOf(tickOfObj(o)), 2)}・${countLabel(tickOfObj(o))}カウント目</div>` +
        (o.wall
          ? `<div class="row"><label class="f">種類 <select data-a="wall">${Object.keys(W.SLIDE_TYPES).concat(['crouch']).map((w) => `<option value="${w}"${w === o.wall ? ' selected' : ''}>${V.WALL_NAMES[w] || w}</option>`).join('')}</select></label></div>`
          : `<div class="row"><label class="f">手 <select data-a="hand">${['R', 'L', 'B'].map((h) => `<option value="${h}"${h === o.hand ? ' selected' : ''}>${HAND[h]}</option>`).join('')}</select></label></div>` +
            `<div class="row"><label class="f">横 <input type="number" step="1" data-a="x" value="${cmOf(o.head.x)}">cm</label><label class="f">縦 <input type="number" step="1" data-a="y" value="${cmOf(o.head.y)}">cm</label></div>` +
            `<div class="row">${o.nodes ? '<button data-a="unrail" title="始まりと終わりの2つのノーツに分ける">レールを切る</button>' : '<button data-a="rail" title="同じ手の次のノーツまでをレールにする">次のノーツとレールにする</button>'}</div>` +
            '<p class="hint" style="margin:2px 0">正面の画面でドラッグして移動。<kbd>Alt</kbd> で細かく</p>') +
        '<div class="row"><button data-a="dup">複製</button><button data-a="del">消す</button></div>';
    } else {
      const st = it.step, pose = st.pose && D.poseIndex[st.pose];
      const lens = st.move ? [1, 2].map((s) => [s, `${D.moveIndex[st.move].beats * s}カウント`])
        : [1, 2, 4].map((b) => [b, `${b}カウント`]);
      const curLen = st.move ? (st.stretch || 1) : (st.beats || 1);
      box.innerHTML = `<div class="name">${stepName(st)}</div>` +
        `<div class="row hint">${mmss(secOf(it.tick), 2)}・${countLabel(it.tick)}カウント目・1カウント ${it.k === 0.5 ? '半拍' : it.k + '拍'}</div>` +
        `<div class="row"><label class="f"><input type="checkbox" data-a="mirror"${st.mirror ? ' checked' : ''}> 左右逆</label>` +
        (pose && pose.prep ? `<label class="f"><input type="checkbox" data-a="prep"${st.prep ? ' checked' : ''}> 起点から</label>` : '') + '</div>' +
        `<div class="row"><label class="f">長さ <select data-a="len">${lens.map(([v, t]) => `<option value="${v}"${v === curLen ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` +
        `<label class="f">大きさ <select data-a="size">${[70, 80, 85, 90, 100, 110, 120].map((v) => `<option value="${v}"${Math.round((st.size || 1) * 100) === v ? ' selected' : ''}>${v}%</option>`).join('')}</select></label></div>` +
        '<div class="row"><button data-a="explode" title="ノーツ1つずつに分ける">ばらす</button><button data-a="dup">複製</button><button data-a="del">消す</button></div>';
    }
    box.querySelectorAll('[data-a]').forEach((el) => {
      const a = el.dataset.a;
      el.addEventListener(el.tagName === 'BUTTON' ? 'click' : 'change', () => {
        if (a === 'del') return removeSel();
        if (a === 'dup') return duplicateSel();
        if (a === 'explode') return explodeSel();
        if (a === 'rail') return railSel();
        if (a === 'unrail') return unrailSel();
        if (it.type === 'obj') {
          return edit({ wall: '壁の種類', hand: '手', x: '位置', y: '位置' }[a], () => {
            const o = it.obj;
            if (a === 'wall') o.wall = el.value;
            if (a === 'hand') o.hand = el.value;
            if (a === 'x' || a === 'y') {
              const g = (+el.value || 0) / (W.GRID_M * 100), d = g - o.head[a];
              o.head[a] = g;
              if (o.nodes) for (const n of o.nodes) n[a] += d;
            }
          });
        }
        edit({ mirror: '左右逆', prep: '起点から', len: '長さ', size: '大きさ' }[a], () => {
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
    edit('消す', () => { dd().items = dd().items.filter((x) => x !== it); ed.sel = null; });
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
    edit('複製', () => { dd().items.push(copy); ed.sel = copy.id; });
  }
  // a part -> its notes, each an object of its own (they stay where the part put them)
  function explodeSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it || it.type !== 'part') return;
    const c = compute(ed.diff);
    const mine = c.objects.filter((o) => c.owner.get(o) === it);
    edit('ばらす', () => {
      dd().items = dd().items.filter((x) => x !== it).concat(mine.map((o) => ({ id: newId(), type: 'obj', obj: JSON.parse(JSON.stringify(o)) })));
      ed.sel = null;
    });
    setStatus(`「${stepName(it.step)}」を ${mine.length}個のノーツに分けました。`);
  }
  function moveObj(o, dt) {
    if (o.wall) { o.tick += dt; return; }
    o.head.tick += dt;
    if (o.nodes) for (const n of o.nodes) n.tick += dt;
  }
  function mirrorSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    edit('左右逆', () => {
      if (it.type === 'part') { if (it.step.mirror) delete it.step.mirror; else it.step.mirror = true; return; }
      mirrorObj(it.obj);
    });
  }
  function mirrorObj(o) {
    if (o.wall) { o.wall = { right: 'left', left: 'right', angle_right: 'angle_left', angle_left: 'angle_right' }[o.wall] || o.wall; return; }
    o.hand = { R: 'L', L: 'R', B: 'B' }[o.hand];
    o.head.x = -o.head.x;
    if (o.nodes) for (const n of o.nodes) n.x = -n.x;
  }
  // a note and the next note of the same hand -> one rail between them (nodes every 1/4 beat)
  function railSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it || it.type !== 'obj' || it.obj.wall || it.obj.nodes) return;
    const o = it.obj;
    const next = dd().items.filter((x) => x.type === 'obj' && !x.obj.wall && x.obj.hand === o.hand && x.obj.head.tick > o.head.tick)
      .sort((a, b) => a.obj.head.tick - b.obj.head.tick)[0];
    if (!next) { setStatus(`後ろに${HAND[o.hand]}のノーツがありません。パーツの中のノーツとつなぐときは、先に「ばらす」を押してください。`); return; }
    edit('レールにする', () => {
      const a = o.head, mid = next.obj.head;
      const nodes = [], span = mid.tick - a.tick;
      for (let t = a.tick + 16; t < mid.tick; t += 16) { const u = (t - a.tick) / span; nodes.push({ tick: t, x: a.x + (mid.x - a.x) * u, y: a.y + (mid.y - a.y) * u }); }
      nodes.push({ tick: mid.tick, x: mid.x, y: mid.y });
      if (next.obj.nodes) nodes.push(...clone(next.obj.nodes));
      o.nodes = nodes;
      dd().items = dd().items.filter((x) => x !== next);
    });
  }
  function unrailSel() {
    const it = ed.sel && findItem(ed.sel);
    if (!it || it.type !== 'obj' || !it.obj.nodes) return;
    edit('レールを切る', () => {
      const e = it.obj.nodes[it.obj.nodes.length - 1];
      it.obj.nodes = null;
      dd().items.push({ id: newId(), type: 'obj', obj: { hand: it.obj.hand, head: { tick: e.tick, x: e.x, y: e.y }, nodes: null } });
    });
  }
  function nudgeSel(dir) {
    const it = ed.sel && findItem(ed.sel);
    if (!it) return;
    const sn = +$('#snap').value || 0.25;
    const dt = Math.round(dir * sn * (it.type === 'part' ? it.k : dd().k) * TPB);
    edit('移動', () => { if (it.type === 'part') it.tick = Math.max(0, it.tick + dt); else moveObj(it.obj, dt); });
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
        const s = secOf((x / ed.px + b0) * TPB), i = Math.floor(s * 50);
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
    // checks: a red mark above the note's lane
    g.fillStyle = '#d93025';
    for (const ck of c.checks) {
      const x = tlX(ck.tick);
      if (x < -6 || x > w + 6) continue;
      const ln = ck.o.hand === 'L' ? 'L' : ck.o.hand === 'B' ? 'B' : 'R', y = LANES[ln][0] + 1;
      g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.lineTo(x, y + 6); g.closePath(); g.fill();
    }
    // the chosen range
    if (ed.range) {
      const xa = tlX(ed.range.a), xb = tlX(ed.range.b);
      g.fillStyle = 'rgba(194,65,12,.12)'; g.fillRect(xa, 0, xb - xa, H);
      g.fillStyle = cssVar('--accent'); g.fillRect(xa, 0, xb - xa, 4);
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
    const a = Math.max(0, secOf(ed.scroll * TPB)), b = secOf((ed.scroll + tl.clientWidth / ed.px) * TPB);
    g.strokeStyle = '#6a6f76'; g.lineWidth = 1; g.strokeRect(x(a) + 0.5, 0.5, Math.max(2, x(b) - x(a)), 21);
    g.fillStyle = cssVar('--accent'); g.fillRect(x(songTime()) - 1, 0, 2, 22);
  }
  function drawFront() {
    if (!ed.project) return;
    const c = compute(ed.diff), it = ed.sel && findItem(ed.sel);
    const marked = it ? new Set(c.objects.filter((o) => c.owner.get(o) === it)) : null;
    const p = ed.project, b = timeMap().beat(songTime());
    const groove = $('#groove').checked ? window.DanceMannequin.grooveAt(b, { bpm: p.bpm, from: 0 }) : null;
    const opts = { T: songTime(), groove, limits: ed.project.limits, eye: ed.project.eye, mannequin: $('#mannequin').checked, colors: COLORS(), marked };
    V.draw(view, c.view, opts);
    if ($('#showTop').checked) V.drawTop($('#viewTop'), c.view, Object.assign(opts, { map: timeMap() }));
  }
  function drawStats() {
    const c = compute(ed.diff);
    const notes = c.objects.filter((o) => !o.wall), walls = c.objects.length - notes.length;
    const rails = notes.filter((o) => o.nodes).length;
    const ts = notes.map((o) => secOf(o.head.tick)), span = ts.length > 1 ? Math.max(...ts) - Math.min(...ts) : 0;
    $('#stats').textContent = `${ed.diff}：ノーツ ${notes.length}・レール ${rails}・壁 ${walls}` + (span ? `・1秒あたり ${(notes.length / span).toFixed(2)}` : '') +
      `・パーツ ${dd().items.filter((x) => x.type === 'part').length}・ばらのノーツ ${dd().items.filter((x) => x.type === 'obj').length}`;
    const msgs = [];
    const parts = dd().items.filter((x) => x.type === 'part').sort((a, b) => a.tick - b.tick);
    const over = [];
    for (let i = 1; i < parts.length; i++) {
      const prev = parts[i - 1];
      if (parts[i].tick < prev.tick + partTicks(prev) - 0.5) over.push(countLabel(parts[i].tick));
    }
    if (over.length) msgs.push(['warn', `パーツが重なっています：${over.slice(0, 5).join('、')}${over.length > 5 ? ` ほか ${over.length - 5}か所` : ''}カウント目`]);
    if (c.pulled) msgs.push(['warn', `届く距離を超えるノーツ ${c.pulled}個は、内側へ寄せて書き出します。`]);
    for (const pr of c.problems || []) msgs.push(['warn', `壁のルール違反：${pr}`]);
    // the checks (red marks on the timeline): each with its time, to jump there
    const SHOW = 8;
    const ck = c.checks.slice(0, SHOW).map((x) => ['warn', `<a data-t="${x.tick}">${mmss(secOf(x.tick), 1)}</a> ${x.text}`]);
    if (c.checks.length > SHOW) ck.push(['warn', `ほか ${c.checks.length - SHOW}か所。タイムラインに赤い印で表示`]);
    const html = msgs.concat(ck).map(([cl, t]) => `<li class="${cl}">${t}</li>`).join('');
    if ($('#msgs').innerHTML !== html) $('#msgs').innerHTML = html;
  }
  $('#msgs').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-t]');
    if (!a) return;
    const t = +a.dataset.t, c = compute(ed.diff), ck = c.checks.find((x) => x.tick === t);
    if (ck) { ed.sel = c.owner.get(ck.o).id; renderInspector(); }
    keepInView(t - TPB, t + TPB);
    seek(secOf(t) - 0.3);
  });
  function drawAll() { if (!ed.project) return; drawTimeline(); drawOverview(); drawFront(); drawStats(); $('#clock').textContent = mmss(songTime()); }
  for (const id of ['mannequin', 'groove']) $('#' + id).addEventListener('change', drawFront);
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
    // the ruler: drag for a range (a click moves the play position)
    if (y < LANES.ruler[1]) {
      tl.setPointerCapture(e.pointerId);
      rdrag = { x0: x, a: snapTick(tlTick(x), dd().k), moved: false };
      return;
    }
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
  let rdrag = null;
  tl.addEventListener('pointermove', (e) => {
    if (rdrag) {
      const x = e.clientX - tl.getBoundingClientRect().left;
      if (!rdrag.moved && Math.abs(x - rdrag.x0) < 4) return;
      rdrag.moved = true;
      const b = snapTick(tlTick(x), dd().k);
      ed.range = b === rdrag.a ? null : { a: Math.min(rdrag.a, b), b: Math.max(rdrag.a, b) };
      renderRange(); drawAll();
      return;
    }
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
  tl.addEventListener('pointerup', (e) => {
    if (rdrag) {
      if (!rdrag.moved) { ed.range = null; renderRange(); seek(secOf(tlTick(e.clientX - tl.getBoundingClientRect().left))); }
      rdrag = null;
      return;
    }
    if (!drag) return;
    if (drag.moved) changedFrom(drag.base, '移動');
    drag = null;
  });
  // a double click on the ruler: the 8 counts there
  tl.addEventListener('dblclick', (e) => {
    const r = tl.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (y >= LANES.ruler[1]) return;
    const unit = dd().k * TPB, o = offsetTick(), c = Math.floor((tlTick(x) - o) / unit);
    const a = Math.round(o + Math.floor(c / 8) * 8 * unit);
    ed.range = { a, b: Math.round(a + 8 * unit) };
    renderRange(); drawAll();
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
    ed.scroll = Math.max(0, tickOfSec(s) / TPB - tl.clientWidth / ed.px / 2);
    seek(s);
  });

  // ---- ranges: copy, cut, paste -----------------------------------------------------------
  const startOf = (it) => (it.type === 'part' ? it.tick : tickOfObj(it.obj));
  const endOf = (it) => (it.type === 'part' ? it.tick + partTicks(it) : endOfObj(it.obj));
  const itemsIn = (r) => dd().items.filter((it) => startOf(it) >= r.a - 0.5 && startOf(it) < r.b - 0.5);
  function shiftItem(it, dt) { if (it.type === 'part') it.tick = Math.max(0, Math.round(it.tick + dt)); else moveObj(it.obj, Math.round(dt)); }
  function renderRange() {
    const r = ed.range;
    $('#rangeInfo').textContent = r
      ? `範囲：${countLabel(r.a)} から ${Math.round((r.b - r.a) / (dd().k * TPB) * 100) / 100}カウント・${itemsIn(r).length}個`
      : ed.clip ? `コピー中：${Math.round(ed.clip.len / (dd().k * TPB) * 100) / 100}カウント・${ed.clip.items.length}個。再生位置に貼り付けます。`
        : '目盛りをドラッグすると範囲を選べます。';
    document.querySelectorAll('[data-r]').forEach((b) => {
      const a = b.dataset.r;
      b.disabled = a.startsWith('paste') ? !ed.clip : !ed.range && !ed.sel;
    });
  }
  // what to copy: the range, else the selected item
  function copySource() {
    if (ed.range) return { from: ed.range.a, len: ed.range.b - ed.range.a, items: itemsIn(ed.range) };
    const it = ed.sel && findItem(ed.sel);
    return it ? { from: startOf(it), len: Math.max(dd().k * TPB, endOf(it) - startOf(it)), items: [it] } : null;
  }
  function copyRange(cut) {
    const src = copySource();
    if (!src || !src.items.length) { setStatus('コピーするものがありません。'); return; }
    ed.clip = { len: src.len, items: src.items.map((it) => { const c = clone(it); shiftItem(c, -src.from); return c; }) };
    if (cut) edit('切り取り', () => { const gone = new Set(src.items); dd().items = dd().items.filter((x) => !gone.has(x)); ed.sel = null; });
    setStatus(`${src.items.length}個を${cut ? '切り取り' : 'コピーし'}ました。`);
    renderRange();
  }
  function pasteClip(mirror) {
    if (!ed.clip) return;
    const at = snapTick(tickOfSec(songTime()), dd().k);
    const add = ed.clip.items.map((it) => {
      const c = clone(it); c.id = newId(); shiftItem(c, at);
      if (mirror) { if (c.type === 'part') { if (c.step.mirror) delete c.step.mirror; else c.step.mirror = true; } else mirrorObj(c.obj); }
      return c;
    });
    edit('貼り付け', () => { dd().items.push(...add); ed.sel = null; ed.range = { a: at, b: Math.round(at + ed.clip.len) }; });
    P.cursor = secOf(at + ed.clip.len); keepInView(at, at + ed.clip.len);
    renderRange(); drawAll();
    setStatus(`${add.length}個を${mirror ? '左右逆で' : ''}貼り付けました。`);
  }
  function deleteRange() {
    if (!ed.range) return removeSel();
    const gone = new Set(itemsIn(ed.range));
    if (!gone.size) return;
    edit('範囲を消す', () => { dd().items = dd().items.filter((x) => !gone.has(x)); ed.sel = null; });
    setStatus(`範囲の ${gone.size}個を消しました。`);
    renderRange();
  }
  document.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => {
    const a = b.dataset.r;
    if (a === 'copy') copyRange(false);
    if (a === 'cut') copyRange(true);
    if (a === 'paste') pasteClip(false);
    if (a === 'pasteMirror') pasteClip(true);
    if (a === 'del') { if (ed.sel) removeSel(); else deleteRange(); }
  }));

  // ---- the front view: choose, move and place notes --------------------------------------
  const tool = () => document.querySelector('input[name=tool]:checked').value;
  function viewPoint(e) {
    const r = view.getBoundingClientRect(), sc = view.width / r.width, U = view.width / 20;
    return { x: ((e.clientX - r.left) * sc - view.width / 2) / U, y: (view.width / 2 + U - (e.clientY - r.top) * sc) / U };
  }
  const snapG = (v, fine) => (fine ? Math.round(v * 20) / 20 : Math.round(v * 4) / 4);
  let vdrag = null;
  view.addEventListener('pointerdown', (e) => {
    if (!ed.project) return;
    if (P.src) stopPlay();
    const g = viewPoint(e), t = tool();
    if (t !== 'select') { placeNote(t, snapG(g.x, e.altKey), snapG(g.y, e.altKey)); return; }
    // the nearest note drawn now (the next moment), the selected item's first
    const T = songTime(), c = compute(ed.diff);
    let best = null, bd = 1.3;
    for (const o of c.view.data) {
      if (o.wall || o.t < T - 0.05 || o.t > T + 1.2) continue;
      const d = Math.hypot(o.x - g.x, o.y - g.y) - (c.owner.get(o.src).id === ed.sel ? 0.3 : 0);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) { ed.sel = null; renderInspector(); drawAll(); return; }
    const it = c.owner.get(best.src);
    ed.sel = it.id; renderInspector(); drawAll();
    if (it.type !== 'obj') { setStatus('パーツの中のノーツは、「ばらす」を押すと1つずつ動かせます。'); return; }
    view.setPointerCapture(e.pointerId);
    vdrag = { it, g0: g, orig: clone(it.obj), base: snapshot(), moved: false };
  });
  view.addEventListener('pointermove', (e) => {
    if (!vdrag) return;
    const g = viewPoint(e), dx = g.x - vdrag.g0.x, dy = g.y - vdrag.g0.y;
    if (!vdrag.moved && Math.hypot(dx, dy) < 0.15) return;
    vdrag.moved = true;
    const o = clone(vdrag.orig), nx = snapG(o.head.x + dx, e.altKey), ny = snapG(o.head.y + dy, e.altKey);
    moveXY(o, nx - o.head.x, ny - o.head.y);
    vdrag.it.obj = o;
    ed.cache = null; drawAll();
  });
  view.addEventListener('pointerup', () => {
    if (!vdrag) return;
    if (vdrag.moved) changedFrom(vdrag.base, '移動');
    vdrag = null;
  });
  function moveXY(o, dx, dy) {
    o.head.x += dx; o.head.y += dy;
    if (o.nodes) for (const n of o.nodes) { n.x += dx; n.y += dy; }
  }
  // a note of the hand at the play position (on the count grid)
  function placeNote(hand, x, y) {
    const k = dd().k, tick = snapTick(tickOfSec(songTime()), k);
    const it = { id: newId(), type: 'obj', obj: { hand, head: { tick, x, y }, nodes: null } };
    edit('ノーツを置く', () => { dd().items.push(it); ed.sel = it.id; });
    if ($('#placeNext').checked) {
      const sn = +$('#snap').value || 1;
      P.cursor = secOf(tick + sn * k * TPB) - 0.02;
      keepInView(tick, tick + 2 * k * TPB); drawAll();
    }
  }
  $('#wallKind').innerHTML = ['crouch', 'right', 'left', 'angle_right', 'center', 'angle_left'].map((w) => `<option value="${w}">${V.WALL_NAMES[w] || w}</option>`).join('');
  $('#btnWall').addEventListener('click', () => {
    if (!ed.project) return;
    const tick = snapTick(tickOfSec(songTime()), dd().k);
    const it = { id: newId(), type: 'obj', obj: { wall: $('#wallKind').value, tick } };
    edit('壁を置く', () => { dd().items.push(it); ed.sel = it.id; });
  });

  document.addEventListener('keydown', (e) => {
    if (!ed.project || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !/checkbox|radio/.test(document.activeElement.type)) return;
    if (e.key === ' ') { e.preventDefault(); P.src ? stopPlay() : play(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); copyRange(false); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') { e.preventDefault(); copyRange(true); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteClip(e.shiftKey); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ed.sel ? removeSel() : deleteRange(); return; }
    // a note of its own: Shift + arrows move it on the front (a quarter grid unit, Alt finer)
    const selIt = ed.sel && findItem(ed.sel);
    if (e.shiftKey && selIt && selIt.type === 'obj' && !selIt.obj.wall && /^Arrow/.test(e.key)) {
      e.preventDefault();
      const st = e.altKey ? 0.05 : 0.25, d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
      edit('移動', () => moveXY(selIt.obj, d[0], d[1]));
      return;
    }
    if (e.key.toLowerCase() === 'm' && !e.ctrlKey) { mirrorSel(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (ed.sel) nudgeSel(dir);
      else seek(Math.max(0, secOf(tickOfSec(songTime()) + dir * dd().k * TPB)));
    }
    if (e.key === 'Escape') { ed.sel = null; ed.range = null; renderRange(); renderInspector(); drawAll(); }
  });

  // ---- playback ---------------------------------------------------------------------------
  const P = { ac: null, src: null, cursor: 0, raf: 0, rate: 1 };      // src: SlowPlay.start, rate: how fast
  function ensureAC() { if (!P.ac) P.ac = new (window.AudioContext || window.webkitAudioContext)(); return P.ac; }
  function songTime() { return P.src ? P.src.time() : P.cursor; }
  function play(from = P.cursor) {
    if (!ed.buffer) { setStatus('曲がないため再生できません。'); return; }
    stopPlay(true);
    const ac = ensureAC();
    const s = P.src = window.SlowPlay.start(ac, ed.buffer, { from, rate: P.rate, onended: () => { if (P.src === s) { P.src = null; P.cursor = 0; $('#btnPlay').textContent = '再生'; drawAll(); } } });
    $('#btnPlay').textContent = '停止';
    loop();
  }
  function stopPlay(keep) {
    if (P.src) { const s = P.src; P.src = null; if (!keep) P.cursor = s.time(); s.stop(); }
    $('#btnPlay').textContent = '再生';
  }
  function seek(t) { P.cursor = Math.max(0, t); if (P.src) play(P.cursor); else { if ($('#insFit').checked && !ed.sel) renderPalette(); drawAll(); } }
  $('#btnPlay').addEventListener('click', () => (P.src ? stopPlay() : play()));
  $('#showTop').addEventListener('change', () => { $('#topbox').hidden = !$('#showTop').checked; drawFront(); });
  $('#rate').innerHTML = window.SlowPlay.options();
  $('#rate').addEventListener('change', (e) => { const t = songTime(); P.rate = +e.target.value; e.target.blur(); if (P.src) play(t); });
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
      const built = await buildMap();
      if (!built) { setStatus('ノーツのある難易度がありません。'); return; }
      const name = download(built.zip, `${built.title}.synth`);
      setStatus(`${name} を書き出しました：${built.diffs.join('・')}`);
    } catch (err) {
      setStatus(`書き出せませんでした：${err.message}`);
    } finally { delete btn.dataset.busy; }
  });
  // the map itself: { meta, difficulties }, or null when no difficulty has a note
  function mapParts() {
    const p = ed.project, difficulties = {};
    for (const d of DIFFS) {
      const objs = compute(d).objects;
      if (objs.some((o) => !o.wall)) difficulties[d] = timeMap().toFile(objs.slice().sort((a, b) => tickOfObj(a) - tickOfObj(b)));
    }
    if (!Object.keys(difficulties).length) return null;
    return { meta: { name: (p.title || '').trim() || 'Dance Map', artist: (p.artist || '').trim() || 'Unknown', mapper: (p.mapper || '').trim(), bpm: p.bpm }, difficulties };
  }
  // as a .synth: { zip, title, diffs } or null
  async function buildMap() {
    const parts = mapParts();
    if (!parts) return null;
    const { meta, difficulties } = parts, title = meta.name;
    const song = await songAudio();
    const cover = await window.CoverArt.toPng(ed.project.cover, title);
    Object.assign(meta, { audioName: 'song.ogg', audioRate: song.rate, audioChannels: song.channels, coverName: 'cover.png', coverBase64: base64(cover) });
    const zip = W.buildSynth({ meta, difficulties, audio: song.bytes, cover, durationSeconds: ed.buffer ? ed.buffer.duration : songLen() });
    return { zip, title, diffs: Object.keys(difficulties) };
  }
  // for other people: without the song and its jacket (src/share-map.js)
  window.ShareMap.button($('#btnShare'), {
    note: $('#shareNote'), copy: $('#btnShareText'), out: $('#shareOut'), status: (text) => setStatus(text),
    build: () => {
      if (!ed.project) return null;
      if (!ed.buffer) throw new Error('曲が入っていません');
      const parts = mapParts();
      return parts && Object.assign(parts, { audio: ed.buffer });
    },
  });
  // straight to the headset (src/quest-send.js); the header line says what to do there
  if (!window.QuestSend.supported()) $('#btnQuest').parentElement.style.display = 'none';
  else window.QuestSend.button($('#btnQuest'), { ready: () => !!ed.project, build: buildMap, status: () => {}, note: $('#status') });

  // the small box closes on a click beside it, or Esc
  document.addEventListener('pointerdown', (e) => { const m = $('#shareMenu'); if (m.open && !m.contains(e.target) && !e.target.closest('#helpPop')) m.open = false; });
  $('#shareMenu').addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('#shareMenu').open = false; $('#shareMenu summary').focus(); } });

  // ---- start ------------------------------------------------------------------------------
  window.DanceEditor = ed;   // for checking from the browser console
  (async () => {
    try {
      const p = await Store.load('current');
      $('#btnResume').hidden = !p; $('#noResume').hidden = !!p;
      if (p && (p.handoff || new URLSearchParams(location.search).has('resume'))) await resume();
      else if (p) $('#btnResume').textContent = `「${p.title || '無題'}」の続きを開く`;
    } catch (e) { setStatus(`ブラウザの保存領域が使えません：${e.message}`); }
  })();
})();
