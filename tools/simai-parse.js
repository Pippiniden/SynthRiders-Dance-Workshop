// simai 語の譜面を読む。曲は --- で区切り、難易度名の行から E までを1譜面とする。時間は拍で数える。
// simai parser: returns songs -> charts -> events (time in beats)
const fs = require('fs');

const DIFFS = ['EASY', 'BASIC', 'ADVANCED', 'EXPERT', 'MASTER', 'Re:MASTER'];

function splitSongs(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const songs = [];
  let cur = null, diff = null, buf = [];
  const newSong = (title) => { cur = { title, bpm: null, charts: {} }; songs.push(cur); };
  let expectTitle = true;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (l === '---') { expectTitle = true; diff = null; continue; }
    if (expectTitle && l) { newSong(l); expectTitle = false; continue; }
    if (!cur) continue;
    if (diff === null) {
      const m = l.match(/^BPM\s*(\d+(\.\d+)?)$/);
      if (m) cur.bpm = +m[1];
      if (/^BPM\t/.test(l)) { const n = lines[i + 1].trim().split(/\t/); cur.bpm = +n[0]; }
      if (DIFFS.includes(l)) { diff = l; buf = []; }
      continue;
    }
    // inside a difficulty
    if (DIFFS.includes(l)) {
      const body = buf.join('');
      if (body.replace(/\s/g, '')) cur.charts[diff] = body; // chart without closing E
      diff = l; buf = []; continue;
    }
    if (l === 'E' || /(^|,)E$/.test(l) || /,E$/.test(l.replace(/\s/g, ''))) {
      const body = buf.join('') + l.replace(/E$/, '');
      if (body.replace(/\s/g, '')) cur.charts[diff] = body;
      diff = null; buf = [];
      continue;
    }
    buf.push(l);
  }
  return songs;
}

// duration spec -> {wait, len} in beats at current bpm
function parseDur(spec, bpm, isSlide) {
  spec = spec.trim();
  const toBeats = (sec) => sec * bpm / 60;
  const frac = (s, refBpm) => { const [a, b] = s.split(':').map(Number); return (4 / a * b) * (bpm / refBpm); };
  let wait = isSlide ? 1 : 0, len;
  if (spec.includes('##')) {
    const [w, rest] = spec.split('##');
    wait = toBeats(+w);
    if (rest.includes('#')) { const [rb, f] = rest.split('#'); len = frac(f, +rb); }
    else if (rest.includes(':')) len = frac(rest, bpm);
    else len = toBeats(+rest);
  } else if (spec.includes('#')) {
    const [a, b] = spec.split('#');
    if (a === '') len = toBeats(+b);
    else if (b.includes(':')) { len = frac(b, +a); wait = 60 / +a * bpm / 60; }
    else { wait = (60 / +a) * bpm / 60; len = toBeats(+b); }
  } else len = frac(spec, bpm);
  return { wait, len };
}

const SHAPES = ['pp', 'qq', '-', '>', '<', '^', 'v', 'p', 'q', 's', 'z', 'V', 'w'];

function parseNote(tok, bpm) {
  // returns array of notes (a slide with * yields one start + several paths)
  const orig = tok;
  tok = tok.trim();
  if (!tok) return [];
  // touch
  let m = tok.match(/^([ABDE])([1-8])(.*)$/) || tok.match(/^(C)([12]?)(.*)$/);
  if (m && !/^[1-8]/.test(tok)) {
    const rest = m[3];
    const hold = rest.includes('h');
    const d = rest.match(/\[([^\]]+)\]/);
    return [{ type: hold ? 'touchhold' : 'touch', sensor: m[1] + (m[1] === 'C' ? '' : m[2]), len: hold && d ? parseDur(d[1], bpm).len : 0, fw: rest.includes('f') }];
  }
  m = tok.match(/^([1-8])(.*)$/);
  if (!m) return [{ type: 'unknown', raw: orig }];
  const pos = +m[1];
  let rest = m[2];
  // strip start modifiers before shape
  const mods = (rest.match(/^[bx$@?!]*/) || [''])[0];
  rest = rest.slice(mods.length);
  const brk = mods.includes('b');
  if (rest === '' || /^[bx$]*$/.test(rest)) return [{ type: 'tap', pos, brk: brk || rest.includes('b'), star: mods.includes('$') }];
  if (rest[0] === 'h' || /^[bx]*h/.test(rest)) {
    const d = rest.match(/\[([^\]]+)\]/);
    return [{ type: 'hold', pos, len: d ? parseDur(d[1], bpm).len : 0, brk: brk || rest.includes('b') }];
  }
  // slide(s)
  const paths = rest.split('*');
  const out = [];
  for (const p of paths) {
    let s = p, segs = [], cur = pos, i = 0;
    const segDurs = [];
    while (i < s.length) {
      let shape = SHAPES.find(sh => s.startsWith(sh, i));
      if (!shape) { if (s[i] === 'b') { i++; continue; } return [{ type: 'unknown', raw: orig }]; }
      i += shape.length;
      let via = null;
      if (shape === 'V') { via = +s[i]; i++; }
      const end = +s[i]; i++;
      let dur = null;
      if (s[i] === '[') { const j = s.indexOf(']', i); dur = parseDur(s.slice(i + 1, j), bpm, true); i = j + 1; }
      segs.push({ shape, from: cur, to: end, via, dur });
      cur = end;
    }
    // total duration
    const withDur = segs.filter(x => x.dur);
    let wait = 1, len = 0;
    if (withDur.length) { wait = withDur[0].dur.wait; len = withDur.reduce((a, x) => a + x.dur.len, 0); }
    out.push({ type: 'slide', pos, segs, wait, len, brk: /b/.test(p.replace(/\[[^\]]*\]/g, '').slice(-2)) || brk, noStar: mods.includes('?') || mods.includes('!') });
  }
  return out;
}

function parseChart(body, songBpm) {
  const s = body.replace(/\s/g, '');
  let bpm = songBpm || 120, div = 4, secPer = null;
  let t = 0; // beats
  const events = []; // {t, notes:[...], bpm}
  let group = '';
  const flush = () => {
    if (group) {
      const parts = [];
      for (const g of group.split('/')) {
        for (const sub of g.split('`')) {
          if (/^[1-8]{2,}$/.test(sub)) for (const c of sub) parts.push(c);
          else parts.push(sub);
        }
      }
      const notes = [];
      for (const p of parts) notes.push(...parseNote(p, bpm));
      if (notes.length) events.push({ t, notes, bpm });
    }
    group = '';
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') { const j = s.indexOf(')', i); bpm = +s.slice(i + 1, j); i = j; continue; }
    if (c === '{') { const j = s.indexOf('}', i); const v = s.slice(i + 1, j); if (v[0] === '#') secPer = +v.slice(1); else { div = +v; secPer = null; } i = j; continue; }
    if (c === '[') { const j = s.indexOf(']', i); group += s.slice(i, j + 1); i = j; continue; }
    if (c === ',') { flush(); t += secPer ? secPer * bpm / 60 : 4 / div; continue; }
    group += c;
  }
  flush();
  return events;
}

function load(file) {
  const songs = splitSongs(fs.readFileSync(file, 'utf8'));
  for (const so of songs) {
    so.parsed = {};
    for (const [d, body] of Object.entries(so.charts)) so.parsed[d] = parseChart(body, so.bpm);
  }
  return songs;
}

module.exports = { load, DIFFS };

if (require.main === module) {
  const songs = load(process.argv[2]);
  let unk = [];
  for (const so of songs) {
    const row = [so.title.slice(0, 20), so.bpm];
    for (const d of DIFFS) {
      const ev = so.parsed[d];
      if (!ev) { row.push('-'); continue; }
      const n = ev.reduce((a, e) => a + e.notes.length, 0);
      const last = ev.length ? ev[ev.length - 1].t : 0;
      row.push(`${d}:${n}n/${(last / 4).toFixed(0)}bar`);
      for (const e of ev) for (const x of e.notes) if (x.type === 'unknown') unk.push(so.title.slice(0, 10) + ' ' + d + ' ' + x.raw);
    }
    console.log(row.join('  '));
  }
  console.log('unknown', unk.length, unk.slice(0, 30));
}
