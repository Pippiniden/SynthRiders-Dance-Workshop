/*
 * How much a map is danced like para para (docs/movement-theory.md, theory 9).
 *
 * The shares of the moves alone do not tell: the 41 lesson pages and the same pages in a random
 * order come out alike, and a map with half a minute of nothing but arm circles came out better
 * than the pages. So this looks at four things, each against the pages; the total is
 * halfway between the weakest one and their mean:
 *   order   which kind of move comes after which
 *   length  how long a move is after how long a move
 *   rows    one kind of move on and on, longer than the pages ever do
 *   again   shares and repeats (one hand / both, "once more", rests)
 * Only counts of the pages are kept here, never the order of a routine.
 *
 * It knows nothing of the hands' style, hips and feet, or of how the dance sits on the song.
 * Runs in the browser and in Node; the composer uses follow() and overrun() for opts.para.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    require('../dictionary/dance-dictionary.js');
    module.exports = factory(globalThis.DanceDictionary);
  } else root.ParaMeasure = factory(root.DanceDictionary);
})(typeof self !== 'undefined' ? self : this, function (D) {
  'use strict';

  const KINDS = ['turn', 'wave', 'clap', 'cross', 'join', 'lower', 'set', 'raise', 'open', 'reach'];
  const NAMES = { turn: '回す', wave: '波・振る', clap: '手拍子', cross: '交差・重ねる', join: '合わせる', lower: '下ろす', set: '構える', raise: '上げる', open: '横へ流す・開く', reach: '伸ばす・指す' };
  const LENGTHS = [1, 2, 3, 4, 8];              // beats, up to
  // What comes next on the pages (row: the kind before, column: the kind after, as in KINDS), where
  // the figure changes: the same figure again, or with the hands changed, is left out
  const NEXT = [
    [75, 6, 18, 13, 0, 9, 49, 16, 14, 24],
    [3, 3, 24, 1, 0, 0, 5, 3, 2, 1],
    [19, 14, 9, 2, 0, 2, 10, 2, 17, 5],
    [20, 0, 3, 13, 3, 15, 22, 15, 14, 6],
    [1, 0, 0, 0, 7, 4, 4, 9, 5, 3],
    [11, 1, 3, 9, 5, 25, 13, 15, 9, 10],
    [38, 8, 2, 26, 3, 12, 110, 33, 25, 34],
    [15, 2, 1, 13, 12, 22, 36, 59, 17, 11],
    [15, 3, 15, 12, 3, 24, 14, 9, 19, 13],
    [16, 6, 2, 20, 0, 8, 41, 12, 3, 25],
  ];
  // the same for how long they are (LENGTHS)
  const NEXT_LENGTH = [
    [350, 167, 30, 21, 0],
    [140, 404, 10, 95, 6],
    [42, 11, 3, 2, 0],
    [27, 82, 10, 55, 4],
    [3, 8, 0, 1, 0],
  ];
  // The longest one kind goes on, in beats: 98 of 100 rows on the pages are no longer. Both hands
  // turning: none of 133 rows is over 8, half of them are 2 and more than half of the turns are a
  // way to somewhere ("turning them, up beside the face").
  const LONGEST = { turn: 12, wave: 8, clap: 8, cross: 8, join: 8, lower: 12, set: 10, raise: 10, open: 12, reach: 8 }, LONGEST_TURN = 8;
  // a wait no longer than this (beats) is the hands on their way: the dance goes on over it
  const PAUSE = 2;

  // the kinds of a move, one for each part of it, all as long (the poses: see kindsOf)
  const MOVES = {
    turn: ['arm_circle_out', 'arm_circle_in', 'one_arm_circle', 'gassho_circle', 'tilt_circle', 'side_start_circle', 'side_circles'],
    wave: ['hand_wave', 'sway_both', 'wave_down', 'pendulum', 'diag_sway', 'growing_pendulum'],
    clap: ['clap_open', 'clap_moving'],
    cross: ['cross_open', 'cross_high', 'cross_open_high', 'cross_low_v', 'stack_slash', 'slash_up_down'],
    lower: ['pull_down', 'diagonal_slash', 'shoulder_drop', 'chop_down', 'cross_fall', 'claw_pull'],
    set: ['kazasu', 'guts', 'knee_shoulder', 'bow_switch', 's_switch'],
    raise: ['push_up', 'alt_up_down', 'scoop', 'shoulder_push_up', 'y_up', 'long_rise', 'cross_rise', 'low_join_rise', 'scoop_over'],
    open: ['open_close', 'open_one', 'flow_side', 'draw_z', 'draw_triangle', 'draw_heart', 'open_3steps', 'elbow_fan', 'head_open'],
    reach: ['push_side', 'extend_fold', 'point_twice', 'point_side_low', 'throw_diag', 'diag_alt_112', 'point_opposite', 'diag_open', 'side_triangle', 'one_flap'],
  };
  const PARTS = { circle_meet_open: ['turn', 'open'], y_join: ['raise', 'lower'], open_join: ['open', 'cross'], wave2_clap: ['wave', 'clap'], cross_strike_down: ['lower', 'open'], clap_high_down: ['clap', 'lower'], prayer_up: ['join', 'lower'] };
  const KIND_OF = {};
  for (const kind in MOVES) for (const id of MOVES[kind]) KIND_OF[id] = [kind];
  Object.assign(KIND_OF, PARTS);
  // a move of another dance: by the words it is described with, read as the pages were
  const WORDS = [['clap', /手拍子|拍手|叩|たた|パン/], ['turn', /回転|回し|回す|回っ|回る|円|グルグル|ぐるぐる|くるくる|糸巻|∞|8の字|周/], ['wave', /波|ひらひら|揺|ゆら|振る|振り(?!下|上|おろ|降|あげ)|バイバイ/],
    ['cross', /クロス|交差|組|重ね/], ['join', /合わせ|合掌|揃え|そろえ/], ['lower', /降ろ|おろ|下ろ|下げ|落と|下に|下へ/], ['set', /ガッツ|かざ|敬礼|顔|頭|額|目|耳|口|肩|腰|胸|構え|立て/],
    ['raise', /上げ|あげ|突き上|上に|上へ/], ['open', /流|開|広げ|払|左から右|右から左|横/], ['reach', /伸ば|出|指|突|押|パンチ|前に/]];
  const byWords = (text) => (WORDS.find(([, re]) => re.test(text)) || [null])[0];

  const base = (id) => id.replace(/~.*/, '');
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);

  // one / alt (right then left inside the move) / both, and whether it is its own mirror
  const seen = {};
  function handsOf(id, isPose) {
    const key = (isPose ? 'p:' : '') + id;
    if (seen[key]) return seen[key];
    const ex = (mirror) => D.expandPhrase({ steps: [isPose ? { pose: id, beats: 1, mirror } : { move: id, mirror }] }), a = ex(false), b = ex(true);
    const pts = (e, h) => e[h].flatMap((t) => t.points), r = pts(a, 'R').map((p) => p[0]), l = pts(a, 'L').map((p) => p[0]);
    const flat = (e) => JSON.stringify(['R', 'L', 'B'].map((h) => pts(e, h).map((p) => p.map((v) => Math.round(v * 50)))));
    let hands = 'both';
    if (!a.B.length && (!r.length || !l.length)) hands = 'one';
    else if (!a.B.length && r.filter((x) => l.some((y) => Math.abs(x - y) < 0.26)).length / Math.max(r.length, l.length) <= 0.5) hands = 'alt';
    return (seen[key] = { hands, sym: flat(a) === flat(b) });
  }
  function kindsOf(id) {
    const own = KIND_OF[base(id)];
    if (own) return own;
    const m = D.moveIndex[id] || D.moveIndex[base(id)];
    return (KIND_OF[base(id)] = [byWords(m.name) || byWords(m.desc || '') || { circle: 'turn', trace: 'open' }[m.group] || 'reach']);
  }
  // the share of a move in which both hands are drawing a line (0: a hit, or one hand)
  const drawn = {};
  function drawnOf(id) {
    if (drawn[id] == null) {
      const ex = D.expandPhrase({ steps: [{ move: id }] }), of = (h) => ex[h].concat(ex.B).reduce((n, t) => n + (t.kind === 'rail' ? t.points[t.points.length - 1][0] - t.points[0][0] : 0), 0);
      drawn[id] = Math.min(of('R'), of('L')) / ex.beats;
    }
    return drawn[id];
  }
  // A step as units { id, kind, beats, hands, mirror, flow }, k: beats of the song per count; flow:
  // both hands draw a line all through it. A rest or a step of the body: id null. A move that does it
  // on one side and then on the other is two units.
  function unitsOf(st, k = 1) {
    if (st.rest || st.body) return [{ id: null, beats: (st.rest || st.beats || 1) * k }];
    if (st.pose) return [{ id: `p:${st.pose}`, kind: st.pose === 'high_v' || st.pose === 'touchdown' ? 'raise' : st.pose === 'clap' ? 'clap' : 'set', beats: (st.beats || 1) * k, hands: 'both', mirror: !!st.mirror && !handsOf(st.pose, true).sym }];
    const m = D.moveIndex[st.move], { hands, sym } = handsOf(st.move), beats = m.beats * (st.stretch || 1) * k, kinds = kindsOf(st.move), mirror = !!st.mirror && !sym;
    const flow = hands === 'both' && drawnOf(st.move) * (st.snap || 1) >= FLOWING;
    if (kinds.length > 1) return kinds.map((kind, i) => ({ id: `${base(st.move)}/${i}`, kind, beats: beats / kinds.length, hands, mirror }));
    if (hands === 'alt' && m.beats >= 4) return [mirror, !mirror].map((x) => ({ id: base(st.move), kind: kinds[0], beats: beats / 2, hands: 'one', mirror: x }));
    return [{ id: base(st.move), kind: kinds[0], beats, hands: hands === 'alt' ? 'one' : hands, mirror, flow }];
  }

  // ---- what comes after what -------------------------------------------------------------
  // how much more often `b` comes after `a` than anywhere (1: as often), from a table of counts;
  // a pair seldom seen is drawn toward 1
  const SMOOTH = 8;
  function ratios(table) {
    const n = table.length, rows = table.map((r) => r.reduce((s, v) => s + v, 0)), cols = table.map((_, j) => table.reduce((s, r) => s + r[j], 0)), all = rows.reduce((s, v) => s + v, 0);
    const p = cols.map((c) => (c + 0.5) / (all + 0.5 * n));
    return table.map((r, i) => r.map((v, j) => (v + SMOOTH * p[j]) / (rows[i] + SMOOTH) / p[j]));
  }
  const lengthOf = (b) => { const i = LENGTHS.findIndex((x) => b <= x + 1e-6); return i < 0 ? LENGTHS.length - 1 : i; };
  const RATIO = ratios(NEXT), RATIO_LENGTH = ratios(NEXT_LENGTH);
  // the share of `b` among all that comes after `a`
  const CHANCE = NEXT.map((r) => { const n = r.reduce((s, v) => s + v, 0); return r.map((v) => (v + 0.5) / (n + 0.5 * r.length)); });
  const chance = (a, b) => { const i = KINDS.indexOf(a), j = KINDS.indexOf(b); return i < 0 || j < 0 ? 0.1 : CHANCE[i][j]; };
  const follow = (a, b) => { const i = KINDS.indexOf(a), j = KINDS.indexOf(b); return i < 0 || j < 0 ? 1 : RATIO[i][j]; };

  // each unit danced with the one before it (over a wait of PAUSE)
  function pairsIn(units) {
    const out = [];
    let last = null, wait = 0;
    for (const u of units) {
      if (u.id == null) { wait += u.beats; continue; }
      if (last && wait <= PAUSE + 1e-6) out.push([last, u]);
      last = u; wait = 0;
    }
    return out;
  }

  // ---- one kind on and on ----------------------------------------------------------------
  // the rows of one kind in units one after the other: { kind, both, beats, at (beats from the
  // first unit), over (beats too many) }. Turning with both hands is a row of its own as well.
  function rowsIn(units) {
    const out = [];
    for (const test of [(u) => u.kind, (u) => (u.kind === 'turn' && u.hands === 'both' ? 'both' : null)]) {
      let cur = null, at = 0, wait = 0;
      for (const u of units) {
        wait = u.id == null ? wait + u.beats : 0;
        const key = u.id == null ? null : test(u);
        if (wait && wait <= PAUSE + 1e-6) { /* on the way */ }
        else if (cur && cur.key === key) cur.beats += u.beats;
        else { cur = key ? { key, kind: u.kind, both: key === 'both', at, beats: u.beats } : null; if (cur) out.push(cur); }
        at += u.beats;
        if (cur && u.id != null) cur.to = at;
      }
    }
    for (const r of out) r.over = Math.max(0, r.beats - (r.both ? LONGEST_TURN : LONGEST[r.kind]));
    return out;
  }
  // would `add` after `past` (units) make a row too long, or longer still? mostTurn: the longest row
  // of both hands turning, in place of LONGEST_TURN. 96 of 100 on the pages are USUAL_TURN or less.
  const USUAL_TURN = 4;
  function overrun(past, add, mostTurn) {
    const from = past.reduce((s, u) => s + u.beats, 0);
    return rowsIn(past.concat(add)).some((r) => r.to > from + 1e-6 && (r.over > 1e-6 || (r.both && r.beats > (mostTurn || LONGEST_TURN) + 1e-6)));
  }

  // Both hands drawing lines without a stop, whatever the moves: 109 of 113 rows on the pages are over
  // after LONGEST_FLOW beats. Without this a scoop up and the same way down again went on by turns for
  // 10 beats in nearly every song, and lines of all kinds for up to 58.
  const FLOWING = 0.7, LONGEST_FLOW = 4;
  function flowsOn(past, add) {
    const all = past.concat(add);
    let run = 0;
    for (let i = 0; i < all.length; i++) {
      run = all[i].flow ? run + all[i].beats : 0;
      if (i >= past.length && (run > LONGEST_FLOW + 1e-6 || (i && all[i].flow && all[i - 1].flow && goesBack(all[i - 1].id, all[i].id)))) return true;
    }
    return false;
  }
  // is a line of `b` the one of `a` the other way round? (up and down the same arc: twice in a row in 3
  // places on the pages; swaying goes back on itself, so it comes once)
  const goesCache = {};
  function goesBack(a, b) {
    const key = a + '/' + b;
    if (goesCache[key] == null) {
      const line = (id) => { const m = D.moveIndex[id], t = m && m.group === 'trace' ? D.expandPhrase({ steps: [{ move: id }] }).R.filter((x) => x.kind === 'rail') : []; return t.length === 1 ? t[0] : null; };
      const at = (t, u) => { const from = t.points[0][0]; return D.railAt(t, from + (t.points[t.points.length - 1][0] - from) * u); }, p = line(a), q = line(b);
      goesCache[key] = !!p && !!q && [0, 0.25, 0.5, 0.75, 1].every((u) => { const [x, y] = at(p, u), [z, w] = at(q, 1 - u); return Math.hypot(x - z, y - w) < 0.25; });
    }
    return goesCache[key];
  }

  // Would `add` bring too much of the same back too soon? Both hands turning: 8 of 10 songs never have
  // more than 4 beats of it in any 8, or 8 in any 32. (The most any song has, 8 in a row and 14 in 32,
  // was the limit before: rare on the pages, at every chorus here, and reported as too long.)
  // Two figures by turns and nothing else: 9 of 10 songs have no more than 24 beats of that.
  const TURN_WINDOWS = [[8, 4], [32, 8]], LONGEST_TWO = 24;
  const turning = (u) => u.id != null && u.kind === 'turn' && u.hands === 'both';
  // is there more turning than `windows` allow in the beats that `add` brings?
  function turnsTooMuch(past, add, windows) {
    if (!add.some(turning)) return false;
    const beats = past.concat(add).flatMap((u) => Array.from({ length: Math.round(u.beats) }, () => (turning(u) ? 1 : 0)));
    for (let end = beats.length - Math.round(add.reduce((s, u) => s + u.beats, 0)) + 1; end <= beats.length; end++) {
      for (const [n, most] of windows || TURN_WINDOWS) if (beats.slice(Math.max(0, end - n), end).reduce((s, v) => s + v, 0) > most) return true;
    }
    return false;
  }
  function crowded(past, add) {
    const all = past.concat(add), ids = new Set();
    let two = 0, wait = 0;
    for (let i = all.length - 1; i >= 0; i--) {
      const u = all[i];
      if (u.id == null) { wait += u.beats; if (wait > PAUSE + 1e-6) break; continue; }
      wait = 0; ids.add(u.id);
      if (ids.size > 2) break;
      two += u.beats;
    }
    return two > LONGEST_TWO + 1e-6 || turnsTooMuch(past, add);
  }

  // ---- shares and repeats ------------------------------------------------------------------
  // the mean of the pages and how much they differ (standard deviation)
  const PAGES = { same8: [0.182, 0.122], same16: [0.26, 0.215], kinds: [7.174, 1.595], repeat: [0.477, 0.085], mirror: [0.249, 0.129], one: [0.532, 0.132], rest: [0.051, 0.043], perBeat: [0.503, 0.079], echo: [0.155, 0.127], echoMirror: [0.126, 0.101], fine: [0.087, 0.268], end: [0.406, 0.192] };
  function habits(parts) {
    const all = parts.flat(), danced = all.filter((u) => u.id != null), sum = (a) => a.reduce((s, u) => s + u.beats, 0), beats = sum(danced);
    const perBeat = (p) => p.flatMap((u) => Array.from({ length: Math.round(u.beats) }, (_, i) => (u.id == null ? null : { k: `${u.id}:${i}`, m: u.mirror, hands: u.hands })));
    const same = { 8: [0, 0], 16: [0, 0] }, per = [], repeat = [];
    let ones = 0, answered = 0, n = 0, echo = 0, echoMirror = 0, fine = 0, end = 0, ends = 0;
    for (const p of parts) {
      const b = perBeat(p), starts = [];
      let t = 0;
      p.forEach((u, i) => {
        starts.push(t); t += u.beats;
        const z = p[i + 1];
        if (u.id == null || u.hands !== 'one' || !z || z.id == null) return;
        ones++; if (z.id === u.id && z.mirror !== u.mirror) answered++;
      });
      for (const lag of [8, 16]) for (let i = lag; i < b.length; i++) if (b[i] && b[i - lag]) { same[lag][1]++; if (b[i].k === b[i - lag].k && b[i].m === b[i - lag].m) same[lag][0]++; }
      for (let s = 0; s + 8 <= b.length; s += 8) {
        for (const q of [6, 7]) if (b[s + q]) { ends++; if (b[s + q].hands === 'both') end++; }
        if (b.slice(s, s + 8).some((x) => !x)) continue;
        n++;
        const again = (flip) => [0, 1, 2, 3].every((i) => b[s + i].k === b[s + 4 + i].k && (b[s + i].m !== b[s + 4 + i].m) === flip);
        if (again(false)) echo++; else if (again(true)) echoMirror++;
        fine += Math.sign(starts.filter((v) => v >= s && v < s + 4).length - starts.filter((v) => v >= s + 4 && v < s + 8).length);
      }
      if (sum(p) >= 16) {
        const ids = new Set(), own = p.filter((u) => u.id != null);
        let back = 0;
        for (const u of own) { if (ids.has(u.id)) back++; ids.add(u.id); }
        if (own.length) { per.push(ids.size / sum(own) * 28); repeat.push(back / own.length); }
      }
    }
    const of = (a, b, least = 1) => (b >= least ? a / b : NaN);
    return { same8: of(...same[8]), same16: of(...same[16], 16), kinds: mean(per), repeat: mean(repeat), mirror: of(answered, ones, 4), one: of(sum(danced.filter((u) => u.hands === 'one' || u.hands === 'alt')), beats), rest: 1 - beats / sum(all),
      perBeat: of(danced.length, beats), echo: of(echo, n, 3), echoMirror: of(echoMirror, n, 3), fine: of(fine, n, 3), end: of(end, ends) };
  }

  // ---- the measure -------------------------------------------------------------------------
  // The four values as they are. parts: units one after the other, in lists that end where the song
  // changes. rows: beats too many, of all that is danced; order, length: bits (log2) a step.
  // tables: other counts than the pages' (to try the measure on a page without its own counts)
  function values(parts, tables) {
    const R = tables ? ratios(tables.next) : RATIO, RL = tables ? ratios(tables.length) : RATIO_LENGTH;
    const order = [], length = [];
    for (const p of parts) for (const [a, b] of pairsIn(p)) {
      if (a.id === b.id) continue;
      const x = KINDS.indexOf(a.kind), y = KINDS.indexOf(b.kind);
      if (x >= 0 && y >= 0) order.push(Math.log2(R[x][y]));
      length.push(Math.log2(RL[lengthOf(a.beats)][lengthOf(b.beats)]));
    }
    const rows = rowsIn(parts.flatMap((p) => p)), beats = parts.flat().reduce((s, u) => s + (u.id == null ? 0 : u.beats), 0);
    // a row of turning with one hand and both: what is too long of it, or of both hands in it
    const over = rows.reduce((s, r) => s + (r.both ? 0 : Math.max(r.over, r.kind !== 'turn' ? 0 : rows.filter((x) => x.both && x.at >= r.at - 1e-6 && x.at < r.to).reduce((n, x) => n + x.over, 0))), 0);
    const h = habits(parts), off = Object.keys(PAGES).filter((key) => Number.isFinite(h[key])).map((key) => Math.min(4, Math.abs(h[key] - PAGES[key][0]) / PAGES[key][1]));
    return { order: order.length >= 8 ? mean(order) : NaN, length: length.length >= 8 ? mean(length) : NaN, rows: over / (beats || 1), again: mean(off), habits: h, list: rows };
  }

  // 0 to 100 for each value: 100 like the middle one of the 41 pages, 50 like the one 4 songs from
  // the end, 0 twice as far off. order and length can also be too much by the book.
  const BANDS = { order: [-0.132, 0.128, 0.421], length: [-0.032, 0.194, 0.371], rows: [null, 0, 0.058], again: [null, 0.751, 1.016] };
  // the mean of the pages themselves, each measured by the counts of the other 40
  const PAGES_TOTAL = 60;
  const NAMES_OF = { order: 'つながり', length: '長さの並び', rows: '続けすぎない', again: '割合とくり返し' };
  // { total, items, spots: the rows too long, the longest first: { at (beats from the first unit), beats, kind, both } }.
  // total: half the weakest one, half the mean of the four, so one bad stretch is not lost in the mean.
  function score(parts, tables) {
    const v = values(parts, tables), items = {};
    for (const key in BANDS) {
      if (!Number.isFinite(v[key])) continue;
      const [lo, mid, hi] = BANDS[key], off = v[key] < mid ? (lo == null ? 0 : (mid - v[key]) / (mid - lo)) : (v[key] - mid) / (hi - mid);
      items[key] = Math.max(0, 100 - 50 * off);
    }
    const all = Object.values(items);
    const spots = v.list.filter((r) => r.over > 1e-6 && !(r.kind === 'turn' && !r.both && v.list.some((x) => x.both && x.over > 1e-6 && x.at >= r.at - 1e-6 && x.at < r.to))).sort((a, b) => b.over - a.over);
    return { total: all.length ? (Math.min(...all) + mean(all)) / 2 : null, items, spots };
  }
  // the units of a composed map (DanceComposer.compose), in lists that end where the song changes,
  // and where each unit starts (beats of the song), for the spots of score()
  function partsOf(comp, edges = []) {
    const parts = [], starts = [];
    let cur = null, end = null, level = null;
    for (const ph of comp.phrases) {
      if (ph.kind === 'rest') { cur = null; parts.push([{ id: null, beats: ph.beats * comp.danceStep }]); starts.push(ph.start); continue; }
      if (!cur || ph.start !== end || ph.level !== level || (edges[ph.start / 4] || 0) >= 0.5) parts.push(cur = []);
      let at = ph.start;
      for (const st of ph.steps) for (const u of unitsOf(st, comp.danceStep)) { cur.push(u); starts.push(at); at += u.beats; }
      end = ph.start + ph.beats * comp.danceStep; level = ph.level;
    }
    return { parts, starts };
  }
  // the beat of the song that is `at` beats after the first unit
  function beatAt({ parts, starts }, at) {
    const units = parts.flat();
    let sum = 0;
    for (let i = 0; i < units.length; i++) { if (sum + units[i].beats > at + 1e-6) return starts[i] + at - sum; sum += units[i].beats; }
    return starts.length ? starts[starts.length - 1] : 0;
  }

  return { NAMES_OF, PAGES_TOTAL, score, partsOf, beatAt, KINDS, NAMES, NEXT, NEXT_LENGTH, LENGTHS, LONGEST, LONGEST_TURN, PAGES, byWords, kindsOf, handsOf, unitsOf, follow, chance, overrun, USUAL_TURN, flowsOn, LONGEST_FLOW, crowded, turning, turnsTooMuch, TURN_WINDOWS, pairsIn, rowsIn, PAUSE, habits, values, lengthOf };
});
