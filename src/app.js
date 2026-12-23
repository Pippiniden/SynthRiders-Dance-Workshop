/*
 * The main tool's screen: load a song, check the tempo, set reach / height / limits,
 * build one map per difficulty with DanceComposer, preview it and export a .synth.
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, W = window.SynthWriter, L = window.DanceLayout;
  const C = window.DanceComposer, S = window.SongAnalysis, K = window.DanceCalibration, V = window.DanceFrontView, M = window.DanceMeasure, TM = window.TempoMap;
  const $ = (s) => document.querySelector(s);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  const state = {
    file: null,            // { name, bytes, ext }
    cover: null,           // { song, pick, use: 'song' | 'pick' | 'drawn' }: the map's jacket
    an: null,              // { buffer, A, candidates, snd }
    tempo: { bpm: 120, phase: 0, nudge: 0, db: 'auto', unsure: false },   // unsure: the beat may be half a beat off
                           // track: follow a changing tempo (null = when the song needs it), half: moved half a beat then
    grid: null,            // SongAnalysis.beatGrid result
    seed: 1,
    results: {},           // difficulty -> { scale, notes, comp, objects, problems, dance }
    before: {},            // difficulty -> the measures (dance) of the map before this one
    tab: null,
    edits: {},             // difficulty -> parts swapped by hand: [{ start, si, steps, all }]
    open: null,            // the step whose swap list is shown: { pi, si }
    sections: { levels: [], repeats: [] },   // song parts set by hand (beats), see Composer opts.levels / repeats
    openSec: null,         // the phrase (start beat) whose section editor is shown
  };

  // ---- settings ------------------------------------------------------------------
  // the shares of a para para song in place of these sliders (Composer opts.para); 0 still leaves out
  const PARA_OVER = ['f_hit', 'f_circle', 'f_trace', 'f_onehand'];
  const share = (v) => (!+v ? '出さない' : $('#para').checked ? '自動' : v);
  const sliders = {
    spread: (v) => `${v}%`, height: (v) => `${v}%`, lift: (v) => `${v > 0 ? '+' : ''}${v} cm`, eye: (v) => `${v} cm`, shoulderY: (v) => `${v > 0 ? '+' : ''}${v} cm`,
    side: (v) => `${v} cm`, top: (v) => `${v} cm`, bottom: (v) => `${v} cm`, diagUp: (v) => `${v} cm`, diagDown: (v) => `${v} cm`, opposite: (v) => `${v}%`, stretch: (v) => `${v}%`,
    f_hit: share, f_circle: share, f_trace: share,
    f_yellow: (v) => (+v ? v : '出さない'), f_walls: (v) => (+v ? v : '出さない'), f_onehand: share, f_combo: (v) => (+v ? v : '出さない'),
    silence: (v) => `最大から ${-v} dB 下`, answer: (v) => `${v}%`, kime: (v) => (+v ? v : '入れない'), rhythm: (v) => (+v ? v : 'そろえない'), contrast: (v) => (+v ? v : 'つけない'), accents: (v) => (+v ? v : '合わせない'), phrasing: (v) => (+v ? v : '使わない'), vary: (v) => (+v ? v : '変えない'), minMove: (v) => `${v} cm`, quietDb: (v) => `${v} dB`, maxSpeed: (v) => `${(+v).toFixed(1)} m/秒`, nudge: (v) => `${v > 0 ? '+' : ''}${v} ms`,
  };
  for (const id of Object.keys(sliders)) {
    const el = $('#' + id), out = $('#' + id + 'Out');
    const show = () => { out.textContent = sliders[id](el.value); };
    show();
    el.addEventListener('input', () => { show(); id === 'nudge' || id === 'silence' ? onTempoChange() : schedule(); });
  }
  const showPara = () => {
    const on = $('#para').checked;
    for (const id of PARA_OVER) {
      $('#' + id).closest('.field').classList.toggle('auto', on);
      $('#' + id + 'Out').textContent = sliders[id]($('#' + id).value);
    }
    $('#paraNote').textContent = on ? '薄くなった4つは、本物の割合に合わせて自動で決めています。0 にすると、その動きは出ません。' : '';
  };
  $('#para').addEventListener('change', () => { showPara(); schedule(); });
  // the song's genre (Composer GENRES): picking one puts its starting values on the move
  // sliders; the genre itself also weighs the moves inside compose()
  const GENRE_HINT = {
    none: '今までどおり', rock: '速く大きく打ち抜く動き、長いラインは少なめ、壁を多め', pop: '鋭い・揺れる動き、決めとくり返しを多め',
    edm: '揺れる・回す動き、パラパラ・ヲタ芸、くり返しを多め', funk: 'ロッキング・ポッピング・ワッキング、止める動きと決めを多め',
    hiphop: 'ポッピング、震える・鋭い動き、片手を多め', jazz: '揺れる・鋭い動き、ロッキング',
    ballad: '滑らか・宙に留まる動き、線をなぞる動きを多め、決めは少なめ',
  };
  $('#genre').innerHTML = Object.entries(C.GENRES).map(([id, g]) => `<option value="${id}">${g.name}</option>`).join('');
  const showGenre = () => { $('#genreHint').textContent = GENRE_HINT[$('#genre').value] || ''; };
  showGenre();
  $('#genre').addEventListener('change', () => {
    const g = C.GENRES[$('#genre').value];
    for (const [k, v] of Object.entries(g.freq)) { const el = $('#f_' + k); el.value = v; el.dispatchEvent(new Event('input')); }
    showGenre(); schedule();
  });
  // per-difficulty amount and speed
  const DIFF_ON = { Easy: true, Normal: true, Hard: true, Expert: true, Master: true };
  const opt = (v, text, sel) => `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}>${text}</option>`;
  for (const d of C.DIFFICULTIES) {
    const def = C.DEFAULTS[d], tr = document.createElement('tr');
    tr.dataset.row = d;
    tr.innerHTML = `<td><label class="chip"><input type="checkbox" data-diff="${d}"${DIFF_ON[d] ? ' checked' : ''}>${d}</label></td>` +
      `<td data-l="動きの細かさ"><select data-k="countStep">${opt('auto', '自動', def.countStep)}${opt(1, '1拍', def.countStep)}${opt('quiet2', '静かな所だけ2拍', def.countStep)}${opt('loud1', '盛り上がりだけ1拍', def.countStep)}${opt(2, '2拍', def.countStep)}${opt('loudHalf', '盛り上がりは半拍', def.countStep)}</select> <span class="hint" data-auto></span></td>` +
      `<td data-l="最後の休み"><select data-k="phraseRest">${opt(0, 'なし', def.phraseRest)}${opt(1, '1カウント', def.phraseRest)}${opt(2, '2カウント', def.phraseRest)}${opt(4, '4カウント', def.phraseRest)}</select></td>` +
      `<td data-l="手の速さの上限"><select data-k="maxHandSpeed">${[2, 3, 4, 5, 6].map((v) => opt(v, v + ' m/秒', def.maxHandSpeed)).join('')}</select></td>` +
      `<td data-l="動きの難しさ"><select data-k="maxLevel">${[1, 2, 3, 4].map((v) => opt(v, `レベル${v}まで`, C.LEVEL_CAP[d])).join('')}</select></td>` +
      `<td class="num" data-l="ノーツ／秒" data-nps>—</td>`;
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
    $('#fitOut').textContent = `振りの大きさ ${f.adjust.spread}%・縦の大きさ ${f.adjust.height}%・全体の高さ ${f.adjust.lift > 0 ? '+' : ''}${f.adjust.lift}cm にしました。` +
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
    limits: { side: +$('#side').value, top: +$('#top').value, bottom: +$('#bottom').value, diagUp: +$('#diagUp').value, diagDown: +$('#diagDown').value, opposite: +$('#opposite').value, stretch: +$('#stretch').value, shoulderY: +$('#shoulderY').value },
    minMove: +$('#minMove').value, maxMoveSpeed: +$('#maxSpeed').value, walls: $('#walls').checked,
    quietDb: $('#quietAbs').checked ? +$('#quietDb').value : 0,
    heads: $('#heads').value, steady: $('#steady').checked,
    freq: { hit: +$('#f_hit').value, circle: +$('#f_circle').value, trace: +$('#f_trace').value, yellow: +$('#f_yellow').value, walls: +$('#f_walls').value, onehand: +$('#f_onehand').value, combo: +$('#f_combo').value },
    answer: +$('#answer').value / 100, kime: +$('#kime').value, rhythm: +$('#rhythm').value, contrast: +$('#contrast').value, accents: +$('#accents').value, phrasing: +$('#phrasing').value, vary: +$('#vary').value, stops: $('#stops').checked, finale: $('#finale').checked,
    genre: $('#genre').value, para: $('#para').checked,
    exclude: [...state.off], offStyles: [...state.offStyles], prefer: $('#preferOn').checked ? state.prefer.filter((e) => e.tag) : [],
  });

  // ---- moves on / off ---------------------------------------------------------------------
  state.off = new Set(); state.offStyles = new Set();   // moves, and kinds of dance, left out
  const MOVE_GROUPS = { hit: '突き出す動き', circle: '回す動き', trace: '線をなぞる動き' };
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
        lab.innerHTML = `<input type="checkbox"${state.off.has(m.id) ? '' : ' checked'}>${m.name}${D.oneHand(m.id) ? ' ✋' : ''}${isYellowMove(m) ? ' ●' : ''} <span class="hint">Lv${m.level}・${D.stylesOf(m).map((k) => D.STYLES[k]).join('・')}</span> <span class="cnt" data-count="${m.id}"></span>`;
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
  // the kinds of dance: a chip each, with how many moves of it the maps can use
  const usable = D.moves.filter((m) => !D.previewOnly(m) && !C.EXCLUDE.has(m.id));
  const STYLE_IDS = Object.keys(D.STYLES).filter((k) => usable.some((m) => m.source === k));
  function renderStyles() {
    const box = $('#styles'); box.innerHTML = '';
    for (const k of STYLE_IDS) {
      const lab = document.createElement('label'); lab.className = 'chip';
      lab.innerHTML = `<input type="checkbox" data-style="${k}"${state.offStyles.has(k) ? '' : ' checked'}>${D.STYLES[k]} <span class="hint">${usable.filter((m) => D.stylesOf(m).includes(k)).length}</span>`;
      lab.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) state.offStyles.delete(k); else state.offStyles.add(k); styleNote(); schedule(); });
      box.appendChild(lab);
    }
    styleNote();
  }
  function styleNote() {
    const poses = D.poses.filter((p) => p.id !== 'neutral'), n = (list) => list.filter((x) => D.styleUsed(x, state.offStyles)).length;
    const moves = n(usable), set = n(poses), combos = D.combos.filter((c) => c.steps.every((st) => D.styleUsed(D.moveIndex[st.move] || D.poseIndex[st.pose] || {}, state.offStyles))).length;
    // the levels that are left with hardly anything to dance
    const few = C.DIFFICULTIES.map((d) => [d, n(usable.filter((m) => m.level <= C.LEVEL_CAP[d]))]).filter(([, k]) => k < 8);
    $('#styleNote').textContent = `使うもの：動き ${moves}/${usable.length}、ポーズ ${set}/${poses.length}、コンビ ${combos}/${D.combos.length}。` +
      (!moves ? '動きが1つもありません。種類を1つ以上選んでください。' : few.length ? `動きが少ない難易度：${few.map(([d, k]) => `${d} ${k}個`).join('、')}（同じ動きのくり返しが増え、0個だとほとんど踊りません）。` : '') + (!set && moves ? '決めのポーズは入りません。' : '');
    $('#styleNote').classList.toggle('warnText', !moves || few.length > 0);
  }
  renderStyles();
  const allStyles = (on) => { state.offStyles = new Set(on ? [] : STYLE_IDS); renderStyles(); schedule(); };
  $('#btnStylesOn').addEventListener('click', () => allStyles(true));
  $('#btnStylesOff').addEventListener('click', () => allStyles(false));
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
  // ---- more or less of a kind of move, by the part of the song (Composer opts.prefer) ---------
  // One row per request; a row without a kind of move yet does nothing.
  state.prefer = [];
  const PLACES = [[2, '盛り上がり（サビなど）'], [1, '普通（メロなど）'], [0, '静かな所'], ['all', '曲全体']];
  const AMOUNTS = [['most', 'すごく多め'], ['more', '多め'], ['same', 'ふつう'], ['less', '少なめ'], ['none', '出さない']];
  const tagged = (list, tag) => list.filter((x) => D.tagsOf(x).has(tag));
  const POSES = D.poses.filter((p) => p.id !== 'neutral');
  const TAG_IDS = Object.keys(D.TAGS).filter((t) => tagged(usable, t).length);
  const tagGroups = () => [...new Set(TAG_IDS.map((t) => D.TAGS[t].group))].map((g) => [g, TAG_IDS.filter((t) => D.TAGS[t].group === g)]);
  const goodPrefer = (e) => !!e && PLACES.some(([p]) => p === e.place) && AMOUNTS.some(([a]) => a === e.amount) && (e.tag === '' || TAG_IDS.includes(e.tag));
  function renderPrefers() {
    const box = $('#prefers'); box.innerHTML = '';
    state.prefer.forEach((e, i) => {
      const row = document.createElement('div'); row.className = 'prefer';
      row.innerHTML = `<select data-p="place" aria-label="場所">${PLACES.map(([v, t]) => opt(v, t, e.place)).join('')}</select>は` +
        `<select data-p="tag" aria-label="動きの分類">${opt('', '動きを選ぶ…', e.tag)}${tagGroups().map(([g, ts]) => `<optgroup label="${g}">${ts.map((t) => opt(t, D.TAGS[t].name, e.tag)).join('')}</optgroup>`).join('')}</select>を` +
        `<select data-p="amount" aria-label="多さ">${AMOUNTS.map(([v, t]) => opt(v, t, e.amount)).join('')}</select>` +
        `<button aria-label="この指定を消す">×</button><span class="hint out"></span>`;
      row.querySelectorAll('select').forEach((el) => el.addEventListener('change', () => {
        e[el.dataset.p] = el.dataset.p === 'place' && el.value !== 'all' ? +el.value : el.value;
        showPreferShares(); schedule();
      }));
      row.querySelector('button').addEventListener('click', () => { state.prefer.splice(i, 1); renderPrefers(); schedule(); });
      box.appendChild(row);
    });
    showPreferShares();
  }
  // under each row, how much of the map shown has that kind of move; below, what leaves too little
  function showPreferShares() {
    const r = state.results[state.tab], pool = r && new Set(r.comp.pool);
    document.querySelectorAll('#prefers .prefer').forEach((row, i) => {
      const e = state.prefer[i], out = row.querySelector('.out');
      if (!e.tag || !r) { out.textContent = ''; return; }
      const n = tagged(usable, e.tag).filter((m) => pool.has(m.id)).length, v = C.tagShare(r.comp.phrases, e.place, e.tag);
      out.textContent = `${state.tab} で使える動き ${n}個。` + (v == null ? 'この曲に、その強さの所はありません。' : `今の譜面では、踊る所の ${Math.round(v * 100)}%。`) +
        (v != null && v < 0.1 && (e.amount === 'more' || e.amount === 'most') ? 'ここには入りにくい動きです。近い分類も足してみてください。' : '');
    });
    const table = C.preferTable(state.prefer), short = [];
    for (const [lv, name] of [[0, '静か'], [1, '普通'], [2, '盛り上がり']]) {
      if (!r || !table[lv]) continue;
      const n = usable.filter((m) => pool.has(m.id) && C.preferWeight(table[lv], m) > 0).length;
      if (n < 8 && n < pool.size) short.push(`${name} ${n}個`);
    }
    $('#preferNote').textContent = short.length ? `「出さない」が多く、${state.tab} で使える動きが少ない所があります：${short.join('、')}。同じ動きのくり返しや休みが増えます。` : '';
    $('#preferNote').classList.toggle('warnText', short.length > 0);
  }
  $('#tagList').innerHTML = tagGroups().filter(([g]) => g !== 'ダンスの種類').map(([, ts]) => ts.map((t) => {
    const names = (list) => tagged(list, t).map((x) => x.name).join('、'), poses = names(POSES);
    return `<p><b>${D.TAGS[t].name}</b>：${names(usable)}${poses ? `／ポーズ：${poses}` : ''}</p>`;
  }).join('')).join('');
  const addPrefer = () => { state.prefer.push({ place: 2, tag: '', amount: 'more' }); renderPrefers(); };
  $('#btnPreferAdd').addEventListener('click', () => { addPrefer(); keepSettings(); });
  $('#preferOn').addEventListener('change', () => {
    $('#preferBody').hidden = !$('#preferOn').checked;
    if ($('#preferOn').checked && !state.prefer.length) addPrefer();
    schedule();
  });

  document.querySelectorAll('[data-diff]').forEach((c) => c.addEventListener('change', () => { markRows(); schedule(); }));
  function markRows() {
    document.querySelectorAll('[data-row]').forEach((tr) => tr.classList.toggle('off', !tr.querySelector('[data-diff]').checked));
  }
  markRows();
  $('#walls').addEventListener('change', schedule);
  $('#finale').addEventListener('change', schedule);
  $('#stops').addEventListener('change', schedule);
  $('#shoulderFit').addEventListener('change', schedule);
  for (const id of ['heads', 'steady']) $('#' + id).addEventListener('change', schedule);
  $('#quietAbs').addEventListener('change', () => { $('#quietDb').disabled = !$('#quietAbs').checked; schedule(); });
  // Another pattern, and back: the parts swapped by hand are kept with the pattern they were made in.
  const bank = new Map();
  function setSeed(n) {
    bank.set(state.seed, state.edits);
    state.seed = n; state.edits = bank.get(n) || {}; state.open = null;
    $('#seedOut').textContent = n; $('#btnSeedBack').disabled = n <= 1; schedule();
  }
  $('#btnSeed').addEventListener('click', () => setSeed(state.seed + 1));
  $('#btnSeedBack').addEventListener('click', () => setSeed(Math.max(1, state.seed - 1)));
  $('#btnSeedBack').disabled = true;

  // ---- settings kept for the next visit ------------------------------------------------------
  // Everything in the settings pane, the genre, the difficulty shown and the map's author; not
  // what belongs to one song (tempo, phrase starts, title). Kept in this browser only.
  const KEEP = 'dance-workshop-settings';
  const own = () => [...document.querySelectorAll('#settingsSec input[id]')].filter((el) => el.type === 'range' || el.type === 'checkbox');
  const snapshot = () => {
    const values = {}, diffs = {};
    for (const el of own()) values[el.id] = el.type === 'checkbox' ? el.checked : +el.value;
    for (const d of C.DIFFICULTIES) {
      const tr = document.querySelector(`[data-row="${d}"]`);
      diffs[d] = { on: tr.querySelector('[data-diff]').checked };
      tr.querySelectorAll('[data-k]').forEach((el) => { diffs[d][el.dataset.k] = el.value; });
    }
    return { genre: $('#genre').value, values, diffs, off: [...state.off].sort(), offStyles: [...state.offStyles].sort(), prefer: state.prefer.map((e) => Object.assign({}, e)) };
  };
  const FIRST = snapshot();
  function applySettings(v) {
    // before the check box: turning it on with no rows adds an empty one
    state.prefer = (Array.isArray(v.prefer) ? v.prefer : []).filter(goodPrefer).map((e) => ({ place: e.place, tag: e.tag, amount: e.amount })); renderPrefers();
    if (C.GENRES[v.genre]) { $('#genre').value = v.genre; showGenre(); }
    for (const el of own()) {
      const x = (v.values || {})[el.id];
      if (el.type === 'checkbox' ? typeof x !== 'boolean' : typeof x !== 'number') continue;
      if (el.type === 'checkbox') el.checked = x; else el.value = x;
      el.dispatchEvent(new Event(el.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
    }
    for (const d of C.DIFFICULTIES) {
      const tr = document.querySelector(`[data-row="${d}"]`), x = (v.diffs || {})[d]; if (!x) continue;
      if (typeof x.on === 'boolean') tr.querySelector('[data-diff]').checked = x.on;
      tr.querySelectorAll('[data-k]').forEach((el) => { if ([...el.options].some((o) => o.value === String(x[el.dataset.k]))) el.value = x[el.dataset.k]; });
    }
    markRows();
    state.off = new Set((Array.isArray(v.off) ? v.off : []).filter((id) => D.moveIndex[id])); renderMoveList();
    state.offStyles = new Set((Array.isArray(v.offStyles) ? v.offStyles : []).filter((k) => STYLE_IDS.includes(k))); renderStyles();
  }
  // how many settings differ from the first values, on the pane's tab
  function countChanged(now) {
    let n = now.genre !== FIRST.genre ? 1 : 0;
    for (const k in FIRST.values) if (now.values[k] !== FIRST.values[k]) n++;
    for (const d in FIRST.diffs) for (const k in FIRST.diffs[d]) if (now.diffs[d][k] !== FIRST.diffs[d][k]) n++;
    n += now.off.length + now.offStyles.length + (now.values.preferOn ? now.prefer.filter((e) => e.tag).length : 0);
    $('#changed').textContent = n || ''; $('#btnReset').disabled = !n;
  }
  let restoring = true;
  function keepSettings() {
    const now = snapshot(); countChanged(now);
    if (restoring) return;
    try { localStorage.setItem(KEEP, JSON.stringify(Object.assign(now, { tab: state.tab, mapper: $('#mapper').value }))); } catch (e) { /* no storage: only this visit */ }
  }
  function restoreSettings() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(KEEP)); } catch (e) { /* none */ }
    if (v && v.values) { applySettings(v); if (C.DIFFICULTIES.includes(v.tab)) state.tab = v.tab; if (typeof v.mapper === 'string') $('#mapper').value = v.mapper; }
    restoring = false; keepSettings();
  }
  $('#btnReset').addEventListener('click', () => { applySettings(FIRST); schedule(); setStatus('調整を初めの値に戻しました。'); });
  $('#mapper').addEventListener('change', keepSettings);

  // ---- loading -----------------------------------------------------------------------
  const setStatus = (text, p) => {
    $('#status').textContent = text;
    if (p != null) $('#prog').style.width = p >= 1 ? '0' : `${(p * 100).toFixed(1)}%`;
  };
  // ---- the parts of the screen ------------------------------------------------------------
  // the map on the left stays in view; on the right one pane at a time
  function showPane(id) {
    document.querySelectorAll('[data-pane]').forEach((b) => {
      const on = b.dataset.pane === id;
      b.classList.toggle('on', on); b.setAttribute('aria-selected', on); $('#' + b.dataset.pane).hidden = !on;
    });
    if (id === 'exportSec') state.sawExport = true;
  }
  document.querySelectorAll('[data-pane]').forEach((b) => b.addEventListener('click', () => {
    showPane(b.dataset.pane);
    // on a phone: the pane to the top of the screen; else back up from far down a long pane
    const bar = document.querySelector('.panes');
    if (window.matchMedia('(max-width: 900px)').matches) bar.parentElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else { const top = bar.parentElement.getBoundingClientRect().top; if (top < 0) window.scrollBy(0, top - 60); }
  }));
  showPane('resultSec');
  // the main action from anywhere; a title the game cannot show is pointed out once first
  $('#topExport').addEventListener('click', () => {
    if (!$('#asciiWarn').hidden && !state.sawExport) { showPane('exportSec'); setStatus('曲名などに、ゲームで表示できない文字があります。直すか、そのままでよければもう一度「書き出す」を押してください。'); return; }
    $('#btnExport').click();
  });
  $('#btnFile').addEventListener('click', () => $('#file').click());
  $('#btnFile').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } });
  // a song dropped anywhere on the page
  for (const t of ['dragover', 'dragleave', 'drop']) document.addEventListener(t, (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); document.body.classList.toggle('dragging', t === 'dragover');
    if (t === 'drop' && e.dataTransfer.files[0]) { const f = e.dataTransfer.files[0]; f.arrayBuffer().then((b) => load(b, f.name)); }
  });
  $('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';                    // so the same file can be chosen again
    if (f) await load(await f.arrayBuffer(), f.name);
  });

  async function load(bytes, name) {
    stopPlay();
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase();
    state.file = { name, bytes, ext };
    state.sections = { levels: [], repeats: [] }; state.openSec = null; state.open = null;
    state.edits = {}; bank.clear(); state.sawExport = false;      // parts swapped by hand belong to the last song
    P.cursor = 0; setLoop(false);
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
    const c = state.an.candidates[0] || { bpm: 120, phase: 0, unsure: true };
    state.tempo = { bpm: c.bpm, phase: c.phase, nudge: 0, db: 'auto', unsure: c.unsure, track: null, half: false };
    $('#bpm').value = c.bpm; $('#nudge').value = 0; $('#nudgeOut').textContent = '+0 ms'; $('#downbeat').value = 'auto'; $('#heads').value = 'auto';
    renderCandidates();
    $('#start').hidden = true; $('#bench').hidden = $('#actions').hidden = false;
    setStatus('解析しました。', 1);
    showClock();
    onTempoChange();
  }

  function renderCandidates() {
    const box = $('#cands'); box.innerHTML = '';
    for (const c of state.an.candidates.slice(0, 4)) {
      const b = document.createElement('button');
      b.textContent = `${c.bpm}`;
      b.title = 'この BPM にする';
      b.addEventListener('click', () => { Object.assign(state.tempo, { bpm: c.bpm, phase: c.phase, unsure: c.unsure, half: false }); $('#bpm').value = c.bpm; onTempoChange(); });
      box.appendChild(b);
    }
  }
  $('#bpm').addEventListener('change', () => {
    const bpm = +$('#bpm').value;
    if (!(bpm >= 40 && bpm <= 300) || !state.an) return;
    const { phase, unsure } = S.phaseFor(state.an.A, bpm);
    Object.assign(state.tempo, { bpm, phase, unsure, half: false });
    onTempoChange();
  });
  $('#btnHalf').addEventListener('click', () => {
    if (!state.an) return;
    if (tracking()) { state.tempo.half = !state.tempo.half; state.tempo.beats.unsure = false; }
    else { state.tempo.phase = S.halfOff(state.an.A, state.tempo.bpm, state.tempo.phase); state.tempo.unsure = false; }   // not unsure: the user has decided
    onTempoChange();
  });
  $('#track').addEventListener('change', () => { state.tempo.track = $('#track').checked; onTempoChange(); });
  $('#downbeat').addEventListener('change', () => { state.tempo.db = $('#downbeat').value; onTempoChange(); });

  const misfitText = (v) => `この BPM では、曲の約${Math.round(v * 10) * 10}%で拍がずれていきそうです。`;
  const HALF_NOTE = '拍が半拍ずれているかもしれません（曲の音から決めきれませんでした）。クリック音で確かめて、ずれていたら「半拍ずらす」を押してください。';
  // the beats followed one by one, for songs whose tempo changes (on by itself where one tempo
  // does not fit, unless the user says otherwise); null = one steady tempo
  const SURE = 0.85;           // below this share of beats found again, the user is told to listen
  function tracking() {
    const t = state.tempo;
    if (!(t.track == null ? t.misfit : t.track)) return null;
    if (t.beatsOf !== t.bpm) { t.beatsOf = t.bpm; t.beats = S.trackBeats(state.an.A, t.bpm); }
    return t.beats;
  }
  // What to check by ear about the beats in use (the ones followed, or the one steady tempo), said
  // in the tempo pane and above the result: misfit (share of the song one tempo does not fit),
  // vague (tenths of the followed beats that are not sure), unsure (maybe half a beat off).
  function tempoDoubts() {
    const t = state.tempo, tr = tracking();
    return tr ? { misfit: 0, vague: tr.sure < SURE ? Math.max(1, Math.round((1 - tr.sure) * 10)) : 0, unsure: tr.unsure }
      : { misfit: t.misfit, vague: 0, unsure: t.unsure };
  }
  const bpmText = () => {
    const g = state.grid; if (g.map.steady) return `${g.bpm}`;
    const [a, b] = g.map.range().map(Math.round); return a === b ? `約${a}` : `約${a}〜${b}`;
  };
  function onTempoChange() {
    if (!state.an) return;
    const t = state.tempo;
    t.nudge = +$('#nudge').value;
    // the sound range: no dancing before its start, after its end and in silent beats
    state.an.snd = S.soundRange(state.an.A, +$('#silence').value);
    $('#soundSpan').textContent = `音がある所：${mmss(state.an.snd.start)}〜${mmss(state.an.snd.end)}（曲の長さ ${mmss(state.an.buffer.duration)}）。無音の所には振りを入れません。`;
    if (t.misfitOf !== t.bpm) { t.misfitOf = t.bpm; t.misfit = S.tempoMisfit(state.an.A, t.bpm); }
    const tr = tracking();
    state.grid = S.beatGrid(state.an.A, state.an.snd, t.bpm, t.phase, t.nudge, t.db === 'auto' ? null : +t.db, tr && (t.half ? S.halfBeats(tr.times) : tr.times));
    state.grid.map = TM.make(state.grid);
    if (t.db === 'auto') $('#downbeat').options[0].textContent = `自動（${state.grid.downbeat + 1}）`;
    $('#track').checked = !!tr;
    $('#trackNote').hidden = !tr;
    $('#trackNote').textContent = tr ? `拍を1つずつ追いかけています（${bpmText()} BPM）。上の BPM は、追いかけ始めるときの目安です。` : '';
    const { misfit, vague, unsure } = tempoDoubts();
    $('#misfitNote').hidden = !vague && !misfit;
    $('#misfitNote').textContent = vague ? `この曲は拍がはっきりせず、約${vague}割の拍は自信がありません。クリック音で確かめてください。`
      : misfit ? `${misfitText(misfit)}途中でテンポが変わる曲や、演奏でゆれる曲では、「テンポの変化に合わせる」を入れてください。` : '';
    $('#halfNote').hidden = !unsure; $('#halfNote').textContent = unsure ? HALF_NOTE : '';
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
  function schedule() { clearTimeout(timer); timer = setTimeout(build, 150); keepSettings(); }

  async function build() {
    if (!state.grid) return;
    const v = ++version, st = settings(), g = state.grid;
    const song = { bpm: g.bpm, firstBeat: g.offset, beats: g.F.K, energy: g.F.energy, loud: g.F.loud, silent: g.F.silent, lag: g.LG.lag, endBeat: g.endBeat, edges: g.edges, low: g.accents.low, hi: g.accents.hi, stops: g.stops, times: g.times };
    const phaseTick = Math.round(g.offset * g.bpm / 60 * W.TICKS_PER_BEAT);
    const results = {};
    for (const diff of st.diffs) {
      setStatus(`${diff} を組み立てています…`);
      await tick();
      if (v !== version) return;
      const pl = L.placement(L.BASE_SCALES[diff], st.adjust, st.limits);
      const scale = L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, st.limits);
      if (st.eye !== EYE_DEFAULT) scale.eye = L.cm(st.eye);
      const comp = C.compose(song, Object.assign({ difficulty: diff, scale, seed: state.seed, walls: st.walls, minMove: st.minMove, maxMoveSpeed: st.maxMoveSpeed, leadIn: 2, freq: st.freq, answer: st.answer, kime: st.kime, groove: st.rhythm, contrast: st.contrast, accents: st.accents, phrasing: st.phrasing, vary: st.vary, stops: st.stops, finale: st.finale, genre: st.genre, para: st.para, exclude: st.exclude, offStyles: st.offStyles, prefer: st.prefer, quietDb: st.quietDb, heads: st.heads, steady: st.steady, levels: state.sections.levels, repeats: state.sections.repeats }, perDiff(diff)));
      // parts swapped by hand stay, where the same spot still has a part of the same length
      const kept = [];
      for (const e of state.edits[diff] || []) {
        const pi = comp.phrases.findIndex((ph) => ph.start === e.start && ph.kind !== 'rest');
        if (pi >= 0 && comp.swap(pi, e.si, e.steps, e.all)) kept.push(e);
      }
      state.edits[diff] = kept;
      results[diff] = finish({ scale, base: pl.notes, comp, phaseTick, song });
    }
    if (v !== version) return;
    // the measures of the map before, to compare with (only of the same song and beats)
    for (const d of Object.keys(results)) {
      const old = state.results[d];
      if (!old) continue;
      if (old.song.energy !== song.energy) delete state.before[d];
      else if (JSON.stringify(old.dance) !== JSON.stringify(results[d].dance)) state.before[d] = old.dance;
    }
    state.results = results;
    if (!results[state.tab]) state.tab = st.diffs[0] || null;
    setStatus(st.diffs.length ? '譜面ができました。' : '難易度を1つ以上選んでください。');
    renderTabs(); renderResult(); renderDiffRows();
  }

  // objects and checks of a composed map (again after a part is swapped)
  function finish(r) {
    r.objects = L.toObjects([r.comp.item], r.scale, r.phaseTick);
    r.notes = r.base.slice();
    if (r.objects.pulled) r.notes.push(`届く距離の外に出るノーツ ${r.objects.pulled} 個を、体の中心へ寄せました（斜め、肩から遠い所、両手を広げる所）`);
    r.problems = L.checkWalls(r.objects);
    r.dance = M.measure({ objects: r.objects, phrases: r.comp.phrases, danceStep: r.comp.danceStep, phaseTick: r.phaseTick, song: r.song });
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
        b.textContent = x.name + (D.oneHand(x.steps[0].move) ? ' ✋' : '');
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
    const sec = state.grid.map.secOfTick(Math.max(...ticks)) - state.grid.map.secOfTick(Math.min(...ticks));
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
      b.innerHTML = `${d}<small>${notesPerSecond(state.results[d]).toFixed(1)}/秒</small>`; b.className = d === state.tab ? 'on' : '';
      b.title = `${d}：1秒あたり ${notesPerSecond(state.results[d]).toFixed(1)} ノーツ`;
      b.addEventListener('click', () => { state.tab = d; keepSettings(); renderTabs(); renderResult(); });
      box.appendChild(b);
    }
    $('#btnExport').disabled = !Object.keys(state.results).length;
    $('#btnEditor').disabled = !Object.keys(state.results).length;
    $('#topExport').disabled = $('#btnExport').disabled;
    $('#exportInfo').textContent = `${Object.keys(state.results).join('・')} を1つのファイルに入れます。いらない難易度は「調整」でチェックを外します。`;
  }

  const secOfBeat = (b) => state.grid.map.sec(b);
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
      tr.innerHTML = `<td class="t">${mmss(+tr.dataset.t)}</td><td><button class="tag${set ? ' set' : ''}" style="background:${color};color:${ph.label === '休み' ? 'var(--muted)' : '#fff'}">${ph.label}</button></td><td class="parts"></td>`;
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
          b.addEventListener('click', () => {
            state.open = state.open && state.open.pi === pi && state.open.si === si ? null : { pi, si }; state.openSec = null;
            seek(secOfBeat(ph.start));
            renderResult();
          });
        }
        cell.appendChild(b);
      });
      if (ph.short && ph.kind !== 'rest') {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = 'つなぎ';
        cell.prepend(f);
      }
      if (ph.comboName) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = `コンビ：${ph.comboName}`;
        cell.prepend(f);
      }
      if (ph.vary) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = `変奏：${ph.vary === 'small' ? '次のために小さく' : ph.vary === 'grow' ? '前より大きく' : D.VARIANTS[ph.vary]}`;
        cell.prepend(f);
      }
      if (ph.build) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = '↑盛り上げ';
        cell.appendChild(f);
      }
      if (cut < Infinity) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = `${r.comp.finale}（最後の決め）`;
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
    $('#stats').textContent = `ノーツ ${notes.length}（うちレール ${rails}）・1秒あたり ${notesPerSecond(r).toFixed(1)}・壁 ${walls}・BPM ${bpmText()}` +
      (k > 1 ? '（2拍で1カウント）' : k < 1 ? '（盛り上がりは半拍で1カウント）' : '') +
      `・届く範囲 横${Math.round(r.scale.x * 13.65)}cm×縦${Math.round(r.scale.y * 13.65)}cm`;
    // what needs a look goes above the table, the rest is folded away below it
    const msgs = $('#msgs'), warns = $('#warns'); msgs.innerHTML = warns.innerHTML = '';
    const add = (text, cls) => { const li = document.createElement('li'); li.textContent = text; if (cls) li.className = cls; (cls ? warns : msgs).appendChild(li); };
    for (const n of r.notes) add(n);            // done for the player already, nothing to act on
    if (r.comp.stats.edges) add(`曲がはっきり変わる所 ${r.comp.stats.edges} か所のうち ${r.comp.stats.edgeHeads} か所が、フレーズの頭になっています` + (r.comp.stats.links ? `（合わせるための短いつなぎ ${r.comp.stats.links} か所）。` : '。'));
    if (r.comp.stats.stops) add(`音が抜けて手を止める所：${r.comp.stats.stops}か所`);
    if (r.comp.stats.varied) add(`変奏：くり返し ${r.comp.stats.repeats} か所のうち ${r.comp.stats.varied} か所を、少し変えました。`);
    if (r.comp.stats.para) {
      const { got, goal } = r.comp.stats.para, both = (o) => `片手ずつ ${pct(o.hands)}・打つ ${pct(o.hit)}・なぞる ${pct(o.trace)}・回す ${pct(o.circle)}`;
      add(`パラパラの割合を優先中：${both(got)}（目標は ${both(goal)}）`);
    }
    if (r.comp.finale) add(`最後の決めのポーズ：${r.comp.finale}`);
    if (r.comp.stats.lean) add(`ポーズやフレーズの終わりで横へ大きく出る所 ${r.comp.stats.lean} か所に、反対側から壁を入れました（体ごと傾けるので、そこのノーツは上限より ${L.LEAN_CM}cm 外まで届きます）。`);
    if (r.comp.stats.lopsided) add(`片手や左右で形の違う動き ${r.comp.stats.lopsided} 個のうち ${r.comp.stats.answered} 個を、すぐあとに反対の手でもくり返しました。`);
    if (r.comp.stats.silenced) add(`曲の無音の所に当たる動き ${r.comp.stats.silenced} 個を休みにしました。`);
    { const cs = r.comp.stats;
      add(`「静か」の区間：${cs.quiet} / ${cs.slots}` + (cs.quietDb
        ? (cs.quietLifted ? `（盛り上がりより ${cs.quietDb}dB 以上小さくない ${cs.quietLifted} 区間を「普通」にしました）` : `（盛り上がりより ${cs.quietDb}dB 以上小さい所だけ）`)
        : '（曲の中の順位だけで決めています）')); }
    for (const p of r.problems) add(`壁のルール違反：${p}`, 'warn');
    if (r.comp.stats.usable < r.comp.stats.available) add(`手の速さの上限で、使える動きが ${r.comp.stats.available} 個中 ${r.comp.stats.usable} 個になっています。`, r.comp.stats.usable < 8 ? 'warn' : '');
    if (r.comp.stats.compromise) add(`「次の動きまでの移動」「次の動きへ移る速さ」の条件を満たせなかった所が ${r.comp.stats.compromise} か所あります（一番近い動きを使っています）。`, 'warn');
    const doubts = tempoDoubts();
    if (doubts.misfit) add(misfitText(doubts.misfit) + '途中でテンポが変わる曲かもしれません。', 'warn');
    for (const text of [doubts.vague && `拍がはっきりしない曲で、約${doubts.vague}割の拍は自信がありません。 `, doubts.unsure && '拍が半拍ずれているかもしれません。 ']) {
      if (!text) continue;
      const li = document.createElement('li');
      li.textContent = text;
      const b = document.createElement('button'); b.textContent = '「曲とテンポ」で確かめる';
      b.addEventListener('click', () => showPane('tempoSec'));
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    if (!warns.querySelector('.warn')) add('チェック（頭の前・目の高さ・両手の間隔・速さ・壁のルール）はすべて通りました。', 'ok');
    const nl = state.sections.levels.length, nr = state.sections.repeats.length;
    if (nl || nr) {
      const li = document.createElement('li');
      li.textContent = `手で変えた区間：${[nl ? `強さ ${nl} か所` : '', nr ? `くり返し ${nr} か所` : ''].filter(Boolean).join('・')}（すべての難易度に効きます） `;
      const b = document.createElement('button'); b.textContent = '自動に戻す';
      b.addEventListener('click', () => { state.sections = { levels: [], repeats: [] }; state.openSec = null; build(); });
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    const edits = (state.edits[state.tab] || []).length;
    if (edits) {
      const li = document.createElement('li');
      li.textContent = `手で入れ替えた動き：${edits} か所 `;
      const b = document.createElement('button'); b.textContent = '元に戻す';
      b.addEventListener('click', () => { state.edits[state.tab] = []; state.open = null; build(); });
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    renderRuler(r.dance, state.before[state.tab]);
    renderCounts(r); showPreferShares();
    prepareView(r);
    drawStrip(); drawView();
  }

  // ---- the measures of the dance (docs/dance-system.md) ------------------------------
  const pct = (v) => `${Math.round(v * 100)}%`;
  const sound = (v) => (v ? `強い所 ${pct(v.strong)}・弱い所 ${pct(v.weak)}` : null);
  const RULER = [
    ['リズムのそろい方', '4拍ごとのリズムが、直前の4拍と同じ割合。高いほど規則的で、高すぎると単調', (m) => m.rhythm && m.rhythm.same != null && `${pct(m.rhythm.same)}（リズムの型 ${m.rhythm.kinds} 種類、一番多い型が ${pct(m.rhythm.top)}）`],
    ['手の速さ', '静か・普通・盛り上がりの、片手が1秒に動く距離', (m) => m.speed.some((v) => v != null) && m.speed.map((v) => (v == null ? '—' : Math.round(v))).join('・') + ' cm'],
    ['盛り上がりの差', '盛り上がりの手の速さが、普通の何倍か。1倍に近いと強弱が感じにくい', (m) => m.contrast != null && `${m.contrast.toFixed(2)} 倍`],
    ['速さの変化', '1つのフレーズの中で、拍ごとの手の速さがどれだけ変わるか。0% はずっと同じ速さ', (m) => m.change != null && pct(m.change)],
    ['左右のゆれ', '両手の真ん中が、4拍で左右にゆれる幅（片側）。自由に踊る人の胴は4拍で左右にゆれる', (m) => m.sway != null && `${m.sway.toFixed(1)} cm`],
    ['低い音との合い方', 'キックやベースが強い所と弱い所で、ノーツがある割合。差が大きいほど音に合わせている', (m) => sound(m.low)],
    ['高い音との合い方', 'スネアやハイハットが強い所と弱い所で、ノーツがある割合', (m) => sound(m.hi)],
  ];
  function renderRuler(now, before) {
    const box = $('#ruler'); box.innerHTML = '';
    for (const [name, hint, show] of RULER) {
      const tr = document.createElement('tr'), th = document.createElement('th'), small = document.createElement('small');
      th.scope = 'row'; th.textContent = name; small.textContent = hint; th.appendChild(small); tr.appendChild(th);
      for (const m of [now, before]) {
        const td = document.createElement('td');
        td.textContent = (m && show(m)) || '—'; if (m !== now) td.className = 'before';
        tr.appendChild(td);
      }
      box.appendChild(tr);
    }
  }

  // ---- section strip and front view --------------------------------------------------
  const strip = $('#strip'), view = $('#view');
  function drawStrip() {
    const r = state.results[state.tab]; if (!r || !state.an) return;
    const dpr = window.devicePixelRatio || 1, w = strip.clientWidth, h = 46;
    strip.width = w * dpr; strip.height = h * dpr;
    const g = strip.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const dur = state.an.buffer.duration, x = (s) => s / dur * w, k = r.comp.danceStep;
    for (const ph of r.comp.phrases) {
      const a = secOfBeat(ph.start), b = secOfBeat(ph.start + ph.beats * k);
      g.fillStyle = cssVar(COLORS[ph.label] || '--rest');
      g.fillRect(x(a) + 0.5, 8, Math.max(1, x(b) - x(a) - 1), h - 16);
    }
    // silent beats (no dancing there): grey, and after the end of the sound
    const gr = state.grid;
    g.fillStyle = 'rgba(120,120,120,.55)';
    for (let b = 0; b < gr.F.K; b++) if (gr.F.silent[b]) g.fillRect(x(secOfBeat(b)), h - 8, Math.max(1, x(secOfBeat(b + 1) - secOfBeat(b)) + 0.5), 6);
    if (state.an.snd.end < dur) g.fillRect(x(state.an.snd.end), h - 8, w - x(state.an.snd.end), 6);
    g.fillStyle = cssVar('--ink');
    for (const o of r.objects) if (o.wall) g.fillRect(x(gr.map.secOfTick(o.tick)) - 0.5, 2, 1.5, 6);
    if (P.loop) { g.strokeStyle = cssVar('--accent'); g.lineWidth = 2; g.strokeRect(x(P.loop.from), 5, Math.max(3, x(P.loop.to) - x(P.loop.from)), h - 10); }
    const t = songTime();
    g.fillStyle = cssVar('--accent'); g.fillRect(x(t) - 1, 0, 2, h);
  }
  for (const id of ['mannequin', 'groove']) $('#' + id).addEventListener('change', () => drawView());
  // press or drag along the strip to move through the song
  const stripSeek = (e) => {
    const rect = strip.getBoundingClientRect();
    seek(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * state.an.buffer.duration);
  };
  strip.addEventListener('pointerdown', (e) => { if (!state.an) return; strip.setPointerCapture(e.pointerId); stripSeek(e); });
  strip.addEventListener('pointermove', (e) => { if (state.an && strip.hasPointerCapture(e.pointerId)) stripSeek(e); });

  // the front view (src/front-view.js)
  let viewData = null, groove = null;
  // how much the mannequin moves with the beat: more where the song is loud, less in walls and rests
  const GROOVE = [0.6, 1, 1.4];
  function prepareView(r) {
    viewData = V.prepare(r.objects, state.grid.map.secOfTick);
    groove = { bpm: state.grid.bpm, from: 0, to: state.grid.endBeat,
      sizes: r.comp.phrases.map((ph) => [ph.start, ph.kind === 'rest' || ph.kind === 'wall' ? 0.6 : GROOVE[ph.level] || 1]) };
  }
  function drawView() {
    const st = settings();
    V.draw(view, viewData, {
      T: songTime(), limits: st.limits, eye: st.eye !== EYE_DEFAULT ? st.eye : null, mannequin: $('#mannequin').checked,
      groove: groove && $('#groove').checked ? window.DanceMannequin.grooveAt(state.grid.map.beat(songTime()), groove) : null,
      colors: { R: cssVar('--right'), L: cssVar('--left'), B: cssVar('--both'), wall: cssVar('--wall') },
    });
  }

  // ---- playback -----------------------------------------------------------------------
  const P = { ac: null, src: null, t0: 0, cursor: 0, raf: 0, loop: null };   // loop: { from, to } (s), a part played over and over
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
  function seek(t) {
    P.cursor = Math.max(0, t);
    if (P.loop && (t < P.loop.from || t >= P.loop.to)) P.loop = partAt(t);      // the loop goes along
    if (P.src) play(P.cursor); else { showClock(); drawStrip(); drawView(); highlight(); }
  }
  const showClock = () => { $('#clockNow').textContent = mmss(songTime()); $('#clockEnd').textContent = state.an ? ` / ${mmss(state.an.buffer.duration)}` : ''; };
  // the parts (phrases) of the map shown, in seconds; the one at time t
  const parts = () => { const r = state.results[state.tab]; return r ? r.comp.phrases.map((ph) => ({ from: secOfBeat(ph.start), to: secOfBeat(ph.start + ph.beats * r.comp.danceStep) })) : []; };
  const partAt = (t) => { const ps = parts(); return ps.find((q) => t >= q.from - 0.01 && t < q.to - 0.01) || ps.find((q) => q.from > t) || ps[ps.length - 1] || null; };
  function setLoop(on) { P.loop = on ? partAt(songTime()) : null; $('#btnLoop').setAttribute('aria-pressed', !!P.loop); drawStrip(); }
  $('#btnLoop').addEventListener('click', () => { setLoop(!P.loop); if (P.loop && P.src && songTime() < P.loop.from) seek(P.loop.from); });
  // a part back (to the start of this one first, unless it has only just begun) or on
  function goPart(d) {
    const t = songTime(), ps = parts(); if (!ps.length) return;
    const to = d > 0 ? ps.find((q) => q.from > t + 0.05) : ps.slice().reverse().find((q) => q.from < t - (P.src ? 0.8 : 0.05));
    seek(to ? to.from : d > 0 ? ps[ps.length - 1].from : ps[0].from);
  }
  $('#btnPrev').addEventListener('click', () => goPart(-1)); $('#btnNext').addEventListener('click', () => goPart(1));
  $('#btnPlay').addEventListener('click', () => (P.src ? stopPlay() : play()));
  function loop() {
    cancelAnimationFrame(P.raf);
    const step = () => {
      const t = songTime();
      if (P.loop && P.src && t >= P.loop.to) { play(P.loop.from); return; }
      showClock();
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
  // Scheduled a little ahead while the song plays (not all at once: a fixed number of clicks ran
  // out before the end of a long or fast song), so a tempo change also takes effect at once.
  let clickOn = false, clickNodes = [], clickTimer = 0, clickBeat = 0;
  const CLICK_AHEAD = 1.5;     // seconds scheduled ahead
  function stopClicks() {
    clearInterval(clickTimer); clickTimer = 0;
    for (const n of clickNodes) { try { n.stop(); } catch (e) { /* done */ } }
    clickNodes = [];
  }
  function startClicks() {
    stopClicks();
    if (!P.src || !state.grid) return;
    clickBeat = Math.max(0, Math.ceil(state.grid.map.beat(songTime()) - 1e-6));
    scheduleClicks();
    clickTimer = setInterval(scheduleClicks, 200);
  }
  function scheduleClicks() {
    if (!P.src || !state.grid) { stopClicks(); return; }
    const ac = P.ac, until = songTime() + CLICK_AHEAD;
    for (;;) {
      const b = clickBeat, t = secOfBeat(b);
      if (t > until || t > state.an.buffer.duration) break;
      clickBeat++;
      if (P.t0 + t < ac.currentTime) continue;      // fell behind (the tab was busy): skip, do not pile up
      // a short, bright tick (square wave) cuts through the song better than a soft sine
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = b % 4 === 0 ? 2000 : 1400;
      g.gain.setValueAtTime(b % 4 === 0 ? 0.5 : 0.35, P.t0 + t); g.gain.exponentialRampToValueAtTime(0.001, P.t0 + t + 0.05);
      o.connect(g); g.connect(ac.destination); o.start(P.t0 + t); o.stop(P.t0 + t + 0.06);
      o.onended = () => { const i = clickNodes.indexOf(o); if (i >= 0) clickNodes.splice(i, 1); };
      clickNodes.push(o);
    }
  }
  // On or off, next to the play button; it stays as it is set while the song starts and stops.
  function setClick(on) {
    clickOn = on;
    $('#btnClickP').setAttribute('aria-pressed', on); $('#clickState').textContent = on ? 'ON' : 'OFF';
    $('#btnClick').textContent = on ? 'クリック音を止める' : 'クリック音で確かめる';
    songLevel();
    if (on) startClicks(); else stopClicks();
  }
  $('#btnClickP').addEventListener('click', () => setClick(!clickOn));
  // in the tempo pane: on, and playing at once
  $('#btnClick').addEventListener('click', () => { setClick(!clickOn); if (clickOn && !P.src) play(); });

  // keys, unless something is being typed or chosen. A button just clicked gives the keys back.
  document.addEventListener('click', (e) => { const b = e.detail > 0 && e.target.closest('button'); if (b) b.blur(); });
  document.addEventListener('keydown', (e) => {
    const el = e.target, k = e.key.toLowerCase();
    if (!state.an || $('#bench').hidden || e.ctrlKey || e.metaKey || e.altKey || /^(SELECT|TEXTAREA|SUMMARY|A)$/.test(el.tagName) || (el.tagName === 'INPUT' && /text|number/.test(el.type))) return;
    const arrow = k === 'arrowleft' || k === 'arrowright';
    if (arrow && el.type === 'range') return;
    if (k === ' ') { if (el.tagName === 'BUTTON' || el.type === 'checkbox') return; $('#btnPlay').click(); }
    else if (k === 'c') setClick(!clickOn); else if (k === 'l') $('#btnLoop').click(); else if (arrow) goPart(k === 'arrowleft' ? -1 : 1); else return;
    e.preventDefault();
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
    for (const d of diffs) difficulties[d] = state.grid.map.toFile(state.results[d].objects);
    const zip = W.buildSynth({ meta, difficulties, audio: song.bytes, cover, durationSeconds: state.an.buffer.duration });
    return { zip, title, diffs };
  }
  // ---- to the editor ------------------------------------------------------------------
  // The map as parts (the composer's steps, each at its own tick), so the editor can move and
  // swap them; it is kept in this browser (src/project-store.js) and editor.html picks it up.
  function editorProject() {
    const st = settings(), g = state.grid, TPB = W.TICKS_PER_BEAT;
    const phaseTick = Math.round(g.offset * g.bpm / 60 * TPB);
    const diffs = {};
    let id = 1;
    for (const d of Object.keys(state.results)) {
      const r = state.results[d], k = r.comp.danceStep, items = [];
      let u = 0;
      for (const step of r.comp.steps) {
        const len = step.rest || (step.move ? D.moveIndex[step.move].beats * (step.stretch || 1) : step.beats || (step.body ? D.bodyIndex[step.body].beats : 1) || 1);
        if (!step.rest) items.push({ id: id++, type: 'part', tick: phaseTick + (r.comp.item.startBeat + u * k) * TPB, k, step: JSON.parse(JSON.stringify(step)) });
        u += len;
      }
      const pl = L.placement(L.BASE_SCALES[d], st.adjust, st.limits);
      diffs[d] = { k, scale: { x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, items };
    }
    const c = coverSource();
    return {
      version: 1, handoff: true, title: $('#title').value.trim(), artist: $('#artist').value.trim(), mapper: $('#mapper').value.trim(),
      bpm: g.bpm, offset: g.offset, times: g.times, limits: Object.assign({}, st.limits), eye: st.eye !== EYE_DEFAULT ? st.eye : null,
      cover: c ? { mime: c.mime, bytes: c.bytes } : null, diffs,
    };
  }
  $('#btnEditor').addEventListener('click', async () => {
    if (!Object.keys(state.results).length) return;
    const tab = window.open('', '_blank');      // now, while the click still counts (popup blockers)
    try {
      const f = state.file;
      await window.ProjectStore.save('current', editorProject());
      await window.ProjectStore.save('current-audio', { name: f.name, ext: f.ext, bytes: f.bytes, rate: f.rate || null, channels: f.channels || null });
      if (tab) tab.location.href = 'editor.html'; else location.href = 'editor.html';
    } catch (err) {
      if (tab) tab.close();
      setStatus(`エディタに渡せませんでした（${err.message}）。`);
    }
  });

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

  const makeCover = (title) => window.CoverArt.toPng(coverSource(), title);

  window.addEventListener('resize', () => { drawStrip(); });

  restoreSettings();
  window.DanceWorkshopState = state;   // for checking from the browser console
  window.DanceWorkshopBuildZip = buildZip;

  // for testing: index.html?src=<url of an audio file on the same server>
  const src = new URLSearchParams(location.search).get('src');
  if (src) fetch(src).then((r) => r.arrayBuffer()).then((b) => load(b, src.split('/').pop()));
})();
