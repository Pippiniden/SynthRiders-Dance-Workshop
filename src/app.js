/*
 * The main tool's screen: load a song, check the tempo, set reach / height / limits,
 * build one map per difficulty with DanceComposer, preview it and export a .synth.
 */
(function () {
  'use strict';
  const D = window.DanceDictionary, W = window.SynthWriter, L = window.DanceLayout;
  const C = window.DanceComposer, S = window.SongAnalysis, K = window.DanceCalibration, V = window.DanceFrontView, M = window.DanceMeasure, PM = window.ParaMeasure, WN = window.WaitNotes, TM = window.TempoMap, SP = window.SlowPlay;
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
    sections: { levels: [], repeats: [] },   // song parts set by hand (beats), see Composer opts.levels / repeats;
                           // map: [quiet, normal, loud] -> the level danced there (opts.levelMap), if it was changed
                           // levels with part: true are the marked parts (setMark), also { same: true }: danced like the first chorus
    pick: null,            // the part being marked: { from, to } (beats, null = not chosen yet)
    openSec: null,         // the phrase (start beat) whose section editor is shown
    like: null,            // the marked part whose like places are shown: { from, to, off: the ones not wanted, on: the unsure ones wanted }
  };

  // ---- settings ------------------------------------------------------------------
  // the shares of a para para song in place of these sliders (Composer opts.para); 0 still leaves out
  const PARA_OVER = ['f_hit', 'f_circle', 'f_trace', 'f_onehand'];
  // what opts.para sets itself (Composer PARA_SET): these sliders, the genre and the kinds of dance
  // rest while it is on, and are as they were when it goes off
  const PARA_FIXED = ['phrasing', 'accents', 'vary', 'answer'];
  const share = (v) => (!+v ? '出さない' : $('#para').checked ? '自動' : v);
  const sliders = {
    spread: (v) => `${v}%`, height: (v) => `${v}%`, lift: (v) => `${v > 0 ? '+' : ''}${v} cm`, eye: (v) => `${v} cm`, shoulderY: (v) => `${v > 0 ? '+' : ''}${v} cm`,
    side: (v) => `${v} cm`, top: (v) => `${v} cm`, bottom: (v) => `${v} cm`, diagUp: (v) => `${v} cm`, diagDown: (v) => `${v} cm`, opposite: (v) => `${v}%`, stretch: (v) => `${v}%`,
    f_hit: share, f_circle: share, f_trace: share,
    f_yellow: (v) => (+v ? v : '出さない'), f_walls: (v) => (+v ? v : '出さない'), f_onehand: share, f_combo: (v) => (+v ? v : '出さない'),
    silence: (v) => `${v} dB`, answer: (v) => `${v}%`, kime: (v) => (+v ? v : '入れない'), rhythm: (v) => (+v ? v : 'そろえない'), songRhythm: (v) => (+v ? v : '合わせない'), contrast: (v) => (+v ? v : 'つけない'), accents: (v) => (+v ? v : '合わせない'), phrasing: (v) => (+v ? v : '使わない'), vary: (v) => (+v ? v : '変えない'), minMove: (v) => `${v} cm`, quietDb: (v) => `${v} dB`, maxSpeed: (v) => `${(+v).toFixed(1)} m/秒`, nudge: (v) => `${v > 0 ? '+' : ''}${v} ms`,
  };
  for (const id of Object.keys(sliders)) {
    const el = $('#' + id), out = $('#' + id + 'Out');
    const show = () => { out.textContent = $('#para').checked && PARA_FIXED.includes(id) ? '自動' : sliders[id](el.value); };
    show();
    // the mark of the first value under the slider, which is also the way back to it (markFirst)
    const box = document.createElement('div'), home = document.createElement('button');
    box.className = 'range'; el.before(box); home.type = 'button'; home.className = 'home'; box.append(el, home);
    home.addEventListener('click', () => { putBack(el, firstOf(id)); el.focus(); });
    el.addEventListener('input', () => { show(); id === 'nudge' || id === 'silence' ? onTempoChange() : schedule(); });
  }
  const showPara = () => {
    const on = $('#para').checked;
    for (const id of PARA_OVER) {
      $('#' + id).closest('.field').classList.toggle('auto', on);
      $('#' + id + 'Out').textContent = sliders[id]($('#' + id).value);
    }
    for (const id of PARA_FIXED) {
      const el = $('#' + id); el.disabled = on; el.closest('.field').classList.toggle('auto', on);
      $('#' + id + 'Out').textContent = on ? '自動' : sliders[id](el.value);
    }
    $('#genre').disabled = on; showGenre(); renderStyles();
    $('#paraNote').textContent = on ? '薄い設定は自動で決まります。突き出す・回す・線をなぞる・片手だけは、0 にすると出ません。' : '';
  };
  $('#para').addEventListener('change', () => { showPara(); schedule(); });
  // the song's genre (Composer GENRES): picking one puts its starting values on the move
  // sliders; the genre itself also weighs the moves inside compose()
  const GENRE_HINT = {
    none: '', rock: '速く大きく打つ。壁は多め、長いレールは少なめ', pop: '鋭い動きと揺れる動き。決めとくり返しは多め',
    edm: '揺れる・回す動き、パラパラ、ヲタ芸。くり返しは多め', funk: 'ロッキング・ポッピング・ワッキング。止まる動きと決めは多め',
    hiphop: 'ポッピング、震える・鋭い動き。片手は多め', jazz: '揺れる・鋭い動き、ロッキング',
    ballad: '滑らかな動きと線をなぞる動き。決めは少なめ',
  };
  $('#genre').innerHTML = Object.entries(C.GENRES).map(([id, g]) => `<option value="${id}">${g.name}</option>`).join('');
  const showGenre = () => { $('#genreHint').textContent = $('#para').checked ? '「パラパラにする」がオンなので、ジャンルは使いません。' : GENRE_HINT[$('#genre').value] || ''; };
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
  const EYE_DEFAULT = 27;                         // cm: L.HEAD.y, provisional
  // the lengths taken with a tape measure: they only fill the settings when the button is pressed
  const BODY_IDS = { arm: 'bodyArm', width: 'bodyWidth', eyeDrop: 'bodyEyeDrop', stretch: 'bodyStretch' };
  for (const [k, id] of Object.entries(BODY_IDS)) { const el = $('#' + id); [el.min, el.max] = K.BODY.range[k]; el.value = K.BODY.first[k]; }
  // the height fills the three lengths, which can still be changed one by one
  [$('#bodyHeight').min, $('#bodyHeight').max] = K.HEIGHT.range; $('#bodyHeight').value = K.HEIGHT.first;
  $('#bodyHeight').addEventListener('input', (e) => {
    if (!quiet && e.target.value !== '' && e.target.checkValidity()) for (const [k, v] of Object.entries(K.fromHeight(+e.target.value))) $('#' + BODY_IDS[k]).value = v;
    showBody();
  });
  const EYE_NOW = () => (+$('#eye').value !== EYE_DEFAULT ? +$('#eye').value : K.EYE_IN_GAME);
  const bodyFit = () => {
    const ok = Object.values(BODY_IDS).every((id) => $('#' + id).value !== '' && $('#' + id).checkValidity());
    return ok ? K.fitBody(bodyNow(), EYE_NOW()) : null;
  };
  // what a fit sets: [slider, value]
  const fitValues = (f) => [...Object.entries(f.limits), ...Object.entries(f.adjust)];
  const showBody = () => {
    const f = bodyFit(), out = $('#bodyOut'), b = $('#btnBody'), h = $('#bodyHeight');
    $('#btnReach').disabled = $('#btnReachQuest').disabled = !f || h.value === '' || !h.checkValidity();
    if (h.value === '' || !h.checkValidity()) { b.disabled = true; out.textContent = `身長は ${K.HEIGHT.range.join('〜')} の範囲。`; return; }
    if (!f) { b.disabled = true; out.textContent = Object.entries(BODY_IDS).map(([k, id]) => [$('#' + id), K.BODY.range[k]]).filter(([el]) => el.value === '' || !el.checkValidity()).map(([el, r]) => `${nameOf(el)}は ${r[0]}〜${r[1]} の範囲`).join('。') + '。'; return; }
    const same = f.eye === +$('#eye').value && $('#shoulderFit').checked && fitValues(f).every(([id, v]) => +$('#' + id).value === v), l = f.limits;
    b.disabled = same;
    out.textContent = `${same ? '反映済み：' : ''}真横 ${l.side}cm・真上 ${l.top}cm・真下 ${l.bottom}cm、振りの大きさ ${f.adjust.spread}%` + (f.notes.length ? `。${f.notes.join('。')}。` : '');
  };
  const applyFit = (f) => {
    const set = (id, v) => { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input')); };
    if (f.eye != null) set('eye', f.eye);
    for (const [id, v] of fitValues(f)) set(id, v);
  };
  const fitShoulder = () => { $('#shoulderFit').checked = true; $('#shoulderFit').dispatchEvent(new Event('change', { bubbles: true })); };
  $('#btnBody').addEventListener('click', () => { const f = bodyFit(); if (!f) return; applyFit(f); fitShoulder(); showBody(); });
  // ---- the test map for these lengths (src/reach-test.js) ----
  const bodyNow = () => Object.fromEntries(Object.entries(BODY_IDS).map(([k, id]) => [k, +$('#' + id).value]));
  const reachSay = (text, kind) => window.DanceUI.message($('#reachNote'), text, kind);
  async function reachTest() {
    const T = window.DanceReachTest, height = +$('#bodyHeight').value, body = bodyNow();
    const cover = await window.CoverArt.toPng(null, T.title(height, body));
    const built = await T.build(body, { height, eye: EYE_NOW(), opposite: +$('#opposite').value, stretch: +$('#stretch').value, cover, coverBase64: base64(cover) });
    const by = new Map();
    for (const s of T.sameSpots(built.plan)) { const k = s.sounds.join('と'); by.set(k, (by.get(k) || []).concat(s.name)); }
    const same = [...by].map(([k, names]) => `${names.join('・')}の${k}`);
    built.same = same.length ? `「届く距離」の上限か下限のため、${same.join('、')}は同じ位置です。` : '';
    return built;
  }
  $('#btnReach').addEventListener('click', async () => {
    const b = $('#btnReach');
    b.disabled = true; reachSay('テスト用譜面を作成中…', 'busy');
    try {
      const built = await reachTest(), name = window.ShareMap.save(built.zip, `${built.title}.synth`);
      reachSay(`${name} を書き出しました。Quest の SynthRidersUC/CustomSongs に入れると遊べます。${built.same}`, 'ok');
    } catch (err) { reachSay(`書き出せませんでした：${err.message}`, 'err'); }
    b.disabled = false; showBody();
  });
  $('#btnReachQuest').hidden = !window.QuestSend.supported();
  if (window.QuestSend.supported()) window.QuestSend.button($('#btnReachQuest'), { ready: () => !$('#btnReach').disabled, build: reachTest, status: (text, p) => setStatus(text, p), note: $('#reachNote') });
  for (const id of ['bodyHeight', ...Object.values(BODY_IDS)]) {
    if (id !== 'bodyHeight') $('#' + id).addEventListener('input', showBody);
    $('#' + id).addEventListener('input', () => { if ($('#reachNote').dataset.kind !== 'busy') reachSay(''); });    // it was about the numbers before
    $('#' + id).addEventListener('change', (e) => {
      if (quiet) return;
      if (e.target.value === '') { e.target.value = firstOf(id); e.target.dispatchEvent(new Event('input')); }
      remember(); keepSettings();
    });
  }
  for (const id of ['side', 'top', 'bottom', 'diagUp', 'diagDown', 'shoulderY', 'eye', 'spread', 'height', 'lift']) $('#' + id).addEventListener('input', showBody);
  $('#shoulderFit').addEventListener('change', showBody);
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
    answer: +$('#answer').value / 100, kime: +$('#kime').value, rhythm: +$('#rhythm').value, songRhythm: +$('#songRhythm').value, contrast: +$('#contrast').value, accents: +$('#accents').value, phrasing: +$('#phrasing').value, vary: +$('#vary').value, stops: $('#stops').checked, finale: $('#finale').checked,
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
      div.innerHTML = `<b>${title} ${ms.length}</b>`;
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
  const offNow = () => ($('#para').checked ? new Set(C.PARA_OFF) : state.offStyles);
  function renderStyles() {
    const box = $('#styles'), para = $('#para').checked, off = offNow(); box.innerHTML = '';
    box.classList.toggle('auto', para);
    for (const id of ['#btnStylesOn', '#btnStylesOff']) $(id).disabled = para;
    for (const k of STYLE_IDS) {
      const lab = document.createElement('label'); lab.className = 'chip';
      lab.innerHTML = `<input type="checkbox" data-style="${k}"${off.has(k) ? '' : ' checked'}${para ? ' disabled' : ''}>${D.STYLES[k]} <span class="hint">${usable.filter((m) => D.stylesOf(m).includes(k)).length}</span>`;
      lab.querySelector('input').addEventListener('change', (e) => { if (e.target.checked) state.offStyles.delete(k); else state.offStyles.add(k); styleNote(); schedule(); });
      box.appendChild(lab);
    }
    styleNote();
  }
  function styleNote() {
    const off = offNow(), poses = D.poses.filter((p) => p.id !== 'neutral'), n = (list) => list.filter((x) => D.styleUsed(x, off)).length;
    const moves = n(usable), set = n(poses), combos = D.combos.filter((c) => c.steps.every((st) => D.styleUsed(D.moveIndex[st.move] || D.poseIndex[st.pose] || {}, off))).length;
    // the levels that are left with hardly anything to dance
    const few = C.DIFFICULTIES.map((d) => [d, n(usable.filter((m) => m.level <= C.LEVEL_CAP[d]))]).filter(([, k]) => k < 8);
    $('#styleNote').textContent = `動き ${moves}/${usable.length}・ポーズ ${set}/${poses.length}・コンビ ${combos}/${D.combos.length}` +
      (!moves ? '。使える動きがありません。1種類以上選んでください。' : few.length ? `。${few.map(([d, k]) => `${d} は ${k}個`).join('、')}しかなく、同じ動きのくり返しや休みが増えます。` : '') + (!set && moves ? '。決めポーズは入りません。' : '');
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
  // One row per request; a row without a kind of move yet does nothing. They belong to one song.
  state.prefer = [];
  const PLACES = [[2, 'サビなどの盛り上がり'], [1, 'メロなどの普通の所'], [0, '静かな所'], ['all', '曲全体']];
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
      out.textContent = `${state.tab}：使える動き ${n}個、` + (v == null ? 'この曲には該当する区間なし' : `今の譜面の ${Math.round(v * 100)}%`) +
        (v != null && v < 0.1 && (e.amount === 'more' || e.amount === 'most') ? '。前後の動きとつながりにくく、増えにくい分類です。' : '');
    });
    const table = C.preferTable(state.prefer), short = [];
    for (const [lv, name] of [[0, '静か'], [1, '普通'], [2, '盛り上がり']]) {
      if (!r || !table[lv]) continue;
      const n = usable.filter((m) => pool.has(m.id) && C.preferWeight(table[lv], m) > 0).length;
      if (n < 8 && n < pool.size) short.push(`${name} ${n}個`);
    }
    $('#preferNote').textContent = short.length ? `${state.tab} で使える動きが減っています：${short.join('、')}。同じ動きのくり返しや休みが増えます。` : '';
    $('#preferNote').classList.toggle('warnText', short.length > 0);
  }
  $('#tagList').innerHTML = tagGroups().filter(([g]) => g !== 'ダンスの種類').map(([, ts]) => ts.map((t) => {
    const names = (list) => tagged(list, t).map((x) => x.name).join('、'), poses = names(POSES);
    return `<p><b>${D.TAGS[t].name}</b>：${names(usable)}${poses ? `<br>ポーズ：${poses}` : ''}</p>`;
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
  const MAPPER = $('#mapper').value;
  const own = () => [...document.querySelectorAll('#settingsSec input[id]')].filter((el) => el.type === 'range' || el.type === 'checkbox' || el.type === 'number');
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
  let quiet = false;                    // many settings are being set at once: whoever does it calls schedule()
  function applySettings(v) { quiet = true; try { applyAll(v); } finally { quiet = false; } }
  function applyAll(v) {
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
  // ---- first values and the way back to them ---------------------------------------------------
  // Every setting shows its first value: a slider by a mark under it, a check box and a select once
  // they differ from it. The mark, the arrow beside a select, the button at each group's title and
  // the one for all of them put it back.
  const nameOf = (el) => (document.querySelector(`label[for="${el.id}"]`) || el.closest('label')).textContent.trim();
  // the genre moves the first values of the kinds of moves
  function firstOf(id) {
    if (id in SONG_FIRST) return SONG_FIRST[id]();
    const f = C.GENRES[$('#genre').value].freq[id.slice(2)];
    return id.startsWith('f_') && f != null ? f : FIRST.values[id];
  }
  // of the song pane: they start again with each song
  const SONG_FIRST = { nudge: () => 0, silence: () => -32, downbeat: () => 'auto', heads: () => 'auto', bpm: () => (state.an ? bestTempo().bpm : 120), track: () => !!state.tempo.misfit, title: () => baseName(), artist: () => '', mapper: () => MAPPER, genre: () => FIRST.genre };
  const bestTempo = () => state.an.candidates[0] || { bpm: 120, phase: 0, unsure: true };
  const baseName = () => (state.file ? state.file.name.replace(/\.[^.]+$/, '') : '');
  function putBack(el, v) {
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
    for (const t of el.type === 'checkbox' || el.tagName === 'SELECT' ? ['change'] : ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
  }
  // the arrow beside a select or a text box: there only while it is not at its first value
  const arrows = [];
  function arrow(el, first, name) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'back'; b.textContent = '↺'; b.hidden = true;
    const field = el.closest('.field'); if (field) field.querySelector('.top').append(b); else el.after(b);
    b.addEventListener('click', () => { putBack(el, first()); refreshArrows(); el.focus(); });
    arrows.push(() => {
      const v = String(first()), moved = String(el.value) !== v, o = el.options && [...el.options].find((x) => x.value === v);
      b.hidden = !moved; el.classList.toggle('moved', moved);
      const t = v ? `${name}を初期値「${o ? o.textContent : v}」に戻す` : `${name}を空欄に戻す`; b.title = t; b.setAttribute('aria-label', t);
    });
  }
  const refreshArrows = () => arrows.forEach((f) => f());
  for (const id of ['genre', 'downbeat', 'heads', 'bpm', 'title', 'artist', 'mapper']) arrow($('#' + id), () => firstOf(id), $('#' + id).closest('.field, .with-info').querySelector('label, .top').textContent.trim());
  for (const id of ['bodyHeight', ...Object.values(BODY_IDS)]) arrow($('#' + id), () => firstOf(id), nameOf($('#' + id)));
  document.querySelectorAll('[data-row] [data-k]').forEach((el) => { const d = el.closest('[data-row]').dataset.row; arrow(el, () => FIRST.diffs[d][el.dataset.k], `${d} の${el.closest('td').dataset.l}`); });
  // what is changed in one group of the settings pane (g), or in all of it
  function changes(now, g) {
    let n = own().filter((el) => el.id !== 'preferOn' && (!g || g.contains(el)) && now.values[el.id] !== firstOf(el.id)).length;
    if (!g || g.querySelector('#diffRows')) for (const d in FIRST.diffs) for (const k in FIRST.diffs[d]) if (now.diffs[d][k] !== FIRST.diffs[d][k]) n++;
    if (!g || g.querySelector('#moves')) n += now.off.length + now.offStyles.length;
    if ((!g || g.id === 'preferBox') && now.values.preferOn) n += now.prefer.filter((e) => e.tag).length;
    return n;
  }
  const groups = [...document.querySelectorAll('#settingsSec > details.grp')].map((g) => {
    const sum = g.querySelector('summary'), badge = document.createElement('span'), b = document.createElement('button');
    badge.className = 'badge'; badge.title = '初期値から変えた数';
    b.type = 'button'; b.className = 'reset'; b.textContent = '初期値に戻す'; b.setAttribute('aria-label', `「${sum.firstChild.textContent.trim() || sum.textContent.trim()}」を初期値に戻す`);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      // the values of now, with this group's own ones as they were at first
      const v = snapshot();
      for (const el of own()) if (g.contains(el)) v.values[el.id] = firstOf(el.id);
      if (g.querySelector('#diffRows')) v.diffs = FIRST.diffs;
      if (g.querySelector('#moves')) v.off = v.offStyles = [];
      if (g.id === 'preferBox') v.prefer = [];
      applySettings(v); schedule();
    });
    sum.append(badge, b);
    return { g, badge, b };
  });
  // all the marks: how many changes there are, and where
  function markChanged(now) {
    const n = changes(now) + (now.genre !== FIRST.genre ? 1 : 0);
    $('#changed').textContent = n || ''; $('#btnReset').disabled = !n;
    for (const { g, badge, b } of groups) { const k = changes(now, g); badge.textContent = k || ''; b.disabled = !k; }
    for (const id of Object.keys(sliders)) markFirst($('#' + id));
    for (const el of [...own(), $('#track')]) if (el.type === 'checkbox') { const box = el.closest('.chip'), v = firstOf(el.id); box.classList.toggle('moved', el.checked !== v); box.dataset.first = v ? 'オン' : 'オフ'; }
    refreshArrows();
    const t = state.tempo, song = state.an ? ['nudge', 'silence', 'downbeat', 'heads', 'bpm'].filter((id) => String($('#' + id).value) !== String(firstOf(id))).length + (t.half || Math.abs(t.phase - t.phase0) > 1e-6 ? 1 : 0) + ($('#track').checked !== !!t.misfit ? 1 : 0) : 0;
    $('#songChanged').textContent = song || ''; $('#btnSongReset').disabled = !song;
  }
  // the mark under a slider: where its first value is, and what it is
  const HOME_TEXT = (id, v) => (id.startsWith('f_') ? v || '出さない' : sliders[id](v));
  function markFirst(el) {
    const v = firstOf(el.id), box = el.parentElement, b = box.querySelector('.home'), moved = +el.value !== v, text = HOME_TEXT(el.id, v);
    box.style.setProperty('--at', (v - el.min) / (el.max - el.min)); box.closest('.field').classList.toggle('moved', moved);
    b.disabled = !moved; b.textContent = moved ? `${text} に戻す` : text;
    b.title = `初期値 ${text}`; b.setAttribute('aria-label', `${nameOf(el)}を初期値 ${text} に戻す`);
  }
  let restoring = true;
  function keepSettings() {
    const now = snapshot(); markChanged(now);
    if (restoring) return;
    delete now.prefer; delete now.values.preferOn;        // these belong to the song
    try { localStorage.setItem(KEEP, JSON.stringify(Object.assign(now, { tab: state.tab, mapper: $('#mapper').value }))); } catch (e) { /* no storage: only this visit */ }
  }
  function restoreSettings() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(KEEP)); } catch (e) { /* none */ }
    if (v && v.values) {
      delete v.prefer; delete v.values.preferOn;          // kept by an earlier version
      applySettings(v); if (C.DIFFICULTIES.includes(v.tab)) state.tab = v.tab; if (typeof v.mapper === 'string') $('#mapper').value = v.mapper;
    }
    restoring = false; keepSettings();
  }
  $('#btnReset').addEventListener('click', () => { applySettings(FIRST); state.note = '調整を初期値に戻しました。'; schedule(); });
  $('#btnSongReset').addEventListener('click', () => {
    if (!state.an) return;
    setTempo(bestTempo()); state.tempo.track = null;
    for (const id of ['nudge', 'silence']) { $('#' + id).value = firstOf(id); $('#' + id + 'Out').textContent = sliders[id](firstOf(id)); }
    $('#heads').value = 'auto'; $('#downbeat').value = state.tempo.db = 'auto';
    state.note = '曲とテンポを初期値に戻しました。'; onTempoChange();
  });

  // ---- undo and redo -----------------------------------------------------------------------------
  // All that can be set is looked at before every build and compared with what it was: a change
  // needs no word of its own to be taken back. A slider that is being dragged counts as one change.
  // The song itself is not in here; another song starts afresh.
  const hist = { undo: [], redo: [], cur: null, held: false, last: { name: '', at: 0 } };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const editsNow = () => [...new Map(bank).set(state.seed, state.edits)].map(([n, e]) => [n, Object.entries(e || {}).filter(([, list]) => list.length)]).filter(([, e]) => e.length).sort((a, b) => a[0] - b[0]);
  const capture = () => {
    const { bpm, phase, phase0, nudge, db, unsure, track, half, decided } = state.tempo;
    return copy({ set: snapshot(), seed: state.seed, edits: editsNow(), sections: state.sections, tempo: { bpm, phase, phase0, nudge, db, unsure: !!unsure, track: track == null ? null : track, half: !!half, decided: !!decided },
      heads: $('#heads').value, silence: +$('#silence').value, title: $('#title').value, artist: $('#artist').value, mapper: $('#mapper').value, cover: [state.cover.use, state.cover.picks.indexOf(state.cover.pick)] });
  };
  // what a change was, in the words of the screen ('' = nothing changed)
  function changeName(a, b) {
    const ne = (x, y) => JSON.stringify(x) !== JSON.stringify(y);
    if (a.set.genre !== b.set.genre) return '曲のジャンル';
    if (a.seed !== b.seed) return 'パターン';
    if (ne(a.edits, b.edits)) return '動きの入れ替え';
    if (ne(a.sections.map, b.sections.map)) return '判定の一括変更';
    if (ne(a.sections, b.sections)) return ne(a.sections.levels.filter((e) => e.part), b.sections.levels.filter((e) => e.part)) ? '範囲の指定' : '区間の指定';
    const t = [['bpm', 'BPM'], ['nudge', '拍の微調整'], ['db', '1拍目の位置'], ['track', 'テンポの変化に合わせる'], ['phase', '半拍ずらす'], ['half', '半拍ずらす'], ['decided', '半拍ずらす']].filter(([k, n], i, all) => a.tempo[k] !== b.tempo[k] && !all.slice(0, i).some(([q, m]) => m === n && a.tempo[q] !== b.tempo[q])).map(([, n]) => n);
    for (const id of ['heads', 'silence']) if (a[id] !== b[id]) t.push(nameOf($('#' + id)));
    if (t.length) return t.length > 1 && t[0] !== 'BPM' ? '曲とテンポ' : t[0];
    const v = Object.keys(b.set.values).filter((k) => k !== 'preferOn' && a.set.values[k] !== b.set.values[k]).map((k) => nameOf($('#' + k)));
    if (a.set.values.preferOn !== b.set.values.preferOn || ne(a.set.prefer, b.set.prefer)) v.push('こだわり指定');
    if (ne(a.set.offStyles, b.set.offStyles)) v.push('ダンスの種類');
    if (ne(a.set.off, b.set.off)) v.push('使う動き');
    for (const d in b.set.diffs) for (const k in b.set.diffs[d]) if (a.set.diffs[d][k] !== b.set.diffs[d][k]) v.push(k === 'on' ? `難易度 ${d}` : `${d} の${document.querySelector(`[data-row="${d}"] [data-k="${k}"]`).closest('td').dataset.l}`);
    if (v[0] === '身長' && Object.keys(b.set.values).every((k) => k.startsWith('body') || a.set.values[k] === b.set.values[k])) return '身長';
    if (v.length) return v.length > 1 ? `調整 ${v.length}か所` : v[0];
    for (const [k, n] of [['title', '曲名'], ['artist', 'アーティスト'], ['mapper', '譜面作者'], ['cover', 'ジャケット']]) if (ne(a[k], b[k])) return n;
    return '';
  }
  function remember() {
    if (!state.an || hist.held) return;
    const now = capture(), name = hist.cur ? changeName(hist.cur, now) : '';
    // the arrow keys on a slider: one change as long as they keep coming
    const on = document.activeElement, same = name && name === hist.last.name && Date.now() - hist.last.at < 900 && on.type === 'range' && nameOf(on) === name;
    if (name && !same) { hist.undo.push({ at: hist.cur, name }); if (hist.undo.length > 100) hist.undo.shift(); }
    if (name) { hist.redo = []; hist.last = { name, at: Date.now() }; }
    hist.cur = now; showHist();
  }
  const top = (list) => (list.length ? list[list.length - 1].name : '');
  const showHist = () => histButtons(top(hist.undo), top(hist.redo));
  function travel(from, to, done) {
    clearTimeout(timer); remember();                  // what was changed a moment ago counts
    const e = hist[from].pop(); if (!e) return;
    hist[to].push({ at: hist.cur, name: e.name });
    const h = copy(e.at);
    state.seed = h.seed; bank.clear(); for (const [n, ed] of h.edits) bank.set(n, Object.fromEntries(ed)); state.edits = bank.get(h.seed) || {};
    $('#seedOut').textContent = h.seed; $('#btnSeedBack').disabled = h.seed <= 1;
    state.sections = h.sections; state.pick = state.open = state.openSec = state.like = null;
    applySettings(h.set); state.prefer = h.set.prefer; renderPrefers();
    for (const k of ['title', 'artist', 'mapper']) $('#' + k).value = h[k];
    checkAscii(); state.cover.use = h.cover[0]; state.cover.pick = state.cover.picks[h.cover[1]] || null; showCover();
    Object.assign(state.tempo, h.tempo);
    $('#bpm').value = h.tempo.bpm; $('#downbeat').value = h.tempo.db; $('#heads').value = h.heads;
    for (const [id, v] of [['nudge', h.tempo.nudge], ['silence', h.silence]]) { $('#' + id).value = v; $('#' + id + 'Out').textContent = sliders[id](v); }
    onTempoChange(); hist.cur = capture(); hist.last.name = ''; showHist();
    state.note = `「${e.name}」を${done}。`; setStatus(state.note);
  }
  const histButtons = window.DanceUI.history(() => travel('undo', 'redo', '元に戻しました'), () => travel('redo', 'undo', 'やり直しました'));
  document.addEventListener('pointerdown', (e) => { hist.held = e.target.type === 'range' && !!e.target.closest('#settingsSec, #tempoSec'); });
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { if (hist.held) { hist.held = false; setTimeout(remember, 0); } });
  for (const id of ['title', 'artist', 'mapper']) $('#' + id).addEventListener('change', () => { remember(); keepSettings(); });

  // ---- loading -----------------------------------------------------------------------
  // p: how far the work is, 0..1. Before the first song it is all said in the middle of the page.
  const say = window.DanceUI.status($('#status'));
  const setStatus = (text, p, kind) => {
    const start = !$('#start').hidden;
    say(start ? '' : text, kind);
    if (start) window.DanceUI.message($('#startMsg'), text, kind || (p != null && p < 1 && /…$/.test(text) ? 'busy' : ''));
    if (p == null) return;
    const w = p >= 1 ? '0' : `${(p * 100).toFixed(1)}%`;
    $('#prog').style.width = w; $('#startBar i').style.width = w; $('#startBar').hidden = !start || p <= 0 || p >= 1;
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
    if (!$('#asciiWarn').hidden && !state.sawExport) { showPane('exportSec'); setStatus('曲名などにゲームで表示できない文字があります。このまま書き出す場合は、もう一度押してください。', null, 'warn'); return; }
    $('#btnExport').click();
  });
  // straight to the headset (src/quest-send.js); what to do there is said in the export pane
  window.QuestSend.button($('#btnQuest'), {
    ready: () => {
      if (!Object.keys(state.results).length) return false;
      if ($('#asciiWarn').hidden || state.askedAscii) return true;
      state.askedAscii = true; window.DanceUI.message($('#questNote'), '曲名などにゲームで表示できない文字があります。このまま送る場合は、もう一度押してください。', 'warn');
      return false;
    },
    build: () => buildZip(), status: (text, p) => { setStatus(text, p); if (text === 'Quest に送りました。') kept(); }, note: $('#questNote'),
  });
  $('#topQuest').hidden = !window.QuestSend.supported();
  $('#topQuest').addEventListener('click', () => { showPane('exportSec'); $('#btnQuest').click(); });
  $('#btnFile').addEventListener('click', () => $('#file').click());
  // a song dropped anywhere on the page. A map goes to the page that is for it.
  window.DanceUI.files(async ([f]) => {
    if (!/\.synth$/i.test(f.name)) { load(await f.arrayBuffer(), f.name); return; }
    if (!$('#start').hidden) {
      try { await window.ProjectStore.save('merge-chart', { name: f.name, bytes: await f.arrayBuffer() }); location.href = 'merge.html?handed'; return; } catch (e) { /* no storage */ }
    }
    setStatus('譜面のファイルです。「曲を合わせる」か「譜面エディタ」で開いてください。', null, 'warn');
  });
  $('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';                    // so the same file can be chosen again
    if (f) await load(await f.arrayBuffer(), f.name);
  });

  // What was set by hand for this song (sections, choruses, swapped parts) is only in this page:
  // ask before it goes, unless it was exported or handed to the editor as it is now.
  const byHand = () => {
    const { levels, repeats, map } = state.sections, swaps = new Set([state.edits, ...bank.values()].flatMap((e) => Object.values(e || {}).flat()));
    const n = levels.length + repeats.length + swaps.size + (map ? 1 : 0);
    return { n, key: n ? JSON.stringify([levels, repeats, map, [...swaps].map((e) => JSON.stringify(e)).sort()]) : '' };
  };
  const kept = () => { state.kept = byHand().key; };
  const losing = () => { const h = byHand(); return h.key !== (state.kept || '') ? h.n : 0; };
  window.addEventListener('beforeunload', (e) => { if (losing()) e.preventDefault(); });

  async function load(bytes, name) {
    const n = losing();
    if (n && !confirm(`手直しした ${n}か所は、まだ書き出していません。曲を変えると消えます。`)) return;
    stopPlay(); document.body.classList.add('loading');
    try { await loadSong(bytes, name); } finally { document.body.classList.remove('loading'); }
  }
  async function loadSong(bytes, name) {
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [, 'ogg'])[1].toLowerCase();
    // read first: a file that cannot be read leaves the work on the last song as it was
    let an;
    setStatus('曲を解析しています…', 0);
    try {
      an = await S.analyzeFile(bytes, (p) => setStatus('曲を解析しています…', p));
    } catch (err) {
      setStatus(`曲を読み込めませんでした：${err.message}`, 0, 'err');
      return;
    }
    state.an = an; state.file = { name, bytes, ext };
    state.sections = { levels: [], repeats: [] }; state.pick = state.like = null; state.openSec = null; state.open = null;
    state.edits = {}; bank.clear(); state.kept = ''; state.sawExport = state.askedAscii = false;      // parts swapped by hand belong to the last song
    // so are the wishes for more or less of a kind of move, and what can be taken back
    state.prefer = []; $('#preferOn').checked = false; $('#preferBody').hidden = true; renderPrefers();
    hist.undo = []; hist.redo = []; hist.cur = null; state.note = ''; showHist();
    P.cursor = 0; setLoop(false);
    $('#title').value = baseName(); $('#artist').value = '';
    $('#shareNote').value = ''; $('#shareOut').hidden = $('#btnShareText').hidden = $('#questNote').hidden = true;
    checkAscii();
    state.cover = { song: window.CoverArt.fromAudio(new Uint8Array(bytes)), pick: null, picks: [], use: 'song' };
    if (!state.cover.song) state.cover.use = 'drawn';
    showCover();
    const info = audioInfo(new Uint8Array(bytes), ext, state.an.buffer);
    state.file.rate = info.rate; state.file.channels = info.channels;
    $('#fileInfo').textContent = `${name}・${info.rate} Hz`;
    state.tempo = { nudge: 0, db: 'auto', track: null }; setTempo(bestTempo());
    for (const id of ['nudge', 'silence']) { $('#' + id).value = firstOf(id); $('#' + id + 'Out').textContent = sliders[id](firstOf(id)); }
    $('#downbeat').value = 'auto'; $('#heads').value = 'auto';
    renderCandidates();
    $('#start').hidden = true; $('#bench').hidden = $('#actions').hidden = false;
    setStatus('解析しました。', 1);
    showClock();
    onTempoChange();
  }

  // the one steady tempo: { bpm, phase, unsure }. phase0: where its beats were found (see 半拍ずらす)
  function setTempo(c) {
    Object.assign(state.tempo, { bpm: c.bpm, phase: c.phase, phase0: c.phase, unsure: !!c.unsure, half: false, decided: false });
    $('#bpm').value = c.bpm;
  }
  function renderCandidates() {
    const box = $('#cands'); box.innerHTML = '';
    for (const c of state.an.candidates.slice(0, 4)) {
      const b = document.createElement('button');
      b.textContent = `${c.bpm}`;
      b.title = `BPM を ${c.bpm} にする`;
      b.addEventListener('click', () => { setTempo(c); onTempoChange(); });
      box.appendChild(b);
    }
  }
  $('#bpm').addEventListener('change', () => {
    const bpm = +$('#bpm').value;
    if (!(bpm >= 40 && bpm <= 300) || !state.an) return;
    // a tempo that was measured has its beats already
    setTempo(state.an.candidates.find((c) => c.bpm === bpm) || Object.assign({ bpm }, S.phaseFor(state.an.A, bpm)));
    onTempoChange();
  });
  $('#btnHalf').addEventListener('click', () => {
    if (!state.an) return;
    if (tracking()) state.tempo.half = !state.tempo.half;
    else state.tempo.phase = S.halfOff(state.an.A, state.tempo.bpm, state.tempo.phase);
    state.tempo.decided = true;         // by ear: no longer a doubt
    onTempoChange();
  });
  $('#track').addEventListener('change', () => { state.tempo.track = $('#track').checked; onTempoChange(); });
  $('#downbeat').addEventListener('change', () => { state.tempo.db = $('#downbeat').value; onTempoChange(); });

  const misfitText = (v) => `この BPM では、曲の約${Math.round(v * 10) * 10}%で拍がずれます。`;
  const HALF_NOTE = '拍が半拍ずれている可能性があります。クリック音が拍と拍の間で鳴る場合は「半拍ずらす」を押してください。';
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
    return tr ? { misfit: 0, vague: tr.sure < SURE ? Math.max(1, Math.round((1 - tr.sure) * 10)) : 0, unsure: tr.unsure && !t.decided }
      : { misfit: t.misfit, vague: 0, unsure: t.unsure && !t.decided };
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
    $('#soundSpan').textContent = `振りを入れる範囲：${mmss(state.an.snd.start)}〜${mmss(state.an.snd.end)}`;
    if (t.misfitOf !== t.bpm) { t.misfitOf = t.bpm; t.misfit = S.tempoMisfit(state.an.A, t.bpm); }
    const tr = tracking();
    state.grid = S.beatGrid(state.an.A, state.an.snd, t.bpm, t.phase, t.nudge, t.db === 'auto' ? null : +t.db, tr && (t.half ? S.halfBeats(tr.times) : tr.times));
    state.grid.map = TM.make(state.grid);
    if (t.db === 'auto') $('#downbeat').options[0].textContent = `自動：${state.grid.downbeat + 1}つ目`;
    $('#track').checked = !!tr;
    $('#trackNote').hidden = !tr;
    $('#trackNote').textContent = tr ? `テンポの変化に追従中：${bpmText()} BPM` : '';
    const { misfit, vague, unsure } = tempoDoubts();
    $('#misfitNote').hidden = !vague && !misfit;
    $('#misfitNote').textContent = vague ? `約${vague}割の拍は、音から位置を特定できていません。クリック音で確かめてください。`
      : misfit ? `${misfitText(misfit)}途中でテンポが変わる曲や生演奏の曲では、「テンポの変化に合わせる」をオンにします。` : '';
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
  function schedule() { if (quiet) return; clearTimeout(timer); timer = setTimeout(build, 150); keepSettings(); }

  async function build() {
    if (!state.grid) return;
    remember();
    const v = ++version, st = settings(), g = state.grid;
    const song = { bpm: g.bpm, firstBeat: g.offset, beats: g.F.K, energy: g.F.energy, loud: g.F.loud, silent: g.F.silent, lag: g.LG.lag, endBeat: g.endBeat, edges: g.edges, low: g.accents.low, hi: g.accents.hi, stops: g.stops, times: g.times };
    const phaseTick = Math.round(g.offset * g.bpm / 60 * W.TICKS_PER_BEAT);
    const results = {};
    for (const diff of st.diffs) {
      setStatus(state.note || `${diff} を作成中…`);
      await tick();
      if (v !== version) return;
      const pl = L.placement(L.BASE_SCALES[diff], st.adjust, st.limits);
      const scale = L.limitScale({ x: pl.x, y: pl.y, dy: pl.dy, shoulderY: pl.shoulderY, shoulderX: pl.shoulderX }, st.limits);
      if (st.eye !== EYE_DEFAULT) scale.eye = L.cm(st.eye);
      const comp = C.compose(song, Object.assign({ difficulty: diff, scale, seed: state.seed, walls: st.walls, minMove: st.minMove, maxMoveSpeed: st.maxMoveSpeed, leadIn: 2, freq: st.freq, answer: st.answer, kime: st.kime, groove: st.rhythm, songRhythm: st.songRhythm, contrast: st.contrast, accents: st.accents, phrasing: st.phrasing, vary: st.vary, stops: st.stops, finale: st.finale, genre: st.genre, para: st.para, exclude: st.exclude, offStyles: st.offStyles, prefer: st.prefer, quietDb: st.quietDb, heads: st.heads, steady: st.steady, levels: state.sections.levels, levelMap: state.sections.map, repeats: sameChorus().concat(state.sections.repeats) }, perDiff(diff)));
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
    if (hist.cur && !hist.held) hist.cur.edits = copy(editsNow());      // the ones that no longer fit are gone with the change just made
    // the measures of the map before, to compare with (only of the same song and beats)
    for (const d of Object.keys(results)) {
      const old = state.results[d];
      if (!old) continue;
      if (old.song.energy !== song.energy) delete state.before[d];
      else if (JSON.stringify(old.dance) !== JSON.stringify(results[d].dance)) state.before[d] = old.dance;
    }
    state.results = results;
    if (!results[state.tab]) state.tab = st.diffs[0] || null;
    setStatus(st.diffs.length ? state.note || '譜面ができました。' : '難易度を1つ以上選んでください。', null, st.diffs.length ? '' : 'warn');
    state.note = '';
    renderTabs(); renderResult(); renderDiffRows();
  }

  // objects and checks of a composed map (again after a part is swapped)
  function finish(r) {
    const dance = r.objects = L.toObjects([r.comp.item], r.scale, r.phaseTick);
    r.notes = r.base.slice();
    if (dance.pulled) r.notes.push(`届く距離を超えるノーツ ${dance.pulled}個を内側へ移動`);
    // the para para button: notes for the hand that waits while the other one dances
    r.waits = r.comp.stats.para ? WN.fill(dance, { limits: r.scale.limits, scale: r.scale, secOfTick: state.grid.map.secOfTick, maxSpeed: settings().maxMoveSpeed, phaseTick: r.phaseTick }) : null;
    if (r.waits) r.objects = r.waits.objects;
    r.problems = L.checkWalls(r.objects);
    r.dance = M.measure({ objects: dance, phrases: r.comp.phrases, danceStep: r.comp.danceStep, phaseTick: r.phaseTick, song: r.song });
    const lists = PM.partsOf(r.comp, r.song.edges), { total, items, spots } = PM.score(lists.parts);
    r.dance.para = { total, items, spots: spots.map((s) => ({ from: PM.beatAt(lists, s.at), beats: s.beats, name: (s.both ? '両手で' : '') + PM.NAMES[s.kind], most: s.both ? PM.LONGEST_TURN : PM.LONGEST[s.kind] })) };
    return r;
  }

  // ---- a song part by hand: its level and whether it repeats an earlier part ---------------
  // Kept in beats, so they hold for every difficulty (a phrase there takes the level of the
  // part its middle is in, and repeats when it starts in the part).
  const LEVELS_JA = [[-1, '休み'], [0, '静か'], [1, '普通'], [2, '盛り上がり']];
  const COLORS = { 静か: '--quiet', 普通: '--normal', 盛り上がり: '--loud', くり返し: '--copy', 壁: '--wall', 休み: '--rest' };
  function setSection(kind, from, to, value) {
    state.sections[kind] = state.sections[kind].filter((e) => e.part || !(e.from === from && e.to === to));
    if (value) state.sections[kind].push(Object.assign({ from, to }, value));
    schedule();
  }
  function sectionPanel(r, ph) {
    const k = r.comp.danceStep, from = ph.start, to = ph.start + ph.beats * k;
    const box = document.createElement('div'); box.className = 'swap sec';
    const name = (v) => (LEVELS_JA.find(([x]) => x === v) || [, '休み'])[1];
    const lvEdit = state.sections.levels.find((e) => !e.part && e.from === from && e.to === to);
    const mark = marks().find((e) => e.from <= (from + to) / 2 && (from + to) / 2 < e.to), like = sameChorus().find((e) => e.from <= from && from < e.to);
    const repEdit = state.sections.repeats.find((e) => e.from === from && e.to === to);
    box.innerHTML = `<div class="head"><b>${mmss(secOfBeat(from))}〜${mmss(secOfBeat(to))}</b> <span class="hint">全難易度に反映</span></div>`;
    // level
    const lab1 = document.createElement('label'); lab1.textContent = '強さ';
    const lv = document.createElement('select');
    lv.innerHTML = `<option value="auto">${mark ? `範囲の指定：${markName(mark)}` : `自動：${name(ph.autoLevel)}${mapped(ph.autoLevel) !== ph.autoLevel ? ` → 一括で${name(mapped(ph.autoLevel))}` : ''}`}</option>` + LEVELS_JA.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    lv.value = lvEdit ? String(lvEdit.level) : 'auto';
    lv.addEventListener('change', () => setSection('levels', from, to, lv.value === 'auto' ? null : { level: +lv.value }));
    lab1.appendChild(lv); box.appendChild(lab1);
    // repeat
    const lab2 = document.createElement('label'); lab2.textContent = 'くり返し';
    const rp = document.createElement('select');
    const auto = like && !repEdit ? `範囲の指定：${mmss(secOfBeat(like.of))} のサビと同じ` : ph.kind === 'copy' && !ph.repeatSet
      ? `自動：${mmss(secOfBeat(ph.copyOf))} ${ph.flipped ? 'の左右逆' : 'と同じ'}${ph.hook ? 'サビの振り' : '振り'}` : '自動：くり返しなし';
    const earlier = r.comp.phrases.filter((q) => q.start < from && q.kind !== 'rest');
    rp.innerHTML = `<option value="auto">${auto}</option><option value="none">くり返さない</option>` +
      earlier.map((q) => `<option value="${q.start}">${mmss(secOfBeat(q.start))} と同じ振り・${q.label}</option>`).join('');
    if (repEdit && repEdit.of != null && !earlier.some((q) => q.start === repEdit.of)) {
      rp.insertAdjacentHTML('beforeend', `<option value="${repEdit.of}">${mmss(secOfBeat(repEdit.of))} と同じ振り</option>`);
    }
    rp.value = repEdit ? (repEdit.of == null ? 'none' : String(repEdit.of)) : 'auto';
    rp.addEventListener('change', () => setSection('repeats', from, to, rp.value === 'auto' ? null : { of: rp.value === 'none' ? null : +rp.value }));
    lab2.appendChild(rp); box.appendChild(lab2);
    if (ph.repeatSet === 'copy' && ph.kind !== 'copy' && !ph.short) {
      const n = document.createElement('div'); n.className = 'hint';
      n.textContent = '区切りの位置が違うため、この難易度ではくり返しになりません。';
      box.appendChild(n);
    }
    const hint = document.createElement('div'); hint.className = 'hint';
    hint.textContent = '「同じ振り」を選ぶと、強さの指定より元の区間の振りが優先されます。';
    box.appendChild(hint);
    const many = document.createElement('button'); many.textContent = '曲全体でまとめて決める';
    many.addEventListener('click', () => { $('#markBox').open = true; $('#markBox').scrollIntoView({ block: 'nearest' }); $('#markBox summary').focus({ preventScroll: true }); });
    box.appendChild(many);
    return box;
  }

  // ---- marking a whole part of the song ("from here to here is the chorus") -----------------
  // Kept with the levels set by hand (part: true), on bar lines. The strip picks a part while the
  // box is open; "ここから" / "ここまで" take the place being played.
  const KINDS = [['chorus', 'サビ', { level: 2, chorus: true }], ['loud', '盛り上がり', { level: 2 }], ['normal', '普通', { level: 1 }], ['quiet', '静か', { level: 0 }], ['rest', '休み', { level: -1 }]];
  const kindOf = (e) => (KINDS.find(([, , v]) => v.level === e.level && !!v.chorus === !!e.chorus) || KINDS[2]);
  const markName = (e) => kindOf(e)[1];
  const marks = () => state.sections.levels.filter((e) => e.part).sort((a, b) => a.from - b.from);
  const markSpan = (e) => `${mmss(secOfBeat(e.from))}〜${mmss(secOfBeat(e.to))}`;
  const lastBar = () => Math.ceil((state.grid.endBeat + 1) / 4) * 4;
  const barAt = (t) => Math.max(0, Math.min(lastBar(), Math.round(state.grid.map.beat(t) / 4) * 4));
  // the later choruses that dance the first one again, as Composer opts.repeats
  function sameChorus() {
    const all = marks().filter((e) => e.chorus);
    return all.slice(1).filter((e) => e.same).map((e) => ({ from: e.from, to: e.to, of: all[0].from }));
  }
  // What was set there before gives way: a marked part keeps what is outside, a single phrase goes.
  function setMark(from, to, value) {
    const out = [];
    for (const e of state.sections.levels) {
      if (!e.part) { const mid = (e.from + e.to) / 2; if (mid < from || mid >= to) out.push(e); continue; }
      if (e.to <= from || e.from >= to) { out.push(e); continue; }
      if (e.from < from) out.push(Object.assign({}, e, { to: from }));
      if (e.to > to) out.push(Object.assign({}, e, { from: to }));
    }
    if (value) out.push(Object.assign({}, value, { from, to, part: true }));
    state.sections.levels = out;
    renderMarks(); drawStrip(); schedule();
  }
  // ---- every part judged quiet, normal or loud turned into another one -----------------------
  const mapped = (level) => (state.sections.map && level >= 0 ? state.sections.map[level] : level);
  function setMap(map) {
    if (map.some((v, i) => v !== i)) state.sections.map = map; else delete state.sections.map;
    renderMap(); schedule();
  }
  const mapNow = () => state.sections.map || [0, 1, 2];
  {
    const box = $('#mapRow'), names = LEVELS_JA.filter(([v]) => v >= 0);
    for (const [v, name] of names) {
      const lab = document.createElement('label'), sel = document.createElement('select');
      sel.dataset.from = v; sel.setAttribute('aria-label', `自動で「${name}」になった所`);
      sel.innerHTML = names.map(([to, n]) => opt(to, to === v ? 'そのまま' : `${n}にする`, v)).join('');
      sel.addEventListener('change', () => setMap(mapNow().map((x, i) => (i === v ? +sel.value : x))));
      lab.innerHTML = `<i style="background:var(${COLORS[name]})"></i>${name}は`; lab.appendChild(sel); box.appendChild(lab);
    }
    const b = document.createElement('button'); b.id = 'mapSwap'; b.className = 'toggle'; b.textContent = '普通と盛り上がりを入れ替える';
    b.addEventListener('click', () => { const m = mapNow(); setMap(m[1] === 2 && m[2] === 1 ? [m[0], 1, 2] : [m[0], 2, 1]); });
    box.appendChild(b);
  }
  function renderMap() {
    const m = mapNow();
    $('#mapRow').querySelectorAll('select').forEach((s) => { s.value = m[s.dataset.from]; });
    $('#mapSwap').setAttribute('aria-pressed', m[1] === 2 && m[2] === 1);
  }

  // ---- the places like a marked part (SongAnalysis.likeParts): shown to choose from ----------
  const LIKE_SURE = 0.6;
  let likeOf = { F: null, all: new Map() };
  // in beats, without what is marked already: a place mostly marked is left out, one that a marked
  // part only touches gives way to it
  function likePlaces(e) {
    if (likeOf.F !== state.grid.F) likeOf = { F: state.grid.F, all: new Map() };
    const key = e.from + '-' + e.to, all = marks(), out = [];
    if (!likeOf.all.has(key)) likeOf.all.set(key, S.likeParts(state.grid.F, e.from / 4, e.to / 4));
    for (const p of likeOf.all.get(key)) {
      let from = p.from * 4, to = p.to * 4; const n = to - from;
      for (const m of all) { if (m.to <= from || m.from >= to) continue; if (m.from <= from) from = m.to; else if (m.to >= to) to = m.from; else to = from; }
      if (to - from > n / 2) out.push({ id: p.from, from, to, sure: p.score >= LIKE_SURE, key: p.key });
    }
    return out;
  }
  const likeOn = (p) => (p.sure ? !state.like.off.includes(p.id) : state.like.on.includes(p.id));
  const isLike = (e) => !!state.like && state.like.from === e.from && state.like.to === e.to;
  const openLike = (e) => { state.like = e && { from: e.from, to: e.to, off: [], on: [] }; };
  function likePanel(e) {
    const box = document.createElement('div'), list = likePlaces(e), name = markName(e); box.className = 'like';
    const short = e.to - e.from < 16;
    box.innerHTML = `<div class="hint">${short ? '4小節より短い範囲では探せません。' : list.length ? `似た所です。聴いて確かめ、${name}にする所を選びます。` : 'ほかに似た所は見つかりませんでした。'}</div>`;
    for (const p of list) {
      const row = document.createElement('div');
      row.innerHTML = `<label><input type="checkbox"${likeOn(p) ? ' checked' : ''}> ${markSpan(p)}</label><span class="hint">${p.sure ? 'よく似ている' : '少し似ている'}${p.key ? '・キーが違う' : ''}${p.to - p.from < (e.to - e.from) * 0.75 ? '・一部だけ' : ''}</span><button data-hear>聴く</button>`;
      row.querySelector('input').addEventListener('change', (ev) => {
        const l = state.like[p.sure ? 'off' : 'on'], put = ev.target.checked !== p.sure;
        state.like[p.sure ? 'off' : 'on'] = l.filter((x) => x !== p.id).concat(put ? [p.id] : []);
        renderMarks(); drawStrip();
        document.querySelectorAll('.like input')[list.indexOf(p)].focus();
      });
      row.querySelector('[data-hear]').addEventListener('click', () => hear(p));
      box.appendChild(row);
    }
    const on = list.filter(likeOn);
    if (list.length) {
      const row = document.createElement('div'), b = document.createElement('button'); b.dataset.put = ''; b.disabled = !on.length;
      b.textContent = on.length ? `選んだ ${on.length}か所も「${name}」にする` : `選んだ所も「${name}」にする`;
      b.addEventListener('click', () => { state.like = null; for (const p of on) setMark(p.from, p.to, kindOf(e)[2]); });
      row.appendChild(b); box.appendChild(row);
    }
    return box;
  }
  const hear = (e) => { if (P.loop) setLoop(false); seek(secOfBeat(e.from)); if (!P.src) play(); };
  const dropMark = (e) => { state.sections.levels = state.sections.levels.filter((x) => x !== e); };
  function setPick(p) { state.pick = p; renderMarks(); drawStrip(); }
  function pickEnd(end) {
    if (!state.grid) return;
    showPane('resultSec'); $('#markBox').open = true;
    const b = barAt(songTime()), p = Object.assign({ from: null, to: null }, state.pick);
    p[end] = b;
    if (p.from != null && p.to != null && p.to <= p.from) p[end === 'from' ? 'to' : 'from'] = null;
    setPick(p);
  }
  $('#markFrom').addEventListener('click', () => pickEnd('from'));
  $('#markTo').addEventListener('click', () => pickEnd('to'));
  $('#markBox').addEventListener('toggle', () => { if (!$('#markBox').open) state.pick = null; strip.classList.toggle('marking', $('#markBox').open); renderMarks(); drawStrip(); });
  for (const [id, name, value] of [...KINDS, ['auto', '自動に戻す', null]]) {
    const b = document.createElement('button');
    b.textContent = name; b.dataset.kind = id; b.disabled = true;
    b.addEventListener('click', () => { const p = state.pick; state.pick = null; openLike(value && p.to - p.from >= 16 ? p : null); setMark(p.from, p.to, value); });
    $('#markKinds').appendChild(b);
  }
  function renderMarks() {
    const p = state.pick, ready = !!p && p.from != null && p.to != null, all = marks(), at = (b) => (b == null ? '？' : mmss(secOfBeat(b)));
    $('#markPick').textContent = p ? `${at(p.from)} 〜 ${at(p.to)}` : '範囲は未選択';
    $('#markKinds').querySelectorAll('button').forEach((b) => { b.disabled = !ready; });
    $('#markCount').textContent = all.length || '';
    const box = $('#marks'); box.innerHTML = '';
    const first = all.find((e) => e.chorus);
    if (state.like && !all.some(isLike)) state.like = null;
    renderMap();
    for (const e of all) {
      const row = document.createElement('div'); row.className = 'mark';
      row.innerHTML = `<select aria-label="この範囲の種類">${KINDS.map(([id, name]) => opt(id, name, kindOf(e)[0])).join('')}</select>` +
        ['from', 'to'].map((end) => `<span class="end"><button data-end="${end}" data-d="-4" aria-label="${end === 'from' ? '始まり' : '終わり'}を1小節前へ">◀</button><b>${mmss(secOfBeat(e[end]))}</b><button data-end="${end}" data-d="4" aria-label="${end === 'from' ? '始まり' : '終わり'}を1小節後ろへ">▶</button></span>`).join('〜') +
        `<button data-play>聴く</button><button data-like aria-expanded="${isLike(e)}">似た所</button>` + '<button data-del aria-label="この範囲の指定を消す">×</button>' +
        (e.chorus && e !== first ? `<label class="hint"><input type="checkbox"${e.same ? ' checked' : ''}> ${mmss(secOfBeat(first.from))} のサビと同じ振りにする</label>` : '');
      row.querySelector('select').addEventListener('change', (ev) => { dropMark(e); setMark(e.from, e.to, Object.assign({ same: !!e.same }, KINDS.find(([id]) => id === ev.target.value)[2])); });
      row.querySelectorAll('[data-end]').forEach((b) => {
        const v = e[b.dataset.end] + +b.dataset.d, n = Object.assign({}, e, { [b.dataset.end]: v });
        b.disabled = v < 0 || v > lastBar() || n.to - n.from < 4;
        b.addEventListener('click', () => { dropMark(e); if (isLike(e)) openLike(n); setMark(n.from, n.to, n); });
      });
      row.querySelector('[data-play]').addEventListener('click', () => hear(e));
      row.querySelector('[data-like]').addEventListener('click', () => { openLike(isLike(e) ? null : e); renderMarks(); drawStrip(); });
      row.querySelector('[data-del]').addEventListener('click', () => { dropMark(e); renderMarks(); drawStrip(); schedule(); });
      const same = row.querySelector('input');
      if (same) same.addEventListener('change', () => { e.same = same.checked; schedule(); });
      if (isLike(e)) row.appendChild(likePanel(e));
      box.appendChild(row);
    }
  }

  // ---- swapping a part by hand --------------------------------------------------------
  const GROUP_JA = { hit: '突き出す', circle: '回す', trace: 'なぞる' };
  function swapPanel(r, pi, si) {
    const ph = r.comp.phrases[pi];
    const o = r.comp.swapOptions(pi, si);
    const box = document.createElement('div'); box.className = 'swap';
    if (!o) { box.textContent = '壁と休みは入れ替えの対象外です。'; return box; }
    const shared = r.comp.phrases.some((q, i) => i !== pi && q.steps === ph.steps);
    const ok = o.options.filter((x) => x.ok), ng = o.options.length - ok.length;
    box.innerHTML = `<div class="head"><b>${o.current}</b> ${o.length * r.comp.danceStep}拍　入れ替え候補 ${ok.length}個` +
      (ng ? ` <span class="hint">前後とつながらない ${ng}個は除外</span>` : '') + '</div>' +
      (shared ? '<label class="all"><input type="checkbox" checked> 同じ振りの区間もまとめて変える</label>' : '');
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
          finish(r); state.open = null; remember();
          renderResult(); renderDiffRows();
        });
        row.appendChild(b);
      }
      list.appendChild(row);
    }
    box.appendChild(list);
    if (!ok.length) box.appendChild(Object.assign(document.createElement('p'), { className: 'hint', textContent: '前後とつながる動きがありません。' }));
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
      auto.textContent = r && r.comp.settings.countStep === 'auto' ? STEP_JA[r.comp.settings.step] || r.comp.danceStep + '拍' : '';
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
    $('#exportInfo').textContent = `書き出す難易度：${Object.keys(state.results).join('・')}`;
  }

  const secOfBeat = (b) => state.grid.map.sec(b);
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
        const name = D.moveIndex[st.move] ? D.moveIndex[st.move].name : st.body ? D.bodyIndex[st.body].name : D.poseIndex[st.pose].name + (st.prep ? '・起点から' : '');
        const b = document.createElement(st.body ? 'span' : 'button');
        b.className = 'part' + (state.open && state.open.pi === pi && state.open.si === si ? ' on' : '');
        b.textContent = name + (st.mirror ? '・左右逆' : '');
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
        f.className = 'part'; f.textContent = `変奏：${ph.vary === 'small' ? '小さく' : ph.vary === 'grow' ? '大きく' : D.VARIANTS[ph.vary]}`;
        cell.prepend(f);
      }
      if (ph.build) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = '↑盛り上げ';
        cell.appendChild(f);
      }
      if (cut < Infinity) {
        const f = document.createElement('span');
        f.className = 'part'; f.textContent = `最後の決め：${r.comp.finale}`;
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
    $('#stats').textContent = `ノーツ ${notes.length}・レール ${rails}・壁 ${walls}・1秒あたり ${notesPerSecond(r).toFixed(1)}・BPM ${bpmText()}` +
      (k > 1 ? '・2拍で1カウント' : k < 1 ? '・盛り上がりは半拍で1カウント' : '');
    // what needs a look goes above the table, the rest is folded away below it
    const msgs = $('#msgs'), warns = $('#warns'); msgs.innerHTML = warns.innerHTML = '';
    const add = (text, cls) => { const li = document.createElement('li'); li.textContent = text; if (cls) li.className = cls; (cls ? warns : msgs).appendChild(li); };
    for (const n of r.notes) add(n);            // done for the player already, nothing to act on
    add(`ノーツが届く範囲：横 ${Math.round(r.scale.x * 13.65)}cm・縦 ${Math.round(r.scale.y * 13.65)}cm`);
    if (r.comp.stats.edges) add(`曲の切り替わり ${r.comp.stats.edges}か所のうち ${r.comp.stats.edgeHeads}か所でフレーズが始まる` + (r.comp.stats.links ? `・調整用のつなぎ ${r.comp.stats.links}か所` : ''));
    if (r.comp.stats.stops) add(`音が抜けて手を止める所：${r.comp.stats.stops}か所`);
    if (r.comp.stats.varied) add(`変奏：くり返し ${r.comp.stats.repeats}か所のうち ${r.comp.stats.varied}か所`);
    if (r.comp.stats.para) {
      const { got, goal } = r.comp.stats.para, both = (o) => `片手ずつ ${pct(o.hands)}・打つ ${pct(o.hit)}・なぞる ${pct(o.trace)}・回す ${pct(o.circle)}`;
      const { again = 0, pairs = 0, echo = 0 } = r.comp.stats;
      if (again + pairs + echo) add(`パラパラのくり返し：8カウントを丸ごと ${again}か所・前半だけ ${pairs}か所・8カウントの中で前半をもう1度 ${echo}か所`);
      add(`待つ手のノーツ：持ち続けるレール ${r.waits.rails}本・単発 ${r.waits.taps}個` + (r.waits.missed ? `・置けない所 ${r.waits.missed}か所` : ''));
      add(`パラパラの割合：${both(got)}`); add(`パラパラの目標：${both(goal)}`);
    }
    if (r.comp.stats.para) for (const s of r.dance.para.spots.slice(0, 3)) add(`${mmss(secOfBeat(s.from))} から「${s.name}」動きが ${Math.round(s.beats)}拍続きます（本物のパラパラはほぼ${s.most}拍まで）`, 'warn');
    if (r.comp.finale) add(`最後の決めポーズ：${r.comp.finale}`);
    if (r.comp.stats.lean) add(`横へ大きく出る ${r.comp.stats.lean}か所に反対側の壁を追加。体が傾くぶん、届く距離は ${L.LEAN_CM}cm 広く計算`);
    if (r.comp.stats.lopsided) add(`左右で違う動き ${r.comp.stats.lopsided}個のうち ${r.comp.stats.answered}個は、続けて反対の手でも踊る`);
    if (r.comp.stats.silenced) add(`無音に当たる動き ${r.comp.stats.silenced}個を休みに変更`);
    { const cs = r.comp.stats;
      add(`「静か」の区間：${cs.slots}区間のうち ${cs.quiet}区間` + (cs.quietDb ? `・盛り上がりより ${cs.quietDb}dB 以上小さい所だけ` : '') + (cs.quietLifted ? `・${cs.quietLifted}区間を「普通」に変更` : '')); }
    for (const p of r.problems) add(`壁のルール違反：${p}`, 'warn');
    if (r.comp.stats.usable < r.comp.stats.available) add(`手の速さの上限により、使える動きは ${r.comp.stats.available}個のうち ${r.comp.stats.usable}個`, r.comp.stats.usable < 8 ? 'warn' : '');
    if (r.comp.stats.compromise) add(`「次の動きまでの最低移動」「次の動きへ移る最高速度」に収まらない所が ${r.comp.stats.compromise}か所あります。`, 'warn');
    const doubts = tempoDoubts();
    if (doubts.misfit) add(misfitText(doubts.misfit), 'warn');
    for (const text of [doubts.vague && `約${doubts.vague}割の拍は、音から位置を特定できていません。`, doubts.unsure && '拍が半拍ずれている可能性があります。']) {
      if (!text) continue;
      const li = document.createElement('li');
      li.textContent = text;
      const b = document.createElement('button'); b.textContent = '「曲とテンポ」で確かめる';
      b.addEventListener('click', () => showPane('tempoSec'));
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    if (!warns.querySelector('.warn')) add('頭の前・目の高さ・両手の間隔・速さ・壁のチェック：問題なし', 'ok');
    const nm = marks().length, nl = state.sections.levels.length - nm, nr = state.sections.repeats.length;
    const map = state.sections.map;
    if (nm || nl || nr || map) {
      const li = document.createElement('li');
      li.textContent = `手で決めた区間：${[nm ? `範囲 ${nm}` : '', nl ? `強さ ${nl}` : '', nr ? `くり返し ${nr}` : '', map ? '判定の一括変更' : ''].filter(Boolean).join('・')}`;
      const b = document.createElement('button'); b.textContent = '全部自動に戻す';
      b.addEventListener('click', () => { state.sections = { levels: [], repeats: [] }; state.pick = state.like = null; state.openSec = null; build(); });
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    const edits = (state.edits[state.tab] || []).length;
    if (edits) {
      const li = document.createElement('li');
      li.textContent = `入れ替えた動き：${edits}か所`;
      const b = document.createElement('button'); b.textContent = '全部入れ替え前に戻す';
      b.addEventListener('click', () => { state.edits[state.tab] = []; state.open = null; build(); });
      li.className = 'note'; li.appendChild(b); warns.appendChild(li);
    }
    renderRuler(r.dance, state.before[state.tab]);
    renderCounts(r); showPreferShares(); renderMarks();
    prepareView(r);
    drawStrip(); drawView();
  }

  // ---- the measures of the dance (docs/dance-system.md) ------------------------------
  const pct = (v) => `${Math.round(v * 100)}%`;
  const sound = (v) => (v ? `強い所 ${pct(v.strong)}・弱い所 ${pct(v.weak)}` : null);
  const RULER = [
    ['リズムの一致', '4拍のリズムが直前の4拍と同じ割合', (m) => m.rhythm && m.rhythm.same != null && `${pct(m.rhythm.same)}・型は ${m.rhythm.kinds}種類・最多の型 ${pct(m.rhythm.top)}`],
    ['手の速さ', '片手が1秒に動く距離。左から静か・普通・盛り上がり', (m) => m.speed.some((v) => v != null) && m.speed.map((v) => (v == null ? '—' : Math.round(v))).join('・') + ' cm'],
    ['盛り上がりの差', '盛り上がりの手の速さが、普通の何倍か', (m) => m.contrast != null && `${m.contrast.toFixed(2)} 倍`],
    ['速さの変化', '1フレーズの中で手の速さが変わる幅。0% は一定', (m) => m.change != null && pct(m.change)],
    ['左右のゆれ', '両手の中心が4拍で左右に動く幅。中央から片側まで', (m) => m.sway != null && `${m.sway.toFixed(1)} cm`],
    ['低い音との一致', 'キックやベースが強い所と弱い所で、ノーツがある割合', (m) => sound(m.low)],
    ['高い音との一致', 'スネアやハイハットが強い所と弱い所で、ノーツがある割合', (m) => sound(m.hi)],
  ];
  RULER.push(
    ['パラパラらしさ', `講習ページ41曲の並べ方にどれだけ近いか。本物の曲も平均${PM.PAGES_TOTAL}点なので、それ以上は差がないと見てください`, (m) => m.para && m.para.total != null && `${Math.round(m.para.total)}点`],
    ['パラパラらしさの内訳', '次に来る動き、動きの長さの並び、同じ種類を続けすぎないか、割合とくり返し', (m) => m.para && Object.entries(m.para.items).map(([key, v]) => `${PM.NAMES_OF[key]} ${Math.round(v)}`).join('・')],
    ['同じ種類の続けすぎ', '本物より長く続く所。長い順に3つまで', (m) => m.para && (m.para.spots.slice(0, 3).map((s) => `${mmss(secOfBeat(s.from))} から「${s.name}」が ${Math.round(s.beats)}拍（本物はほぼ${s.most}拍まで）`).join('、') || 'なし')],
  );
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
      // a repeat: how strong it is, below
      if (ph.kind === 'copy' && ph.label === 'くり返し') { g.fillStyle = cssVar(COLORS[(LEVELS_JA.find(([v]) => v === ph.level) || [])[1]] || '--copy'); g.fillRect(x(a) + 0.5, h - 18, Math.max(1, x(b) - x(a) - 1), 10); }
    }
    // silent beats (no dancing there): grey, and after the end of the sound
    const gr = state.grid;
    g.fillStyle = 'rgba(120,120,120,.55)';
    for (let b = 0; b < gr.F.K; b++) if (gr.F.silent[b]) g.fillRect(x(secOfBeat(b)), h - 8, Math.max(1, x(secOfBeat(b + 1) - secOfBeat(b)) + 0.5), 6);
    if (state.an.snd.end < dur) g.fillRect(x(state.an.snd.end), h - 8, w - x(state.an.snd.end), 6);
    g.fillStyle = cssVar('--ink');
    for (const o of r.objects) if (o.wall) g.fillRect(x(gr.map.secOfTick(o.tick)) - 0.5, 2, 1.5, 6);
    // the parts marked by hand, with their names; the one being picked now
    g.font = '600 11px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif'; g.textBaseline = 'middle';
    for (const e of marks()) {
      const a = x(secOfBeat(e.from)), b = x(secOfBeat(e.to)), name = markName(e);
      g.strokeStyle = cssVar('--ink'); g.lineWidth = 1.5; g.strokeRect(a + 0.75, 7.25, Math.max(2, b - a - 1.5), h - 14.5);
      if (g.measureText(name).width + 8 > b - a) continue;
      g.fillStyle = 'rgba(31,35,40,.78)'; g.fillRect(a + 2, 15, g.measureText(name).width + 6, 16);
      g.fillStyle = '#fff'; g.fillText(name, a + 5, 23.5);
    }
    const src = state.like && !$('#resultSec').hidden && marks().find(isLike);
    if (src) for (const p of likePlaces(src)) {
      const a = x(secOfBeat(p.from)), b = x(secOfBeat(p.to));
      if (likeOn(p)) { g.fillStyle = 'rgba(194,65,12,.25)'; g.fillRect(a, 3, b - a, h - 6); }
      g.strokeStyle = cssVar('--accent'); g.lineWidth = 1.5; g.setLineDash([2, 3]); g.strokeRect(a + 1, 4, Math.max(1, b - a - 2), h - 8); g.setLineDash([]);
    }
    if (state.pick) {
      const p = state.pick, a = x(secOfBeat(p.from != null ? p.from : p.to)), b = x(secOfBeat(p.to != null ? p.to : p.from));
      g.fillStyle = 'rgba(194,65,12,.25)'; g.fillRect(a, 3, b - a, h - 6);
      g.strokeStyle = cssVar('--accent'); g.lineWidth = 2; g.setLineDash([4, 3]); g.strokeRect(a, 3, Math.max(0.1, b - a), h - 6); g.setLineDash([]);
    }
    if (P.loop) { g.strokeStyle = cssVar('--accent'); g.lineWidth = 2; g.strokeRect(x(P.loop.from), 5, Math.max(3, x(P.loop.to) - x(P.loop.from)), h - 10); }
    const t = songTime();
    g.fillStyle = cssVar('--accent'); g.fillRect(x(t) - 1, 0, 2, h);
  }
  for (const id of ['mannequin', 'groove']) $('#' + id).addEventListener('change', () => drawView());
  // press or drag along the strip to move through the song
  const stripSec = (e) => {
    const rect = strip.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * state.an.buffer.duration;
  };
  // while parts are being marked, a drag picks a part (whole bars) and a press still moves there
  let drag = null;
  strip.addEventListener('pointerdown', (e) => {
    if (!state.an || !state.grid) return;
    strip.setPointerCapture(e.pointerId);
    drag = $('#markBox').open && !$('#resultSec').hidden ? { x: e.clientX, t: stripSec(e), on: false } : null;
    if (!drag) seek(stripSec(e));
  });
  strip.addEventListener('pointermove', (e) => {
    if (!state.an || !strip.hasPointerCapture(e.pointerId)) return;
    if (!drag) { seek(stripSec(e)); return; }
    if (!drag.on && Math.abs(e.clientX - drag.x) < 5) return;
    drag.on = true;
    const a = barAt(Math.min(drag.t, stripSec(e))), b = barAt(Math.max(drag.t, stripSec(e)));
    setPick(b > a ? { from: a, to: b } : { from: a, to: null });
  });
  strip.addEventListener('pointerup', (e) => { if (drag && !drag.on) seek(stripSec(e)); drag = null; });
  strip.addEventListener('pointercancel', () => { drag = null; });

  // the front view (src/front-view.js)
  let viewData = null, groove = null;
  // how much the mannequin moves with the beat: more where the song is loud, less in walls and rests
  const GROOVE = [0.6, 1, 1.4];
  function prepareView(r) {
    viewData = V.prepare(r.objects, state.grid.map.secOfTick);
    $('#waitKey').hidden = !r.waits;
    groove = { bpm: state.grid.bpm, from: 0, to: state.grid.endBeat,
      sizes: r.comp.phrases.map((ph) => [ph.start, ph.kind === 'rest' || ph.kind === 'wall' ? 0.6 : GROOVE[ph.level] || 1]) };
  }
  // the front view, the one from above, or both side by side
  document.querySelectorAll('[name="look"]').forEach((el) => el.addEventListener('change', () => {
    $('#viewbox').dataset.look = el.value; $('#bench').classList.toggle('wide', el.value === 'both'); el.blur(); drawStrip(); drawView();
  }));
  function drawView() {
    const st = settings(), look = $('#viewbox').dataset.look, opts = {
      T: songTime(), limits: st.limits, eye: st.eye !== EYE_DEFAULT ? st.eye : null, mannequin: $('#mannequin').checked,
      groove: groove && $('#groove').checked ? window.DanceMannequin.grooveAt(state.grid.map.beat(songTime()), groove) : null,
      colors: { R: cssVar('--right'), L: cssVar('--left'), B: cssVar('--both'), wall: cssVar('--wall') },
    };
    if (look !== 'top') V.draw(view, viewData, opts);
    if (look !== 'front') V.drawTop($('#viewTop'), viewData, Object.assign(opts, { map: state.grid && state.grid.map }));
  }

  // ---- playback -----------------------------------------------------------------------
  // src: the song being played (SlowPlay.start); rate: how fast, for the preview only;
  // loop: { from, to } (s), a part played over and over
  const P = { ac: null, src: null, cursor: 0, raf: 0, loop: null, rate: 1 };
  const ensureAC = () => {
    // at the rate of the decoded song: the pieces of a slowed song then join exactly
    if (!P.ac) { P.ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: state.an.buffer.sampleRate }); P.song = P.ac.createGain(); P.song.connect(P.ac.destination); }
    return P.ac;
  };
  // while the click track plays, the song is turned down so the clicks stand out
  const SONG_UNDER_CLICKS = 0.35;
  const songLevel = () => { if (P.song) P.song.gain.setTargetAtTime(clickOn ? SONG_UNDER_CLICKS : 1, P.ac.currentTime, 0.03); };
  function songTime() { return P.src ? P.src.time() : P.cursor; }
  function play(from = P.cursor) {
    if (!state.an) return;
    stopPlay(true);
    const ac = ensureAC();
    songLevel();
    const s = P.src = SP.start(ac, state.an.buffer, { from, rate: P.rate, out: P.song, onended: () => { if (P.src === s) { P.src = null; P.cursor = 0; $('#btnPlay').textContent = '再生'; } } });
    $('#btnPlay').textContent = '停止';
    if (clickOn) startClicks();
    loop();
  }
  function stopPlay(keep) {
    if (P.src) { const s = P.src; P.src = null; if (!keep) P.cursor = s.time(); s.stop(); }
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
  // how fast the preview plays; the keys go back to the player once it is chosen
  $('#rate').innerHTML = SP.options();
  $('#rate').addEventListener('change', (e) => {
    const t = songTime();
    P.rate = +e.target.value; e.target.classList.toggle('on', P.rate !== 1); e.target.blur();
    if (P.src) play(t);
  });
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
    const ac = P.ac, until = songTime() + CLICK_AHEAD * P.rate;
    for (;;) {
      const b = clickBeat, t = secOfBeat(b);
      if (t > until || t > state.an.buffer.duration) break;
      clickBeat++;
      const at = P.src.at(t);
      if (at < ac.currentTime) continue;            // fell behind (the tab was busy): skip, do not pile up
      // a short, bright tick (square wave) cuts through the song better than a soft sine
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'square'; o.frequency.value = b % 4 === 0 ? 2000 : 1400;
      g.gain.setValueAtTime(b % 4 === 0 ? 0.5 : 0.35, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
      o.connect(g); g.connect(ac.destination); o.start(at); o.stop(at + 0.06);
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
    else if (k === 'c') setClick(!clickOn); else if (k === 'l') $('#btnLoop').click(); else if (k === '[') pickEnd('from'); else if (k === ']') pickEnd('to'); else if (arrow) goPart(k === 'arrowleft' ? -1 : 1); else return;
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
  // the map itself: { meta, difficulties }, or null when there is none yet
  function mapParts() {
    const diffs = Object.keys(state.results);
    if (!diffs.length) return null;
    const meta = { name: $('#title').value.trim() || 'Dance Map', artist: $('#artist').value.trim() || 'Unknown', mapper: $('#mapper').value.trim(), bpm: state.grid.bpm };
    const difficulties = {};
    for (const d of diffs) difficulties[d] = state.grid.map.toFile(state.results[d].objects);
    return { meta, difficulties };
  }
  async function buildZip() {
    const parts = mapParts();
    if (!parts) return null;
    const { meta, difficulties } = parts, title = meta.name;
    const cover = await makeCover(title);
    const song = await songAudio();
    Object.assign(meta, { audioName: `song.${song.ext}`, audioRate: song.rate, audioChannels: song.channels, coverName: 'cover.png', coverBase64: base64(cover) });
    const zip = W.buildSynth({ meta, difficulties, audio: song.bytes, cover, durationSeconds: state.an.buffer.duration });
    return { zip, title, diffs: Object.keys(difficulties) };
  }
  // for other people: without the song and its jacket (src/share-map.js)
  window.ShareMap.button($('#btnShare'), {
    note: $('#shareNote'), copy: $('#btnShareText'), out: $('#shareOut'), status: (text, p) => { setStatus(text, p); if (text === '曲なしの譜面を書き出しました。') kept(); },
    build: () => { const parts = mapParts(); return parts && Object.assign(parts, { audio: state.an.buffer }); },
  });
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
      // the notes for the waiting hand are in no part: each one on its own
      for (const o of r.waits ? r.waits.added : []) items.push({ id: id++, type: 'obj', obj: JSON.parse(JSON.stringify(o)) });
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
  // The editor has room for one work. Known beforehand: asking the storage takes a moment, and a
  // new tab may only be opened right at the click.
  let editorWork = null;
  async function lookAtEditor() {
    try { const p = await window.ProjectStore.load('current'); editorWork = p && p.touched ? p.title || '無題' : null; } catch (e) { editorWork = null; }
  }
  window.addEventListener('focus', lookAtEditor); lookAtEditor();
  $('#btnEditor').addEventListener('click', async () => {
    if (!Object.keys(state.results).length) return;
    if (editorWork && !confirm(`エディタにある「${editorWork}」の作業を、この譜面で置き換えます。残す場合は、先にエディタで「作業を保存」を押してください。`)) return;
    const tab = window.open('', '_blank');      // now, while the click still counts (popup blockers)
    try {
      const f = state.file;
      await window.ProjectStore.save('current', editorProject());
      await window.ProjectStore.save('current-audio', { name: f.name, ext: f.ext, bytes: f.bytes, rate: f.rate || null, channels: f.channels || null });
      kept();
      if (tab) tab.location.href = 'editor.html'; else location.href = 'editor.html';
    } catch (err) {
      if (tab) tab.close();
      setStatus(`エディタで開けませんでした：${err.message}`);
    }
  });

  $('#btnExport').addEventListener('click', async () => {
    const btn = $('#btnExport');
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    let built;
    try { built = await buildZip(); } catch (err) {
      setStatus(`書き出せませんでした：${err.message}`);
      return;
    } finally { delete btn.dataset.busy; }
    if (!built) return;
    const { zip, title, diffs } = built;
    const name = window.ShareMap.save(zip, `${title}.synth`);
    kept(); setStatus(`${name} を書き出しました。`, 1);
    window.DanceUI.message($('#questNote'), `${name} を書き出しました。Quest の SynthRidersUC/CustomSongs に入れると遊べます。`, 'ok');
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
      song: 'ジャケット：曲の画像', pick: 'ジャケット：選んだ画像', drawn: 'ジャケット：曲名の画像',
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
    state.cover.picks.push(state.cover.pick); state.cover.use = 'pick';
    showCover(); remember();
  });
  $('#btnCoverSong').addEventListener('click', () => { state.cover.use = 'song'; showCover(); remember(); });
  $('#btnCoverDrawn').addEventListener('click', () => { state.cover.use = 'drawn'; showCover(); remember(); });
  let coverTimer = 0;
  $('#title').addEventListener('input', () => {
    if (state.cover && state.cover.use === 'drawn') { clearTimeout(coverTimer); coverTimer = setTimeout(showCover, 300); }
  });

  const makeCover = (title) => window.CoverArt.toPng(coverSource(), title);

  window.addEventListener('resize', () => { drawStrip(); });

  restoreSettings(); showBody();
  window.DanceWorkshopState = state;   // for checking from the browser console
  window.DanceWorkshopBuildZip = buildZip;

  // for testing: index.html?src=<url of an audio file on the same server>
  const src = new URLSearchParams(location.search).get('src');
  if (src) fetch(src).then((r) => r.arrayBuffer()).then((b) => load(b, src.split('/').pop()));
})();
