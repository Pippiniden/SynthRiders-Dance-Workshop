/*
 * The main tool's screen: load a song, check the tempo, set reach / height / limits,
 * build one map per difficulty with DanceComposer, preview it and export a .synth.
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, W = window.SynthWriter, L = window.DanceLayout;
  const C = window.DanceComposer, S = window.SongAnalysis, K = window.DanceCalibration, M = window.DanceMannequin;
  const $ = (s) => document.querySelector(s);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  const state = {
    file: null,            // { name, bytes, ext }
    cover: null,           // { song, pick, use: 'song' | 'pick' | 'drawn' }: the map's jacket
    an: null,              // { buffer, A, candidates, snd }
    tempo: { bpm: 120, phase: 0, nudge: 0, db: 'auto' },
    grid: null,            // SongAnalysis.beatGrid result
    seed: 1,
    results: {},           // difficulty -> { scale, notes, comp, objects, problems }
    tab: null,
    edits: {},             // difficulty -> parts swapped by hand: [{ start, si, steps, all }]
    open: null,            // the step whose swap list is shown: { pi, si }
    sections: { levels: [], repeats: [] },   // song parts set by hand (beats), see Composer opts.levels / repeats
    openSec: null,         // the phrase (start beat) whose section editor is shown
  };

  // ---- settings ------------------------------------------------------------------
  const sliders = {
    spread: (v) => `${v}%`, height: (v) => `${v}%`, lift: (v) => `${v > 0 ? '+' : ''}${v} cm`, eye: (v) => `${v} cm`, shoulderY: (v) => `${v > 0 ? '+' : ''}${v} cm`,
    side: (v) => `${v} cm`, top: (v) => `${v} cm`, bottom: (v) => `${v} cm`, diagUp: (v) => `${v} cm`, diagDown: (v) => `${v} cm`, opposite: (v) => `${v}%`,
    f_hit: (v) => (+v ? v : '出さない'), f_circle: (v) => (+v ? v : '出さない'), f_trace: (v) => (+v ? v : '出さない'),
    f_yellow: (v) => (+v ? v : '出さない'), f_walls: (v) => (+v ? v : '出さない'),
    minMove: (v) => `${v} cm`, quietDb: (v) => `${v} dB`, maxSpeed: (v) => `${(+v).toFixed(1)} m/秒`, nudge: (v) => `${v > 0 ? '+' : ''}${v} ms`,
  };
  for (const id of Object.keys(sliders)) {
    const el = $('#' + id), out = $('#' + id + 'Out');
    const show = () => { out.textContent = sliders[id](el.value); };
    show();
    el.addEventListener('input', () => { show(); id === 'nudge' ? onTempoChange() : schedule(); });
  }
  // per-difficulty amount and speed
  const DIFF_ON = { Easy: true, Normal: true, Hard: true, Expert: false, Master: false };
  const opt = (v, text, sel) => `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}>${text}</option>`;
  for (const d of C.DIFFICULTIES) {
    const def = C.DEFAULTS[d], tr = document.createElement('tr');
    tr.dataset.row = d;
    tr.innerHTML = `<td><label class="chip"><input type="checkbox" data-diff="${d}"${DIFF_ON[d] ? ' checked' : ''}>${d}</label></td>` +
      `<td><select data-k="countStep">${opt('auto', '自動', def.countStep)}${opt(1, '1拍', def.countStep)}${opt('quiet2', '静かな所だけ2拍', def.countStep)}${opt('loud1', '盛り上がりだけ1拍', def.countStep)}${opt(2, '2拍', def.countStep)}${opt('loudHalf', '盛り上がりは半拍', def.countStep)}</select> <span class="hint" data-auto></span></td>` +
      `<td><select data-k="phraseRest">${opt(0, 'なし', def.phraseRest)}${opt(1, '1カウント', def.phraseRest)}${opt(2, '2カウント', def.phraseRest)}${opt(4, '4カウント', def.phraseRest)}</select></td>` +
      `<td><select data-k="maxHandSpeed">${[2, 3, 4, 5, 6].map((v) => opt(v, v + ' m/秒', def.maxHandSpeed)).join('')}</select></td>` +
      `<td><select data-k="maxLevel">${[1, 2, 3, 4].map((v) => opt(v, `レベル${v}まで`, C.LEVEL_CAP[d])).join('')}</select></td>` +
      `<td class="num" data-nps>—</td>`;
    $('#diffRows').appendChild(tr);
    tr.querySelectorAll('select').forEach((el) => el.addEventListener('change', schedule));
  }
  const perDiff = (d) => {
    const tr = document.querySelector(`[data-row="${d}"]`), get = (k) => tr.querySelector(`[data-k="${k}"]`).value;
    const cs = get('countStep');
    return { countStep: cs === 'auto' || C.MIXED[cs] != null ? cs : +cs, phraseRest: +get('phraseRest'), maxHandSpeed: +get('maxHandSpeed'), maxLevel: +get('maxLevel') };
  };
  // The numbers counted in the measuring maps (src/calibration.js) or the reach trial
  // (trial 10, the steps of tools/make-trial.js REACH_DIRS) -> the settings in cm.
  const TRIAL10_STEPS = {
    side: [60, 75, 90, 105, 120, 135], diagUp: [50, 65, 80, 95, 110, 125], top: [30, 45, 60, 75, 90, 105],
    diagDown: [40, 55, 70, 85, 100, 115], bottom: [30, 45, 60, 75, 90, 105],
  };
  const EYE_DEFAULT = 27;                         // cm: L.HEAD.y, provisional
  const fromTrial10 = () => $('#reachSource').value === 'trial10';
  // the steps of a select: the eye from the eye check, the rest from the chosen reach map
  const reachSteps = (id) => (id === 'eye' ? K.sectionIndex.eye.steps : fromTrial10() ? TRIAL10_STEPS[id] : K.sectionIndex[id].steps);
  // the choices of a select, { cm, label }: each step, and for the measuring maps also the
  // point halfway between two steps ("between fa and sol"), which still fits the sliders'
  // steps (the reach steps are 10cm apart and the sliders move by 5cm). Trial 10's steps
  // are 15cm apart, so it has no halves.
  const reachChoices = (id) => {
    const steps = reachSteps(id);
    if (!steps) return null;
    const own = steps === K.sectionIndex[id].steps, out = [];
    steps.forEach((v, i) => {
      out.push({ cm: v, label: `${i + 1}番目${own ? `・${K.SOLFA[i]}` : ''}（${v}cm）` });
      if (own && i + 1 < steps.length) {
        const mid = (v + steps[i + 1]) / 2;
        out.push({ cm: mid, label: `${i + 1}.5番目・${K.SOLFA[i]}と${K.SOLFA[i + 1]}の間（${mid}cm）` });
      }
    });
    return out;
  };
  const reachSyncs = [];
  for (const id of K.MEASURE.map((s) => s.id).concat('eye')) {
    const sel = document.querySelector(`[data-reach="${id}"]`), el = $('#' + id);
    const sync = () => { const c = (reachChoices(id) || []).find((c) => c.cm === +el.value); sel.value = c ? String(c.cm) : ''; };
    const fill = () => {
      const choices = reachChoices(id);
      sel.disabled = !choices;
      sel.innerHTML = '<option value="">—</option>' + (choices || []).map((c) =>
        `<option value="${c.cm}">${c.label}</option>`).join('');
      sync();
    };
    reachSyncs.push(fill);
    el.addEventListener('input', sync);
    sel.addEventListener('change', () => {
      if (!sel.value) return;
      el.value = sel.value; el.dispatchEvent(new Event('input'));
    });
  }
  reachSyncs.forEach((f) => f());
  $('#reachSource').addEventListener('change', () => reachSyncs.forEach((f) => f()));
  // the shoulder and arm that follow from the limits (DanceLayout.shoulderOf)
  const showShoulder = () => {
    const lim = {};
    for (const id of ['side', 'top', 'bottom', 'diagUp', 'shoulderY']) lim[id] = +$('#' + id).value;
    const sh = L.shoulderOf(lim);
    $('#shoulderOut').textContent = `今の値では、肩は体の中心から左右に ${Math.round(sh.x)}cm・高さ ${sh.y > 0 ? '+' : ''}${Math.round(sh.y)}cm、腕は ${Math.round(sh.r)}cm です。`;
  };
  for (const id of ['side', 'top', 'bottom', 'diagUp', 'shoulderY']) $('#' + id).addEventListener('input', showShoulder);
  showShoulder();
  // "fit": the limits, shoulder, size and shift from the counted numbers
  $('#btnFit').addEventListener('click', () => {
    const values = {}, current = {};
    for (const s of K.MEASURE) {
      const v = document.querySelector(`[data-reach="${s.id}"]`).value;
      if (v) values[s.id] = +v;
      current[s.id] = +$('#' + s.id).value;
    }
    // the eye (its own map): measured when the slider was moved from the provisional value
    if (+$('#eye').value !== EYE_DEFAULT) values.eye = +$('#eye').value;
    if (!Object.keys(values).length) { $('#fitOut').textContent = '番号を選んでください。'; return; }
    const f = K.fit(values, current);
    const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input')); };
    if (f.guessed.eye) set('eye', f.eye);
    for (const [id, v] of Object.entries(f.limits)) set(id, v);
    set('spread', f.adjust.spread); set('height', f.adjust.height); set('lift', f.adjust.lift);
    if (f.limits.shoulderY != null && (values.shoulderY != null || f.guessed.shoulderY)) { $('#shoulderFit').checked = true; $('#shoulderFit').dispatchEvent(new Event('change', { bubbles: true })); }
    $('#fitOut').textContent = `広さ ${f.adjust.spread}%・縦の広さ ${f.adjust.height}%・高さ ${f.adjust.lift > 0 ? '+' : ''}${f.adjust.lift}cm にしました。` +
      (f.notes.length ? ' ' + f.notes.join('。') + '。' : '');
  });
  // Synth Riders shows little Japanese and garbles brackets such as 【】: ask for English
  const checkAscii = () => {
    const bad = ['#title', '#artist', '#mapper'].some((q) => /[^\x20-\x7e]/.test($(q).value));
    $('#asciiWarn').hidden = !bad;
  };
  for (const q of ['#title', '#artist', '#mapper']) $(q).addEventListener('input', checkAscii);
  const settings = () => ({
    diffs: [...document.querySelectorAll('[data-diff]')].filter((c) => c.checked).map((c) => c.dataset.diff),
    adjust: { spread: $('#spread').value / 100, height: $('#height').value / 100, lift: +$('#lift').value, shoulder: $('#shoulderFit').checked ? +$('#shoulderY').value : null },
    eye: +$('#eye').value,
    limits: { side: +$('#side').value, top: +$('#top').value, bottom: +$('#bottom').value, diagUp: +$('#diagUp').value, diagDown: +$('#diagDown').value, opposite: +$('#opposite').value, shoulderY: +$('#shoulderY').value },
    minMove: +$('#minMove').value, maxMoveSpeed: +$('#maxSpeed').value, walls: $('#walls').checked,
    quietDb: $('#quietAbs').checked ? +$('#quietDb').value : 0,
    freq: { hit: +$('#f_hit').value, circle: +$('#f_circle').value, trace: +$('#f_trace').value, yellow: +$('#f_yellow').value, walls: +$('#f_walls').value },
    exclude: [...state.off],
  });

  // ---- moves on / off ---------------------------------------------------------------------
  state.off = new Set();
  const MOVE_GROUPS = { hit: '突き出す系', circle: '回す系', trace: 'なぞる系' };
  const isYellowMove = (m) => D.expandPhrase({ steps: [{ move: m.id }] }).B.length > 0;
  function renderMoveList() {
    const box = $('#moves'); box.innerHTML = '';
    for (const [g, title] of Object.entries(MOVE_GROUPS)) {
      const ms = D.moves.filter((m) => m.group === g && !D.previewOnly(m) && !C.EXCLUDE.has(m.id));
      const div = document.createElement('div'); div.className = 'grp';
      div.innerHTML = `<b>${title}（${ms.length}）</b>`;
      for (const m of ms) {
        const lab = document.createElement('label');
        lab.dataset.move = m.id;
        lab.innerHTML = `<input type="checkbox"${state.off.has(m.id) ? '' : ' checked'}>${m.name}${m.set === 'onehand' ? ' ✋' : ''}${isYellowMove(m) ? ' ●' : ''} <span class="hint">Lv${m.level}</span> <span class="cnt" data-count="${m.id}"></span>`;
        lab.querySelector('input').addEventListener('change', (e) => {
          if (e.target.checked) state.off.delete(m.id); else state.off.add(m.id);
          $('#offCount').textContent = state.off.size; schedule();
        });
        div.appendChild(lab);
      }
      box.appendChild(div);
    }
    $('#offCount').textContent = state.off.size;
  }
  renderMoveList();
  $('#btnAllOn').addEventListener('click', () => { state.off.clear(); renderMoveList(); schedule(); });
  // the counts of the difficulty shown in the result
  function renderCounts(r) {
    const pool = new Set(r ? r.comp.pool : []);
    document.querySelectorAll('#moves [data-move]').forEach((lab) => {
      const id = lab.dataset.move;
      lab.classList.toggle('na', !!r && !pool.has(id) && !state.off.has(id));
      lab.querySelector('.cnt').textContent = r ? `${r.comp.counts[id] || 0}回` : '';
    });
  }
  document.querySelectorAll('[data-diff]').forEach((c) => c.addEventListener('change', () => { markRows(); schedule(); }));
  function markRows() {
    document.querySelectorAll('[data-row]').forEach((tr) => tr.classList.toggle('off', !tr.querySelector('[data-diff]').checked));
  }
  markRows();
  $('#walls').addEventListener('change', schedule);
  $('#shoulderFit').addEventListener('change', schedule);
  $('#quietAbs').addEventListener('change', () => { $('#quietDb').disabled = !$('#quietAbs').checked; schedule(); });
  $('#btnSeed').addEventListener('click', () => { state.seed++; state.edits = {}; $('#seedOut').textContent = state.seed; schedule(); });

  // ---- loading -----------------------------------------------------------------------
  const setStatus = (text, p) => { $('#status').textContent = text; if (p != null) $('#prog').style.width = `${(p * 100).toFixed(1)}%`; };
  $('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) await load(await f.arrayBuffer(), f.name);
  });

  async function load(bytes, name) {
    stopPlay();
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase();
    state.file = { name, bytes, ext };
    state.sections = { levels: [], repeats: [] }; state.openSec = null;
    $('#title').value = name.replace(/\.[^.]+$/, '');
    checkAscii();
    state.cover = { song: window.CoverArt.fromAudio(new Uint8Array(bytes)), pick: null, use: 'song' };
    if (!state.cover.song) state.cover.use = 'drawn';
    showCover();
    setStatus('曲を読み込んでいます…', 0);
    try {
      state.an = await S.analyzeFile(bytes, (p) => setStatus('曲を解析しています…', p));
    } catch (err) {
      setStatus(`読み込めませんでした（${err.message}）。別の形式のファイルを試してください。`, 0);
      return;
    }
    const info = audioInfo(new Uint8Array(bytes), ext, state.an.buffer);
    state.file.rate = info.rate; state.file.channels = info.channels;
    $('#fileInfo').textContent = `${name}（${mmss(state.an.buffer.duration)}、${info.rate} Hz）` +
      (ext === 'ogg' ? '' : '　※ 書き出すときに OGG に変換します');
    const c = state.an.candidates[0] || { bpm: 120, phase: 0 };
    state.tempo = { bpm: c.bpm, phase: c.phase, nudge: 0, db: 'auto' };
    $('#bpm').value = c.bpm; $('#nudge').value = 0; $('#nudgeOut').textContent = '+0 ms'; $('#downbeat').value = 'auto';
    renderCandidates();
    $('#tempoSec').hidden = $('#settingsSec').hidden = $('#resultSec').hidden = false;
    setStatus('解析しました。', 1);
    onTempoChange();
  }

  function renderCandidates() {
    const box = $('#cands'); box.innerHTML = '';
    for (const c of state.an.candidates.slice(0, 4)) {
      const b = document.createElement('button');
      b.textContent = `${c.bpm}`;
      b.title = 'この BPM にする';
      b.addEventListener('click', () => { state.tempo.bpm = c.bpm; state.tempo.phase = c.phase; $('#bpm').value = c.bpm; onTempoChange(); });
      box.appendChild(b);
    }
  }
  $('#bpm').addEventListener('change', () => {
    const bpm = +$('#bpm').value;
    if (!(bpm >= 40 && bpm <= 300) || !state.an) return;
    state.tempo.bpm = bpm; state.tempo.phase = S.phaseFor(state.an.A, bpm);
    onTempoChange();
  });
  $('#downbeat').addEventListener('change', () => { state.tempo.db = $('#downbeat').value; onTempoChange(); });

  function onTempoChange() {
    if (!state.an) return;
    const t = state.tempo;
    t.nudge = +$('#nudge').value;
    state.grid = S.beatGrid(state.an.A, state.an.snd, t.bpm, t.phase, t.nudge, t.db === 'auto' ? null : +t.db);
    if (t.db === 'auto') $('#downbeat').options[0].textContent = `自動（${state.grid.downbeat + 1}）`;
    if (clickOn) startClicks();
    schedule();
  }

  // sample rate / channels from the file header (the decoded buffer is resampled)
  function audioInfo(b, ext, buffer) {
    const fallback = { rate: buffer.sampleRate, channels: buffer.numberOfChannels };
    try {
      if (ext === 'ogg') {
        for (let i = 0; i < Math.min(b.length - 16, 4096); i++) {
          if (b[i] === 1 && String.fromCharCode(...b.slice(i + 1, i + 7)) === 'vorbis') {
            return { channels: b[i + 11], rate: b[i + 12] | b[i + 13] << 8 | b[i + 14] << 16 | b[i + 15] << 24 };
          }
        }
      } else if (ext === 'wav') {
        for (let i = 12; i < b.length - 16; i++) {
          if (String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]) === 'fmt ') {
            return { channels: b[i + 10] | b[i + 11] << 8, rate: b[i + 12] | b[i + 13] << 8 | b[i + 14] << 16 | b[i + 15] << 24 };
          }
        }
      } else if (ext === 'mp3') {
        let i = 0;
        if (String.fromCharCode(b[0], b[1], b[2]) === 'ID3') i = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
        for (; i < b.length - 4; i++) {
          if (b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0) {
            const ver = (b[i + 1] >> 3) & 3, si = (b[i + 2] >> 2) & 3, mode = b[i + 3] >> 6;
            const base = [11025, 12000, 8000][si];
            if (base == null || ver === 1) continue;
            return { rate: base * (ver === 3 ? 4 : ver === 2 ? 2 : 1), channels: mode === 3 ? 1 : 2 };
          }
        }
      }
    } catch (e) { /* fall back */ }
    return fallback;
  }

  // ---- building ----------------------------------------------------------------------
  let timer = null, version = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(build, 150); }

  async function build() {
    if (!state.grid) return;
    const v = ++version, st = settings(), g = state.grid;
    const song = { bpm: g.bpm, firstBeat: g.offset, beats: g.F.K, energy: g.F.energy, loud: g.F.loud, silent: g.F.silent, lag: g.LG.lag, endBeat: g.endBeat };
    const phaseTick = Math.round(g.offset * g.bpm / 60 * W.TICKS_PER_BEAT);
    const results = {};
    for (const diff of st.diffs) {
      setStatus(`${diff} を組み立てています…`);
      await tick();
      if (v !== version) return;
      const pl = L.placement(L.BASE_SCALES[diff], st.adjust, st.limits);
      const scale = L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, st.limits);
      if (st.eye !== EYE_DEFAULT) scale.eye = L.cm(st.eye);
      const comp = C.compose(song, Object.assign({ difficulty: diff, scale, seed: state.seed, walls: st.walls, minMove: st.minMove, maxMoveSpeed: st.maxMoveSpeed, leadIn: 2, freq: st.freq, exclude: st.exclude, quietDb: st.quietDb, levels: state.sections.levels, repeats: state.sections.repeats }, perDiff(diff)));
      // parts swapped by hand stay, where the same spot still has a part of the same length
      const kept = [];
      for (const e of state.edits[diff] || []) {
        const pi = comp.phrases.findIndex((ph) => ph.start === e.start && ph.kind !== 'rest');
        if (pi >= 0 && comp.swap(pi, e.si, e.steps, e.all)) kept.push(e);
      }
      state.edits[diff] = kept;
      results[diff] = finish({ scale, base: pl.notes, comp, phaseTick });
    }
    if (v !== version) return;
    state.results = results;
    if (!results[state.tab]) state.tab = st.diffs[0] || null;
    setStatus(st.diffs.length ? '譜面ができました。' : '難易度を1つ以上選んでください。');
    renderTabs(); renderResult(); renderDiffRows();
  }

  // objects and checks of a composed map (again after a part is swapped)
  function finish(r) {
    r.objects = L.toObjects([r.comp.item], r.scale, r.phaseTick);
    r.notes = r.base.slice();
    if (r.objects.pulled) r.notes.push(`上限の外に出るノーツ ${r.objects.pulled} 個を、体の中心へ寄せました（斜めの上限、肩から届く範囲、両手を反対に伸ばすところ）`);
    r.problems = L.checkWalls(r.objects);
    return r;
  }

  // ---- a song part by hand: its level and whether it repeats an earlier part ---------------
  // Kept in beats, so they hold for every difficulty (a phrase there takes the level of the
  // part its middle is in, and repeats when it starts in the part).
  const LEVELS_JA = [[-1, '休み'], [0, '静か'], [1, '普通'], [2, '盛り上がり']];
  function setSection(kind, from, to, value) {
    state.sections[kind] = state.sections[kind].filter((e) => !(e.from === from && e.to === to));
    if (value) state.sections[kind].push(Object.assign({ from, to }, value));
    schedule();
  }
  function sectionPanel(r, ph) {
    const k = r.comp.danceStep, from = ph.start, to = ph.start + ph.beats * k;
    const box = document.createElement('div'); box.className = 'swap sec';
    const name = (v) => (LEVELS_JA.find(([x]) => x === v) || [, '休み'])[1];
    const lvEdit = state.sections.levels.find((e) => e.from === from && e.to === to);
    const repEdit = state.sections.repeats.find((e) => e.from === from && e.to === to);
    box.innerHTML = `<div class="head">${mmss(secOfBeat(from))}〜${mmss(secOfBeat(to))} の区間を手で決める` +
      '<span class="hint">（すべての難易度に効きます）</span></div>';
    // level
    const lab1 = document.createElement('label'); lab1.textContent = '強さ';
    const lv = document.createElement('select');
    lv.innerHTML = `<option value="auto">自動（${name(ph.autoLevel)}）</option>` + LEVELS_JA.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    lv.value = lvEdit ? String(lvEdit.level) : 'auto';
    lv.addEventListener('change', () => setSection('levels', from, to, lv.value === 'auto' ? null : { level: +lv.value }));
    lab1.appendChild(lv); box.appendChild(lab1);
    // repeat
    const lab2 = document.createElement('label'); lab2.textContent = 'くり返し';
    const rp = document.createElement('select');
    const auto = ph.kind === 'copy' && !ph.repeatSet
      ? `自動（${mmss(secOfBeat(ph.copyOf))} の区間と同じ${ph.hook ? '・サビの振り' : ''}）` : '自動（くり返しではない）';
    const earlier = r.comp.phrases.filter((q) => q.start < from && q.kind !== 'rest');
    rp.innerHTML = `<option value="auto">${auto}</option><option value="none">くり返さない</option>` +
      earlier.map((q) => `<option value="${q.start}">${mmss(secOfBeat(q.start))} の区間と同じ振り（${q.label}）</option>`).join('');
    if (repEdit && repEdit.of != null && !earlier.some((q) => q.start === repEdit.of)) {
      rp.insertAdjacentHTML('beforeend', `<option value="${repEdit.of}">${mmss(secOfBeat(repEdit.of))} の区間と同じ振り</option>`);
    }
    rp.value = repEdit ? (repEdit.of == null ? 'none' : String(repEdit.of)) : 'auto';
    rp.addEventListener('change', () => setSection('repeats', from, to, rp.value === 'auto' ? null : { of: rp.value === 'none' ? null : +rp.value }));
    lab2.appendChild(rp); box.appendChild(lab2);
    if (ph.repeatSet === 'copy' && ph.kind !== 'copy') {
      const n = document.createElement('div'); n.className = 'hint';
      n.textContent = 'この難易度では、選んだ区間と区切りが合わないので、くり返しになっていません。';
      box.appendChild(n);
    }
    const hint = document.createElement('div'); hint.className = 'hint';
    hint.textContent = '音が少し違っても同じフレーズのつもりの所は「同じ振り」にすると、前と同じ動きで踊ります。くり返しの区間は、その強さではなく元の区間の振りになります。';
    box.appendChild(hint);
    return box;
  }

  // ---- swapping a part by hand --------------------------------------------------------
  const GROUP_JA = { hit: '突き出す', circle: '回す', trace: 'なぞる' };
  function swapPanel(r, pi, si) {
    const ph = r.comp.phrases[pi];
    const o = r.comp.swapOptions(pi, si);
    const box = document.createElement('div'); box.className = 'swap';
    if (!o) { box.textContent = 'この部分は入れ替えられません（壁・休み）。'; return box; }
    const shared = r.comp.phrases.some((q, i) => i !== pi && q.steps === ph.steps);
    const ok = o.options.filter((x) => x.ok), ng = o.options.length - ok.length;
    box.innerHTML = `<div class="head">「${o.current}」（${o.length * r.comp.danceStep}拍）と入れ替える動き：${ok.length} 個` +
      (ng ? `<span class="hint">（ほかに ${ng} 個は前後の動きとつながらない・速すぎるので外しました）</span>` : '') + '</div>' +
      (shared ? '<label class="all"><input type="checkbox" checked> 曲の同じ部分（くり返し）もまとめて変える</label>' : '');
    const list = document.createElement('div'); list.className = 'opts';
    for (const g of ['hit', 'circle', 'trace']) {
      const items = ok.filter((x) => x.group === g);
      if (!items.length) continue;
      const row = document.createElement('div');
      row.innerHTML = `<span class="g">${GROUP_JA[g]}</span>`;
      for (const x of items) {
        const b = document.createElement('button');
        b.textContent = x.name + (x.set === 'onehand' ? ' ✋' : '');
        b.addEventListener('click', () => {
          const all = shared ? box.querySelector('.all input').checked : true;
          if (!r.comp.swap(pi, si, x.steps, all)) return;
          (state.edits[state.tab] = state.edits[state.tab] || []).push({ start: ph.start, si, steps: x.steps, all });
          finish(r); state.open = null;
          renderResult(); renderDiffRows();
        });
        row.appendChild(b);
      }
      list.appendChild(row);
    }
    box.appendChild(list);
    if (!ok.length) box.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'ここに収まって前後とつながる動きがありません。' }));
    return box;
  }

  // notes per second between the first and the last note
  function notesPerSecond(r) {
    const ticks = r.objects.filter((o) => !o.wall).map((o) => o.head.tick);
    if (ticks.length < 2) return 0;
    const sec = (Math.max(...ticks) - Math.min(...ticks)) / W.TICKS_PER_BEAT * 60 / state.grid.bpm;
    return sec > 0 ? ticks.length / sec : 0;
  }
  function renderDiffRows() {
    for (const d of C.DIFFICULTIES) {
      const tr = document.querySelector(`[data-row="${d}"]`), r = state.results[d];
      tr.querySelector('[data-nps]').textContent = r ? notesPerSecond(r).toFixed(1) : '—';
      const auto = tr.querySelector('[data-auto]');
      const STEP_JA = { quiet2: '静かな所だけ2拍', loud1: '盛り上がりだけ1拍', loudHalf: '盛り上がりは半拍' };
      auto.textContent = r && r.comp.settings.countStep === 'auto' ? `（${STEP_JA[r.comp.settings.step] || r.comp.danceStep + '拍'}）` : '';
    }
  }

  function renderTabs() {
    const box = $('#tabs'); box.innerHTML = '';
    for (const d of Object.keys(state.results)) {
      const b = document.createElement('button');
      b.textContent = d; b.className = d === state.tab ? 'on' : '';
      b.addEventListener('click', () => { state.tab = d; renderTabs(); renderResult(); });
      box.appendChild(b);
    }
    $('#btnExport').disabled = !Object.keys(state.results).length;
  }

  const secOfBeat = (b) => state.grid.offset + b * 60 / state.grid.bpm;
  const COLORS = { 静か: '--quiet', 普通: '--normal', 盛り上がり: '--loud', くり返し: '--copy', 壁: '--wall', 休み: '--rest' };
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function renderResult() {
    const r = state.results[state.tab];
    const rows = $('#rows'); rows.innerHTML = '';
    if (!r) return;
    const k = r.comp.danceStep;
    for (const ph of r.comp.phrases) {
      const tr = document.createElement('tr');
      tr.dataset.t = secOfBeat(ph.start);
      tr.dataset.t1 = secOfBeat(ph.start + ph.beats * k);
      const color = cssVar(COLORS[ph.label] || '--rest');
      const set = !!(ph.repeatSet || ph.level !== ph.autoLevel);
      tr.innerHTML = `<td class="t">${mmss(+tr.dataset.t)}</td><td><button class="tag${set ? ' set' : ''}" title="クリックで、この区間の強さ（静か・普通・盛り上がり・休み）とくり返しを変える" style="background:${color};color:${ph.label === '休み' ? 'var(--muted)' : '#fff'}">${ph.label}</button></td><td class="parts"></td>`;
      tr.querySelector('.tag').addEventListener('click', () => {
        state.openSec = state.openSec === ph.start ? null : ph.start; state.open = null;
        seek(secOfBeat(ph.start)); renderResult();
      });
      tr.querySelector('.t').addEventListener('click', () => seek(+tr.dataset.t));
      const cell = tr.querySelector('.parts');
      const pi = r.comp.phrases.indexOf(ph);
      // the end of the last phrase that gave way to the final pose (no room after it)
      const cut = r.comp.finaleCut && r.comp.finaleCut.pi === pi ? r.comp.finaleCut.si : Infinity;
      ph.steps.forEach((st, si) => {
        if (st.rest || si >= cut) return;
        const name = D.moveIndex[st.move] ? D.moveIndex[st.move].name : st.body ? D.bodyIndex[st.body].name : D.poseIndex[st.pose].name + (st.prep ? '（起点から）' : '');
        const b = document.createElement(st.body ? 'span' : 'button');
        b.className = 'part' + (state.open && state.open.pi === pi && state.open.si === si ? ' on' : '');
        b.textContent = name + (st.mirror ? '（左右逆）' : '');
        if (!st.body) {
          b.title = 'クリックで入れ替え';
          b.addEventListener('click', () => {
            state.open = state.open && state.open.pi === pi && state.open.si === si ? null : { pi, si }; state.openSec = null;
            seek(secOfBeat(ph.start));
            renderResult();
          });
        }
        cell.appendChild(b);
      });
      if (ph.build) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = '↑盛り上げ';
        f.title = '次の盛り上がりに向けて、後半はポーズを下から上へ1カウントずつ重ね、最後の1カウントは空けています';
        cell.appendChild(f);
      }
      if (cut < Infinity) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = `${r.comp.finale}（最後の決め）`;
        f.title = '曲の終わりに余りがないので、このフレーズの最後を決めのポーズにしました';
        cell.appendChild(f);
      }
      if (!cell.children.length) cell.textContent = '—';
      rows.appendChild(tr);
      if (state.openSec === ph.start) {
        const extra = document.createElement('tr'), td = document.createElement('td');
        td.colSpan = 3; td.appendChild(sectionPanel(r, ph)); extra.appendChild(td); extra.className = 'swaprow';
        rows.appendChild(extra);
      }
      if (state.open && state.open.pi === pi) {
        const extra = document.createElement('tr'), td = document.createElement('td');
        td.colSpan = 3; td.appendChild(swapPanel(r, pi, state.open.si)); extra.appendChild(td); extra.className = 'swaprow';
        rows.appendChild(extra);
      }
    }
    const o = r.objects, notes = o.filter((x) => !x.wall);
    const rails = notes.filter((x) => x.nodes).length, walls = o.length - notes.length;
    $('#stats').textContent = `ノーツ ${notes.length}（うちレール ${rails}）・1秒あたり ${notesPerSecond(r).toFixed(1)}・壁 ${walls}・BPM ${state.grid.bpm}` +
      (k > 1 ? '（2拍で1カウント）' : k < 1 ? '（盛り上がりは半拍で1カウント）' : '') +
      `・届く範囲 横${Math.round(r.scale.x * 13.65)}cm×縦${Math.round(r.scale.y * 13.65)}cm`;
    const msgs = $('#msgs'); msgs.innerHTML = '';
    const add = (text, cls) => { const li = document.createElement('li'); li.textContent = text; if (cls) li.className = cls; msgs.appendChild(li); };
    for (const n of r.notes) add(n, 'warn');
    if (r.comp.finale) add(`最後の決めのポーズ：${r.comp.finale}`);
    { const cs = r.comp.stats;
      add(`「静か」の区間：${cs.quiet} / ${cs.slots}` + (cs.quietDb
        ? (cs.quietLifted ? `（盛り上がりより ${cs.quietDb}dB 以上小さくない ${cs.quietLifted} 区間を「普通」にしました）` : `（盛り上がりより ${cs.quietDb}dB 以上小さい所だけ）`)
        : '（曲の中の順位だけで決めています）')); }
    for (const p of r.problems) add(`壁のルール違反：${p}`, 'warn');
    if (r.comp.stats.usable < r.comp.stats.available) add(`手の速さの上限で、使える動きが ${r.comp.stats.available} 個中 ${r.comp.stats.usable} 個になっています。`, r.comp.stats.usable < 8 ? 'warn' : '');
    if (r.comp.stats.compromise) add(`前の動きからの距離・つなぎの速さの条件を満たせなかった所が ${r.comp.stats.compromise} か所あります（一番近い動きを使っています）。`, 'warn');
    if (!msgs.querySelector('.warn')) add('チェック（頭の前・目の高さ・両手の間隔・速さ・壁のルール）はすべて通りました。');
    const nl = state.sections.levels.length, nr = state.sections.repeats.length;
    if (nl || nr) {
      const li = document.createElement('li');
      li.textContent = `手で変えた区間：${[nl ? `強さ ${nl} か所` : '', nr ? `くり返し ${nr} か所` : ''].filter(Boolean).join('・')}（すべての難易度に効きます） `;
      const b = document.createElement('button'); b.textContent = '自動に戻す';
      b.addEventListener('click', () => { state.sections = { levels: [], repeats: [] }; state.openSec = null; build(); });
      li.appendChild(b); msgs.appendChild(li);
    }
    const edits = (state.edits[state.tab] || []).length;
    if (edits) {
      const li = document.createElement('li');
      li.textContent = `手で入れ替えた動き：${edits} か所 `;
      const b = document.createElement('button'); b.textContent = '元に戻す';
      b.addEventListener('click', () => { state.edits[state.tab] = []; state.open = null; build(); });
      li.appendChild(b); msgs.appendChild(li);
    }
    renderCounts(r);
    prepareView(r);
    drawStrip(); drawView();
  }

  // ---- section strip and front view --------------------------------------------------
  const strip = $('#strip'), view = $('#view');
  function drawStrip() {
    const r = state.results[state.tab]; if (!r || !state.an) return;
    const dpr = window.devicePixelRatio || 1, w = strip.clientWidth, h = 54;
    strip.width = w * dpr; strip.height = h * dpr;
    const g = strip.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const dur = state.an.buffer.duration, x = (s) => s / dur * w, k = r.comp.danceStep;
    for (const ph of r.comp.phrases) {
      const a = secOfBeat(ph.start), b = secOfBeat(ph.start + ph.beats * k);
      g.fillStyle = cssVar(COLORS[ph.label] || '--rest');
      g.fillRect(x(a) + 0.5, 8, Math.max(1, x(b) - x(a) - 1), h - 16);
    }
    g.fillStyle = cssVar('--ink');
    for (const o of r.objects) if (o.wall) g.fillRect(x(o.tick / 64 * 60 / state.grid.bpm) - 0.5, 2, 1.5, 6);
    const t = songTime();
    g.fillStyle = cssVar('--accent'); g.fillRect(x(t) - 1, 0, 2, h);
  }
  $('#mannequin').addEventListener('change', () => drawView());
  strip.addEventListener('click', (e) => {
    if (!state.an) return;
    const rect = strip.getBoundingClientRect();
    seek((e.clientX - rect.left) / rect.width * state.an.buffer.duration);
  });

  let viewData = null, handPaths = null;
  // where the mannequin's hands meet on a both-hands note: half a hand to each side
  const BOTH_GAP = 0.35;
  function prepareView(r) {
    const sec = (t) => t / 64 * 60 / state.grid.bpm;
    viewData = r.objects.map((o) => o.wall
      ? { wall: o.wall, t: sec(o.tick) }
      : { hand: o.hand, t: sec(o.head.tick), x: o.head.x, y: o.head.y, nodes: o.nodes && o.nodes.map((n) => ({ t: sec(n.tick), x: n.x, y: n.y })) });
    // each hand's hits, for the mannequin (a both-hands note is a hit of each hand)
    handPaths = { R: [], L: [] };
    for (const o of viewData) {
      if (o.wall) continue;
      for (const h of o.hand === 'B' ? ['R', 'L'] : [o.hand]) {
        const off = o.hand === 'B' ? (h === 'R' ? BOTH_GAP : -BOTH_GAP) : 0;
        const pts = [{ t: o.t, x: o.x, y: o.y }, ...(o.nodes || [])].map((p) => ({ t: p.t, x: p.x + off, y: p.y }));
        handPaths[h].push({ t0: pts[0].t, t1: pts[pts.length - 1].t, pts });
      }
    }
    for (const h of ['R', 'L']) handPaths[h].sort((a, b) => a.t0 - b.t0);
  }
  const HAND_COLOR = { R: '--right', L: '--left', B: '--both' };
  function drawView() {
    const g = view.getContext('2d'), W2 = view.width, U = W2 / 20, cx = W2 / 2, cy = W2 / 2 + U;
    const px = (x) => cx + x * U, py = (y) => cy - y * U;
    g.fillStyle = '#191b22'; g.fillRect(0, 0, W2, W2);
    // limits
    const st = settings();
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.setLineDash([6, 6]); g.lineWidth = 1.5;
    // the reach limits: a box with its corners cut by the diagonal limits
    const lm = st.limits, sx = L.cm(lm.side), ty = L.cm(lm.top), by = L.cm(lm.bottom);
    const du = L.cm(lm.diagUp) * Math.SQRT2, dd = L.cm(lm.diagDown) * Math.SQRT2;
    const ux = Math.min(sx, Math.max(0, du - ty)), uy = Math.min(ty, Math.max(0, du - sx));
    const lx = Math.min(sx, Math.max(0, dd - by)), ly = Math.min(by, Math.max(0, dd - sx));
    const oct = [[-ux, ty], [ux, ty], [sx, uy], [sx, -ly], [lx, -by], [-lx, -by], [-sx, -ly], [-sx, uy]];
    g.beginPath(); oct.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y)))); g.closePath(); g.stroke();
    const head = L.headOf(st.eye !== EYE_DEFAULT ? { eye: L.cm(st.eye) } : null);
    g.beginPath(); g.arc(px(head.x), py(head.y), head.r * U, 0, Math.PI * 2); g.stroke();
    // the reach of each arm around its shoulder
    const sh = L.shoulderOf(lm);
    g.strokeStyle = 'rgba(255,255,255,.08)';
    for (const k of [1, -1]) { g.beginPath(); g.arc(px(L.cm(sh.x) * k), py(L.cm(sh.y)), L.cm(sh.r) * U, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
    if (!viewData) return;
    const T = songTime(), AHEAD = 1.2, FLASH = 0.3;
    // the mannequin, under the notes: the hands where the hits put them now
    if ($('#mannequin').checked) {
      const body = { x: L.cm(sh.x), y: L.cm(sh.y), r: L.cm(sh.r) };
      M.draw(g, {
        px, py, U, shoulder: body, eye: head.y,
        hands: { R: M.handAt(handPaths.R, T, M.restOf(body, 1)), L: M.handAt(handPaths.L, T, M.restOf(body, -1)) },
        colors: { body: '#dfe4f2', R: cssVar('--right'), L: cssVar('--left'), warn: '#ff6b6b' },
      });
    }
    let wallText = null;
    // the next note of each hand gets a white outline, so the order is clear when dense
    const next = {};
    for (const o of viewData) {
      if (o.wall || o.t < T) continue;
      if (!next[o.hand] || o.t < next[o.hand].t) next[o.hand] = o;
    }
    const flashes = [], cursors = [];
    for (const o of viewData) {
      if (o.wall) { if (o.t >= T - 0.1 && o.t <= T + AHEAD) wallText = o.wall; continue; }
      const end = o.nodes ? o.nodes[o.nodes.length - 1].t : o.t;
      if (end < T - FLASH || o.t > T + AHEAD) continue;
      const col = cssVar(HAND_COLOR[o.hand]);
      if (o.nodes && end >= T - 0.05) {
        const pts = [{ t: o.t, x: o.x, y: o.y }, ...o.nodes];
        g.strokeStyle = col; g.globalAlpha = 0.75; g.lineWidth = 5; g.beginPath();
        let first = true;
        for (const n of pts) {
          if (n.t < T - 0.05 || n.t > T + AHEAD) continue;
          first ? g.moveTo(px(n.x), py(n.y)) : g.lineTo(px(n.x), py(n.y)); first = false;
        }
        g.stroke(); g.globalAlpha = 1;
        // while the rail is being followed: where the hand should be now
        if (T >= o.t && T <= end) {
          let i = 0;
          while (i < pts.length - 2 && pts[i + 1].t < T) i++;
          const a = pts[i], b = pts[i + 1], u = b.t > a.t ? (T - a.t) / (b.t - a.t) : 1;
          cursors.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, col });
        }
      }
      if (o.t >= T - 0.02) {
        const near = 1 - Math.min(1, Math.max(0, (o.t - T) / AHEAD));
        g.fillStyle = col; g.globalAlpha = 0.25 + 0.75 * near;
        g.beginPath(); g.arc(px(o.x), py(o.y), 6 + 16 * near, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        if (next[o.hand] === o) {
          g.strokeStyle = '#fff'; g.lineWidth = 3;
          g.beginPath(); g.arc(px(o.x), py(o.y), 9 + 16 * near, 0, Math.PI * 2); g.stroke();
        }
      } else if (T - o.t < FLASH) flashes.push({ o, col, age: (T - o.t) / FLASH });
    }
    // the moment a note is reached: a white flash and a ring that opens out
    for (const { o, col, age } of flashes) {
      g.globalAlpha = 1 - age;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(px(o.x), py(o.y), 22 * (1 - 0.4 * age), 0, Math.PI * 2); g.fill();
      g.strokeStyle = col; g.lineWidth = 4; g.beginPath(); g.arc(px(o.x), py(o.y), 22 + 30 * age, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
    }
    for (const c of cursors) {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(px(c.x), py(c.y), 11, 0, Math.PI * 2); g.fill();
      g.fillStyle = c.col; g.beginPath(); g.arc(px(c.x), py(c.y), 7, 0, Math.PI * 2); g.fill();
    }
    if (wallText) {
      const name = { right: '右の壁 → 左へ傾ける', left: '左の壁 → 右へ傾ける', crouch: 'しゃがむ壁', center: '中央の壁', angle_right: '斜めの壁', angle_left: '斜めの壁' }[wallText];
      g.fillStyle = cssVar('--wall'); g.font = `${U * 0.9}px system-ui`; g.textAlign = 'center';
      g.fillText(name, cx, U * 1.2);
    }
  }

  // ---- playback -----------------------------------------------------------------------
  const P = { ac: null, src: null, t0: 0, cursor: 0, raf: 0 };
  const ensureAC = () => {
    if (!P.ac) { P.ac = new (window.AudioContext || window.webkitAudioContext)(); P.song = P.ac.createGain(); P.song.connect(P.ac.destination); }
    return P.ac;
  };
  // while the click track plays, the song is turned down so the clicks stand out
  const SONG_UNDER_CLICKS = 0.35;
  const songLevel = () => { if (P.song) P.song.gain.setTargetAtTime(clickOn ? SONG_UNDER_CLICKS : 1, P.ac.currentTime, 0.03); };
  function songTime() { return P.src ? P.ac.currentTime - P.t0 : P.cursor; }
  function play(from = P.cursor) {
    if (!state.an) return;
    stopPlay(true);
    const ac = ensureAC();
    const s = ac.createBufferSource(); s.buffer = state.an.buffer; s.connect(P.song); songLevel();
    s.start(0, Math.max(0, from)); P.src = s; P.t0 = ac.currentTime - from;
    s.onended = () => { if (P.src === s) { P.src = null; P.cursor = 0; $('#btnPlay').textContent = '再生'; } };
    $('#btnPlay').textContent = '停止';
    if (clickOn) startClicks();
    loop();
  }
  function stopPlay(keep) {
    if (P.src) { const s = P.src; P.src = null; if (!keep) P.cursor = P.ac.currentTime - P.t0; try { s.stop(); } catch (e) { /* already stopped */ } }
    stopClicks();
    $('#btnPlay').textContent = '再生';
  }
  function seek(t) { P.cursor = Math.max(0, t); if (P.src) play(P.cursor); else { drawStrip(); drawView(); highlight(); } }
  $('#btnPlay').addEventListener('click', () => (P.src ? stopPlay() : play()));
  function loop() {
    cancelAnimationFrame(P.raf);
    const step = () => {
      const t = songTime();
      $('#clock').textContent = mmss(t);
      drawStrip(); drawView(); highlight();
      if (P.src) P.raf = requestAnimationFrame(step);
    };
    step();
  }
  // Keep the playing row in view by scrolling only the table's own box: scrollIntoView
  // also scrolled the page, pulling it down at every new part while the song played.
  function scrollRowIntoBox(row) {
    const box = row.closest('.table');
    if (!box) return;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    const head = box.querySelector('thead'), top = b.top + (head ? head.getBoundingClientRect().height : 0);
    if (r.top < top) box.scrollTop -= top - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }
  let lastRow = null;
  function highlight() {
    const t = songTime();
    const row = [...document.querySelectorAll('#rows tr')].find((r) => t >= +r.dataset.t && t < +r.dataset.t1);
    if (row === lastRow) return;
    if (lastRow) lastRow.classList.remove('now');
    if (row) { row.classList.add('now'); if (P.src) scrollRowIntoBox(row); }
    lastRow = row;
  }

  // click track to check the tempo
  let clickOn = false, clickNodes = [];
  function stopClicks() { for (const n of clickNodes) { try { n.stop(); } catch (e) { /* done */ } } clickNodes = []; }
  function startClicks() {
    stopClicks();
    if (!P.src || !state.grid) return;
    const ac = P.ac, p = 60 / state.grid.bpm, now = songTime();
    let b = Math.max(0, Math.ceil((now - state.grid.offset) / p));
    for (let i = 0; i < 400; i++, b++) {
      const t = state.grid.offset + b * p;
      if (t > state.an.buffer.duration) break;
      // a short, bright tick (square wave) cuts through the song better than a soft sine
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = b % 4 === 0 ? 2000 : 1400;
      g.gain.setValueAtTime(b % 4 === 0 ? 0.5 : 0.35, P.t0 + t); g.gain.exponentialRampToValueAtTime(0.001, P.t0 + t + 0.05);
      o.connect(g); g.connect(ac.destination); o.start(P.t0 + t); o.stop(P.t0 + t + 0.06);
      clickNodes.push(o);
    }
  }
  $('#btnClick').addEventListener('click', () => {
    clickOn = !clickOn;
    $('#btnClick').textContent = clickOn ? 'クリック音を止める' : 'クリック音で確かめる';
    songLevel();
    if (clickOn) { if (!P.src) play(); else startClicks(); } else stopClicks();
  });

  // ---- export -------------------------------------------------------------------------
  // The song as it goes in the map. Synth Riders on Quest played OGG, but not an MP3 (no sound,
  // no cover art), so anything else is converted to Ogg Vorbis (src/ogg-encode.js) from the
  // decoded audio (44.1 kHz), once per song.
  async function songAudio() {
    const f = state.file;
    if (f.ext === 'ogg') return { bytes: new Uint8Array(f.bytes), ext: 'ogg', rate: f.rate, channels: f.channels };
    if (!f.ogg) {
      const buf = state.an.buffer;
      setStatus('曲を OGG に変換しています…', 0);
      const bytes = await window.OggEncode.encode(buf, { onProgress: (p) => setStatus('曲を OGG に変換しています…', p) });
      f.ogg = { bytes, ext: 'ogg', rate: buf.sampleRate, channels: Math.min(2, buf.numberOfChannels) };
    }
    return f.ogg;
  }
  async function buildZip() {
    const diffs = Object.keys(state.results);
    if (!diffs.length) return null;
    const title = $('#title').value.trim() || 'Dance Map';
    const cover = await makeCover(title);
    const song = await songAudio();
    const audioName = `song.${song.ext}`;
    const meta = {
      name: title, artist: $('#artist').value.trim() || 'Unknown', mapper: $('#mapper').value.trim(),
      bpm: state.grid.bpm, audioName, audioRate: song.rate, audioChannels: song.channels,
      coverName: 'cover.png', coverBase64: base64(cover),
    };
    const difficulties = {};
    for (const d of diffs) difficulties[d] = state.results[d].objects;
    const zip = W.buildSynth({ meta, difficulties, audio: song.bytes, cover, durationSeconds: state.an.buffer.duration });
    return { zip, title, diffs };
  }
  $('#btnExport').addEventListener('click', async () => {
    const btn = $('#btnExport');
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    let built;
    try { built = await buildZip(); } catch (err) {
      setStatus(`書き出せませんでした（${err.message}）。`);
      return;
    } finally { delete btn.dataset.busy; }
    if (!built) return;
    const { zip, title, diffs } = built;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zip], { type: 'application/octet-stream' }));
    a.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.synth`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setStatus(`${a.download} を書き出しました（${diffs.join('・')}）。`);
  });
  function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // ---- cover --------------------------------------------------------------------------
  // The song's own jacket (embedded in the file, src/cover-art.js) when it has one, else an image
  // the user picks, else a drawn cover with the title. It goes in the map as a 512x512 PNG.
  const coverSource = () => {
    const c = state.cover;
    if (!c) return null;
    return c.use === 'pick' ? c.pick : c.use === 'song' ? c.song : null;
  };
  let coverUrl = null;
  async function showCover() {
    const c = state.cover;
    if (!c) return;
    $('#btnCoverSong').hidden = !c.song || c.use === 'song';
    $('#btnCoverDrawn').hidden = c.use === 'drawn';
    $('#coverInfo').textContent = {
      song: '譜面のジャケット：曲のファイルに入っていた画像',
      pick: '譜面のジャケット：選んだ画像',
      drawn: c.song ? '譜面のジャケット：曲名を描いた画像' : '譜面のジャケット：曲名を描いた画像（曲のファイルに画像は入っていませんでした）',
    }[c.use];
    const png = await makeCover($('#title').value.trim() || 'Dance Map');
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    coverUrl = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
    $('#coverImg').src = coverUrl;
  }
  $('#coverFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !state.cover) return;
    state.cover.pick = { mime: f.type || 'image/png', bytes: new Uint8Array(await f.arrayBuffer()) };
    state.cover.use = 'pick';
    showCover();
  });
  $('#btnCoverSong').addEventListener('click', () => { state.cover.use = 'song'; showCover(); });
  $('#btnCoverDrawn').addEventListener('click', () => { state.cover.use = 'drawn'; showCover(); });
  let coverTimer = 0;
  $('#title').addEventListener('input', () => {
    if (state.cover && state.cover.use === 'drawn') { clearTimeout(coverTimer); coverTimer = setTimeout(showCover, 300); }
  });

  async function makeCover(title) {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    const src = coverSource();
    if (src) {
      try {
        const img = await createImageBitmap(new Blob([src.bytes], { type: src.mime }));
        const s = Math.min(img.width, img.height);       // the middle square, scaled to 512
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512);
        img.close();
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        return new Uint8Array(await blob.arrayBuffer());
      } catch (err) { /* not an image the browser can read: draw one instead */ }
    }
    const grad = g.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#2b1d4f'); grad.addColorStop(1, '#c2410c');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold 44px system-ui, sans-serif';
    const words = [...title]; let line = '', y = 230; const lines = [];
    for (const ch of words) { if (g.measureText(line + ch).width > 440) { lines.push(line); line = ''; } line += ch; }
    lines.push(line);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 256, y + i * 54 - (Math.min(3, lines.length) - 1) * 27));
    g.font = '24px system-ui, sans-serif'; g.globalAlpha = 0.8; g.fillText('Dance Workshop', 256, 470);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }

  window.addEventListener('resize', () => { drawStrip(); });

  window.DanceWorkshopState = state;   // for checking from the browser console
  window.DanceWorkshopBuildZip = buildZip;

  // for testing: index.html?src=<url of an audio file on the same server>
  const src = new URLSearchParams(location.search).get('src');
  if (src) fetch(src).then((r) => r.arrayBuffer()).then((b) => load(b, src.split('/').pop()));
})();
