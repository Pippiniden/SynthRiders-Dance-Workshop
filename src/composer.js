/*
 * Builds a dance map for one difficulty from the song's beats and sections.
 * Phrases are 8 dance counts, filled with moves from the dance dictionary by rules
 * (borrowed from para para lessons: 1/2/4-count units, "then the same on the left",
 * repeated parts danced the same way) — never by copying a real routine.
 *
 * Runs in the browser and in Node. Input is plain numbers, so it can be tested
 * without audio:
 *   song: { bpm, firstBeat (s, a downbeat), beats, energy[beats] 0..1, silent[beats] 0/1,
 *           lag[bars] (0 = new, n = same as n bars earlier), endBeat }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    require('../dictionary/dance-dictionary.js');
    module.exports = factory(globalThis.DanceDictionary, require('./layout.js'));
  } else root.DanceComposer = factory(root.DanceDictionary, root.DanceLayout);
})(typeof self !== 'undefined' ? self : this, function (D, L) {
  'use strict';

  const DIFFICULTIES = ['Easy', 'Normal', 'Hard', 'Expert'];
  const LEVEL_CAP = { Easy: 1, Normal: 2, Hard: 3, Expert: 4 };
  // hard to read on Quest even when made bigger (only receiving notes, no dancer to copy)
  const EXCLUDE = new Set(['tut_box', 'tut_steps']);
  // how well a move's energy suits a quiet (0), normal (1) or loud (2) part of the song
  const ENERGY_FIT = [
    { low: 3, mid: 2, high: 0.4 },
    { low: 1, mid: 3, high: 2 },
    { low: 0.2, mid: 1.5, high: 3 },
  ];
  // hits were the most fun in the Quest trials
  const GROUP_WEIGHT = { hit: 1.6, circle: 1, trace: 1 };
  const PHRASE = 8;                // dance counts per phrase
  // from this BPM on, one dance count = two beats (Easy sooner, so it has about half the notes)
  const FAST_BPM = { Easy: 110, Normal: 165, Hard: 165, Expert: 165 };
  const LEVEL_NAMES = ['静か', '普通', '盛り上がり'];

  function mulberry32(a) {
    return () => {
      a |= 0; a = a + 0x6d2b79f5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function wpick(rng, items, weight) {
    let total = 0;
    for (const it of items) total += Math.max(0, weight(it));
    if (total <= 0) return null;
    let r = rng() * total;
    for (const it of items) { r -= Math.max(0, weight(it)); if (r < 0) return it; }
    return items[items.length - 1];
  }

  /*
   * opts: {
   *   difficulty, scale ({ x, y, dy } from DanceLayout.placement), seed,
   *   walls (bool), minMove (cm the hands move between two moves, at least),
   *   maxMoveSpeed (m/s, the fastest allowed move from one move to the next),
   *   leadIn (s before the first note, at least)
   * }
   * Returns { phrases, steps, item, danceStep, problems }.
   */
  function compose(song, opts) {
    const difficulty = opts.difficulty || 'Normal';
    const cap = LEVEL_CAP[difficulty] || 2;
    const scale = opts.scale;
    const rng = mulberry32((opts.seed || 1) * 7919 + DIFFICULTIES.indexOf(difficulty) * 101 + 1);
    const k = song.bpm >= (FAST_BPM[difficulty] || 165) ? 2 : 1;   // music beats per dance count
    const danceBpm = song.bpm / k;
    const secPerCount = 60 / danceBpm;
    const minMove = L.cm(opts.minMove != null ? opts.minMove : 20);
    const maxMoveSpeed = opts.maxMoveSpeed || 4;
    const p = 60 / song.bpm;

    // ---- the song as phrases -----------------------------------------------------
    const span = PHRASE * k;                                  // music beats per phrase
    const firstSound = song.beats ? song.silent.findIndex((s) => !s) : -1;
    let start = Math.max(0, firstSound, Math.ceil(((opts.leadIn || 2) - song.firstBeat) / p));
    start = Math.ceil(start / 4) * 4;
    const endBeat = song.endBeat;
    const energyOf = (s) => {
      let e = 0, n = 0, sil = 0;
      for (let b = s; b < s + span && b < song.beats; b++) { e += song.energy[b]; n++; sil += song.silent[b]; }
      return !n || sil > n / 2 ? null : e / n;                 // null = rest
    };
    const slots = [];
    for (let s = start; s + span - 1 <= endBeat; s += span) slots.push({ start: s, energy: energyOf(s) });
    // quiet / normal / loud relative to this song: the quietest quarter and the loudest 30%
    // (fixed thresholds left almost every part of a song "normal")
    const es = slots.map((sl) => sl.energy).filter((e) => e != null).sort((a, b) => a - b);
    const q = (f) => es[Math.min(es.length - 1, Math.floor(es.length * f))];
    const lo = es.length ? q(0.25) : 0, hi = es.length ? q(0.7) : 1;
    const flat = hi - lo < 0.08;                               // an even song: all normal
    for (const sl of slots) {
      sl.level = sl.energy == null ? -1 : flat ? 1 : sl.energy <= lo ? 0 : sl.energy >= hi ? 2 : 1;
    }

    // ---- candidate moves -------------------------------------------------------------
    // set 'candidate': not tried on Quest yet, preview only
    const pool = D.moves.filter((m) => m.set !== 'candidate' && m.level <= cap && !EXCLUDE.has(m.id) && (m.id !== 'waack_alt' || difficulty === 'Expert'));
    const cache = new Map();
    function info(id, mirror) {
      const key = id + (mirror ? '~' : '');
      if (!cache.has(key)) {
        const ex = D.expandPhrase({ steps: [{ move: id, mirror }] });
        const m = L.measure(ex, scale, danceBpm);
        cache.set(key, { ex, ok: !m.head && !m.fast && !m.gap && !m.eye, ends: trimmedEnds(ex) });
      }
      return cache.get(key);
    }

    // Where each hand starts and ends. When a move is followed by another, its tail is cut
    // (DanceDictionary.TRANSITION_BEATS), so the end is taken where the hand is at that point.
    function trimmedEnds(ex) {
      const ends = L.endsOf(ex, scale), cut = ex.beats - D.TRANSITION_BEATS;
      for (const h of ['R', 'L']) {
        const z = ends.last[h];
        if (!z || z.t <= cut) continue;
        const g = L.handAt(L.handTracks(ex, h), cut, scale);
        ends.last[h] = { t: cut, x: g[0], y: g[1] };
      }
      return ends;
    }

    // how the hands get from where they are (prev) to the start of a move placed at count `at`
    function transition(prev, ends, at) {
      let moved = 0, speed = 0, known = false, sameSpot = false;
      for (const h of ['R', 'L']) {
        const a = prev && prev[h], b = ends.first[h];
        if (!a || !b) continue;
        known = true;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const dt = (at + b.t - a.t) * secPerCount;
        // waiting at a spot and hitting it again was confusing on Quest
        // (within a count, the next head simply marks the end of the last rail)
        if (dist < 0.3 && at + b.t - a.t > 1 + 1e-6) sameSpot = true;
        moved = Math.max(moved, dist);
        if (dt > 1e-6) speed = Math.max(speed, dist * L.GRID_M / dt);
        else if (dist > 0.5) speed = Infinity;
      }
      if (!known) return { ok: true, score: 1 };
      const okMove = moved >= minMove, okSpeed = speed <= maxMoveSpeed;
      return { ok: okMove && okSpeed && !sameSpot, score: (okMove ? 1 : moved / minMove) + (okSpeed ? 1 : maxMoveSpeed / speed) - (sameSpot ? 1 : 0) };
    }
    const lastOf = (ends, at) => {
      const out = {};
      for (const h of ['R', 'L']) { const z = ends.last[h]; out[h] = z ? { t: at + z.t, x: z.x, y: z.y } : null; }
      return out;
    };

    // ---- building one phrase -----------------------------------------------------
    function buildPhrase(level, at0, prev, prefix = []) {
      const steps = prefix.slice();
      let pos = prefix.reduce((n, st) => n + (st.beats || 0), 0);
      if (prefix.length) {
        prev = mergeLast(prev, lastOf(trimmedEnds(D.expandPhrase({ steps: prefix })), at0));
      }
      let lastId = null;
      const fit = ENERGY_FIT[Math.max(0, level)];
      const place = (m, mirror) => {
        const it = info(m.id, mirror);
        steps.push({ move: m.id, mirror });
        prev = mergeLast(prev, lastOf(it.ends, at0 + pos));
        pos += m.beats; lastId = m.id;
      };
      let guard = 0;
      while (pos < PHRASE && guard++ < 20) {
        const rem = PHRASE - pos;
        const choices = pool.filter((m) => m.beats <= rem && m.id !== lastId);
        let best = null;
        for (let tries = 0; tries < 14; tries++) {
          const m = wpick(rng, choices, (c) => (fit[c.energy] || 1) * (GROUP_WEIGHT[c.group] || 1));
          if (!m) break;
          const first = rng() < 0.5;
          for (const mirror of [first, !first]) {
            const it = info(m.id, mirror);
            if (!it.ok) continue;
            const tr = transition(prev, it.ends, at0 + pos);
            if (!best || tr.score > best.score + 1e-9 || (tr.ok && !best.ok)) best = { m, mirror, score: tr.score, ok: tr.ok };
            if (tr.ok) break;
          }
          if (best && best.ok) break;
        }
        if (!best) { steps.push({ rest: rem }); pos = PHRASE; prev = null; break; }
        stats.moves++;
        if (!best.ok) stats.compromise++;
        place(best.m, best.mirror);
        // "then the same on the other side": a 2-count move is answered by its mirror,
        // a 4-count move sometimes too
        const again = best.m.beats === 2 ? PHRASE - pos >= 2 : (PHRASE - pos >= 4 && rng() < 0.5);
        if (again) {
          const it = info(best.m.id, !best.mirror);
          if (it.ok && transition(prev, it.ends, at0 + pos).ok) { place(best.m, !best.mirror); lastId = best.m.id; }
        }
      }
      return { steps, prev };
    }
    function mergeLast(prev, next) {
      return { R: next.R || (prev && prev.R) || null, L: next.L || (prev && prev.L) || null };
    }

    // walls before a loud part: lean / squat with hits, and a hit to come back between walls
    const WALL_PHRASES = [
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }, { pose: 'neutral', beats: 2 }, { body: 'lean_left', mirror: true, beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', mirror: true, beats: 2 }, { pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }, { pose: 'neutral', beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }, { pose: 'high_v', beats: 2 }, { body: 'squat', beats: 2 }],
    ];

    // ---- the whole song -------------------------------------------------------------
    const phrases = [];
    const byStart = new Map();
    const stats = { moves: 0, compromise: 0 };   // compromise: no move met the distance / speed rule
    let prev = null, sinceWall = 99, started = false, danced = 0;   // no walls in the first two phrases
    slots.forEach((slot, i) => {
      const at0 = slot.start / k;
      const ph = { start: slot.start, beats: PHRASE, level: slot.level, kind: 'move', steps: null, copyOf: null };
      if (slot.level < 0) {
        ph.kind = 'rest'; ph.steps = [{ rest: PHRASE }]; prev = null;
      } else {
        const bar = slot.start / 4;
        const lag = song.lag && bar < song.lag.length ? song.lag[bar] : 0;
        const src = lag > 0 ? byStart.get(slot.start - 4 * lag) : null;
        const next = slots[i + 1];
        if (src && src.kind !== 'rest') {
          // the same part of the song comes again: dance it the same way
          ph.kind = 'copy'; ph.copyOf = src.start; ph.steps = src.steps; ph.wall = src.wall;
        } else if (opts.walls && difficulty !== 'Easy' && danced >= 2 && slot.level <= 1 && next && next.level === 2 && sinceWall >= 4) {
          ph.kind = 'wall'; ph.wall = true;
          ph.steps = WALL_PHRASES[Math.floor(rng() * WALL_PHRASES.length)];
        } else {
          // a clear start: the first phrase opens with the ready pose
          const prefix = started ? [] : [{ pose: 'neutral', beats: 2 }];
          ph.steps = buildPhrase(slot.level, at0, prev, prefix).steps;
        }
        prev = mergeLast(prev, lastOf(trimmedEnds(D.expandPhrase({ steps: ph.steps })), at0));
        started = true; danced++;
        sinceWall = ph.wall ? 0 : sinceWall + 1;
      }
      phrases.push(ph);
      byStart.set(slot.start, ph);
    });
    // drop trailing rests, and the walls of a last phrase (the map must end with a note)
    while (phrases.length && phrases[phrases.length - 1].kind === 'rest') phrases.pop();

    // a clear end: a final pose on the next downbeat, if the song is still playing
    const steps = [];
    let cursor = phrases.length ? phrases[0].start : start;
    for (const ph of phrases) {
      if (ph.start > cursor) steps.push({ rest: (ph.start - cursor) / k });
      steps.push(...ph.steps);
      cursor = ph.start + PHRASE * k;
    }
    if (phrases.length && cursor <= endBeat) steps.push({ pose: 'high_v', beats: 1 });

    const ex = D.expandPhrase({ steps });
    const item = { startBeat: phrases.length ? phrases[0].start : start, ex, walls: ex.walls, beatScale: k };
    for (const ph of phrases) {
      ph.label = ph.kind === 'rest' ? '休み'
        : ph.kind === 'wall' ? '壁'
        : (ph.kind === 'copy' ? 'くり返し' : LEVEL_NAMES[ph.level]);
      ph.moves = ph.steps.filter((st) => st.move || st.body || st.pose).map(stepName);
    }
    return { phrases, steps, item, danceStep: k, danceBpm, stats };
  }

  function stepName(st) {
    if (st.move) return D.moveIndex[st.move].name;
    if (st.body) return D.bodyIndex[st.body].name;
    return D.poseIndex[st.pose].name;
  }

  return { compose, DIFFICULTIES, LEVEL_CAP, EXCLUDE, PHRASE, FAST_BPM };
});
