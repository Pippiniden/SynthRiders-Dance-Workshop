/*
 * merge.html: puts the song the player has into a map that came without one (share-map.js).
 *
 * The screen follows from what is there: a map, a song, both, and how well they match. show()
 * draws all of it from `st`, so there is one place that says what is seen when.
 *
 * Times: t is the time in the map. The song has the same moment at t + offset().
 */
(function () {
  'use strict';
  const $ = (q) => document.querySelector(q), UI = window.DanceUI, Share = window.ShareMap, Print = window.SongPrint, V = window.DanceFrontView;
  const DIFFS = window.SynthWriter.DIFFICULTIES;
  const SAME_START = 0.005;           // s: closer than this the song goes in as it is
  const FINE_MAX = 60000;

  const st = {
    chart: null,                      // { name, file: ShareMap.open(), own: AudioBuffer of its own song or null }
    song: null,                       // { name, ext, bytes, buffer, print, art }
    match: null, manual: false, fine: 0, busy: '', error: null, diff: null, done: false, made: null,
  };
  let work = 0;                       // the newest reading; an older one that ends late is dropped

  let ac = null;
  const audio = () => (ac = ac || new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 44100 }));
  const decode = async (bytes) => new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes.slice().buffer);
  const length = (s) => { const n = Math.round(s); return n < 60 ? `${n}秒` : `${Math.floor(n / 60)}分${n % 60}秒`; };
  const offset = () => (st.match ? st.match.lag : 0) - st.fine / 1000;
  const both = () => !!(st.chart && st.song);
  const usable = () => both() && !st.busy && (st.manual || (st.match && st.match.kind !== 'other'));

  // ---- reading the files -----------------------------------------------------------------
  function progress(p) { $('#barBox').hidden = p == null; $('#prog').style.width = `${Math.round((p || 0) * 100)}%`; }
  async function take(list) {
    const isMap = (f) => /\.(synth|zip)$/i.test(f.name), maps = list.filter(isMap), songs = list.filter((f) => !isMap(f));
    if (maps.length > 1 || songs.length > 1) { st.error = '譜面と曲は1つずつ入れてください。'; show(); return; }
    if (maps[0]) await takeChart(maps[0].name, new Uint8Array(await maps[0].arrayBuffer()));
    if (songs[0]) await takeSong(songs[0].name, new Uint8Array(await songs[0].arrayBuffer()));
  }
  function fresh() { stop(); st.match = null; st.manual = false; st.fine = 0; st.error = null; st.done = false; st.made = null; UI.message($('#outMsg'), ''); }

  // ---- undo and redo: which files are in, and how they were fitted together --------------------
  const hist = { undo: [], redo: [] };
  const KEPT = ['chart', 'song', 'match', 'manual', 'fine', 'diff', 'done', 'made'];
  const picture = () => Object.fromEntries(KEPT.map((k) => [k, st[k]]));
  // was: how it was before; file: a file was changed (songs are large, only the last few stay)
  function changedFrom(was, name, file) {
    hist.undo.push({ was, name, file }); hist.redo = [];
    while (hist.undo.filter((e) => e.file).length > 3) hist.undo.splice(0, hist.undo.findIndex((e) => e.file) + 1);
    showHist();
  }
  const lastName = (list) => (list.length ? list[list.length - 1].name : '');
  function showHist() { document.querySelector('.history').hidden = !(hist.undo.length || hist.redo.length); histButtons(lastName(hist.undo), lastName(hist.redo)); }
  function travel(from, to, done) {
    const e = hist[from].pop(); if (!e) return;
    hist[to].push(Object.assign({}, e, { was: picture() }));
    const t = now(); work++; stop(true);
    Object.assign(st, e.was, { busy: '', error: null }); progress(null); UI.message($('#outMsg'), '');
    if (st.chart) prepare();
    P.cursor = Math.max(0, t); show(); showHist(); say(`「${e.name}」を${done}。`);
  }
  const say = UI.status($('#status'));
  const histButtons = UI.history(() => travel('undo', 'redo', '元に戻しました'), () => travel('redo', 'undo', 'やり直しました'));

  async function takeChart(name, bytes) {
    const was = st.before || picture(), me = ++work; st.before = was; fresh(); st.busy = '譜面を読み込み中…'; show();
    try {
      const file = await Share.open(bytes);
      if (me !== work) return;
      st.chart = { name, file }; changedFrom(was, '譜面を選ぶ', true); st.before = null;
      const has = DIFFS.filter((d) => file.map.difficulties[d]);
      st.diff = has.includes(st.diff) ? st.diff : has.includes('Normal') ? 'Normal' : has[0];
      prepare();
    } catch (e) {
      if (me !== work) return;
      Object.assign(st, was, { busy: '', before: null });          // what was there stays
      st.error = /dance-work/.test(name) ? 'エディタの作業ファイルです。「譜面エディタ」で開いてください。' : `譜面を読み込めませんでした：${e.message}`;
      show(); return;
    }
    st.busy = ''; await compare(me);
  }
  async function takeSong(name, bytes) {
    const was = st.before || picture(), me = ++work; st.before = was; fresh(); st.busy = '曲を読み込み中…'; show();
    try {
      const buffer = await decode(bytes);
      const print = await Print.make(buffer, { onProgress: progress });
      if (me !== work) return;
      st.song = { name, ext: (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase(), bytes, buffer, print, art: window.CoverArt.fromAudio(bytes) }; changedFrom(was, '曲を選ぶ', true); st.before = null;
    } catch (e) {
      if (me !== work) return;
      Object.assign(st, was, { busy: '', before: null }); st.error = '曲を読み込めませんでした。対応していない形式か、壊れたファイルです。';
      progress(null); show(); return;
    }
    st.busy = ''; await compare(me);
  }
  async function compare(me) {
    if (both()) {
      st.busy = '曲と譜面を照合中…'; show();
      const f = st.chart.file;
      await new Promise((r) => setTimeout(r, 30));      // let the message be seen
      // a map that has its song: compare with that one
      if (!f.print && !f.bare && !st.chart.tried) {
        st.chart.tried = true;
        try { const own = await decode(f.map.audio.bytes); f.print = await Print.make(own, { onProgress: progress }); f.seconds = own.duration; } catch (e) { /* by ear then */ }
      }
      if (me !== work) return;
      st.match = f.print ? Print.match(f.print, st.song.print) : null;
      if (!st.match) st.manual = true;
      st.busy = '';
    }
    progress(null); show();
    if (usable()) cue(spots().find((s) => s.first).at);
  }

  // ---- what is seen ------------------------------------------------------------------------
  // the first stretch of the map that is not in the song: { from, to } or null
  function gap() {
    const p = st.match ? st.match.parts : [], i = p.findIndex((x) => x.state === 'off' || x.state === 'missing');
    if (i < 0) return null;
    let j = i;
    while (j + 1 < p.length && p[j + 1].state !== 'fit') j++;
    return { from: p[i].from, to: p[j].to, last: j === p.length - 1, missing: p.slice(i, j + 1).every((x) => x.state !== 'off') };
  }
  function verdict() {
    if (st.error) return [st.error, 'err'];
    if (st.busy) return [st.busy, 'busy'];
    if (!st.chart && !st.song) return ['譜面と曲をまとめてドロップしても開きます。', ''];
    if (!st.song) return [st.chart.file.bare ? `「${st.chart.file.title}」の曲を選んでください。` : 'この譜面には曲が入っています。別の音源に替える場合は、曲を選んでください。', ''];
    if (!st.chart) return ['もらった .synth ファイルを選んでください。', ''];
    if (st.manual) return [`${st.chart.file.print ? '' : 'この譜面には照合用の情報がありません。'}再生して聴きながら、「ずれの微調整」で合わせてください。`, 'warn'];
    const { kind, lag } = st.match, moved = Math.abs(lag) < SAME_START ? '' : `始まりの ${Math.abs(lag).toFixed(2)}秒のずれを補正しました。`;
    if (kind === 'same') return [`同じ曲です。${moved}`, 'ok'];
    if (kind === 'other') return [`譜面の曲と一致しません。曲名${st.chart.file.note ? 'とメモ' : ''}を確認し、別のファイルを選んでください。`, 'err'];
    const g = gap();
    if (g.missing && g.last) return [`同じ曲ですが、${UI.time(g.from)} で終わっています。その先は無音のまま譜面が続きます。`, 'warn'];
    return [`${UI.time(g.from)}〜${UI.time(g.to)} が譜面の曲と一致しません。「合わない所」を再生して確かめてください。`, 'warn'];
  }
  function show() {
    const c = st.chart, s = st.song, ready = both(), use = usable();
    document.body.classList.toggle('ready', !!(c || s));
    $('#chartSlot').classList.toggle('full', !!c); $('#songSlot').classList.toggle('full', !!s);
    $('#chartName').textContent = c ? c.file.title : ''; $('#songName').textContent = s ? s.name : '';
    const n = c ? Object.keys(c.file.map.difficulties).length : 0;
    $('#chartInfo').textContent = c ? [c.file.artist && c.file.artist !== 'Unknown' ? c.file.artist : '', `難易度 ${n}つ`, c.file.seconds ? length(c.file.seconds) : ''].filter(Boolean).join('・') : '.synth のファイル';
    $('#songInfo').textContent = s ? length(s.buffer.duration) : c && c.file.seconds ? `長さ ${length(c.file.seconds)} 前後` : 'OGG・MP3・WAV など';
    const note = c ? c.file.note : ''; $('#chartMemo').hidden = !note; $('#chartMemo').textContent = note ? `メモ：${note}` : '';
    $('#chartPick').textContent = c ? '変える' : '譜面を選ぶ'; $('#songPick').textContent = s ? '変える' : '曲を選ぶ';
    // one main button at a time: the next thing to do
    $('#chartPick').className = `pick${c ? '' : ' primary'}`; $('#songPick').className = `pick${s || !c ? '' : ' primary'}`;
    const [text, kind] = verdict(); UI.message($('#result'), text, kind || ' ');
    $('#resultActs').hidden = !(ready && !st.busy && !st.manual && st.match && st.match.kind === 'other');
    $('#listenSec').hidden = $('#outSec').hidden = !use;
    document.querySelectorAll('.coarse').forEach((e) => { e.hidden = !st.manual; });
    if (!use) return;
    $('#fineOut').textContent = st.fine ? `曲を ${(Math.abs(st.fine) / 1000).toFixed(2)}秒${st.fine > 0 ? '遅く' : '早く'}` : '調整なし';
    $('#fineZero').disabled = !st.fine; $('#btnNext').hidden = !st.done;
    $('#btnPlay').className = st.match && st.match.kind === 'same' ? '' : 'primary';      // unsure: listening comes first
    $('#seek').max = end();
    const box = $('#diffs'); box.textContent = '';
    for (const d of DIFFS.filter((x) => c.file.map.difficulties[x])) {
      const l = document.createElement('label'), i = document.createElement('input');
      i.type = 'radio'; i.name = 'diff'; i.checked = d === st.diff; i.addEventListener('change', () => { st.diff = d; prepare(); draw(); });
      l.append(i, d); box.append(l);
    }
    const sp = $('#spots'); sp.textContent = '';
    for (const x of spots()) { const b = document.createElement('button'); b.textContent = `${x.name} ${UI.time(x.at)}`; b.addEventListener('click', () => { P.cursor = x.at; play(); }); sp.append(b); }
    draw();
  }

  // ---- listening ---------------------------------------------------------------------------
  let view = null, times = [];
  const P = { src: null, out: null, cursor: 0, raf: 0, timer: 0, next: 0, clicks: [] };
  function prepare() {
    const m = st.chart.file.map;
    view = V.prepare(m.difficulties[st.diff], m.meta.bpm);
    times = [...new Set(view.data.filter((o) => !o.wall).map((o) => Math.round(o.t * 1000) / 1000))].sort((a, b) => a - b);
  }
  const end = () => (times.length ? times[times.length - 1] + 2 : 1);
  // where to listen: the start, where most is going on, the end, and what did not fit
  function spots() {
    const heard = times.filter((t) => t + offset() < st.song.buffer.duration);      // a short song ends before the map
    if (!heard.length) return [{ name: '始まり', at: 0, first: true }];
    const first = Math.max(0, heard[0] - 2), last = Math.max(first, heard[heard.length - 1] - 10);
    let busy = first, most = 0;
    for (const t of heard) { if (t < first + 8 || t > last - 4) continue; const n = heard.filter((x) => x >= t && x < t + 8).length; if (n > most) { most = n; busy = Math.max(0, t - 1); } }
    const g = st.match && st.match.kind === 'partly' ? gap() : null;
    return [{ name: '始まり', at: first }, { name: 'ノーツが多い所', at: busy, first: true }, { name: '終わり', at: last }, ...(g ? [{ name: g.missing && g.last ? '曲が終わる所' : '合わない所', at: Math.max(0, g.from - 3) }] : [])];
  }
  const now = () => (P.src ? P.src.time() - offset() : P.cursor);
  function play() {
    stop(true);
    const ctx = audio(), buf = st.song.buffer, from = Math.max(0, P.cursor + offset());
    if (ctx.state === 'suspended') ctx.resume();
    if (from >= buf.duration - 0.05) { P.cursor = 0; draw(); return; }
    P.out = ctx.createGain(); P.out.connect(ctx.destination); level();
    const s = P.src = window.SlowPlay.start(ctx, buf, { from, rate: 1, out: P.out, onended: () => { if (P.src === s) { stop(true); P.cursor = 0; draw(); } } });
    P.next = times.findIndex((t) => t + offset() >= from - 0.001);
    P.timer = setInterval(clicks, 100); clicks();
    $('#btnPlay').textContent = '停止';
    const step = () => { draw(); if (P.src) P.raf = requestAnimationFrame(step); };
    step();
  }
  function stop(keep) {
    if (P.src) { const s = P.src; if (!keep) P.cursor = Math.max(0, now()); P.src = null; s.stop(); }
    clearInterval(P.timer); cancelAnimationFrame(P.raf);
    for (const c of P.clicks) { try { c.stop(); } catch (e) { /* over */ } }
    P.clicks = []; $('#btnPlay').textContent = '再生';
  }
  const level = () => { if (P.out) P.out.gain.value = $('#click').checked ? 0.5 : 1; };
  // the notes of the next moment, on the clock of the sound
  function clicks() {
    if (!P.src || P.next < 0) return;
    const ctx = audio();
    for (; P.next < times.length; P.next++) {
      const when = P.src.at(times[P.next] + offset());
      if (when > ctx.currentTime + 0.4) break;
      if (when < ctx.currentTime || !$('#click').checked) continue;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 1500; g.gain.setValueAtTime(0.35, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.04);
      o.connect(g).connect(ctx.destination); o.start(when); o.stop(when + 0.05); P.clicks.push(o);
      o.onended = () => { P.clicks = P.clicks.filter((x) => x !== o); };
    }
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const colors = { R: css('--right'), L: css('--left'), B: css('--both') };
  function draw() {
    if (!view || $('#listenSec').hidden) return;
    const t = now();
    V.draw($('#view'), view, { T: t, limits: window.DanceLayout.REACH_DEFAULTS, eye: null, mannequin: true, groove: null, colors });
    if (document.activeElement !== $('#seek') || P.src) $('#seek').value = t;
    $('#clock').textContent = `${UI.time(t)} / ${UI.time(end())}`;
  }
  function cue(t) { P.cursor = t; draw(); }

  $('#btnPlay').addEventListener('click', () => { if (P.src) { stop(); draw(); } else play(); });
  $('#seek').addEventListener('input', (e) => { P.cursor = +e.target.value; if (P.src) play(); else draw(); });
  $('#click').addEventListener('change', level);
  const nudge = (ms) => {
    const t = now(), on = !!P.src;
    changedFrom(picture(), 'ずれの微調整');
    st.fine = Math.max(-FINE_MAX, Math.min(FINE_MAX, ms)); st.done = false; st.made = null; UI.message($('#outMsg'), '');
    stop(true); P.cursor = t; show();
    if (on) play();
  };
  document.querySelectorAll('[data-ms]').forEach((b) => b.addEventListener('click', () => nudge(st.fine + +b.dataset.ms)));
  $('#fineZero').addEventListener('click', () => nudge(0));
  $('#btnManual').addEventListener('click', () => { changedFrom(picture(), '手動で合わせる'); st.manual = true; st.match = null; show(); cue(spots()[0].at); $('#btnPlay').focus(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || $('#listenSec').hidden || /^(BUTTON|INPUT|A)$/.test(e.target.tagName)) return;
    e.preventDefault(); $('#btnPlay').click();
  });

  // ---- the map with its song -----------------------------------------------------------------
  async function build() {
    if (st.made) return st.made;
    const f = st.chart.file, s = st.song, lag = offset(), info = window.OggEncode.info(s.bytes);
    let song;
    if (info && Math.abs(lag) < SAME_START && s.buffer.duration >= end() - 2) song = Object.assign({ bytes: s.bytes, seconds: s.buffer.duration }, info);
    else {
      const moved = Share.shifted(s.buffer, lag, end());
      const bytes = await window.OggEncode.encode(moved, { onProgress: progress });
      song = { bytes, rate: moved.sampleRate, channels: moved.channels.length, seconds: moved.channels[0].length / moved.sampleRate };
    }
    const cover = await window.CoverArt.toPng(!f.bare && f.map.cover ? f.map.cover : s.art, f.title);
    progress(null);
    return (st.made = { zip: Share.join(f, { audio: song, cover }), title: f.title });
  }
  const finished = () => { st.done = true; $('#btnNext').hidden = false; };
  let saving = false;
  $('#btnSave').addEventListener('click', async () => {
    if (saving) return;
    saving = true;
    try {
      UI.message($('#outMsg'), '曲を入れています…', 'busy');
      const made = await build(), name = Share.save(made.zip, `${made.title}.synth`);
      UI.message($('#outMsg'), `${name} を書き出しました。Quest の SynthRidersUC/CustomSongs に入れると遊べます。`, 'ok'); finished();
    } catch (e) { UI.message($('#outMsg'), `書き出せませんでした：${e.message}`, 'err'); } finally { saving = false; progress(null); }
  });
  if (window.QuestSend.supported()) {
    window.QuestSend.button($('#btnQuest'), { ready: usable, build, note: $('#outMsg'), status: (text, p) => { progress(p < 1 ? p : null); if (text === 'Quest に送りました。') finished(); } });
  } else { $('#btnQuest').hidden = true; $('#btnSave').classList.add('primary'); }
  $('#btnNext').addEventListener('click', () => { changedFrom(picture(), '次の譜面を合わせる', true); work++; fresh(); st.chart = st.song = null; show(); $('#chartPick').focus(); });

  // ---- start -----------------------------------------------------------------------------------
  for (const k of ['chart', 'song']) {
    $(`#${k}Pick`).addEventListener('click', () => $(`#${k}File`).click());
    $(`#${k}File`).addEventListener('change', (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (f) f.arrayBuffer().then((b) => (k === 'chart' ? takeChart : takeSong)(f.name, new Uint8Array(b)));
    });
  }
  UI.files(take);
  show();
  window.DanceMerge = { st, build, offset };     // for checking from the browser console

  // a map dropped on another page of ours, or (for testing) ?chart=<url>&song=<url> on this server
  (async () => {
    const q = new URLSearchParams(location.search);
    if (q.has('handed')) {
      history.replaceState(null, '', location.pathname);
      const h = await window.ProjectStore.load('merge-chart');
      if (h) { await window.ProjectStore.remove('merge-chart'); await takeChart(h.name, new Uint8Array(h.bytes)); }
    }
    const get = async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer()), base = (u) => u.split('/').pop();
    if (q.get('chart')) await takeChart(base(q.get('chart')), await get(q.get('chart')));
    if (q.get('song')) await takeSong(base(q.get('song')), await get(q.get('song')));
  })();
})();
