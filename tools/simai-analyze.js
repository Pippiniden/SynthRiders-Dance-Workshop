// simai の譜面（docs/simai_sample.txt）を、腕の動きとして集計する。
// 使い方: node tools/simai-analyze.js [譜面.txt] [basic|pair|hand|slide|hold|bar|pattern]
// 手の割り振りは譜面に無いので、速さ・体の反対側・腕の交差をコストにした推定（ビームサーチ）。
const { load, DIFFS } = require('./simai-parse.js');
const songs = load(process.argv[2] || require("path").join(__dirname, "../docs/simai_sample.txt"));
const section = process.argv[3] || 'all';

// tiers
const TIER = { EASY: 'B', BASIC: 'B', ADVANCED: 'A', EXPERT: 'E', MASTER: 'M', 'Re:MASTER': 'M' };
const TIERS = ['B', 'A', 'E', 'M'];
const TNAME = { B: 'BASIC', A: 'ADVANCED', E: 'EXPERT', M: 'MASTER+Re' };

// geometry
const ang = (n) => (22.5 + 45 * (n - 1)) * Math.PI / 180;
const bxy = (n, r = 1) => ({ x: r * Math.sin(ang(n)), y: r * Math.cos(ang(n)) });
function sensorXY(s) {
  if (s === 'C') return { x: 0, y: 0 };
  const g = s[0], n = +s[1];
  if (g === 'A') return bxy(n, 0.85);
  if (g === 'B') return bxy(n, 0.45);
  const a = (45 * (n - 1)) * Math.PI / 180;
  const r = g === 'D' ? 0.85 : 0.6;
  return { x: r * Math.sin(a), y: r * Math.cos(a) };
}
const cdiff = (a, b) => { let d = ((b - a) % 8 + 8) % 8; if (d > 4) d -= 8; return d; }; // +clockwise
const mirLR = (n) => 9 - n;           // 1<->8, 2<->7 ...
const mirUD = (n) => ((5 - n) % 8 + 8) % 8 || 8; // 1<->4, 2<->3, 5<->8, 6<->7
const rot = (n, k) => ((n - 1 + k) % 8 + 8) % 8 + 1;
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

function inc(o, k, v = 1) { o[k] = (o[k] || 0) + v; }
function pct(a, b) { return b ? (100 * a / b).toFixed(1) + '%' : '-'; }
function top(o, n = 15) { return Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n); }
function table(title, rowsByTier, keys, fmt) {
  console.log('\n## ' + title);
  console.log(['key', ...TIERS.map(t => TNAME[t])].join(' | '));
  for (const k of keys) console.log([k, ...TIERS.map(t => fmt ? fmt(rowsByTier[t], k) : (rowsByTier[t][k] || 0))].join(' | '));
}

const charts = [];
for (const so of songs) for (const d of DIFFS) if (so.parsed[d]) charts.push({ song: so.title, bpm: so.bpm, diff: d, tier: TIER[d], ev: so.parsed[d] });

// ---------- flatten to hit list with positions ----------
function hitsOf(ev) {
  const hits = [];
  for (const e of ev) {
    for (const n of e.notes) {
      if (n.type === 'tap' || n.type === 'hold' || n.type === 'slide') hits.push({ t: e.t, kind: n.type, pos: n.pos, p: bxy(n.pos), note: n, each: e.notes.length });
      else if (n.type === 'touch' || n.type === 'touchhold') hits.push({ t: e.t, kind: n.type, sensor: n.sensor, p: sensorXY(n.sensor), note: n, each: e.notes.length });
    }
  }
  // merge slides with same start at same time (star shared) => keep one hit, but remember paths
  const out = [];
  for (const h of hits) {
    const prev = out.find(o => o.t === h.t && o.kind === 'slide' && h.kind === 'slide' && o.pos === h.pos);
    if (prev) { prev.extra = (prev.extra || []).concat([h.note]); continue; }
    out.push(h);
  }
  return out;
}
function slideEnd(n) { return n.segs[n.segs.length - 1].to; }
function busyUntil(h) {
  if (h.kind === 'hold' || h.kind === 'touchhold') return h.t + (h.note.len || 0);
  if (h.kind === 'slide') return h.t + h.note.wait + h.note.len;
  return h.t;
}
function endPos(h) { return h.kind === 'slide' ? bxy(slideEnd(h.note)) : h.p; }

// ---------- hand assignment by beam search ----------
function assignHands(hits, bpm) {
  // group by time
  const groups = [];
  for (const h of hits) { const g = groups[groups.length - 1]; if (g && Math.abs(g.t - h.t) < 1e-6) g.h.push(h); else groups.push({ t: h.t, h: [h] }); }
  const sec = 60 / bpm;
  const start = { L: { p: { x: -0.4, y: -0.3 }, t: -10, busy: -10 }, R: { p: { x: 0.4, y: -0.3 }, t: -10, busy: -10 }, cost: 0, path: null };
  let beam = [start];
  const B = 48;
  const moveCost = (st, h) => {
    if (h.t < st.busy - 1e-6) return 1e6;
    const d = dist(st.p, h.p);
    const dt = Math.max((h.t - st.t) * sec, 0.06);
    const v = d / dt; // unit radii per second
    return v * v * 0.05 + d * 0.3;
  };
  const sideCost = (hand, p) => hand === 'R' ? Math.max(0, -p.x - 0.15) * 4 : Math.max(0, p.x - 0.15) * 4;
  const crossCost = (L, R) => Math.max(0, L.x - R.x - 0.2) * 8;
  for (const g of groups) {
    const nb = [];
    const opts = [];
    if (g.h.length === 1) opts.push(['L'], ['R']);
    else if (g.h.length === 2) opts.push(['L', 'R'], ['R', 'L']);
    else opts.push(g.h.map((_, i) => (i % 2 ? 'R' : 'L'))); // >2 rare
    for (const st of beam) for (const o of opts) {
      let c = st.cost;
      const ns = { L: { ...st.L }, R: { ...st.R } };
      const used = {};
      g.h.forEach((h, i) => {
        const hand = o[i] || 'B';
        if (hand === 'B' || used[hand]) { c += 5; return; }
        used[hand] = 1;
        c += moveCost(st[hand], h) + sideCost(hand, h.p);
        ns[hand] = { p: endPos(h), t: busyUntil(h), busy: busyUntil(h) };
      });
      c += crossCost(ns.L.p, ns.R.p);
      nb.push({ L: ns.L, R: ns.R, cost: c, path: { prev: st.path, o } });
    }
    nb.sort((a, b) => a.cost - b.cost);
    beam = nb.slice(0, B);
  }
  // backtrack
  let p = beam[0].path; const os = [];
  while (p) { os.push(p.o); p = p.prev; }
  os.reverse();
  groups.forEach((g, gi) => g.h.forEach((h, i) => { h.hand = os[gi][i]; }));
  return groups;
}

// ---------- stats ----------
const S = {};
for (const t of TIERS) S[t] = {
  charts: 0, notes: 0, type: {}, brk: 0, ev: 0, ev2: 0, ev3: 0, gaps: {}, pos: {},
  pair: {}, pairCls: {}, pairTrans: {}, pairStep: {},
  step: {}, stepTime: {}, dir: {}, handRun: {}, oneVsBoth: {}, sameHandGap: {},
  slideShape: {}, slideLen: {}, slideArc: {}, slideAfter: {}, slidePair: {}, slideBefore: {}, slideCount: 0, slideSpeed: [],
  hold: 0, holdLen: {}, holdOther: {}, brkBeat: {}, brkAfterRest: 0, brkAll: 0,
  barRel: {}, bars: 0, halfRel: {}, halves: 0, rhythm: {}, ngram: {}, touch: {},
  phraseStart: {}, returnCenter: {}, turn: {},
};

for (const ch of charts) {
  const s = S[ch.tier];
  s.charts++;
  const ev = ch.ev;
  // types
  for (const e of ev) {
    s.ev++;
    const real = e.notes.filter(n => n.type !== 'unknown');
    const hands = new Set(real.map(n => n.type + (n.pos || n.sensor)));
    if (real.length === 2) s.ev2++;
    if (real.length >= 3) s.ev3++;
    for (const n of real) {
      s.notes++; inc(s.type, n.type);
      if (n.brk) {
        s.brk++;
        // beat position within 2-bar (8 count) phrase
        const beat = ((e.t % 8) + 8) % 8;
        inc(s.brkBeat, (Math.round(beat * 2) / 2).toString());
      }
      if (n.type === 'slide') {
        s.slideCount++;
        for (const sg of n.segs) inc(s.slideShape, sg.shape);
        if (n.segs.length > 1) inc(s.slideShape, '(連結)');
        const lb = Math.round(n.len * 8) / 8; inc(s.slideLen, lb.toString());
        // arc length in units of circle radius
        let arc = 0;
        for (const sg of n.segs) arc += segLen(sg);
        if (n.len > 0) s.slideSpeed.push({ v: arc / (n.len * 60 / ch.bpm), shape: n.segs.map(x => x.shape).join('') });
        inc(s.slideArc, (Math.round(arc * 2) / 2).toFixed(1));
      }
      if (n.type === 'hold') { s.hold++; inc(s.holdLen, (Math.round(n.len * 4) / 4).toString()); }
      if (n.type === 'touch' || n.type === 'touchhold') inc(s.touch, n.type + ':' + n.sensor[0]);
    }
    // pairs of buttons (tap/hold/slide-start)
    const btn = real.filter(n => n.pos).map(n => n.pos);
    const uniq = [...new Set(btn)];
    if (uniq.length === 2) {
      const [a, b] = uniq.sort((x, y) => x - y);
      inc(s.pair, a + '/' + b);
      inc(s.pairCls, pairClass(a, b));
    }
    // slide pairs
    const sl = real.filter(n => n.type === 'slide');
    if (sl.length === 2) inc(s.slidePair, slidePairClass(sl[0], sl[1]));
  }
  // gaps between consecutive events
  for (let i = 1; i < ev.length; i++) {
    const g = Math.round((ev[i].t - ev[i - 1].t) * 8) / 8;
    inc(s.gaps, g > 4 ? '>4' : g.toString());
  }
  // positions
  for (const e of ev) for (const n of e.notes) if (n.pos) inc(s.pos, n.pos);

  // pair transitions (consecutive events that are both 2-button)
  const pairs = ev.map(e => { const u = [...new Set(e.notes.filter(n => n.pos).map(n => n.pos))]; u.sort((x, y) => x - y); return u.length === 2 && e.notes.length === 2 ? { t: e.t, u } : null; });
  for (let i = 1; i < pairs.length; i++) {
    const a = pairs[i - 1], b = pairs[i];
    if (!a || !b || b.t - a.t > 2) continue;
    inc(s.pairTrans, pairTransClass(a.u, b.u));
  }

  // hands
  const hits = hitsOf(ev);
  const groups = assignHands(hits, ch.bpm);
  const last = { L: null, R: null };
  let runHand = null, runLen = 0, prevGroup = null;
  for (const g of groups) {
    const handsHere = new Set(g.h.map(h => h.hand));
    const kind = handsHere.size >= 2 ? 'both' : 'one';
    inc(s.oneVsBoth, kind);
    if (kind === 'one') {
      const hd = [...handsHere][0];
      if (prevGroup && g.t - prevGroup.t <= 1.01 && runHand && runHand !== hd) runLen++;
      else { if (runLen >= 2) inc(s.handRun, Math.min(runLen, 8)); runLen = 1; }
      runHand = hd;
    } else { if (runLen >= 2) inc(s.handRun, Math.min(runLen, 8)); runLen = 0; runHand = null; }
    prevGroup = g;
    for (const h of g.h) {
      const pv = last[h.hand];
      if (pv && pv.pos && h.pos) {
        const gap = h.t - pv.tEnd;
        if (gap <= 2.01) {
          const startFrom = pv.endPos;
          const d = cdiff(startFrom, h.pos);
          inc(s.step, Math.abs(d));
          inc(s.stepTime, Math.abs(d) + '@' + (Math.round(gap * 4) / 4));
          inc(s.sameHandGap, (Math.round(gap * 4) / 4).toString());
          if (d !== 0) inc(s.dir, dirName(startFrom, h.pos));
          // after slide
          if (pv.kind === 'slide') inc(s.slideAfter, Math.abs(d) === 0 ? '終点で叩く' : Math.abs(d) === 1 ? '隣' : Math.abs(d) === 4 ? '対角' : '2-3離れる');
          // turn (direction reversal) needs 3 points
          if (pv.prevPos && d !== 0) {
            const d0 = cdiff(pv.prevPos, startFrom);
            if (d0 !== 0) inc(s.turn, Math.sign(d0) === Math.sign(d) ? '同じ向きに進む' : '折り返す');
          }
        }
      }
      if (h.kind === 'slide') {
        // what came before the slide start, same hand
        if (pv && pv.pos && h.t - pv.tEnd <= 2.01) inc(s.slideBefore, Math.abs(cdiff(pv.endPos, h.pos)).toString());
        else inc(s.slideBefore, '休みの後');
      }
      const tEnd = busyUntil(h);
      last[h.hand] = h.pos ? { pos: h.pos, endPos: h.kind === 'slide' ? slideEnd(h.note) : h.pos, tEnd, kind: h.kind, prevPos: pv && pv.pos ? pv.endPos : null } : last[h.hand];
    }
    // hold: other hand activity
    for (const h of g.h) if (h.kind === 'hold' && h.note.len >= 1) {
      const other = h.hand === 'L' ? 'R' : 'L';
      const cnt = hits.filter(x => x.hand === other && x.t > h.t + 1e-6 && x.t < h.t + h.note.len - 1e-6).length;
      inc(s.holdOther, cnt === 0 ? '0（両手とも止まる）' : cnt <= 2 ? '1-2' : '3以上');
    }
  }
  if (runLen >= 2) inc(s.handRun, Math.min(runLen, 8));

  // bar-to-bar relations (4 beats) and half-bar (2 beats)
  const barRel = (len, relObj, cntKey) => {
    const nb = Math.ceil((ev[ev.length - 1].t + 1) / len);
    const bars = [];
    for (let b = 0; b < nb; b++) {
      const items = ev.filter(e => e.t >= b * len - 1e-6 && e.t < (b + 1) * len - 1e-6)
        .map(e => ({ r: Math.round((e.t - b * len) * 8), ps: e.notes.filter(n => n.pos).map(n => n.pos).sort((x, y) => x - y), sig: e.notes.map(n => n.type[0]).sort().join('') }));
      bars.push(items);
    }
    for (let b = 1; b < bars.length; b++) {
      const A = bars[b - 1], Bb = bars[b];
      if (A.length < 2 || Bb.length < 2) continue;
      s[cntKey]++;
      inc(relObj, barRelation(A, Bb));
    }
  };
  barRel(4, s.barRel, 'bars');
  barRel(2, s.halfRel, 'halves');

  // rhythm per bar on 8th grid (only taps/whatever onset)
  {
    const nb = Math.ceil((ev[ev.length - 1].t + 1) / 4);
    for (let b = 0; b < nb; b++) {
      const on = new Array(8).fill('.');
      let ok = true;
      for (const e of ev) if (e.t >= b * 4 - 1e-6 && e.t < b * 4 + 4 - 1e-6) {
        const r = (e.t - b * 4) * 2; if (Math.abs(r - Math.round(r)) > 1e-6) { ok = false; break; }
        on[Math.round(r)] = e.notes.length >= 2 ? 'X' : 'x';
      }
      if (ok && on.some(c => c !== '.')) inc(s.rhythm, on.join(''));
    }
  }

  // n-grams of single tap steps (4 taps, equal spacing <=1 beat)
  const singles = ev.filter(e => e.notes.length === 1 && e.notes[0].type === 'tap');
  for (let i = 3; i < singles.length; i++) {
    const w = singles.slice(i - 3, i + 1);
    const g1 = w[1].t - w[0].t;
    if (g1 > 1.01) continue;
    if (!w.every((x, j) => j === 0 || Math.abs((x.t - w[j - 1].t) - g1) < 1e-6)) continue;
    let st = [cdiff(w[0].notes[0].pos, w[1].notes[0].pos), cdiff(w[1].notes[0].pos, w[2].notes[0].pos), cdiff(w[2].notes[0].pos, w[3].notes[0].pos)];
    const f = st.find(x => x !== 0);
    if (f < 0) st = st.map(x => -x); // canonical: first nonzero step clockwise
    inc(s.ngram, st.map(x => (x > 0 ? '+' : '') + x).join(' '));
  }
}

function segLen(sg) {
  const a = bxy(sg.from), b = bxy(sg.to), d = Math.abs(cdiff(sg.from, sg.to));
  switch (sg.shape) {
    case '-': return dist(a, b);
    case '>': case '<': { let k = ((sg.shape === '>' ? 1 : -1) * (sg.to - sg.from) % 8 + 8) % 8; if (k === 0) k = 8; return k * Math.PI / 4; }
    case '^': return d * Math.PI / 4;
    case 'v': return 2;
    case 'V': return dist(a, bxy(sg.via)) + dist(bxy(sg.via), b);
    case 'p': case 'q': return 2 * 0.5 + Math.PI * 0.5 * 1.2;
    case 'pp': case 'qq': return Math.PI * 1.0;
    case 's': case 'z': return 2.4;
    case 'w': return 2;
  }
  return 1;
}
function pairClass(a, b) {
  if (a + b === 9) return '左右対称（1/8 2/7 3/6 4/5）';
  const d = Math.abs(cdiff(a, b));
  if (d === 4) return '対角（中心をはさむ）';
  if (mirUD(a) === b) return '同じ側の上下（1/4 2/3 5/8 6/7）';
  if (d === 1) return '隣どうし（片側に寄る）';
  const sideA = a <= 4 ? 'R' : 'L', sideB = b <= 4 ? 'R' : 'L';
  return d === 2 ? '1つ空け' + (sideA === sideB ? '（同じ側）' : '（左右にまたぐ）') : '2つ空け（左右にまたぐ・ずれた対称）';
}
function pairTransClass(A, B) {
  const sA = A.join('/'), sB = B.join('/');
  if (sA === sB) return '同じ組をくり返す';
  const symA = A[0] + A[1] === 9, symB = B[0] + B[1] === 9;
  if (symA && symB) {
    const lv = (u) => Math.min(...u.map(x => x <= 4 ? x : 9 - x));
    const d = lv(B) - lv(A);
    return '対称のまま' + (Math.abs(d) === 1 ? '1段' : Math.abs(d) + '段') + (d > 0 ? '下がる' : '上がる');
  }
  // rotate both same direction?
  for (const k of [1, -1, 2, -2]) {
    const r = A.map(x => rot(x, k)).sort((x, y) => x - y).join('/');
    if (r === sB) return '両手が同じ向きに回る（' + (Math.abs(k)) + 'つ）';
  }
  // one hand stays
  const common = A.filter(x => B.includes(x));
  if (common.length === 1) return '片手は残り、片手が動く';
  if (B.map(mirLR).sort((x, y) => x - y).join('/') === sA) return '左右反転（同じ形を反対側へ）';
  return 'その他';
}
function slidePairClass(a, b) {
  const sa = a.segs.map(x => x.shape).join(''), sb = b.segs.map(x => x.shape).join('');
  const ea = slideEnd(a), eb = slideEnd(b);
  if (mirLR(a.pos) === b.pos && mirLR(ea) === eb) return '左右対称に動く';
  if (a.pos === b.pos) return '同じ始点から2本';
  const k = cdiff(a.pos, b.pos);
  if (cdiff(ea, eb) === k) return '同じ向きに平行（回転）';
  if (mirUD(a.pos) === b.pos && mirUD(ea) === eb) return '上下対称に動く';
  return 'その他';
}
function dirName(a, b) {
  const p = bxy(a), q = bxy(b);
  const dx = q.x - p.x, dy = q.y - p.y;
  const ad = Math.abs(cdiff(a, b));
  if (ad === 4) return '対角へ（中心を越える）';
  // toward/away from body center line
  const horiz = Math.abs(dx) > Math.abs(dy) * 1.5, vert = Math.abs(dy) > Math.abs(dx) * 1.5;
  const crosses = Math.sign(p.x) !== Math.sign(q.x);
  if (horiz) return crosses ? '横へ（中心線を越える）' : '横へ（同じ側）';
  if (vert) return dy > 0 ? '上へ' : '下へ';
  return (dy > 0 ? '斜め上へ' : '斜め下へ') + (crosses ? '（中心線を越える）' : '');
}
function barRelation(A, B) {
  const key = (items, f) => items.map(i => i.r + ':' + i.ps.map(f).sort((x, y) => x - y).join('.') + i.sig).join('|');
  const kb = key(B, x => x);
  const id = (x) => x;
  if (key(A, id) === kb) return '同じ';
  if (key(A, mirLR) === kb) return '左右反転';
  if (key(A, mirUD) === kb) return '上下反転';
  if (key(A, x => rot(x, 4)) === kb) return '点対称（180度回転）';
  for (const k of [1, -1, 2, -2, 3, -3]) if (key(A, x => rot(x, k)) === kb) return '回転（' + Math.abs(k) + 'つずらす）';
  // same rhythm only
  const rA = A.map(i => i.r + i.sig).join('|'), rB = B.map(i => i.r + i.sig).join('|');
  if (rA === rB) return 'リズムだけ同じ';
  return '違う';
}

// ---------- print ----------
const want = (k) => section === 'all' || section === k;
if (want('basic')) {
  console.log('# 基本');
  for (const t of TIERS) {
    const s = S[t];
    console.log(`${TNAME[t]}: 譜面${s.charts} ノーツ${s.notes} 同時押し(2)${pct(s.ev2, s.ev)} (3+)${s.ev3} BREAK${pct(s.brk, s.notes)} 種類 ${JSON.stringify(s.type)}`);
  }
  table('イベントの間隔（拍）', Object.fromEntries(TIERS.map(t => [t, S[t].gaps])), ['0.125', '0.25', '0.375', '0.5', '0.75', '1', '1.5', '2', '3', '4', '>4'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  table('ボタンの位置（どこを叩くか）', Object.fromEntries(TIERS.map(t => [t, S[t].pos])), ['8', '1', '7', '2', '6', '3', '5', '4'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
}
if (want('pair')) {
  const keys = [...new Set(TIERS.flatMap(t => Object.keys(S[t].pairCls)))];
  table('同時押しの組の種類', Object.fromEntries(TIERS.map(t => [t, S[t].pairCls])), keys, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  for (const t of TIERS) console.log(TNAME[t], 'top pairs', top(S[t].pair, 10).map(([k, v]) => k + ':' + v).join(' '));
  const keys2 = [...new Set(TIERS.flatMap(t => Object.keys(S[t].pairTrans)))];
  table('同時押し→同時押しの変わり方（2拍以内）', Object.fromEntries(TIERS.map(t => [t, S[t].pairTrans])), keys2, (o, k) => (o[k] || 0) + ' (' + pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)) + ')');
}
if (want('hand')) {
  table('1拍の中で片手か両手か（推定）', Object.fromEntries(TIERS.map(t => [t, S[t].oneVsBoth])), ['one', 'both'], (o, k) => pct(o[k] || 0, (o.one || 0) + (o.both || 0)));
  table('左右交互が何回続くか（片手の打撃が1拍以内で交互）', Object.fromEntries(TIERS.map(t => [t, S[t].handRun])), ['2', '3', '4', '5', '6', '7', '8'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  table('同じ手の次の打点までの距離（ボタン何個分。0=同じ所）', Object.fromEntries(TIERS.map(t => [t, S[t].step])), ['0', '1', '2', '3', '4'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  table('同じ手の次の打点までの間（拍）', Object.fromEntries(TIERS.map(t => [t, S[t].sameHandGap])), ['0.25', '0.5', '0.75', '1', '1.5', '2'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  for (const t of TIERS) console.log(TNAME[t], '距離@間', top(S[t].stepTime, 14).map(([k, v]) => k + ':' + v).join(' '));
  const kd = [...new Set(TIERS.flatMap(t => Object.keys(S[t].dir)))];
  table('同じ手の動く向き', Object.fromEntries(TIERS.map(t => [t, S[t].dir])), kd, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  table('3点続けたとき（同じ手）', Object.fromEntries(TIERS.map(t => [t, S[t].turn])), ['同じ向きに進む', '折り返す'], (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
}
if (want('slide')) {
  for (const t of TIERS) console.log(TNAME[t], 'SLIDE', S[t].slideCount);
  const ks = [...new Set(TIERS.flatMap(t => Object.keys(S[t].slideShape)))];
  table('SLIDE の形（区間ごと）', Object.fromEntries(TIERS.map(t => [t, S[t].slideShape])), ks, (o, k) => o[k] || 0);
  const kl = [...new Set(TIERS.flatMap(t => Object.keys(S[t].slideLen)))].sort((a, b) => a - b);
  table('SLIDE の動く時間（拍、待ち1拍は別）', Object.fromEntries(TIERS.map(t => [t, S[t].slideLen])), kl, (o, k) => o[k] || 0);
  const kp = [...new Set(TIERS.flatMap(t => Object.keys(S[t].slidePair)))];
  table('2本同時の SLIDE の関係', Object.fromEntries(TIERS.map(t => [t, S[t].slidePair])), kp, (o, k) => o[k] || 0);
  const ka = [...new Set(TIERS.flatMap(t => Object.keys(S[t].slideAfter)))];
  table('SLIDE の後、同じ手の次の打点（2拍以内）', Object.fromEntries(TIERS.map(t => [t, S[t].slideAfter])), ka, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  const kb = [...new Set(TIERS.flatMap(t => Object.keys(S[t].slideBefore)))];
  table('SLIDE の前、同じ手の打点から始点までの距離', Object.fromEntries(TIERS.map(t => [t, S[t].slideBefore])), kb, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  for (const t of TIERS) {
    const v = S[t].slideSpeed.map(x => x.v).sort((a, b) => a - b);
    if (v.length) console.log(TNAME[t], 'SLIDE速さ(半径/秒) 中央', v[v.length >> 1].toFixed(2), '90%', v[Math.floor(v.length * 0.9)].toFixed(2), 'max', v[v.length - 1].toFixed(2));
  }
}
if (want('hold')) {
  for (const t of TIERS) console.log(TNAME[t], 'HOLD', S[t].hold, '長さ', top(S[t].holdLen, 8).map(([k, v]) => k + ':' + v).join(' '), 'その間の反対の手', JSON.stringify(S[t].holdOther), 'TOUCH', JSON.stringify(S[t].touch));
  table('BREAK の位置（8拍の中の何拍目、0始まり）', Object.fromEntries(TIERS.map(t => [t, S[t].brkBeat])), ['0', '0.5', '1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5', '5.5', '6', '6.5', '7', '7.5'], (o, k) => o[k] || 0);
}
if (want('bar')) {
  const kr = [...new Set(TIERS.flatMap(t => Object.keys(S[t].barRel)))];
  table('前の小節（4拍）との関係', Object.fromEntries(TIERS.map(t => [t, S[t].barRel])), kr, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  const kh = [...new Set(TIERS.flatMap(t => Object.keys(S[t].halfRel)))];
  table('前の2拍との関係', Object.fromEntries(TIERS.map(t => [t, S[t].halfRel])), kh, (o, k) => pct(o[k] || 0, Object.values(o).reduce((a, b) => a + b, 0)));
  for (const t of TIERS) console.log(TNAME[t], 'リズム(8分, x=1つ X=同時)', top(S[t].rhythm, 12).map(([k, v]) => k + ':' + v).join('  '));
  for (const t of TIERS) console.log(TNAME[t], '4打の並び(ボタン差,+時計回り)', top(S[t].ngram, 14).map(([k, v]) => '[' + k + ']:' + v).join(' '));
}

if (want('pattern')) {
const R = {}; for (const t of TIERS) R[t] = { ng: {}, ngEx: {}, lineD: {}, arcK: {}, slideDir: {}, base: 0, baseEx: {}, relay: 0, rotRuns: 0, symOpen: {}, jackSameHand: 0, jackAlt: 0, slideHand: {} };
const handSeq = (w) => w.map(x => x.hand).join('');
for (const ch of charts) {
  const r = R[ch.tier];
  const hits = hitsOf(ch.ev); const groups = assignHands(hits, ch.bpm);
  const singles = groups.filter(g => g.h.length === 1 && g.h[0].kind === 'tap').map(g => g.h[0]);
  for (let i = 3; i < singles.length; i++) {
    const w = singles.slice(i - 3, i + 1);
    const g1 = w[1].t - w[0].t; if (g1 > 1.01) continue;
    if (!w.every((x, j) => j === 0 || Math.abs((x.t - w[j - 1].t) - g1) < 1e-6)) continue;
    let st = [1, 2, 3].map(j => cdiff(w[j - 1].pos, w[j].pos));
    const f = st.find(x => x !== 0); if (f < 0) st = st.map(x => -x);
    const key = '[' + st.map(x => (x > 0 ? '+' : '') + x).join(' ') + ']';
    const hs = handSeq(w).replace(/L/g, 'a').replace(/R/g, 'b');
    const norm = hs[0] === 'a' ? hs : hs.replace(/a/g, 'x').replace(/b/g, 'a').replace(/x/g, 'b');
    inc(r.ng, key + ' ' + (norm === 'abab' ? '交互' : norm === 'aaaa' ? '片手' : norm));
    if (!r.ngEx[key]) r.ngEx[key] = w.map(x => x.pos + x.hand).join(',');
    // relay rotation: +1+1+1 with a hand switch
    if (Math.abs(st[0]) === 1 && st.every(x => x === st[0])) { r.rotRuns++; if (new Set(w.map(x => x.hand)).size === 2 && /^(L+R+|R+L+)$/.test(handSeq(w))) r.relay++; }
  }
  // base-return: pair P, single s, pair P, single s2
  for (let i = 3; i < groups.length; i++) {
    const w = groups.slice(i - 3, i + 1);
    const ps = (g) => g.h.map(h => h.pos).sort().join('/');
    if (w[0].h.length === 2 && w[2].h.length === 2 && ps(w[0]) === ps(w[2]) && w[1].h.length === 1 && w[3].h.length === 1 && w[3].t - w[0].t <= 4) {
      r.base++; inc(r.baseEx, ps(w[0]) + ',' + w[1].h[0].pos + ',' + ps(w[2]) + ',' + w[3].h[0].pos);
    }
  }
  // slides geometry
  for (const h of hits) if (h.kind === 'slide') {
    for (const n of [h.note, ...(h.extra || [])]) {
      inc(r.slideHand, h.hand);
      for (const sg of n.segs) {
        if (sg.shape === '-') inc(r.lineD, Math.abs(cdiff(sg.from, sg.to)));
        if ('<>^'.includes(sg.shape)) { let k = Math.abs(cdiff(sg.from, sg.to)); if (sg.shape !== '^') { k = ((sg.shape === '>' ? 1 : -1) * (sg.to - sg.from) % 8 + 8) % 8 || 8; } inc(r.arcK, k); }
        const a = bxy(sg.from), b = bxy(sg.to);
        if (sg.shape === '-' || sg.shape === '^') inc(r.slideDir, (Math.abs(b.y - a.y) > Math.abs(b.x - a.x) ? (b.y > a.y ? '上へ' : '下へ') : (Math.sign(a.x) !== Math.sign(b.x) ? '横（体の前を横切る）' : '横（同じ側）')));
      }
    }
  }
  // jacks: same pos consecutive singles
  for (let i = 1; i < singles.length; i++) if (singles[i].pos === singles[i - 1].pos && singles[i].t - singles[i - 1].t <= 1.01) { if (singles[i].hand === singles[i - 1].hand) r.jackSameHand++; else r.jackAlt++; }
}
for (const t of TIERS) {
  const r = R[t];
  console.log('\n###', TNAME[t]);
  console.log('並び×手', top(r.ng, 16).map(([k, v]) => k + ':' + v).join('  '));
  console.log('回転4打', r.rotRuns, 'うち手渡し', r.relay, ' 構えに戻る型', r.base, top(r.baseEx, 6).map(([k, v]) => k + ':' + v).join(' '));
  console.log('直線SLIDEの始点終点差', JSON.stringify(r.lineD), ' 弧の長さ(1/8周)', JSON.stringify(r.arcK), ' 向き', JSON.stringify(r.slideDir), '手', JSON.stringify(r.slideHand));
  console.log('同じ所を続けて 同じ手', r.jackSameHand, '交互', r.jackAlt);
}
}
