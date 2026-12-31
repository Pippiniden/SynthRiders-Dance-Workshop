/*
 * Builds a dance map for one difficulty from the song's beats and sections.
 * Phrases are 8 dance counts, filled with moves from the dance dictionary by rules
 * (borrowed from para para lessons: 1/2/4-count units, "then the same on the left",
 * repeated parts danced the same way) — never by copying a real routine.
 *
 * Runs in the browser and in Node. Input is plain numbers, so it can be tested
 * without audio:
 *   song: { bpm, firstBeat (s, a downbeat), beats, energy[beats] 0..1, silent[beats] 0/1,
 *           lag[bars] (0 = new, n = same as n bars earlier), endBeat,
 *           loud[beats] (dB, optional: for opts.quietDb),
 *           edges[bars + 1] (0..1, optional: how clearly the song changes at each bar line,
 *           for opts.heads and opts.steady),
 *           low, hi [beats * 2] (0..1, optional: how strongly a low / high sound starts at
 *           every half beat: for opts.accents and DanceMeasure),
 *           stops[beats * 2] (0/1, optional: the half beats where the music drops out and
 *           comes back, for opts.stops),
 *           times[beats + 1] (s, optional: when each beat starts, in a song whose tempo changes;
 *           bpm is then its usual tempo) }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    require('../dictionary/dance-dictionary.js');
    module.exports = factory(globalThis.DanceDictionary, require('./layout.js'), require('./para-measure.js'));
  } else root.DanceComposer = factory(root.DanceDictionary, root.DanceLayout, root.ParaMeasure);
})(typeof self !== 'undefined' ? self : this, function (D, L, PM) {
  'use strict';

  const DIFFICULTIES = ['Easy', 'Normal', 'Hard', 'Expert', 'Master'];
  const LEVEL_CAP = { Easy: 1, Normal: 2, Hard: 3, Expert: 4, Master: 4 };
  // hard to read on Quest even when made bigger (only receiving notes, no dancer to copy).
  // hand_wave / wave_down: rails that go left and right three times in 2 beats over only
  // 30-36 cm; on Quest the line was too narrow to tell what to do
  // cross_swap: both hands round the same loop in front of the chest, one over and one under, so
  // the red and the blue rail cross again and again; no telling how to move, said the player
  // big_alt_circles: passed over by the player on the ideas page (2026-12-23)
  const EXCLUDE = new Set(['tut_box', 'tut_steps', 'hand_wave', 'wave_down', 'cross_swap', 'big_alt_circles']);
  // how well a move's energy suits a quiet (0), normal (1) or loud (2) part of the song
  const ENERGY_FIT = [
    { low: 3, mid: 2, high: 0.4 },
    { low: 1, mid: 3, high: 2 },
    { low: 0.2, mid: 1.5, high: 3 },
  ];
  // hits were the most fun in the Quest trials
  const GROUP_WEIGHT = { hit: 1.6, circle: 1, trace: 1 };
  // the 19 para para parts of trial 8 (mostly 4 counts) took over a third of the maps at full
  // weight and thinned out the notes; at half weight the maps keep the density played on Quest
  const SET_WEIGHT = { parts2: 0.5 };
  // How the hands are used, steered toward the para para lesson pages (41 songs: one hand
  // about 2/3 of the counts, answered by the other hand; both hands about 1/3). Without it,
  // both-hands moves took 60%+ of the maps. one = a hand alone (answered by its mirror),
  // alt = right then left inside the move, sym / asym = the hands together, mirrored or not.
  // Per level (quiet, normal, loud), after Doris Humphrey (docs/choreography-theory.md): one
  // hand after the other is soft, the hands together in opposite ways is strong, a symmetric
  // shape is calm and an asymmetric one exciting. So quiet parts lean on one hand and right-
  // then-left, loud parts on both hands, often not mirrored.
  const HAND_TARGET = [
    { one: 0.45, alt: 0.3, sym: 0.2, asym: 0.05 },
    { one: 0.35, alt: 0.25, sym: 0.3, asym: 0.1 },
    { one: 0.25, alt: 0.2, sym: 0.3, asym: 0.25 },
  ];
  // opts.para: the shares of a whole para para song (the same 41 lesson pages, every count of
  // every part, 5049 counts) in place of the sliders for hit / circle / trace / one hand. A
  // slider at 0 still leaves its moves out. The verses go to the quiet parts, the chorus to the
  // loud ones, the whole song to the normal ones.
  //   hands: counts with one hand at a time (alone, or right then left); the rest is both hands
  //   hit / circle / trace: hits and poses, arms going round, lines (waves, opening, lowering)
  //   kinds: different moves per 30 counts within one part of the song. The pages use about 5
  //   and dance them again (60% of the units are a repeat); without this the maps used 8 or 9.
  const PARA_SHARE = [
    { hands: 0.66, hit: 0.475, circle: 0.14, trace: 0.385 },
    { hands: 0.6, hit: 0.515, circle: 0.175, trace: 0.31 },
    { hands: 0.58, hit: 0.54, circle: 0.22, trace: 0.24 },
  ];
  const PARA_KINDS = 5 / 30;
  // how hard the counts danced so far pull the next pick back to the shares, how many counts of
  // the shares each level starts with, and the pull toward the part's own moves
  const PARA_PULL = 6, PARA_START = 8, PARA_AGAIN = 12, PARA_FRAG = 0.5;
  // The shares alone did not make it look like para para (docs/movement-theory.md, theory 8), so
  // opts.para also takes these in place of the player's: only the moves and poses of para para,
  // no weights of a genre, finer first and slower at the end, a repeat danced as it was, no notes
  // between two beats (2 of 2041 lines on the pages say "half a beat"), and a one-hand move
  // answered by the other hand only this often (16-32% on the pages; every time without it).
  const PARA_SET = { genre: 'none', phrasing: 10, vary: 0, accents: 0, answer: 0.3 };
  const PARA_OFF = Object.keys(D.STYLES).filter((s) => s !== 'parapara');
  // Easy has few moves to choose from: at 10 a line and an arm circle made up half of the map, at 5
  // three moves still did, at 2 it is 41%
  const PARA_PHRASING = { Easy: 2 };
  // "Once more": how the pages build 8 beats from the ones before, in the same part: like the
  // ones two back 23% (their first half only 12%), like the ones just before 15% (first half 5%).
  // As the shape of four phrases: a letter is a phrase, danced again as it was; in small letters
  // the first half of it with a new end. A phrase of 16 beats has fewer of its kind in a part, so
  // it comes again at once more often (27% on the pages, 16 beats back). The song's own repeats
  // come on top: with these, a beat is the same as 8 beats before 19% of the time on Hard (18% on
  // the pages) and as 16 beats before 22% (26%).
  const PARA_FORMS = {
    8: { ABAB: 0.17, ABAb: 0.25, AABB: 0.23, AaBb: 0.1, ABCD: 0.25 },
    16: { ABAB: 0.05, ABAb: 0.1, AABB: 0.3, AaBb: 0.25, ABCD: 0.3 },
  };
  // inside a phrase: the second half is the first once more, or the first with the hands changed
  // ("1 and 2 the other way round")
  const PARA_ECHO = { same: 0.1, mirror: 0.12 };
  // ... but not on and on: the same 4 beats, or the same 8, three times in a row is 2% of the pages.
  // Without this it was 12% of the maps, in every second song: [beats, times]
  const PARA_DULL = [[4, 3], [8, 3]];
  // ... and not one kind of move on and on either, whatever the moves (ParaMeasure.overrun): the
  // arm circles inward and outward join so well that they went on by turns for up to 96 beats. The
  // pages stop turning both hands after 8, nearly always after 4 (USUAL_TURN): so do we.
  // What comes after what (ParaMeasure.follow) is a weight,
  // to this power, never a ban: few pairs never come.
  const PARA_NEXT = 1;
  // The moves that join well by the hands came again and again all the same (up, down, up: four
  // times as often as on the pages), so what followed each kind so far pulls the next pick back to
  // the shares of the pages, this hard, from PARA_NEXT_START of them on
  const PARA_NEXT_PULL = 2, PARA_NEXT_START = 3;
  // Both hands put together and turned are rare on the pages (0.6% of the beats, in 5 of 41 songs),
  // here they were the turn that came most (2-3%). Used twice, for the draw and for the choice.
  // So are both hands going up or down in a wide arc (0.5% of the beats, here 8-10%) and both hands
  // swaying (0.4-1.5%, here 6-7%). The slow fan of the elbows must not take the place of these.
  // The flap of one hand is on none of the pages (one lesson video has it; without this 3%).
  const PARA_MOVE = { gassho_circle: 0.25, scoop: 0.1, pull_down: 0.1, sway_both: 0.1, diag_sway: 0.1, growing_pendulum: 0.1, pendulum: 0.1, elbow_fan: 0.4, one_flap: 0.15 };
  // A line is drawn quickly and the hands stay where it ends: in the videos an arm takes 0.1-0.6 s to
  // get there and then waits for its next count. So these lines take one count in place of two, and
  // where a count is two beats long (Easy, the calm parts of Normal) every line of two counts and more
  // takes half of them, if it is slower than PARA_SLOW (m/s, its mean) without that.
  const PARA_QUICK = new Set(['scoop', 'pull_down', 'flow_side']), PARA_SLOW = 2.5;
  // Turning is mostly a way to somewhere: a count for the hands to get there (a rail needs it), then one
  // of these shapes, this often after a turn (more come by themselves: 21-27% in all, 22% on the pages)
  const PARA_SETTLE = 0.2, PARA_SHAPES = ['broken_t', 'elbow_up', 'over_front', 'daggers', 'bow'];
  // x the chance of a set pose at the end of a phrase. On the pages both hands are used on 35% of
  // the first beats of 8 and 45% of the last ones; with the usual sets it was 37% and 70% (Easy,
  // with a phrase of 16 beats and so half as many sets: 21% and 40%, they stay)
  const PARA_KIME = 0.25;
  // a move danced the same with both hands comes twice in a row this often
  const PARA_TWICE = 0.3;
  // the poses most seen in the videos (docs/dictionary.md: a big V in all ten, 9.6% of the frames),
  // and the ones that follow each other there. A low V is easy to reach from anywhere and made up
  // 21% of the poses; it is not among the common shapes there
  const PARA_POSE = { high_v: 5, broken_t: 3, low_v: 0.5 };
  const PARA_LINK = 3, PARA_LINKS = new Set(['high_v t', 't high_v', 'high_v broken_t', 'broken_t high_v', 't bow', 'bow t', 'touchdown high_v']);
  // phrases start where the repeats of the song line up, so they can be danced the same way: worth
  // this much for each phrase that comes again (an edge of the song is worth up to 1)
  const PARA_SAME = 0.25;
  // Quiet parts are danced smaller (around the body center): emphasis is relative, and a map
  // where everything is big has no big moments (BSMG wiki, osu! mapping: "if everything is
  // emphasized, nothing is").
  const SIZE_BY_LEVEL = [0.85, 1, 1];
  // Steps (walls) inside dancing phrases: a side step each way, or down and up. Para para
  // has a side step under everything but almost never names it (1% of the counts), so this
  // is Synth Riders' own: a short unit, not before the third phrase, not in two phrases in a row.
  const STEP_CHANCE = { Easy: 0, Normal: 0.3, Hard: 0.2, Expert: 0.25, Master: 0.3 };
  const STEP_UNITS = [
    [{ body: 'lean_left', beats: 2 }, { body: 'lean_right', beats: 2 }],
    [{ body: 'lean_right', beats: 2 }, { body: 'lean_left', beats: 2 }],
    [{ body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }],
  ];
  // Leaning walls: where a pose or the end of a phrase reaches far out to one side, a wall
  // comes from the other side, so the whole body leans that way (asked for after playing: more
  // kinds of walls; DanceLayout.toObjects then lets those notes reach LEAN_CM farther). This
  // often, per difficulty (x the walls slider), twice as often where the notes would be pulled
  // in by the reach limits standing up; never closer than LEAN_GAP counts to another wall.
  const LEAN_CHANCE = { Easy: 0, Normal: 0.5, Hard: 0.6, Expert: 0.65, Master: 0.7 };
  const LEAN_GAP = 8;
  // ---- repeats danced a little differently (docs/dance-system.md, V1 and V2) ----
  // How often each change is taken where several fit, and how small the first of two phrases is
  // when the second is to look bigger ('grow'). Guesses, from trial 17 (0.6-0.8 was readable).
  const VARY_WEIGHT = { grow: 3, both: 3, flip: 1, retro: 1 };
  const VARY_SMALL = 0.7;
  const PHRASE = 8;                // dance counts per phrase
  // ---- where the phrases start (docs/choreography-theory.md, chapter 8) ----
  // Phrases used to start at the first bar 2 s into the file and go on from there. In a song
  // that starts with the file that is a bar late, so every phrase, its set and the chorus hook
  // sat across the song's own phrases. Now the starts are chosen so that they fall where the
  // song changes (song.edges); where the song has a bar or two too many, a short phrase
  // (a link) takes them up, so the next part starts on a phrase again.
  // A link costs this much per link and per bar of it (an edge is worth up to 1): one odd edge
  // does not move the phrases, a part that stays shifted does.
  const LINK_COST = 1.2, LINK_BAR_COST = 0.15;
  const PART_EDGE = 0.5;           // from here on an edge starts a new part of the song
  // The ends of a part marked by hand (opts.levels with part: true) weigh more than any edges of
  // the song, so a phrase starts there. Inside, the edges of the song do not count: whole phrases
  // from its start on, and the bars left over in a link at its end (a link costs a little more per
  // bar left after it). So two choruses marked by hand are cut the same way.
  const MARK_EDGE = 20, MARK_LINK_COST = 0.02;
  // One strength per part: changing quiet / normal / loud costs this much where the song goes on
  // (nothing at a clear edge), against how far the phrases are from the strength they get (in
  // widths of the "normal" band). Phrases near a threshold flickered inside a part, and each
  // flicker started the fours (PAIR_CHANCE) over.
  const LEVEL_CHANGE_COST = 0.6;
  // ---- how the moves connect into a dance (docs/movement-theory.md, "つなげ方") ----
  // Moves that pass the distance / speed rules are compared by how they connect (flow()):
  // up to FLOW_CANDIDATES of them, picked with weight exp(FLOW_SHARPNESS * flow).
  const FLOW_CANDIDATES = 6;
  const FLOW_SHARPNESS = 3;
  // a 4-count move is answered by its mirror this often (2-count and one-hand moves always).
  // The lesson pages answer in 4 counts more than in 2 (66 to 49 lines).
  const ANSWER_4 = 0.75;
  // the set (決め) on the last count of a phrase: a two-hand pose, per level (quiet, normal,
  // loud). simai puts its emphasis (BREAK) on the last beat of 8; para para moves three
  // counts and sets on the fourth.
  const KIME_CHANCE = [0, 0.5, 0.8];
  // how often the set is hit from its start: the hands set at the pose's start a count before
  // (cheer sets the hands before a pose), so the set takes the last two counts
  const KIME_PREP = 0.5;
  const KIME_POSES = { 1: ['high_v', 'touchdown', 't', 'low_v'], 2: ['high_v', 'touchdown', 't', 'diagonal', 'punch', 'k', 'l', 'bow', 'diag_bow', 'side_pair', 'up_pair'] };
  // "once more" (para para's most common instruction): the next phrase at the same level keeps
  // the first half of the one before and goes on with a new second half (A A').
  // Phrases come in fours (32 counts: music groups 8-count phrases in fours, strong-weak-
  // medium-weak), counted from where the song's level changes. A new idea opens each two;
  // the second of each two keeps the first half of the one before ("once more"), so A A' B B'.
  // The first of the two ends open (a set less often) and the second closes it (a set more
  // often): a question and its answer (the "period" of music theory).
  const PAIR_CHANCE = [0.7, 0.7, 0.55];
  const KIME_OPEN = 0.5;                 // x KIME_CHANCE on the first of two
  const KIME_CLOSE = [0, 0.8, 1];        // the set's chance on the second of two
  // The second half of a phrase that ends on a set is sometimes one-count poses leading into
  // it (cheer motion sequences: high V, T, low V... one per count), so the phrase speeds up
  // toward its end: the "sentence" of music theory (an idea, its repeat, then shorter pieces
  // into the close), and para para's "move three counts, set on the fourth".
  const FRAG_CHANCE = [0, 0.25, 0.3];
  const FRAG_POSES = { 1: ['high_v', 'low_v', 't', 'broken_t', 'touchdown', 'low_touchdown', 'hips', 'clap', 'daggers', 'over_front', 'elbow_up'], 2: ['diagonal', 'punch', 'k', 'l', 'bow', 'diag_bow', 'side_pair', 'up_pair'] };
  // The phrase just before a loud part (when it is not walls) builds up to it: one-count
  // poses rising from low to high in its second half, then a count of nothing before the
  // loud part starts (EDM's build-up and the gap before the drop).
  const BUILD_CHANCE = 0.8;
  // A combination of the dictionary (D.combos, 8 counts put together by hand) danced whole as a
  // phrase, per level, where one fits: not in the first phrase, a link, a build-up, the chorus
  // hook or the second half of a pair. freq.combo scales it (5 = this, 0 = never).
  const COMBO_CHANCE = [0.25, 0.3, 0.3];
  // The rhythm of a part (docs/dance-system.md, F1): dances keep one rhythm going, but here it
  // was whatever the moves happened to have ("a note every beat" and "every other beat" mixed
  // inside a phrase). With opts.groove (5 felt best on Quest, against 0 and 10) each part of the song gets a main rhythm (which quarter
  // beats of a bar have a note), and a move is weighed by exp(-GROOVE_PULL * groove / 5 * misfit).
  // All loud parts share theirs; another part rather takes one its neighbour does not have.
  const GROOVE_PULL = 5;
  const GROOVE_AGAIN = 0.3;              // x the weight of the rhythm of the part before
  const GROOVE_MOVES = 4;                // a main rhythm needs this many moves that have it
  // Which rhythm that is was drawn by the moves alone. With opts.songRhythm the song has a say, an
  // idea of ChoreoMaster (Chen et al. 2021; only the idea, none of its data): a rhythm is weighed by
  // exp(-SONG_RHYTHM_PULL * songRhythm / 5 * how far it is from the sounds of the part), 0 .. 1 over
  // the half beats of a bar, those between two beats counting SONG_RHYTHM_HALF (the paper's 1 : 0.5).
  const SONG_RHYTHM_PULL = 6;
  const SONG_RHYTHM_HALF = 0.5;
  // how strongly a sound (low or high, the stronger) starts at each half beat of a bar, on average
  // over the bars of some phrases: 0 = the weakest place of the bar, 1 = the strongest (something
  // sounds on nearly every beat: by the strength alone, "a note every beat" won in every song);
  // null if there is too little
  function barSound(song, slots) {
    const sum = Array(8).fill(0);
    let bars = 0;
    for (const s of slots) for (let b = s.start; b + 4 <= s.start + s.len; b += 4) {
      if ((b + 4) * 2 > song.low.length || [0, 1, 2, 3].some((i) => song.silent[b + i])) continue;
      for (let i = 0; i < 8; i++) sum[i] += Math.max(song.low[b * 2 + i], song.hi[b * 2 + i]);
      bars++;
    }
    const top = Math.max(...sum), least = Math.min(...sum);
    return bars && (top - least) / bars >= 0.1 ? sum.map((v) => (v - least) / (top - least)) : null;
  }
  // how far a rhythm (16 quarter beats, '1' = a note) is from barSound(): 0 (the same) .. 1
  function soundMiss(key, sound) {
    let n = 0, sum = 0;
    sound.forEach((v, i) => { const w = i % 2 ? SONG_RHYTHM_HALF : 1; n += w; sum += w * Math.abs(v - (key[i * 2] === '1' ? 1 : 0)); });
    return sum / n;
  }
  // How much more the loud parts are danced (docs/dance-system.md, F2): the hands moved about as
  // fast in a chorus as anywhere else. With opts.contrast a move is weighed by how far the hands
  // travel in it, (travel / TRAVEL_MID) ^ (CONTRAST_TRAVEL[level] * contrast / 5), a far jump into
  // it counts as flowing better or worse (CONTRAST_JUMP), and the calmer parts are danced smaller
  // (CONTRAST_SIZE). The speed limits stay as they are.
  const CONTRAST_TRAVEL = [-1, -1, 3];
  const CONTRAST_JUMP = [-0.5, -0.5, 2];
  const CONTRAST_SIZE = [0.05, 0.08, 0];
  // The sounds that stand out (docs/dance-system.md, O2): not every kick and snare, but the few a
  // phrase that are stronger than what is around them (2 beats to each side) and than the same
  // place in the bars around. With opts.accents a move with a note on such a sound is weighed up
  // and one that lets it pass is weighed down, exp(+-ACCENT_PULL * accents / 5), more so when a
  // hand comes down into a low sound, or comes from far into a high one (ACCENT_SHAPE).
  const ACCENT_MIN = 0.6, ACCENT_OUT = 0.4;       // how strong, and how far it stands out (0..1)
  const ACCENT_APART = 4;                         // half beats between two of them
  const ACCENT_PULL = 2;
  const ACCENT_SHAPE = 0.7;
  // How the moves follow each other (docs/movement-theory.md, theory 6), counted in the lessons of
  // 41 Para Para songs and 12 charts of another dance game, against the same moves in any order:
  // 4 and 8 beats are danced finer in their first half and slower in the second (move, move,
  // hold), and a traced line is followed by another line rather than by quick hits. With
  // opts.phrasing a move is weighed by exp(phrasing / 5 * (...)): PHRASING_SHAPE for [4, 8]
  // beats whose second half has fewer notes for its length, -PHRASING_BACK of it for more, and
  // PHRASING_LINK (the counted ratios) by the move before. A slower move in the second half of 8
  // beats that only leaves out notes of the main rhythm loses less for it (PHRASING_THIN), and a
  // main rhythm that is finer in the first half of its bar is drawn more often (PHRASING_BAR).
  const PHRASING_SHAPE = [0.5, 1.2];
  const PHRASING_BACK = 1;
  const PHRASING_LINK = { 'line line': Math.log(1.2), 'line quick': Math.log(0.7), 'quick line': Math.log(0.7) };
  const PHRASING_THIN = 0.7;
  const PHRASING_BAR = 0.6;
  // Para Para feels like it never stops (one player's words, not counted), so slower is a longer
  // line and not a wait: minus this x the share of the move with no line and more than a beat to
  // the next note.
  const PHRASING_IDLE = 3;
  // Nearly all moves hit on their counts, so choosing them does not reach a sound between two
  // counts. There a phrase gets three poses over four counts, the middle one on the sound and
  // held over the next count (1, 2-and, 4: the 3-3-2 of so much dance music), once a phrase at
  // most and this often (times accents / 5).
  const OFFBEAT_CHANCE = 0.85;
  // Not where a beat held over sounds this strongly itself (the first beat of a bar, any other):
  // on Quest, going past a loud first beat right after the sound felt off.
  const HELD_MAX = [0.5, 0.8];
  // [{ at (half beat of the song), low (else high), out }] of the half beats from..to: one more
  // than there are 8 beats, at most
  function standouts(song, from, to) {
    const found = [];
    for (const kind of ['low', 'hi']) {
      const v = song[kind];
      if (!v) continue;
      const over = (i, ds) => { let n = 0, sum = 0; for (const d of ds) if (i + d >= 0 && i + d < v.length) { sum += v[i + d]; n++; } return n ? v[i] - sum / n : 0; };
      for (let i = Math.max(0, from); i < Math.min(to, v.length); i++) {
        if (v[i] < ACCENT_MIN) continue;
        const out = (over(i, [-4, -3, -2, -1, 1, 2, 3, 4]) + over(i, [-16, -8, 8, 16])) / 2;
        if (out >= ACCENT_OUT) found.push({ at: i, low: kind === 'low', out });
      }
    }
    const best = [];
    for (const a of found.sort((x, y) => y.out - x.out || x.at - y.at)) {
      if (best.length > Math.floor((to - from) / 16)) break;
      if (best.every((b) => Math.abs(b.at - a.at) >= ACCENT_APART)) best.push(a);
    }
    return best.sort((x, y) => x.at - y.at);
  }
  // The chorus hook (the first loud phrase, repeated where loud parts start) is picked to be
  // easy to remember: hits more often and always a set at the end (K-pop's point choreography).
  const HOOK_HIT = 1.5;
  // "auto" count step: from this BPM on, one dance count = two beats
  // (Normal was too hard on Quest at 146 BPM with a move every beat. Hard and up: one count
  // per beat is fine up to about 200 BPM for anyone used to rhythm games, said the player)
  const FAST_BPM = { Easy: 110, Normal: 165, Hard: 230, Expert: 230, Master: 230 };
  // "mixed" count step: one count per beat in some parts of the song, two beats in the rest.
  // Normal from 130 BPM was too easy with two beats everywhere (about 2 notes/s, fewer with
  // one-hand moves) and too hard with one beat everywhere (about 3.3, as many as Hard).
  // 'loud1': one beat only where the song is loud; 'quiet2': two beats only where it is quiet.
  // 'loudHalf' (Master): loud parts at double time, two counts per beat; everything else one
  // count per beat.
  const MIXED = { loud1: 2, quiet2: 1, loudHalf: 2 };   // the levels danced one count per unit: >= this
  const MIXED_UNIT = { loudHalf: 0.5 };                // music beats per unit (else 1)
  // Normal: one count per beat, two beats only in quiet parts (asked for after playing: one beat
  // everywhere left no breathing room in calm parts). Hard and Expert: one beat everywhere
  // (asked for after playing). Master: loud parts at double time up to 150 BPM (5 counts a
  // second there), one beat above.
  const AUTO_MIXED = { Normal: [0, 165, 'quiet2'], Master: [0, 150, 'loudHalf'] };   // auto picks a mixed step in this BPM range
  // default amount / speed per difficulty (all can be changed in the tool)
  const DEFAULTS = {
    Easy: { countStep: 'auto', phraseRest: 0, maxHandSpeed: 4 },
    Normal: { countStep: 'auto', phraseRest: 0, maxHandSpeed: 5 },
    Hard: { countStep: 'auto', phraseRest: 0, maxHandSpeed: 6 },
    Expert: { countStep: 'auto', phraseRest: 0, maxHandSpeed: 6 },
    Master: { countStep: 'auto', phraseRest: 0, maxHandSpeed: 6 },
  };
  const LEVEL_NAMES = ['静か', '普通', '盛り上がり'];
  // the last hit of a map: big poses with both arms far out (weight: how often)
  const FINALES = [
    { pose: 'high_v', weight: 3 }, { pose: 't', weight: 2 }, { pose: 'touchdown', weight: 2 },
    { pose: 'diagonal', weight: 2 }, { pose: 'diagonal', mirror: true, weight: 2 },
    { pose: 'k', weight: 1 }, { pose: 'k', mirror: true, weight: 1 },
    { pose: 'l', weight: 1 }, { pose: 'l', mirror: true, weight: 1 },
    { pose: 'punch', weight: 1 }, { pose: 'punch', mirror: true, weight: 1 },
  ];

  // Genres the player picks (the song's genre is not read from the sound). A genre weighs the
  // moves by their movement quality (dictionary QUALITY, NSW HSC Dance's six qualities) and
  // their source (the dance style the move comes from), and changes how often phrases end on
  // a set (kime) and keep the first half of the one before (pair, see PAIR_CHANCE).
  // freq: the starting values the tool puts on the move sliders when the genre is picked
  // (the sliders stay free to change; compose() itself does not read freq here).
  // From docs/choreography-theory.md chapter 7: locking and popping grew up on funk, waacking
  // on disco (Wikipedia: Locking, Popping, Waacking), para para on eurobeat; a ballad leans on
  // sustained and suspended moves, rock on percussive and sinking ones. 'none' = as before.
  // The weights are first guesses, to be tuned after playing.
  const GENRES = {
    none: { name: '指定なし', quality: {}, source: {}, kime: 1, pair: 1,
      freq: { hit: 5, circle: 5, trace: 5, yellow: 5, walls: 5, onehand: 5 } },
    // rock: played on Quest, the first try (sharp and sinking qualities only) felt slow, the long
    // rails above all. So rock also wants moves where the hands travel far each beat (travel),
    // few long rails (longRail), big jumps between moves (minMove, jump) and no smaller moves
    // in quiet parts (size): toward slashing.
    rock: { name: 'ロック・メタル', quality: { percussive: 1.8, collapse: 1.8, sustained: 0.3, suspended: 0.4, swinging: 0.8, vibratory: 0.7 },
      source: { cheer: 1.5 }, kime: 1.2, pair: 1, travel: 2, longRail: { 2: 0.4, 3: 0.15 }, minMove: 1.6, jump: 1, size: [1, 1, 1],
      freq: { hit: 7, circle: 4, trace: 4, yellow: 4, walls: 7, onehand: 5 } },
    pop: { name: 'ポップス・アイドル', quality: { percussive: 1.3, swinging: 1.3, vibratory: 0.7 },
      source: { cheer: 1.3, dancegame: 1.3 }, kime: 1.3, pair: 1.3,
      freq: { hit: 6, circle: 5, trace: 5, yellow: 5, walls: 4, onehand: 5 } },
    edm: { name: 'EDM・ユーロビート', quality: { swinging: 1.5, percussive: 1.2, sustained: 0.8, suspended: 0.7 },
      source: { parapara: 1.4, wotagei: 1.6 }, kime: 1, pair: 1.3,
      freq: { hit: 5, circle: 7, trace: 5, yellow: 6, walls: 5, onehand: 5 } },
    // ISTD Street Dance spec: locking = stop and hold for a picture; popping = tense and release,
    // with robot stops, ticking (small pops) and waving; waacking = arm strikes, extensions and
    // poses, partly from cheerleading. Popping is a funk style; hip hop dance itself is grooves
    // of the body (bounce, rock, roll, skate), little of which hands can show.
    funk: { name: 'ファンク・ディスコ', quality: { percussive: 1.5, swinging: 1.3, suspended: 1.3, sustained: 0.8 },
      source: { locking: 2.5, popping: 2.5, waacking: 2, cheer: 1.4 }, kime: 1.3, pair: 1,
      freq: { hit: 6, circle: 5, trace: 4, yellow: 4, walls: 5, onehand: 6 } },
    hiphop: { name: 'ヒップホップ', quality: { percussive: 1.5, vibratory: 1.8, collapse: 1.2, sustained: 0.6, swinging: 0.8 },
      source: { popping: 1.5, locking: 1.3 }, kime: 1, pair: 1,
      freq: { hit: 6, circle: 4, trace: 4, yellow: 3, walls: 6, onehand: 7 } },
    jazz: { name: 'ジャズ・スウィング', quality: { percussive: 1.4, swinging: 1.6, sustained: 0.8 },
      source: { locking: 1.5 }, kime: 1.2, pair: 1,
      freq: { hit: 6, circle: 6, trace: 4, yellow: 4, walls: 4, onehand: 5 } },
    ballad: { name: 'バラード・クラシック', quality: { sustained: 2, suspended: 1.8, swinging: 1.2, collapse: 1.1, percussive: 0.5, vibratory: 0.3 },
      source: {}, kime: 0.5, pair: 1,
      freq: { hit: 3, circle: 5, trace: 8, yellow: 5, walls: 2, onehand: 6 } },
  };
  // opts.prefer: more or less of the moves and poses with a tag (dictionary TAGS), in the whole
  // song or in the parts of one strength. The weight of each amount; it is used when the moves to
  // compare are drawn and again when the one to dance is, or how well they flow would hide it.
  const PREFER = { none: 0, less: 0.3, same: 1, more: 3, most: 10 };
  // [{ place ('all' | 0 | 1 | 2: quiet, normal, loud), tag, amount (a key of PREFER) }] -> per
  // strength, tag -> weight, or null where nothing is asked for. A strength's own amount wins over
  // the whole song's, and the last one over those before.
  function preferTable(list) {
    const ok = (Array.isArray(list) ? list : []).filter((e) => e && D.TAGS[e.tag] && PREFER[e.amount] != null);
    return [0, 1, 2].map((lv) => {
      const out = new Map();
      for (const place of ['all', lv]) for (const e of ok) if (e.place === place) out.set(e.tag, PREFER[e.amount]);
      for (const [tag, w] of out) if (w === 1) out.delete(tag);
      return out.size ? out : null;
    });
  }
  // the weight of a move or pose: never with a tag that is out, else the strongest "more" times the
  // strongest "less" of its tags (several "more" do not add up)
  function preferWeight(want, x) {
    if (!want) return 1;
    let up = 1, down = 1;
    const tags = D.tagsOf(x);
    for (const [tag, w] of want) if (tags.has(tag)) { up = Math.max(up, w); down = Math.min(down, w); }
    return up * down;
  }
  // the share of the danced counts whose move or pose has the tag, in the phrases of a strength
  // ('all': everywhere), or null where nothing is danced
  function tagShare(phrases, place, tag) {
    let all = 0, n = 0;
    for (const ph of phrases) {
      if (ph.level < 0 || (place !== 'all' && ph.level !== place)) continue;
      for (const st of ph.steps) {
        const x = st.move ? D.moveIndex[st.move] : st.pose && st.pose !== 'neutral' ? D.poseIndex[st.pose] : null;
        if (!x) continue;
        const b = st.move ? x.beats * (st.stretch || 1) : st.beats || 1;
        all += b;
        if (D.tagsOf(x).has(tag)) n += b;
      }
    }
    return all ? n / all : null;
  }
  // how far the hands travel in a move, per beat (body units, the hand that moves most), and its
  // longest rail in beats
  const shapeCache = new Map();
  function shapeOf(m) {
    if (!shapeCache.has(m.id)) {
      const ex = D.expandPhrase({ steps: [{ move: m.id }] });
      let path = 0, rail = 0;
      for (const h of ['R', 'L', 'B']) {
        const pts = ex[h].filter((t) => !t.endHit).flatMap((t) => t.points).sort((a, b) => a[0] - b[0]);
        let d = 0;
        for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
        path = Math.max(path, d);
        for (const t of ex[h]) if (t.kind === 'rail') rail = Math.max(rail, t.points[t.points.length - 1][0] - t.points[0][0]);
      }
      shapeCache.set(m.id, { travel: path / m.beats, rail });
    }
    return shapeCache.get(m.id);
  }
  // a move's weight in a genre: its source's weight times the mean of its qualities' weights;
  // then, if the genre says so, (travel per beat / the dictionary's median)^travel and
  // longRail[n] for a rail of n beats or more
  const TRAVEL_MID = 0.58;
  function genreWeight(g, m) {
    const qs = m.quality || [];
    const q = qs.length ? qs.reduce((s, x) => s + (g.quality[x] != null ? g.quality[x] : 1), 0) / qs.length : 1;
    let w = q * (g.source[m.source] != null ? g.source[m.source] : 1);
    if (g.travel || g.longRail) {
      const sh = shapeOf(m);
      if (g.travel) w *= Math.min(3, Math.max(0.3, Math.pow(sh.travel / TRAVEL_MID, g.travel)));
      if (g.longRail) {
        let k = 1;
        for (const [n, f] of Object.entries(g.longRail)) if (sh.rail >= +n) k = Math.min(k, f);
        w *= k;
      }
    }
    return w;
  }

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
   *   exclude ([move id]: moves left out), offStyles ([kind of dance]: poses, moves and
   *     combinations of these kinds are left out, see DanceDictionary.STYLES),
   *   walls (bool), minMove (cm the hands move between two moves, at least),
   *   maxMoveSpeed (m/s, the fastest allowed move from one move to the next),
   *   leadIn (s before the first note, at least),
   *   countStep ('auto' | 1 | 2: music beats per dance count),
   *   phraseRest (0..4 counts at the end of each phrase back in the ready pose),
   *   maxHandSpeed (m/s, the fastest a hand may move inside a move),
   *   quietDb (dB: a part is quiet only this far below the loud parts; 0 = rank only),
   *   levels ([{ from, to, level }]: parts of the song set by hand, in music beats from beat 0;
   *     level -1 rest, 0 quiet, 1 normal, 2 loud. A phrase whose middle is inside takes it.
   *     part: true = a whole part of the song: with heads 'auto' phrases start at from and to
   *     (bar lines). chorus: true (level 2) = a chorus: the chorus hook is made in the first of
   *     them and opens each of them),
   *   levelMap ([quiet, normal, loud]): the level danced wherever the song was found quiet, normal
   *     or loud, in place of it (levels set by hand win),
   *   repeats ([{ from, to, of }]: phrases starting inside from..to dance the phrase starting
   *     (from - of) beats earlier, the same way; of = null: never a repeat, not even the
   *     chorus hook. Set by hand, they win over the repeats found in the song (song.lag)),
   *   groove (0..10, default 5, 0 = off): how strongly each part keeps to one rhythm (GROOVE_PULL),
   *   songRhythm (0..10, default 0 = off, until it is compared on Quest): how much that rhythm is
   *     chosen to be like the sounds of the part (SONG_RHYTHM_PULL; needs groove, song.low and song.hi),
   *   contrast (0..10, default 5, 0 = off): how much more the hands move in loud parts than in the
   *     others (CONTRAST_TRAVEL),
   *   accents (0..10, default 5, 0 = off): how much the moves are chosen to hit the sounds that
   *     stand out (see ACCENT_PULL; needs song.low / song.hi),
   *   para (bool): the shares of a whole para para song (PARA_SHARE) in place of freq hit /
   *     circle / trace / onehand (0 still leaves out), and each part danced with a few moves
   *   phrasing (0..10, default 0 = off, until it is compared on Quest): how much the moves
   *     follow each other as in real dances: finer first, slower at the end; no quick hits after
   *     a line (PHRASING_SHAPE). It costs some of what groove wins,
   *   vary (0..10, default 5, 0 = off): the share of the repeats (a
   *     part of the song that comes again, the second of two phrases) danced a little differently,
   *     in tenths: one move with both hands, upside down or backwards, or the first of two small
   *     and the second full size (varyRepeats). One change a phrase, the rhythm stays. The chorus
   *     hook and repeats set by hand stay as they are,
   *   stops (default on, false = off): where the music drops out for a moment (song.stops), hit a
   *     big pose on the last beat before it, hold still, and hit again when it comes back,
   *   heads ('auto' (default): phrases start where the song changes; 1..4: at this bar of every
   *     four; 'off': from the first bar after leadIn on), steady (bool, default true: one
   *     strength per part of the song). Both need song.edges, except heads 1..4
   *   prefer ([{ place, tag, amount }], default none): more or less of a kind of move, in the
   *     whole song or in the parts of one strength (see preferTable),
   * }
   * Returns { phrases, steps, item, danceStep, problems }.
   */
  function compose(song, opts) {
    if (opts.para) opts = Object.assign({}, opts, PARA_SET, { phrasing: PARA_PHRASING[opts.difficulty] || PARA_SET.phrasing, offStyles: PARA_OFF });
    const difficulty = opts.difficulty || 'Normal';
    // maxLevel: the hardest moves to use (1..4), by default the difficulty's own
    const cap = Math.max(1, Math.min(4, +opts.maxLevel || LEVEL_CAP[difficulty] || 2));
    // freq: how often each kind of move comes, 0..10 (5 = as tuned; 0 = never)
    //   hit / circle / trace: the move groups, yellow: moves with both-hands notes, walls: steps
    //   combo: whole phrases danced as a combination (COMBO_CHANCE)
    const freq = Object.assign({ hit: 5, circle: 5, trace: 5, yellow: 5, walls: 5, onehand: 5, combo: 5 }, opts.freq || {});
    // the share of one-hand moves (each answered by the other hand): 5 keeps HAND_TARGET, 10
    // doubles it (the other kinds share what is left), 0 leaves them out
    const oneK = freq.onehand / 5;
    // a lopsided move (one hand alone, or the hands in different shapes) is answered by its
    // mirror this often (opts.answer, 0..1); the set on the last count of a phrase comes
    // kimeK times as often (opts.kime, 0..10, 5 as tuned); opts.finale: end on a set pose
    const answerP = opts.answer != null ? Math.max(0, Math.min(1, +opts.answer)) : 1;
    // genre (see GENRES): weighs the moves, the sets and the repeated halves
    const genre = GENRES[opts.genre] || GENRES.none;
    const kimeK = (opts.kime != null ? Math.max(0, +opts.kime) / 5 : 1) * genre.kime * (opts.para && difficulty !== 'Easy' ? PARA_KIME : 1);
    const pairChance = PAIR_CHANCE.map((c) => Math.min(0.95, c * genre.pair));
    const contrastK = Math.max(0, Math.min(10, opts.contrast != null ? +opts.contrast : 5)) / 5;
    const sizeOf = (level) => { const lv = Math.max(0, level); return Math.round(((genre.size || SIZE_BY_LEVEL)[lv] - CONTRAST_SIZE[lv] * contrastK) * 100) / 100; };
    const travelFit = (m, level) => (contrastK ? Math.min(4, Math.max(0.25, Math.pow(shapeOf(m).travel / TRAVEL_MID, CONTRAST_TRAVEL[level] * contrastK))) : 1);
    const accentPull = ACCENT_PULL * Math.max(0, Math.min(10, opts.accents != null ? +opts.accents : 5)) / 5;
    const phrasingK = Math.max(0, Math.min(10, +opts.phrasing || 0)) / 5;
    const varyK = Math.max(0, Math.min(10, opts.vary != null ? +opts.vary : 5)) / 10;
    const stopsOn = opts.stops !== false && !!song.stops;
    const groovePull = GROOVE_PULL * Math.max(0, Math.min(10, opts.groove != null ? +opts.groove : 5)) / 5;
    const songRhythmPull = song.low && song.hi ? SONG_RHYTHM_PULL * Math.max(0, Math.min(10, +opts.songRhythm || 0)) / 5 : 0;
    const lopsided = (kind) => kind === 'one' || kind === 'asym';
    const para = !!opts.para;
    const handTarget = HAND_TARGET.map((t, lv) => {
      if (para) {
        // the para para share, split between the kinds as in HAND_TARGET
        const h = PARA_SHARE[lv].hands, single = t.one + t.alt, both = t.sym + t.asym;
        return { one: oneK > 0 ? h * t.one / single : 0, alt: h * (oneK > 0 ? t.alt / single : 1), sym: (1 - h) * t.sym / both, asym: (1 - h) * t.asym / both };
      }
      const one = Math.min(0.85, t.one * oneK), rest = (1 - t.one) || 1, out = { one };
      for (const kd of ['alt', 'sym', 'asym']) out[kd] = t[kd] / rest * (1 - one);
      return out;
    });
    const offStyles = new Set(opts.offStyles || []);   // kinds of dance left out
    const styled = (st) => !st.pose || D.styleUsed(D.poseIndex[st.pose], offStyles);
    const off = new Set([...(opts.exclude || []), ...D.moves.filter((m) => !D.styleUsed(m, offStyles)).map((m) => m.id)]);   // moves turned off by hand
    const wants = preferTable(opts.prefer), wanted = wants.some((w) => w);
    const wantOf = (x, level) => preferWeight(wants[Math.max(0, level)], x);
    const wantPose = (id, level) => (wanted ? wantOf(D.poseIndex[id], level) : 1);
    // are two strengths asked for the same (then a part can be danced like one of the other)
    const sameWants = (a, b) => a === b || JSON.stringify([...(wants[a] || [])].sort()) === JSON.stringify([...(wants[b] || [])].sort());
    const scale = opts.scale;
    const rng = mulberry32((opts.seed || 1) * 7919 + DIFFICULTIES.indexOf(difficulty) * 101 + 1);
    const def = DEFAULTS[difficulty] || DEFAULTS.Normal;
    const countStep = opts.countStep != null ? opts.countStep : def.countStep;
    const am = AUTO_MIXED[difficulty];
    const step = countStep === 'auto'
      ? (am && song.bpm >= am[0] && song.bpm < am[1] ? am[2] : song.bpm >= (FAST_BPM[difficulty] || 165) ? 2 : 1)
      : countStep;
    const mixed = MIXED[step] != null;
    // music beats per dance unit. In a mixed step the unit is a beat (half a beat in
    // 'loudHalf'), a phrase is 16 units (8 counts of 2 units), and the phrases below the
    // mixed level stretch every move to twice its length.
    const k = mixed ? (MIXED_UNIT[step] || 1) : +step;
    const LEN = mixed ? PHRASE * 2 : PHRASE;           // units per phrase
    const stretchOf = (level) => (mixed && level < MIXED[step] ? 2 : 1);
    const phraseRest = Math.max(0, Math.min(4, opts.phraseRest != null ? +opts.phraseRest : def.phraseRest));
    const maxHandSpeed = Math.min(L.FAST_MS, opts.maxHandSpeed || def.maxHandSpeed);
    // where the tempo changes, the hand speeds are kept to at the fastest place (over 4 beats)
    let fastBpm = song.bpm;
    if (song.times) {
      fastBpm = 0;
      for (let b = 0; b + 4 < song.times.length && b <= song.endBeat; b++) if (!song.silent[b]) fastBpm = Math.max(fastBpm, 240 / (song.times[b + 4] - song.times[b]));
      fastBpm = fastBpm || song.bpm;
    }
    const danceBpm = fastBpm / k;
    const secPerCount = 60 / danceBpm;
    const minMove = L.cm((opts.minMove != null ? opts.minMove : 20) * (genre.minMove || 1));
    const maxMoveSpeed = opts.maxMoveSpeed || 4;
    // moving between moves is no faster than the moves. The join is a smooth curve whose top
    // speed is up to about 1.5 x the straight-line average, so the average must stay below that.
    const JOIN_PEAK = 1.5;
    const moveSpeedCap = Math.min(maxMoveSpeed, maxHandSpeed / JOIN_PEAK);
    // After a rail the hand's next hit somewhere else comes at least a count later (in seconds:
    // this much, if a count is longer). A rail running to the end of its move into the next
    // move at once was cut half a count short, and the next note came half a count after its
    // end note (Hard at 128 BPM: 0.23 s, hard to hit after following a rail).
    const RAIL_EXIT_S = 0.4;
    const railExit = Math.min(1, RAIL_EXIT_S / secPerCount);   // units
    const p = 60 / song.bpm;

    // ---- the song as phrases -----------------------------------------------------
    const span = LEN * k;                                     // music beats per phrase
    const firstSound = song.beats ? song.silent.findIndex((s) => !s) : -1;
    const lead = opts.leadIn || 2, leadBeat = song.times ? song.times.findIndex((t) => t >= lead) : Math.ceil((lead - song.firstBeat) / p);
    let start = Math.max(0, firstSound, leadBeat);
    start = Math.ceil(start / 4) * 4;
    const endBeat = song.endBeat;
    const energyOf = (s, len) => {
      let e = 0, n = 0, sil = 0;
      for (let b = s; b < s + len && b < song.beats; b++) { e += song.energy[b]; n++; sil += song.silent[b]; }
      return !n || sil > n / 2 ? null : e / n;                 // null = rest
    };
    // loudness in dB (power mean of the sounding beats), for the quiet check below
    const dbOf = (s, len) => {
      let pw = 0, n = 0;
      for (let b = s; b < s + len && b < song.beats; b++) if (!song.silent[b]) { pw += Math.pow(10, song.loud[b] / 10); n++; }
      return n ? 10 * Math.log10(pw / n) : null;
    };
    const edges = song.edges || null;
    const levelSet = (opts.levels || []).filter((e) => e && e.to > e.from && [-1, 0, 1, 2].includes(e.level));
    const levelMap = opts.levelMap || [];
    const marked = levelSet.filter((e) => e.part), marks = new Set(marked.flatMap((e) => [e.from, e.to]));
    const markAt = (beat) => marked.find((e) => e.from <= beat && beat < e.to);
    const edgeAt = (beat) => (marks.has(beat) ? MARK_EDGE : (edges && edges[beat / 4]) || 0);
    const heads = opts.heads === 'off' || (!edges && !(opts.heads >= 1)) ? 'off' : opts.heads >= 1 ? +opts.heads : 'auto';
    // slots: { start, len (music beats), short (a link), part (a new part of the song starts) }
    const slots = heads === 'off' ? plainStarts(start) : heads === 'auto' ? (para && song.lag ? sameStarts() : bestStarts()) : plainStarts(start + ((heads - 1 - start / 4) % (span / 4) + span / 4) % (span / 4) * 4);
    for (const sl of slots) { sl.energy = energyOf(sl.start, sl.len); sl.db = song.loud ? dbOf(sl.start, sl.len) : null; }
    // whole phrases from beat s on, and a link before the first if it starts later than `start`
    function plainStarts(s) {
      const out = [];
      if (s > start) out.push({ start, len: s - start, short: true, part: false });
      for (; s + span - 1 <= endBeat; s += span) out.push({ start: s, len: span, short: false, part: heads !== 'off' && edgeAt(s) >= PART_EDGE });
      return out;
    }
    // The starts with the most edges on them, less the cost of the links (see LINK_COST): the
    // best way to every bar line, from the first one on.
    // bonus(b): more for a whole phrase starting at bar b (opts.para, see sameStarts)
    function bestStarts(bonus) {
      const P = span / 4, a = start / 4, z = Math.floor((endBeat + 1) / 4);
      const worth = (b) => (markAt(b * 4) && !marks.has(b * 4) ? 0 : edgeAt(b * 4));
      const early = (b, n) => { const m = markAt(b * 4); return m ? MARK_LINK_COST * Math.max(0, m.to / 4 - b - n) : 0; };
      const best = new Array(z + 1).fill(-Infinity), from = new Array(z + 1).fill(null);
      best[a] = 0;
      for (let b = a; b < z; b++) {
        if (best[b] === -Infinity) continue;
        for (let n = 1; n <= P && b + n <= z; n++) {
          // a link before the first whole phrase or after the last is no break in the dance
          const outer = b === a || b + n === z;
          const v = best[b] + (b > a ? worth(b) : 0) - (n < P ? (outer ? 0.1 : LINK_COST) + LINK_BAR_COST * n + early(b, n) : 0) + (bonus && n === P ? bonus(b) : 0);
          if (v > best[b + n] + 1e-9) { best[b + n] = v; from[b + n] = b; }
        }
      }
      const out = [];
      for (let b = z; b > a && from[b] != null; b = from[b]) {
        const n = b - from[b];
        out.push({ start: from[b] * 4, len: n * 4, short: n < P, part: edgeAt(from[b] * 4) >= PART_EDGE });
      }
      out.reverse();
      return bonus ? Object.assign(out, { worth: best[z] }) : out;
    }
    // The same, but a bar's worth of links is also taken where that brings the repeats of the song
    // (song.lag) under phrases: a phrase is danced as before only if a phrase started there too.
    // Which ones do depends on all the starts, so a few rounds, each from the starts of the last;
    // the best one is kept.
    function sameStarts() {
      const back = (b) => (song.lag[b] > 0 ? b - song.lag[b] : null);
      let out = bestStarts(), top = null;
      for (let round = 0; round < 6; round++) {
        const whole = (list) => new Set(list.filter((s) => !s.short).map((s) => s.start / 4));
        const was = whole(out), asked = new Map();
        for (const b of was) if (back(b) != null) asked.set(back(b), (asked.get(back(b)) || 0) + 1);
        const bonus = (b) => PARA_SAME * ((back(b) != null && was.has(back(b)) ? 1 : 0) + (asked.get(b) || 0));
        const next = bestStarts(bonus), now = whole(next);
        let guessed = 0, same = 0;
        for (const b of now) { guessed += bonus(b); if (back(b) != null && now.has(back(b))) same++; }
        const value = next.worth - guessed + PARA_SAME * same;
        if (!top || value > top.value + 1e-9) top = { value, out: next };
        out = next;
      }
      return top.out;
    }
    // quiet / normal / loud relative to this song: the quietest quarter and the loudest 30%
    // (fixed thresholds left almost every part of a song "normal")
    const es = slots.map((sl) => sl.energy).filter((e) => e != null).sort((a, b) => a - b);
    const q = (f) => es[Math.min(es.length - 1, Math.floor(es.length * f))];
    const lo = es.length ? q(0.25) : 0, hi = es.length ? q(0.7) : 1;
    const flat = hi - lo < 0.08;                               // an even song: all normal
    for (const sl of slots) {
      sl.level = sl.energy == null ? -1 : flat ? 1 : sl.energy <= lo ? 0 : sl.energy >= hi ? 2 : 1;
    }
    if (edges && opts.steady !== false && !flat) steadyLevels();
    // One strength per part (see LEVEL_CHANGE_COST). The thresholds move from the ranks of single
    // phrases to the widest gap between whole parts: with the choruses all about as loud and
    // more than 30% of the song, the rank cut through the middle of them.
    function steadyLevels() {
      const parts = [];
      slots.forEach((sl, i) => {
        if (sl.level < 0) return;
        if (!parts.length || sl.part || slots[i - 1].level < 0) parts.push({ e: 0, n: 0 });
        const p = parts[parts.length - 1]; p.e += sl.energy * sl.len; p.n += sl.len;
      });
      for (const p of parts) p.e /= p.n;
      parts.sort((a, b) => a.e - b.e);
      const total = parts.reduce((n, p) => n + p.n, 0);
      // the widest gap that leaves from..to of the song below it
      const gap = (from, to) => {
        let best = null, n = 0;
        for (let i = 0; i + 1 < parts.length; i++) {
          n += parts[i].n;
          const d = parts[i + 1].e - parts[i].e;
          if (n >= from * total && n <= to * total && (!best || d > best.d)) best = { d, at: (parts[i].e + parts[i + 1].e) / 2 };
        }
        return best;
      };
      const g0 = gap(0.1, 0.4), g2 = gap(0.5, 0.8);
      const a = g0 ? g0.at : lo, b = Math.max(a, g2 ? g2.at : hi), w = Math.max(0.05, b - a);
      const off = (sl) => [sl.energy - a, Math.max(a - sl.energy, sl.energy - b), b - sl.energy].map((v) => Math.max(0, v) / w * sl.len / span);
      // the cheapest way through the phrases from one rest to the next
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].level < 0) continue;
        let j = i, cost = off(slots[i]);
        const back = [[0, 1, 2]];
        while (j + 1 < slots.length && slots[j + 1].level >= 0) {
          const o = off(slots[++j]), change = LEVEL_CHANGE_COST * (1 - edgeAt(slots[j].start));
          const via = [0, 1, 2].map((v) => [0, 1, 2].reduce((x, u) => (cost[u] + (u === v ? 0 : change) < cost[x] + (x === v ? 0 : change) - 1e-9 ? u : x), v));
          cost = via.map((u, v) => cost[u] + (u === v ? 0 : change) + o[v]);
          back.push(via);
        }
        let v = cost.indexOf(Math.min(...cost));
        for (let n = j; n >= i; n--) { slots[n].level = v; v = back[n - i][v]; }
        i = j;
      }
    }
    // quietDb: "quiet" also needs to be truly quieter, at least this many dB below the loud
    // parts (the median of them). The ranking alone made the calmest quarter of any song
    // quiet, even in a song that is loud all the way through. 0 = off.
    const quietDb = song.loud && opts.quietDb > 0 ? +opts.quietDb : 0;
    let quietLifted = 0, loudRefDb = null;
    if (quietDb) {
      const ref = slots.filter((sl) => sl.level === 2 && sl.db != null).map((sl) => sl.db).sort((a, b) => a - b);
      if (ref.length) {
        loudRefDb = ref[Math.floor(ref.length / 2)];
        for (const sl of slots) if (sl.level === 0 && sl.db != null && sl.db > loudRefDb - quietDb) { sl.level = 1; quietLifted++; }
      }
    }
    // every level found above turned into another one (opts.levelMap), then the levels set by hand
    // for a part: they win over everything above (the last one set first)
    let levelEdits = 0;
    for (const sl of slots) {
      const mid = sl.start + sl.len / 2, e = levelSet.slice().reverse().find((x) => x.from <= mid && mid < x.to);
      const level = e ? e.level : sl.level >= 0 && [0, 1, 2].includes(levelMap[sl.level]) ? levelMap[sl.level] : sl.level;
      if (e || level !== sl.level) { sl.auto = sl.level; sl.level = level; levelEdits++; }
      // the chorus marked by hand it is in (a phrase set louder or quieter by itself stays part of it)
      sl.chorus = levelSet.find((x) => x.chorus && x.from <= mid && mid < x.to) || null;
    }
    const anyChorus = slots.some((sl) => sl.chorus && sl.level === 2);
    // repeats set by hand: the one covering a phrase's start
    const repeatSet = (opts.repeats || []).filter((e) => e && e.to > e.from);
    const repeatAt = (s) => repeatSet.slice().reverse().find((x) => x.from <= s && s < x.to) || null;

    // ---- candidate moves -------------------------------------------------------------
    // set 'candidate': not used in the main tool (trial 9 was hard to read), preview only
    const pool1 = D.moves.filter((m) => !D.previewOnly(m) && m.level <= cap && !EXCLUDE.has(m.id) && (m.id !== 'waack_alt' || difficulty === 'Expert'));
    const yellow = new Map();                     // moves with both-hands (yellow) notes
    const isYellow = (m) => { if (!yellow.has(m.id)) yellow.set(m.id, D.expandPhrase({ steps: [{ move: m.id }] }).B.length > 0); return yellow.get(m.id); };
    const groupFreq = (g) => (freq[g] != null ? freq[g] : 5) / 5;
    const freqOf = (m) => (para ? Math.sign(groupFreq(m.group)) : groupFreq(m.group)) * (isYellow(m) ? freq.yellow / 5 : 1);
    const pool0 = pool1.filter((m) => !off.has(m.id) && freqOf(m) > 0);
    // a move with maxBpm is not danced faster than that (counts a minute, at stretch S)
    const inTempo = (m, S = 1) => !m.maxBpm || Math.round(danceBpm / S) <= m.maxBpm;
    const cache = new Map();
    let pool = pool0;
    function info(id, mirror, S = 1, Z = 1) {
      const key = id + (mirror ? '~' : '') + S + '/' + Z;
      if (!cache.has(key)) {
        const ex = D.expandPhrase({ steps: [sized({ move: id, mirror }, S, Z)] });
        const m = L.measure(ex, scale, danceBpm);
        cache.set(key, { ex, turns: m.turns > L.MAX_TURNS, ok: !m.head && !m.gap && !m.eye && m.turns <= L.MAX_TURNS && m.vmax <= maxHandSpeed && inTempo(D.moveIndex[id], S), ends: trimmedEnds(ex), hands: handsOf(ex) });
      }
      return cache.get(key);
    }

    // a step at stretch S (moves get stretch, poses / body steps / rests longer beats) and
    // size Z (see SIZE_BY_LEVEL)
    function sized(st, S, Z = 1) {
      if (st.rest) return S === 1 ? st : { rest: st.rest * S };
      const out = S === 1 ? Object.assign({}, st) : st.move ? Object.assign({}, st, { stretch: S }) : Object.assign({}, st, { beats: (st.beats || 1) * S });
      if (Z !== 1) out.size = Z;
      const quick = para && st.move ? snapOf(st.move, S, Z) : 1;
      if (quick !== 1) out.snap = quick;
      return out;
    }
    // opts.para: the share of its time in which a move draws its lines (see PARA_QUICK; 1: all of it).
    // They end on a count, no sooner than after half of their time, and turn back on a beat. A line that
    // ends between two counts ends on the one before.
    const snaps = new Map();
    function snapOf(id, S, Z) {
      const key = `${id}/${S}/${Z}`;
      if (!snaps.has(key)) snaps.set(key, findSnap(id, S, Z));
      return snaps.get(key);
    }
    function findSnap(id, S, Z) {
      const step = { move: id, stretch: S, size: Z }, ex = D.expandPhrase({ steps: [step] }), rails = [];
      for (const h of ['R', 'L']) {
        const own = L.handTracks(ex, h).filter((t) => t.kind === 'rail').map((t) => ({ track: t, from: t.points[0][0], to: t.points[t.points.length - 1][0] }));
        if (own.some((a) => own.some((b) => a !== b && Math.abs(a.to - b.from) < 1e-3))) return 1;   // one line with corners
        rails.push(...own);
      }
      if (!rails.length) return 1;
      const long = rails.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a)), units = long.to - long.from, counts = units / S;
      let way = 0, was = null;
      for (let i = 0; i <= 24; i++) { const g = L.handAt([long.track], long.from + units * i / 24, scale); if (was) way += Math.hypot(g[0] - was[0], g[1] - was[1]); was = g; }
      const slow = (S * k > 1 || PARA_QUICK.has(id)) && way * L.GRID_M / (units * secPerCount) < PARA_SLOW;
      const whole = (v) => Math.abs(v - Math.round(v)) < 1e-2;
      if (!slow && rails.every((r) => whole(r.to / S))) return 1;
      const turns = (r) => r.track.points.filter((p, i, all) => {
        if (!i || i === all.length - 1) return false;
        const [a, b] = [[p, all[i - 1]], [all[i + 1], p]].map(([q, o]) => [(q[1] - o[1]) * scale.x, (q[2] - o[2]) * scale.y]);
        return a[0] * b[0] + a[1] * b[1] < -0.2 * Math.hypot(...a) * Math.hypot(...b);
      }).map((p) => p[0]);
      for (let n = Math.max(1, slow ? Math.ceil(counts / 2 - 1e-6) : Math.floor(counts)); n < counts - 1e-6; n++) {
        const snap = n / counts, at = (r, t) => r.from + (t - r.from) * snap;
        if (!rails.every((r) => whole(at(r, r.to) / S) && turns(r).every((t) => whole(at(r, t) * Math.max(1, k))))) continue;
        const m = L.measure(D.expandPhrase({ steps: [Object.assign({ snap }, step)] }), scale, danceBpm);
        if (!m.head && !m.gap && !m.eye && m.turns <= L.MAX_TURNS && m.vmax <= maxHandSpeed) return snap;
      }
      return 1;
    }
    const beatsOf = (st) => st.rest || (st.move ? D.moveIndex[st.move].beats * (st.stretch || 1) : st.beats || 1);
    // opts.para: what is danced on each count (null: nothing), a move with both hands the same as
    // its mirror; and whether `add` after `past` is the same few beats over and over (PARA_DULL)
    const countsOf = (steps) => steps.flatMap((st) => {
      const id = st.move || st.pose || st.body, flip = st.mirror && !(st.move ? info(st.move, true, st.stretch || 1, st.size || 1).hands === 'sym' : st.pose && poseSym(st.pose));
      return Array.from({ length: Math.round(beatsOf(st)) }, (_, i) => (st.rest ? null : `${id}${flip ? '~' : ''}:${i}`));
    });
    function dull(past, add) {
      const all = past.concat(add);
      return PARA_DULL.some(([beats, times]) => {
        const per = Math.max(1, Math.round(beats / k)), n = per * times;
        for (let z = Math.max(n, past.length + 1); z <= all.length; z++) {
          let same = true;
          for (let i = z - n; i < z && same; i++) same = all[i] != null && (i < z - n + per || all[i] === all[i - per]);
          if (same) return true;
        }
        return false;
      });
    }

    // opts.para: steps as ParaMeasure sees them, the steps danced so far in the forms the checks
    // want them, and whether `add` after them is too much of the same
    const unitsOf = (steps) => steps.flatMap((st) => PM.unitsOf(st, k));
    const pastOf = (steps) => ({ steps, counts: countsOf(steps), units: unitsOf(steps) });
    // ... and what a part danced again must keep at its first step at least: the row and the 8 beats
    const tooLong = (past, add) => PM.overrun(past.units, unitsOf(add), PM.USUAL_TURN);
    const joinsLong = (past, add) => tooLong(past, add) || PM.flowsOn(past.units, unitsOf(add)) || PM.turnsTooMuch(past.units, unitsOf(add), PM.TURN_WINDOWS.slice(0, 1));
    const stale = (past, add) => dull(past.counts, countsOf(add)) || tooLong(past, add) || PM.flowsOn(past.units, unitsOf(add)) || PM.crowded(past.units, unitsOf(add));
    // the last thing danced, unless the hands have been at rest for longer than on the way
    function lastOn(steps) {
      let wait = 0;
      for (let i = steps.length - 1; i >= 0 && wait * k <= PM.PAUSE; i--) { if (!steps[i].rest) return steps[i]; wait += steps[i].rest; }
      return null;
    }
    // how well step b follows step a on the pages (1: as often as anywhere)
    function nextFit(a, b) {
      if (!para || !a || !b || a.body || b.rest || b.body) return 1;
      const x = PM.unitsOf(a, k).pop(), y = PM.unitsOf(b, k)[0];
      if (x.id === y.id) return 1;
      const goal = PM.chance(x.kind, y.kind), n = nextUse[x.kind] || {}, got = ((n[y.kind] || 0) + PARA_NEXT_START * goal) / ((n.all || 0) + PARA_NEXT_START);
      return Math.pow(PM.follow(x.kind, y.kind), PARA_NEXT) * Math.max(0.02, Math.min(50, Math.pow(goal / got, PARA_NEXT_PULL)));
    }
    // what came after what in the phrases done: kind -> { all, kind: times }
    const nextUse = {};
    function countNext(past, steps) {
      const before = lastOn(past), us = (before ? PM.unitsOf(before, k).slice(-1) : []).concat(unitsOf(steps));
      for (const [a, b] of PM.pairsIn(us)) if (a.id !== b.id) { const n = nextUse[a.kind] = nextUse[a.kind] || { all: 0 }; n.all++; n[b.kind] = (n[b.kind] || 0) + 1; }
    }

    // one / alt / sym / asym (see HAND_TARGET). Mirrored: every point of the right hand has
    // the left hand at the mirrored spot at about the same time (both-hands notes count as that).
    function handsOf(ex) {
      if (ex.B.length) return 'sym';
      const pts = (h) => ex[h].flatMap((tr) => tr.points);
      const r = pts('R'), l = pts('L');
      if (!r.length || !l.length) return 'one';
      const same = r.filter((p) => l.some((q) => Math.abs(q[0] - p[0]) < 0.26)).length;
      if (same / Math.max(r.length, l.length) <= 0.5) return 'alt';
      const mirrored = r.every((p) => l.some((q) => Math.abs(q[0] - p[0]) < 0.26 && Math.hypot(q[1] + p[1], q[2] - p[2]) < 0.15));
      return mirrored ? 'sym' : 'asym';
    }
    // counts danced so far, per level and kind
    const handUse = [0, 1, 2].map(() => ({ one: 1, alt: 1, sym: 1, asym: 1 }));
    // a move already used often comes less often (one move took a fifth of an Easy map)
    const used = {};
    const fresh = (id) => 1 / (1 + 0.25 * (used[id] || 0));
    // the weight of a move for its kind: the kinds' share of the pool (by the other weights)
    // brought to the level's target, then nudged by how much of each kind was danced so far
    function handBias(id, level, norm) {
      const use = handUse[level], kind = info(id, false).hands;
      const total = use.one + use.alt + use.sym + use.asym;
      // one-hand moves need room for their answer, so they get fewer chances: let them catch up more
      return (norm[kind] || 1) * Math.max(0.5, Math.min(kind === 'one' ? 4 : 2, (handTarget[level][kind] || 1e-3) / (use[kind] / total)));
    }
    function kindNorm(choices, weight, level) {
      const mass = { one: 0, alt: 0, sym: 0, asym: 0 };
      let all = 0;
      for (const c of choices) { const w = weight(c); mass[info(c.id, false).hands] += w; all += w; }
      const out = {};
      for (const kd in mass) out[kd] = mass[kd] > 0 ? Math.max(0.2, Math.min(5, (handTarget[level][kd] || 1e-3) / (mass[kd] / all))) : 1;
      return out;
    }

    // ---- the shares of a para para song (opts.para, see PARA_SHARE) --------------------
    // counts danced per level, by hands and by group (poses are hits), copied phrases included
    const paraUse = PARA_SHARE.map((s, lv) => {
      const out = { all: PARA_START, moves: {} };
      for (const kd in handTarget[lv]) out[kd] = handTarget[lv][kd] * PARA_START;
      for (const g of ['hit', 'circle', 'trace']) out[g] = s[g] * PARA_START;
      return out;
    });
    let paraPart = { all: 0, moves: {} };          // the same for the part being danced
    const poseKind = {};
    const poseAgain = (id) => (para && paraPart.moves[id] ? PARA_AGAIN : 1);
    // how much this pose is seen in the videos, and right after the pose danced last
    const paraPose = (id, last) => (para ? (PARA_POSE[id] || 1) * (last && last.pose && PARA_LINKS.has(`${last.pose} ${id}`) ? PARA_LINK : 1) : 1);
    function paraAdd(use, steps) {
      for (const st of steps) {
        if (!st.move && !st.pose) continue;
        const b = beatsOf(st), id = st.move || st.pose;
        if (st.pose && !(id in poseKind)) poseKind[id] = handsOf(D.expandPhrase({ steps: [{ pose: id, beats: 1 }] }));
        const kd = st.move ? info(id, false).hands : poseKind[id], g = st.move ? D.moveIndex[id].group : 'hit';
        use.all += b; use[kd] = (use[kd] || 0) + b; use[g] = (use[g] || 0) + b;
        use.moves[id] = (use.moves[id] || 0) + b;
      }
      return use;
    }
    // how much a kind of hands or a group is wanted at this level, by the counts so far (1 = on
    // its share). One hand at a time against both hands first, then the kinds inside each.
    const PARA_SIDE = { one: ['one', 'alt'], alt: ['one', 'alt'], sym: ['sym', 'asym'], asym: ['sym', 'asym'] };
    function paraWant(use, level) {
      const goal = Object.assign({}, handTarget[level], PARA_SHARE[level]);
      const sum = (o, keys) => keys.reduce((n, x) => n + (o[x] || 0), 0);
      const pull = (g, u, p) => Math.max(0.03, Math.min(20, Math.pow(g / Math.max(u, 0.01), p)));
      return {
        hands: (kd) => pull(sum(goal, PARA_SIDE[kd]), sum(use, PARA_SIDE[kd]) / use.all, PARA_PULL) * pull(goal[kd] / sum(goal, PARA_SIDE[kd]) || 1e-3, (use[kd] || 0) / sum(use, PARA_SIDE[kd]), 1),
        group: (g) => pull(goal[g], (use[g] || 0) / use.all, PARA_PULL), goal,
      };
    }
    // the weight of each move for the next pick, after the steps placed in this phrase:
    // what brings the choices to the shares, times what the counts so far are short of, times
    // the part's own moves again once it has its kinds (a new move before that)
    function paraPick(choices, weight, level, steps) {
      const want = paraWant(paraAdd(Object.assign({}, paraUse[level], { moves: {} }), steps), level);
      const part = paraAdd({ all: paraPart.all, moves: Object.assign({}, paraPart.moves) }, steps);
      const mass = {};
      let all = 0;
      for (const c of choices) {
        const w = weight(c);
        all += w;
        for (const key of [info(c.id, false).hands, c.group]) mass[key] = (mass[key] || 0) + w;
      }
      const pull = {};
      for (const key in mass) pull[key] = Math.max(0.2, Math.min(5, (want.goal[key] || 1e-3) / (mass[key] / all || 1))) * (handTarget[level][key] != null ? want.hands(key) : want.group(key));
      const full = Object.keys(part.moves).length >= 1 + part.all * PARA_KINDS;
      return (c) => {
        const mine = part.moves[c.id] || 0;
        const again = mine ? (full ? PARA_AGAIN : 1) / (1 + 2 * mine / Math.max(8, part.all)) : 1 / (1 + 0.25 * (used[c.id] || 0));
        return pull[info(c.id, false).hands] * pull[c.group] * again * (PARA_MOVE[c.id] || 1);
      };
    }
    // the same for a whole combination: the mean over its counts
    function paraCombo(steps, level) {
      const want = paraWant(paraUse[level], level);
      let n = 0, w = 0;
      for (const st of steps) {
        if (!st.move && !st.pose) continue;
        const one = paraAdd({ all: 0, moves: {} }, [st]), kd = ['one', 'alt', 'sym', 'asym'].find((x) => one[x]), g = ['hit', 'circle', 'trace'].find((x) => one[x]);
        n += one.all; w += one.all * want.hands(kd) * want.group(g);
      }
      return n ? w / n : 1;
    }

    // Where each hand starts and ends. When a move is followed by another, its tail is cut
    // (DanceDictionary.TRANSITION_BEATS), so the end is taken where the hand is at that point.
    // Each end also has dir: the way the hand is moving there (a unit vector in the grid, or
    // null when it does not move), for flow(): the hand leaving the last move, and the hand
    // setting off in the next one.
    function trimmedEnds(ex) {
      const ends = L.endsOf(ex, scale), cut = ex.beats - D.TRANSITION_BEATS;
      for (const h of ['R', 'L']) {
        const z = ends.last[h];
        if (!z || z.t <= cut) continue;
        const g = L.handAt(L.handTracks(ex, h), cut, scale);
        // the rail still ends on a note where it really ends: the next move must not hit there again
        ends.last[h] = { t: cut, x: g[0], y: g[1], hit: false, rail: true, endHit: { t: z.t, x: z.x, y: z.y } };
      }
      const unit = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return d > 0.15 ? [(b[0] - a[0]) / d, (b[1] - a[1]) / d] : null; };
      for (const h of ['R', 'L']) {
        const tracks = L.handTracks(ex, h), a = ends.first[h], z = ends.last[h];
        if (a) a.dir = unit([a.x, a.y], L.handAt(tracks, a.t + 0.5, scale));
        if (z) z.dir = z.t - 0.5 >= (a ? a.t : 0) ? unit(L.handAt(tracks, z.t - 0.5, scale), [z.x, z.y]) : null;
      }
      return ends;
    }

    // How well the hands flow from where they are (prev) into a move starting at `ends.first`,
    // -1 .. 1 or so, averaged over the hands (docs/movement-theory.md, "つなぎ"):
    //  - mid-phrase, going on the way the hand was moving flows; turning back stops the dance.
    //    A hand that stopped on a note carries a little less of it. Going back toward the
    //    ready spot is easy at any angle (a punch pulled back).
    //  - at the start of a phrase (boundary) it is the other way round: turning back is the accent.
    //  - setting off the way the next move goes on (the join leads into it) flows.
    //  - jumping from one edge to the other across the body, between two moves, is a chore.
    //  - starting where the hand already is (a rail chained to the last) flows.
    function flow(prev, ends, boundary) {
      let sum = 0, n = 0;
      for (const h of ['R', 'L']) {
        const a = prev && prev[h], b = ends.first[h];
        if (!a || !b) continue;
        n++;
        const jx = b.x - a.x, jy = b.y - a.y, d = Math.hypot(jx, jy);
        if (d < 0.3) { sum += 0.3; continue; }
        const j = [jx / d, jy / d];
        let s = 0;
        if (a.dir) {
          const c = a.dir[0] * j[0] + a.dir[1] * j[1];
          const home = Math.abs(b.x) < 0.4 * scale.x && b.y < scale.dy;
          s += (a.hit ? 0.8 : 1) * (boundary ? -c : home ? Math.max(c, 0) : c);
        }
        if (b.dir) s += 0.6 * (j[0] * b.dir[0] + j[1] * b.dir[1]);
        if (a.x * b.x < 0 && Math.abs(a.x) > 0.35 * scale.x && Math.abs(b.x) > 0.35 * scale.x) s -= 1.5;
        sum += s;
      }
      return n ? sum / n : 0;
    }

    // genre.jump: a far jump into the next move counts as flowing better (rock: big, slashing
    // moves), by jump x the mean distance of the hands' jumps over the width of the body
    function jumpBonus(prev, ends, level) {
      const jump = (genre.jump || 0) + CONTRAST_JUMP[level] * contrastK;
      if (!jump) return 0;
      let sum = 0, n = 0;
      for (const h of ['R', 'L']) {
        const a = prev && prev[h], b = ends.first[h];
        if (!a || !b) continue;
        sum += Math.hypot(b.x - a.x, b.y - a.y); n++;
      }
      return n ? jump * sum / n / scale.x : 0;
    }

    // how the hands get from where they are (prev) to the start of a move placed at count `at`
    function transition(prev, ends, at) {
      let moved = 0, speed = 0, known = false, sameSpot = false, railFast = false;
      for (const h of ['R', 'L']) {
        const a = prev && prev[h], b = ends.first[h];
        if (!a || !b) continue;
        known = true;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const dt = (at + b.t - a.t) * secPerCount;
        // waiting at a spot and hitting it again was confusing on Quest
        // (within a count, the next head simply marks the end of the last rail)
        // (after a plain hit rather than a rail end, hitting the spot again at any distance in time is a repeat)
        if (dist < 0.3 && at + b.t - a.t > (a.hit ? 1e-6 : 1 + 1e-6)) sameSpot = true;
        if (a.endHit && Math.hypot(b.x - a.endHit.x, b.y - a.endHit.y) < 0.3 && at + b.t - a.endHit.t > 1e-6) sameSpot = true;
        moved = Math.max(moved, dist);
        if (a.rail) {
          // after a rail: where and when it really ends (a: the point it is cut at, if it is)
          const z = a.endHit || a, next = at + b.t;
          // the next move starting right where and when the rail ends goes on from it (the
          // same spot, as the dictionary chains rails: a little off and the rail is cut)
          const away = Math.hypot(b.x - z.x, b.y - z.y) >= 0.05;
          if (!away && Math.abs(next - z.t) < 1e-6) moved = Math.max(moved, minMove);
          // the rail is cut to end half a count before a hit that comes sooner than that
          else if (away && Math.max(next - z.t, D.TRANSITION_BEATS) < railExit - 1e-6) railFast = true;
        }
        if (dt > 1e-6) speed = Math.max(speed, dist * L.GRID_M / dt);
        else if (dist > 0.5) speed = Infinity;
      }
      if (!known) return { ok: true, score: 1, sameSpot: false, fast: false };
      const okMove = moved >= minMove, okSpeed = speed <= moveSpeedCap && !railFast;
      return { sameSpot, fast: !okSpeed, ok: okMove && okSpeed && !sameSpot, score: (okMove ? 1 : moved / minMove) + (okSpeed ? 1 : Math.min(railFast ? 0.5 : 1, moveSpeedCap / speed)) - (sameSpot ? 1 : 0) };
    }
    const lastOf = (ends, at) => {
      const out = {};
      for (const h of ['R', 'L']) { const z = ends.last[h]; out[h] = z ? { t: at + z.t, x: z.x, y: z.y, hit: z.hit, rail: z.rail, dir: z.dir, endHit: z.endHit && { t: at + z.endHit.t, x: z.endHit.x, y: z.endHit.y } } : null; }
      return out;
    };

    // moves that fit the speed limit (either side); too few makes the map repetitive
    pool = pool0.filter((m) => info(m.id, false).ok || info(m.id, true).ok);
    const poolSlow = mixed ? pool0.filter((m) => info(m.id, false, 2).ok || info(m.id, true, 2).ok) : pool;

    // ---- building one phrase -----------------------------------------------------
    // The real top speed of the curves joining a step to the steps just before it, too many quick
    // turns in a row (DanceLayout.turnsOf), and the hands too close where one hand still finishes while the other sets off (`trail`:
    // the last few steps with no rest between; a hand idle in one step joins from the one before).
    const TRAIL = 3;
    const joinCache = new Map();
    function joinFast(trail, b) {
      if (!trail || !trail.length) return false;
      const steps = trail.slice(-TRAIL).concat([b]);
      const key = JSON.stringify(steps);
      if (!joinCache.has(key)) {
        const m = L.measure(D.expandPhrase({ steps }), scale, danceBpm);
        joinCache.set(key, m.vmax > maxHandSpeed + 0.05 || m.gap || m.turns > L.MAX_TURNS);
      }
      return joinCache.get(key);
    }
    // a short rest stays in the trail: the hand still has to get there in that time (at 0.21 s a
    // count, a line, a count of rest and a set pose came to 6.5 m/s)
    const REST_JOIN_S = 0.6;
    const extend = (trail, st) => {
      if (!st.rest) return (trail || []).concat([st]).slice(-TRAIL);
      return trail && trail.length && !trail[trail.length - 1].rest && st.rest * secPerCount < REST_JOIN_S ? trail.concat([st]).slice(-TRAIL) : [];
    };
    // transition() plus the exact join speed after the steps in `tail`
    function check(prev, tail, step, ends, at) {
      const tr = transition(prev, ends, at);
      if (tr.ok && joinFast(tail, step)) return Object.assign({}, tr, { ok: false, fast: true, score: tr.score - 0.5 });
      return tr;
    }

    // ---- the main rhythm of each part (see GROOVE_PULL) --------------------------
    // The quarter beats (of the music) from the start of some steps that have a note, and the
    // length in quarter beats.
    const beatCache = new Map();
    function beatsHit(steps, key) {
      if (key == null || !beatCache.has(key)) {
        const ex = D.expandPhrase({ steps }), len = Math.round(ex.beats * k * 4), hit = new Set();
        for (const h of ['R', 'L', 'B']) for (const tr of ex[h]) { const t = Math.round(tr.points[0][0] * k * 4); if (t < len) hit.add(t); }
        if (key == null) return { hit, len };
        beatCache.set(key, { hit, len });
      }
      return beatCache.get(key);
    }
    const moveBeats = (id, S) => beatsHit([sized({ move: id }, S)], `${id}/${S}`);
    // how far these notes, starting `at` quarter beats into a bar, are from the rhythm: 0 (the
    // same) .. 1 (no note in common)
    function misfit(rhythm, { hit, len }, at) {
      let both = 0, any = 0;
      for (let t = 0; t < len; t++) { const a = hit.has(t), b = rhythm[(at + t) % 16] === '1'; if (a || b) any++; if (a && b) both++; }
      return any ? 1 - both / any : 0;
    }
    const grooveFit = (rhythm, notes, at) => (rhythm ? Math.exp(-groovePull * misfit(rhythm, notes, at) * thinned(rhythm, notes, at)) : 1);
    // x the misfit of a move in the second half of 8 beats that has no note outside the rhythm
    function thinned(rhythm, { hit, len }, at) {
      if (!phrasingK || at % 32 < 16 || len > 16) return 1;
      for (const t of hit) if (rhythm[(at + t) % 16] !== '1') return 1;
      return 1 - PHRASING_THIN * Math.min(1, phrasingK);
    }

    // ---- how the moves follow each other (see PHRASING_SHAPE) -----------------------
    // 'line' (a rail of about a beat or more), 'quick' (hits a beat apart or closer) or 'slow'
    const linkCache = new Map();
    function linkOf(id, S) {
      const key = `${id}/${S}`;
      if (!linkCache.has(key)) {
        const ex = D.expandPhrase({ steps: [sized({ move: id }, S)] }), { hit, len } = moveBeats(id, S);
        const rail = Math.max(0, ...['R', 'L', 'B'].flatMap((h) => ex[h].filter((tr) => tr.kind !== 'notes').map((tr) => (tr.points[tr.points.length - 1][0] - tr.points[0][0]) * k)));
        linkCache.set(key, rail >= 0.75 ? 'line' : len / Math.max(1, hit.size) <= 4 ? 'quick' : 'slow');
      }
      return linkCache.get(key);
    }
    // the share of a move the hands wait in (see PHRASING_IDLE)
    const idleCache = new Map();
    function idleOf(id, S) {
      const key = `${id}/${S}`;
      if (!idleCache.has(key)) {
        const ex = D.expandPhrase({ steps: [sized({ move: id }, S)] });
        const parts = ['R', 'L', 'B'].flatMap((h) => ex[h].map((tr) => [tr.points[0][0] * k, tr.points[tr.points.length - 1][0] * k])).sort((a, b) => a[0] - b[0]);
        let t = 0, idle = 0;
        for (const [from, to] of parts.concat([[ex.beats * k, 0]])) { idle += Math.max(0, from - t - 1); t = Math.max(t, from, to); }
        idleCache.set(key, idle / (ex.beats * k));
      }
      return idleCache.get(key);
    }
    // the weight of a move with these notes, `at` quarter beats into the phrase, after the notes
    // of the phrase so far (a Set of quarter beats) and a move of the kind `before` (or null).
    // ahead: { from, hits }, the poses already sure to come at the end of the phrase
    function phrasingFit(done, { hit, len }, at, before, kind, ahead, idle) {
      if (!phrasingK) return 1;
      let g = ((before && PHRASING_LINK[`${before} ${kind}`]) || 0) - PHRASING_IDLE * idle;
      [16, 32].forEach((size, i) => {
        for (let from = Math.floor(at / size) * size; from < at + len; from += size) {
          const last = at + len >= ahead.from, half = from + size / 2, to = last ? from + size : Math.min(from + size, at + len);
          if (to <= half) continue;                    // still in the first half
          let a = 0, z = 0;
          if (last) for (const t of ahead.hits) if (t >= from && t < half) a++; else if (t >= half && t < to) z++;
          for (const t of done) if (t >= from && t < half) a++; else if (t >= half && t < to) z++;
          for (const h of hit) { const t = at + h; if (t >= from && t < half) a++; else if (t >= half && t < to) z++; }
          const d = a / (size / 2) - z / (to - half);
          if (Math.abs(d) > 0.01) g += PHRASING_SHAPE[i] * (d > 0 ? 1 : -PHRASING_BACK);
        }
      });
      return Math.exp(phrasingK * g);
    }
    // A rhythm for a part: one that enough moves make when repeated through a bar, drawn by how
    // much those moves are used at this strength, and by the sounds of the part (sound: barSound(),
    // or null). Its own random numbers: with groove off, the
    // maps stay as they were.
    const grooveRng = mulberry32((opts.seed || 1) * 15485863 + DIFFICULTIES.indexOf(difficulty) * 53 + 3);
    let loudRhythm = null;
    function pickRhythm(level, before, sound) {
      if (!groovePull) return null;
      if (level === 2 && loudRhythm) return loudRhythm;
      const S = stretchOf(level), kinds = new Map();
      for (const m of S === 1 ? pool : poolSlow) {
        const b = moveBeats(m.id, S), bars = new Set();
        if (b.len % 16 && 16 % b.len) continue;
        for (let from = 0; from < b.len; from += 16) bars.add(Array.from({ length: 16 }, (_, i) => (b.hit.has((from + i) % b.len) ? '1' : '0')).join(''));
        if (bars.size !== 1) continue;
        const key = [...bars][0], e = kinds.get(key) || { key, n: 0, w: 0 };
        e.n++; e.w += (ENERGY_FIT[level][m.energy] || 1) * (GROUP_WEIGHT[m.group] || 1) * freqOf(m) * (SET_WEIGHT[m.set] || 1) * genreWeight(genre, m) * wantOf(m, level);
        kinds.set(key, e);
      }
      const good = [...kinds.values()].filter((e) => e.n >= GROOVE_MOVES);
      const half = (key, i) => key.slice(i * 8, i * 8 + 8).split('1').length;
      const g = wpick(grooveRng, good, (e) => e.w * (e.key === before ? GROOVE_AGAIN : 1) * (sound ? Math.exp(-songRhythmPull * soundMiss(e.key, sound)) : 1) * Math.exp(PHRASING_BAR * phrasingK * Math.sign(half(e.key, 0) - half(e.key, 1))));
      if (level === 2 && g) loudRhythm = g.key;
      return g ? g.key : null;
    }

    // ---- the sounds that stand out (see ACCENT_PULL) -------------------------------
    // the notes of some steps: half beat of the music from their start -> { drop, dist }, how far
    // a hand comes down into the note, and comes at all (body units; 0 for a hand's first note)
    const noteCache = new Map();
    function notesOf(steps, key) {
      if (!noteCache.has(key)) {
        const ex = D.expandPhrase({ steps }), out = new Map(), end = ex.beats * k * 2;
        for (const h of ['R', 'L']) {
          let last = null;
          for (const tr of ex[h].concat(ex.B).sort((a, b) => a.points[0][0] - b.points[0][0])) {
            const [t, x, y] = tr.points[0], i = Math.round(t * k * 2);
            if (Math.abs(t * k * 2 - i) < 0.01 && i < end) {
              const e = out.get(i) || { drop: 0, dist: 0 };
              if (last) { e.drop = Math.max(e.drop, last[2] - y); e.dist = Math.max(e.dist, Math.hypot(x - last[1], y - last[2])); }
              out.set(i, e);
            }
            last = tr.points[tr.points.length - 1];
          }
        }
        noteCache.set(key, { notes: out, len: end });
      }
      return noteCache.get(key);
    }
    // the weight of notes starting at half beat `at` of the song. join: the first note's
    // { drop, dist } from where the hands are, if known
    function accentFit(accents, { notes, len }, at, join) {
      if (!accentPull || !accents || !accents.length) return 1;
      let sum = 0;
      for (const a of accents) {
        if (a.at < at || a.at >= at + len) continue;
        const e = notes.get(a.at - at);
        if (!e) { sum -= 1; continue; }
        const g = join && a.at === at ? join : e;
        sum += 1 + ACCENT_SHAPE * Math.max(0, Math.min(1, a.low ? g.drop : g.dist));
      }
      return Math.exp(accentPull * sum);
    }
    // is there a strong beat between these half beats of the song (see HELD_MAX)
    function holdsOver(from, to) {
      for (let i = from + 1; i < to; i++) {
        if (i % 2 === 0 && Math.max((song.low && song.low[i]) || 0, (song.hi && song.hi[i]) || 0) >= HELD_MAX[i % 8 ? 1 : 0]) return true;
      }
      return false;
    }
    // the counts of a phrase that fall where the music drops out: [0/1 per count], or null
    function stillCounts(at0, len) {
      if (!stopsOn) return null;
      const still = Array.from({ length: len }, (_, u) => (song.stops[Math.round((at0 + u) * 2 * k)] ? 1 : 0));
      return still.includes(1) ? still : null;
    }
    // what to do around them: [{ from, to (counts, on the grid of the moves), list (see placePoses) }].
    // A pose on every step before the gap, the last one big and held through it, and again from
    // the count the music is back on.
    function stopPlaces(still, S) {
      const out = [], grid = S * k < 1 ? 1 / k : S, whole = Math.max(2 * S, grid);
      for (let c = 0; c < still.length; c++) {
        if (!still[c]) continue;
        let e = c;
        while (e < still.length && still[e]) e++;
        const from = Math.max(0, Math.floor((c - 1) / whole) * whole), to = Math.min(still.length, Math.ceil(e / whole) * whole);
        const last = out[out.length - 1];
        if (last && from < last.to) { last.gaps.push([c, e]); last.to = Math.max(last.to, to); } else out.push({ from, to, gaps: [[c, e]] });
        c = e;
      }
      for (const o of out) {
        const hits = [];
        let at = o.from;
        for (const [c, e] of o.gaps.concat([[o.to, o.to]])) { for (; at < c; at += grid) hits.push({ at, big: at + grid >= c && c < o.to }); at = Math.max(at, e); }
        o.list = hits.map((h, i) => ({ beats: (i + 1 < hits.length ? hits[i + 1].at : o.to) - h.at, big: h.big }));
        const wait = (hits.length ? hits[0].at : o.to) - o.from;
        if (wait) o.list.unshift({ rest: wait });
      }
      return out;
    }
    // where the three poses go: { from (count of the phrase), beats: [3 lengths], on (which one is
    // on the sound), low } for the sound that stands out most between two counts of from..to
    function offbeatPlace(accents, at0, from, to, S) {
      if (rng() >= OFFBEAT_CHANCE * accentPull / ACCENT_PULL) return null;
      for (const a of (accents || []).slice().sort((x, y) => y.out - x.out)) {
        const u = a.at / (2 * k) - at0, n = Math.floor(u + 1e-6), f = u - n;
        if (f < 0.01 || holdsOver(a.at, a.at + Math.round((2 - f) * 2 * k))) continue;
        for (const [first, beats, on] of [[n - 1, [1 + f, 2 - f, 1], 1], [n - 2, [1, 1 + f, 2 - f], 2]]) {
          if (first >= from && (first - from) % (2 * S) === 0 && first + 4 <= to) return { from: first, beats, on, low: a.low };
        }
      }
      return null;
    }
    function joinOf(prev, ends) {
      const g = { drop: 0, dist: 0 };
      for (const h of ['R', 'L']) {
        const a = prev && prev[h], b = ends.first[h];
        if (!a || !b || b.t > 1e-6) continue;
        g.drop = Math.max(g.drop, (a.y - b.y) / scale.y); g.dist = Math.max(g.dist, Math.hypot((b.x - a.x) / scale.x, (b.y - a.y) / scale.y));
      }
      return g;
    }

    // prefix: steps the phrase starts with (presized: already at this phrase's stretch, as the
    // first half of the phrase before)
    // role: { kime: chance of the set (else the level's), build: build up to a loud part,
    //         hook: the chorus hook (see HOOK_HIT), len: units, for a link (else a whole phrase),
    //         rhythm: the part's main rhythm (see pickRhythm), accents: standouts() of the phrase,
    //         still: stillCounts() of the phrase }
    function buildPhrase(level, at0, prev, tail, prefix = [], presized = false, role = {}) {
      const len = role.len || LEN, link = len < LEN;
      const S = stretchOf(level), Z = sizeOf(level), ppool = S === 1 ? pool : poolSlow;
      if (!presized) prefix = prefix.map((st) => sized(st, S, Z));
      const steps = prefix.slice();
      const soFar = () => { const own = pastOf(steps); return { counts: role.past.counts.concat(own.counts), units: role.past.units.concat(own.units) }; };
      const dullNow = (add) => para && !!role.past && stale(soFar(), add);
      const lastDone = () => lastOn((role.past ? role.past.steps : []).concat(steps));
      let settledAt = -1;
      for (const st of prefix) tail = extend(tail, st);
      let pos = prefix.reduce((n, st) => n + beatsOf(st), 0);
      if (prefix.length) {
        prev = mergeLast(prev, lastOf(trimmedEnds(D.expandPhrase({ steps: prefix })), at0));
      }
      let lastId = null;
      const fit = ENERGY_FIT[Math.max(0, level)];
      const place = (m, mirror) => {
        const it = info(m.id, mirror, S, Z);
        const st = sized({ move: m.id, mirror }, S, Z);
        steps.push(st); tail = extend(tail, st);
        prev = mergeLast(prev, lastOf(it.ends, at0 + pos));
        pos += m.beats * S; lastId = m.id;
        handUse[level][it.hands] += m.beats * S;
        used[m.id] = (used[m.id] || 0) + 1;
      };
      let guard = 0, waited = false, stepped = false;
      const ahead = { from: Infinity, hits: [] };
      const restAt = link ? len : LEN - phraseRest * LEN / PHRASE;  // the last counts are a rest in the ready pose
      const kimeLen = S;
      // a build-up: rising one-count poses in the second half, then a count of nothing
      const holds = role.still ? stopPlaces(role.still.slice(0, restAt), S) : [], heldTo = holds.length ? holds[holds.length - 1].to : 0;
      const build = !!role.build && restAt === len && heldTo <= restAt - 4 * kimeLen;
      // a step unit somewhere in this phrase (see STEP_CHANCE)
      let stepAt = -1;
      if (!build && !link && !holds.length && opts.walls && wallsK > 0 && canStep && rng() < Math.min(0.9, (STEP_CHANCE[difficulty] || 0) * wallsK)) stepAt = Math.floor(rng() * 2) * LEN / 2;
      // the set on the last count (not after a step unit in the second half: the step is the accent)
      const kimeChance = Math.min(1, (role.kime != null ? role.kime : (KIME_CHANCE[Math.max(0, level)] || 0)) * kimeK);
      // opts.para: the second half is the first again (see PARA_ECHO); no set then, it is a repeat
      const echoAt = para && role.echo && !prefix.length && !build && !link && !holds.length && restAt === len ? LEN / 2 : -1, echoRoll = echoAt > 0 ? rng() : 1;
      let echo = echoRoll < PARA_ECHO.same ? 'same' : echoRoll < PARA_ECHO.same + PARA_ECHO.mirror ? 'mirror' : null;
      const kime = !build && !echo && heldTo <= restAt - 2 * kimeLen && stepAt !== LEN / 2 && restAt - pos >= 3 * kimeLen && rng() < kimeChance;
      const kimePrep = kime && restAt - pos >= 4 * kimeLen && rng() < (para ? 1 : KIME_PREP);   // para: no odd count left over as a rest
      const end = build ? restAt - kimeLen : kime ? restAt - kimeLen * (kimePrep ? 2 : 1) : restAt;
      // one-count poses into the set (see FRAG_CHANCE): the last three counts before it (two
      // when it is hit from its start) are kept for them, and the moves stop there
      const fragAt = end - (kimePrep ? 2 : 3) * kimeLen;
      const frag = build || (kime && heldTo <= fragAt && rng() < (FRAG_CHANCE[Math.max(0, level)] || 0) * (para ? PARA_FRAG : 1));
      let fragged = !frag;
      if (kime) {
        ahead.from = Math.round((frag ? fragAt : end) * k * 4);
        for (let c = frag ? fragAt : end; c < restAt; c += kimeLen) ahead.hits.push(Math.round(c * k * 4));
      }
      let onBetween = accentPull && !link && !build && !role.hook && stepAt < 0 && difficulty !== 'Easy' ? offbeatPlace(role.accents, at0, pos, frag ? fragAt : end, S) : null;
      if (onBetween && holds.some((o) => o.from < onBetween.from + 4 && onBetween.from < o.to)) onBetween = null;
      while (pos < end && guard++ < 30) {
        while (holds.length && pos > holds[0].from) holds.shift();
        if (holds.length && pos === holds[0].from) { holdStill(holds.shift()); continue; }
        const rem = end - pos;
        if (!fragged && pos >= fragAt) {
          fragged = true;
          const n = fragment(Math.min(3, Math.floor(rem / kimeLen)));
          if (n) { stats.frag++; if (build) stats.build++; continue; }
        }
        if (onBetween && pos >= onBetween.from) {
          const o = onBetween;
          onBetween = null;
          if (pos === o.from && offbeat(o)) continue;
        }
        if (para && role.past && settledAt !== pos) {
          // both hands were turning: on into a shape (see PARA_SETTLE)
          settledAt = pos;
          const was = soFar().units, u = was[was.length - 1];
          if (u && u.kind === 'turn' && u.hands === 'both' && (fragged ? end : fragAt) - pos >= 2 * S && rng() < PARA_SETTLE && placePoses([{ rest: S }, { beats: S, names: PARA_SHAPES }])) continue;
        }
        if (echo && pos >= echoAt) { const how = echo; echo = null; if (pos === echoAt && again(steps.slice(), how === 'mirror')) continue; }
        const room = Math.min(onBetween ? onBetween.from : fragged ? end : fragAt, holds.length ? holds[0].from : end, echo ? echoAt : end);
        const limit = room - pos;                       // room for moves
        if (stepAt >= 0 && !stepped && pos >= stepAt && rem >= 4 * S) {
          stepped = true;
          const units = STEP_UNITS.filter((u) => u.every((st) => styled(st) && (!st.pose || wantPose(st.pose, level) > 0))), unit = units[Math.floor(rng() * units.length)].map((st) => sized(st, S));
          const ends = trimmedEnds(D.expandPhrase({ steps: [unit[0]] }));
          if (check(prev, tail, unit[0], ends, at0 + pos).ok) {
            for (const st of unit) {
              const e = trimmedEnds(D.expandPhrase({ steps: [st] }));
              steps.push(st); tail = extend(tail, st);
              prev = asHit(mergeLast(prev, lastOf(e, at0 + pos)));
              pos += beatsOf(st);
            }
            lastId = null;
            continue;
          }
        }
        // this pick answers a lopsided move with its mirror (see answerP): then a short one
        // goes only where the answer fits too (twice its length)
        const wantAnswer = answerP >= 1 || rng() < answerP;
        const kindOf = (m) => info(m.id, false).hands;
        const choices = ppool.filter((m) => m.beats * S <= limit && m.id !== lastId &&
          (kindOf(m) !== 'one' || oneK > 0) && wantOf(m, level) > 0 &&
          (!wantAnswer || !lopsided(kindOf(m)) || m.beats > 4 || m.beats * S * 2 <= limit));
        // moves that pass the rules (a few, drawn by the usual weights), then the one that flows
        // best from where the hands are (flow(); the start of a phrase wants the opposite)
        let best = null;
        const good = [];
        const boundary = pos === 0;
        const lv = Math.max(0, level);
        const base = (c) => (fit[c.energy] || 1) * (GROUP_WEIGHT[c.group] || 1) * (role.hook && c.group === 'hit' ? HOOK_HIT : 1) * freqOf(c) * (SET_WEIGHT[c.set] || 1) * genreWeight(genre, c) * travelFit(c, lv);
        const norm = para ? null : kindNorm(choices, base, lv);
        const share = para ? paraPick(choices, base, lv, steps) : (c) => handBias(c.id, lv, norm) * fresh(c.id);
        const want = (c) => wantOf(c, lv);           // not in base: bringing the hands to their shares would undo it
        // a move asked for more of keeps less strictly to the rhythm of the part: long lines (waves)
        // have few notes, and never came however much they were wanted
        const inRhythm = (c) => (role.rhythm ? Math.pow(grooveFit(role.rhythm, moveBeats(c.id, S), Math.round(pos * k * 4)), 1 / Math.sqrt(Math.max(1, want(c)))) : 1);
        const done = phrasingK ? beatsHit(steps).hit : null, lastStep = steps[steps.length - 1];
        const before = lastStep && lastStep.move ? linkOf(lastStep.move, S) : null, at4 = Math.round(pos * k * 4);
        const inOrder = (c) => (done ? phrasingFit(done, moveBeats(c.id, S), at4, before, linkOf(c.id, S), ahead, idleOf(c.id, S)) : 1);
        const onAccent = (c, join) => accentFit(role.accents, notesOf([sized({ move: c.id }, S)], `${c.id}/${S}`), Math.round((at0 + pos) * k * 2), join);
        const from = para ? lastDone() : null, follows = (m, mirror) => (from ? nextFit(from, { move: m.id, mirror }) : 1);
        const failed = new Set();   // the steep weights of opts.para would draw a move that does not fit again and again
        for (let tries = 0; tries < (para ? choices.length + FLOW_CANDIDATES : 14) && good.length < FLOW_CANDIDATES; tries++) {
          const m = wpick(rng, failed.size ? choices.filter((c) => !failed.has(c.id)) : choices, (c) => base(c) * share(c) * want(c) * inRhythm(c) * inOrder(c) * onAccent(c) * follows(c));
          if (!m) break;
          if (para) failed.add(m.id);
          const first = rng() < 0.5;
          for (const mirror of [first, !first]) {
            const it = info(m.id, mirror, S, Z);
            if (!it.ok || dullNow([sized({ move: m.id, mirror }, S, Z)])) continue;
            const tr = check(prev, tail, sized({ move: m.id, mirror }, S, Z), it.ends, at0 + pos);
            const cand = { m, mirror, score: tr.score, ok: tr.ok, fast: tr.fast };
            if (tr.ok) {
              failed.delete(m.id);
              if (!good.some((g) => g.m === m && g.mirror === mirror)) good.push(Object.assign(cand, { flow: flow(prev, it.ends, boundary) + jumpBonus(prev, it.ends, lv), join: accentPull ? joinOf(prev, it.ends) : null }));
              break;
            }
            if (!best || tr.score > best.score + 1e-9) best = cand;
          }
        }
        if (good.length) best = wpick(rng, good, (g) => Math.exp(FLOW_SHARPNESS * g.flow) * (para ? share(g.m) * follows(g.m, g.mirror) : 1) * want(g.m) * inRhythm(g.m) * inOrder(g.m) * onAccent(g.m, g.join));
        if (best && best.ok) stats.flow += best.flow;
        // opts.para never waits: a pose on this count instead, and on from there
        if (para && (!best || (!best.ok && best.fast)) && fragment(1)) continue;
        // nothing fits before the poses: wait for them
        if (!best && limit < rem) { steps.push({ rest: limit }); pos += limit; tail = extend(tail, { rest: limit }); lastId = null; continue; }
        if (!best) { steps.push({ rest: rem }); pos = end; prev = null; tail = extend(tail, { rest: rem }); break; }
        // too fast to get there: wait a count, so the hands have more time (once in a row)
        if (!best.ok && best.fast && !waited && limit >= 2 * S) { steps.push({ rest: S }); pos += S; waited = true; lastId = null; tail = extend(tail, { rest: S }); continue; }
        waited = false;
        stats.moves++;
        if (!best.ok) stats.compromise++;
        place(best.m, best.mirror);
        // "then the same on the other side": a lopsided move is answered by its mirror as
        // set (answerP); of the others a 2-count move always, a 4-count move sometimes
        const lop = lopsided(info(best.m.id, best.mirror, S, Z).hands);
        const answer = room - pos >= best.m.beats * S && (lop ? wantAnswer : para ? rng() < PARA_TWICE : best.m.beats <= 2 || rng() < ANSWER_4);
        if (lop) stats.lopsided++;
        if (answer) {
          const it = info(best.m.id, !best.mirror, S, Z);
          if (it.ok && check(prev, tail, sized({ move: best.m.id, mirror: !best.mirror }, S, Z), it.ends, at0 + pos).ok && !dullNow([sized({ move: best.m.id, mirror: !best.mirror }, S, Z)])) { place(best.m, !best.mirror); lastId = best.m.id; if (lop) stats.answered++; }
        }
      }
      // these steps once more from here (mirror: with the hands changed), or nothing (false) if
      // one of them cannot follow the one before
      function again(list, mirror) {
        if (list.some((st, i) => st.body || (st.rest && !i))) return false;
        let p = prev, tl = tail, at = at0 + pos;
        const put = mirror ? flipCombo(list) : list.map((st) => Object.assign({}, st));
        if (dullNow(put)) return false;
        for (const st of put) {
          if (st.rest) { tl = extend(tl, st); at += st.rest; continue; }
          const e = trimmedEnds(D.expandPhrase({ steps: [st] }));
          if ((st.move && !info(st.move, !!st.mirror, st.stretch || 1, st.size || 1).ok) || !check(p, tl, st, e, at).ok) return false;
          p = mergeLast(p, lastOf(e, at)); if (st.pose) p = asHit(p);
          tl = extend(tl, st); at += beatsOf(st);
        }
        for (const st of put) { steps.push(st); if (st.move) { handUse[level][info(st.move, !!st.mirror, st.stretch || 1, st.size || 1).hands] += beatsOf(st); used[st.move] = (used[st.move] || 0) + 1; } }
        prev = p; tail = tl; pos = at - at0; lastId = null; stats.echo = (stats.echo || 0) + 1;
        return true;
      }
      // the three poses around a sound between two counts (see OFFBEAT_CHANCE), from here: the
      // middle one lower than the hands before it for a low sound, far from them for a high one
      function offbeat(o) {
        const bonus = (j) => 2 * Math.max(-1, Math.min(1.5, o.low ? j.drop : j.dist));
        if (!placePoses(o.beats.map((beats, i) => ({ beats, bonus: i === o.on ? bonus : null })))) return false;
        stats.offbeat++;
        return true;
      }
      // poses hit one after the other from here, each held for its beats: list of { beats, big (a
      // set pose), bonus (of joinOf(), added to how well it flows) } or { rest }. None is placed
      // (false) if no row of them keeps the rules.
      function placePoses(list) {
        const flip = (names) => names.filter((id) => D.poseIndex[id].level <= cap && kimeOk(id)).flatMap((id) => (poseSym(id) ? [{ pose: id }] : [{ pose: id }, { pose: id, mirror: true }]));
        const small = flip(FRAG_POSES[1].concat(level >= 1 ? FRAG_POSES[2] : [])), big = flip(KIME_POSES[Math.min(2, Math.max(1, level))]);
        for (let tries = 0; tries < 6; tries++) {
          let p = prev, tl = tail, at = at0 + pos;
          const put = [];
          for (const it of list) {
            if (it.rest) { put.push({ rest: it.rest }); tl = extend(tl, it); at += it.rest; continue; }
            const good = [];
            for (const a of it.names ? flip(it.names) : it.big ? big : small) {
              if (put.some((x) => x.pose === a.pose)) continue;
              const st = Object.assign({ beats: it.beats }, it.names ? {} : { accent: true }, a), e = trimmedEnds(D.expandPhrase({ steps: [st] }));
              if (!check(p, tl, st, e, at).ok) continue;
              good.push({ st, e, w: Math.exp(FLOW_SHARPNESS * flow(p, e, false) + (it.bonus ? it.bonus(joinOf(p, e)) : 0)) * poseAgain(a.pose) * wantPose(a.pose, level) * (it.names ? paraPose(a.pose) : 1) });
            }
            const g = wpick(rng, good, (x) => x.w);
            if (!g) break;
            put.push(g.st); tl = extend(tl, g.st);
            p = asHit(mergeLast(p, lastOf(g.e, at))); at += it.beats;
          }
          if (put.length < list.length) continue;
          for (const st of put) { steps.push(st); if (st.pose) handUse[level][poseSym(st.pose) ? 'sym' : 'asym'] += st.beats; }
          prev = p; tail = tl; pos = at - at0; lastId = null;
          return true;
        }
        return false;
      }
      // the poses around a gap in the music (see stopPlaces); fewer if they do not fit, else a rest
      function holdStill(o) {
        const n = o.to - o.from, hold = o.list.findIndex((it) => it.big);
        const alone = hold >= 0 && [{ rest: o.list.slice(0, hold).reduce((x, it) => x + (it.rest || it.beats), 0) }, { beats: o.list.slice(hold).reduce((x, it) => x + (it.rest || it.beats), 0), big: true }].filter((it) => it.rest !== 0);
        if (placePoses(o.list) || (alone && placePoses(alone))) return;
        steps.push({ rest: n }); pos += n; tail = extend(tail, { rest: n }); lastId = null;
      }
      // n one-count poses from here (each a count long at this stretch), none twice; for a
      // build-up each higher than the last, starting at the chest or below. Returns how many
      // were placed (the rest of the counts go back to the moves).
      function fragment(n) {
        const names = FRAG_POSES[1].concat(level >= 2 ? FRAG_POSES[2] : []).filter((id) => D.poseIndex[id].level <= cap && kimeOk(id));
        const opts2 = names.flatMap((id) => (poseSym(id) ? [{ pose: id }] : [{ pose: id }, { pose: id, mirror: true }]));
        const seen = new Set();
        let lastY = build ? -Infinity : null, placed = 0;
        for (let c = 0; c < n; c++) {
          const good = [];
          for (const o of opts2) {
            if (seen.has(o.pose)) continue;
            const y = poseY(o.pose);
            if (build && (y < lastY + 0.2 || (c === 0 && y > 0.1))) continue;
            const st = Object.assign({ beats: kimeLen }, o);
            const e = trimmedEnds(D.expandPhrase({ steps: [st] }));
            if (!check(prev, tail, st, e, at0 + pos).ok) continue;
            good.push({ st, e, y, flow: flow(prev, e, false) });
          }
          const g = wpick(rng, good, (x) => Math.exp(FLOW_SHARPNESS * x.flow) * poseAgain(x.st.pose) * wantPose(x.st.pose, level) * paraPose(x.st.pose, steps[steps.length - 1]) * nextFit(lastDone(), x.st));
          if (!g) break;
          steps.push(g.st); tail = extend(tail, g.st);
          prev = asHit(mergeLast(prev, lastOf(g.e, at0 + pos)));
          pos += kimeLen; seen.add(g.st.pose); lastY = g.y; placed++;
          handUse[level][poseSym(g.st.pose) ? 'sym' : 'asym'] += kimeLen;
        }
        lastId = null;
        return placed;
      }
      if (kime && pos === end) {
        // the set: a two-hand pose on the last count, one that the hands can reach from here.
        // From its start: the start on the count before (the two counts kept for it). If no
        // pose can be hit that way, a count of rest and the pose alone.
        const all = KIME_POSES[Math.min(2, Math.max(1, level))].filter((id) => D.poseIndex[id].level <= cap && wantPose(id, level) > 0);
        const tryKime = (names, make, wait) => {
          for (let tries = 0; tries < 3 && names.length; tries++) {
            const own = para ? names.filter((x) => paraPart.moves[x]) : [];
            const id = names.splice(wanted || para ? names.indexOf(wpick(rng, own.length ? own : names, (x) => wantPose(x, level) * paraPose(x, steps[steps.length - 1]) * nextFit(lastOn(steps), { pose: x }))) : Math.floor(rng() * names.length), 1)[0];
            const st = make(id);
            const e = trimmedEnds(D.expandPhrase({ steps: [st] }));
            const from = wait ? extend(tail, { rest: wait }) : tail;
            if (!check(prev, from, st, e, at0 + pos + wait).ok) continue;
            if (wait) { steps.push({ rest: wait }); tail = from; pos += wait; }
            steps.push(st); tail = extend(tail, st);
            prev = asHit(mergeLast(prev, lastOf(e, at0 + pos)));
            pos += beatsOf(st); stats.kime++;
            return true;
          }
          return false;
        };
        const plain = (id) => ({ pose: id, beats: kimeLen });
        if (kimePrep) {
          if (tryKime(all.filter((id) => kimeOk(id, true)), (id) => ({ pose: id, prep: true, beats: 2 * kimeLen }), 0)) stats.kimePrep++;
          else tryKime(all.filter((id) => kimeOk(id)), plain, kimeLen);
        } else tryKime(all.filter((id) => kimeOk(id)), plain, 0);
      }
      while (para && pos < restAt && fragment(1)) { /* a pose on each count left over */ }
      if (pos < len) {
        // back to the ready pose, unless the hands are already there (a same-spot repeat);
        // after a build-up, nothing (the gap before the loud part)
        const pose = { pose: 'neutral', beats: len - pos };
        const ready = trimmedEnds(D.expandPhrase({ steps: [pose] }));
        const tr = prev && check(prev, tail, pose, ready, at0 + pos);
        if ((build && fragged) || (tr && (tr.sameSpot || tr.fast))) steps.push({ rest: len - pos });
        else { steps.push(pose); prev = asHit(mergeLast(prev, lastOf(ready, at0 + pos))); }
        pos = len;
      }
      return { steps, prev, stepped: stepped && steps.some((st) => st.body), build: build && fragged };
    }
    // A combination for a phrase starting at at0, or null: one whose moves are all in use and
    // within the level, that suits the strength, that the hands can get to from where they are
    // and that keeps the rules inside at this speed. Returns { id, name, steps } (not sized).
    const comboUsed = {};
    const LEAN_FLIP = { right: 'left', left: 'right' };
    const flipCombo = (steps) => steps.map((st) => (st.rest ? st : Object.assign({}, st, { mirror: !st.mirror }, st.lean ? { lean: LEAN_FLIP[st.lean] } : {})));
    const comboFit = new Map();
    const meanSource = (c) => { const w = c.steps.filter((st) => st.pose).map((st) => genre.source[D.poseIndex[st.pose].source]).map((v) => (v != null ? v : 1)); return w.length ? w.reduce((n, v) => n + v, 0) / w.length : 1; };
    // what is asked for (opts.prefer), the mean over the counts of a combination, squared: moves are
    // weighed twice
    function comboWant(c, level) {
      if (!wants[level]) return 1;
      let n = 0, sum = 0;
      for (const st of c.steps) {
        if (!st.move && !st.pose) continue;
        const b = beatsOf(st);
        n += b; sum += b * wantOf(st.move ? D.moveIndex[st.move] : D.poseIndex[st.pose], level);
      }
      return n ? Math.pow(sum / n, 2) : 1;
    }
    function pickCombo(level, at0, prev, tail, rhythm, accents, past) {
      if (phraseRest || freq.combo <= 0 || rng() >= Math.min(0.9, COMBO_CHANCE[level] * freq.combo / 5)) return null;
      const S = stretchOf(level), Z = sizeOf(level);
      const wallsIn = opts.walls && wallsK > 0 && canStep && difficulty !== 'Easy';
      const usable = (c) => c.level <= cap && c.steps.every((st) => {
        if (st.body || st.lean) { if (!wallsIn) return false; }
        if (st.pose && wantPose(st.pose, level) <= 0) return false;
        if (!st.move) return styled(st);
        const m = D.moveIndex[st.move];
        return !off.has(m.id) && !EXCLUDE.has(m.id) && inTempo(m, S) && wantOf(m, level) > 0 && m.level <= cap && freqOf(m) > 0 && (oneK > 0 || info(m.id, false).hands !== 'one');
      });
      const good = [];
      for (const c of D.combos) {
        if (!usable(c)) continue;
        for (const mirror of [false, true]) {
          const steps = mirror ? flipCombo(c.steps) : c.steps, key = `${c.id}${mirror ? '~' : ''}${S}/${Z}`;
          if (!comboFit.has(key)) {
            const m = L.measure(D.expandPhrase({ steps: steps.map((st) => sized(st, S, Z)) }), scale, danceBpm);
            comboFit.set(key, !m.head && !m.gap && !m.eye && m.turns <= L.MAX_TURNS && m.vmax <= maxHandSpeed);
          }
          if (!comboFit.get(key)) continue;
          let p = prev, tl = tail, at = at0, ok = true, first = null;
          for (const raw of steps) {
            const st = sized(raw, S, Z);
            if (st.rest) { at += st.rest; tl = extend(tl, st); continue; }
            const ends = trimmedEnds(D.expandPhrase({ steps: [st] })), tr = p && check(p, tl, st, ends, at);
            // the joins inside were chosen by hand (a small move between two parts is fine)
            if (tr && (first ? tr.sameSpot || tr.fast : !tr.ok)) { ok = false; break; }
            if (!first) first = { flow: flow(prev, ends, true) };
            p = mergeLast(p, lastOf(ends, at));
            if (!st.move) p = asHit(p);
            tl = extend(tl, st); at += beatsOf(st);
          }
          if (ok && para && stale(past, steps.map((st) => sized(st, S, Z)))) ok = false;
          if (ok) good.push({ c, steps, flow: first.flow });
        }
      }
      const g = wpick(rng, good, ({ c, flow: f }) => {
        const ms = c.steps.filter((st) => st.move).map((st) => D.moveIndex[st.move]);
        // a combination of poses alone goes by the genre's weight for where the poses come from
        const w = ms.length ? ms.reduce((n, m) => n + freqOf(m) * genreWeight(genre, m) * travelFit(m, level), 0) / ms.length : meanSource(c);
        return (ENERGY_FIT[level][c.energy] || 1) * w * comboWant(c, level) * (para ? paraCombo(c.steps, level) * nextFit(lastOn(past.steps), c.steps[0]) : 1) * Math.exp(0.5 * f) * (rhythm ? grooveFit(rhythm, beatsHit(c.steps.map((st) => sized(st, S)), `combo ${c.id}/${S}`), 0) : 1) * accentFit(accents, notesOf(c.steps.map((st) => sized(st, S)), `combo ${c.id}/${S}`), Math.round(at0 * k * 2)) / (1 + 2 * (comboUsed[c.id] || 0));
      });
      if (!g) return null;
      comboUsed[g.c.id] = (comboUsed[g.c.id] || 0) + 1; stats.combos++;
      return { id: g.c.id, name: g.c.name, steps: g.steps };
    }
    // a set pose must keep clear of the head (it is held at the end of a phrase)
    const kimeCache = new Map();
    // prep: hit from its start (the move from the start to the pose within the hand speed)
    function kimeOk(id, prep = false) {
      if (!styled({ pose: id })) return false;
      const key = id + (prep ? '+' : '');
      if (!kimeCache.has(key)) {
        if (prep && !D.poseIndex[id].prep) kimeCache.set(key, false);
        else {
          const st = prep ? { pose: id, prep: true, beats: 2 } : { pose: id, beats: 1 };
          const m = L.measure(D.expandPhrase({ steps: [st] }), scale, danceBpm);
          kimeCache.set(key, !m.head && !m.gap && !m.eye && (!prep || m.vmax <= maxHandSpeed));
        }
      }
      return kimeCache.get(key);
    }
    // how high a pose holds the hands (body y, the mean of its notes), for build-ups
    const poseYs = new Map();
    function poseY(id) {
      if (!poseYs.has(id)) {
        const ex = D.expandPhrase({ steps: [{ pose: id }] });
        const ys = ['R', 'L', 'B'].flatMap((h) => ex[h].flatMap((tr) => tr.points.map((q) => q[2])));
        poseYs.set(id, ys.reduce((a, b) => a + b, 0) / ys.length);
      }
      return poseYs.get(id);
    }
    // a pose that looks the same mirrored (high V, clap) or not (diagonal, L)
    const poseSyms = new Map();
    function poseSym(id) {
      if (!poseSyms.has(id)) {
        const flat = (m) => JSON.stringify(['R', 'L', 'B'].map((h) => D.expandPhrase({ steps: [{ pose: id, mirror: m }] })[h].map((tr) => tr.points)));
        poseSyms.set(id, flat(false) === flat(true));
      }
      return poseSyms.get(id);
    }
    const asHit = (p) => ({ R: p.R && Object.assign({}, p.R, { hit: true }), L: p.L && Object.assign({}, p.L, { hit: true }) });
    function mergeLast(prev, next) {
      return { R: next.R || (prev && prev.R) || null, L: next.L || (prev && prev.L) || null };
    }

    // walls before a loud part: lean / squat with hits, and a hit to come back between walls
    const wallPhrases = [
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }, { pose: 'neutral', beats: 2 }, { body: 'lean_left', mirror: true, beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', mirror: true, beats: 2 }, { pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'squat', beats: 2 }, { pose: 'high_v', beats: 2 }, { pose: 'neutral', beats: 2 }],
      [{ pose: 'neutral', beats: 2 }, { body: 'lean_left', beats: 2 }, { pose: 'high_v', beats: 2 }, { body: 'squat', beats: 2 }],
    ].filter((ph) => ph.every(styled));

    // ---- the whole song -------------------------------------------------------------
    const phrases = [];
    const byStart = new Map();
    // compromise: no move met the distance / speed rule; flow: sum of the chosen moves' flow();
    // kime: phrases ending on a set; pairs: phrases keeping the first half of the one before;
    // hooks: loud parts opening with the first loud phrase
    // frag: phrases whose second half is one-count poses; build: build-ups before a loud part
    // combos: phrases danced as a combination
    // silenced: steps that fell on silence and became rests (see silenceCut)
    const stats = { moves: 0, compromise: 0, flow: 0, kime: 0, kimePrep: 0, pairs: 0, hooks: 0, frag: 0, build: 0, silenced: 0, lopsided: 0, answered: 0, combos: 0, offbeat: 0, stops: 0 };
    let prev = null, tail = [], sinceWall = 99, started = false, danced = 0;   // no walls in the first two phrases
    let canStep = false;                          // a step unit may go in the next phrase
    const wallsK = freq.walls / 5;
    // the chorus hook: the first loud phrase built; a later loud part opens with it
    let hook = null;
    // No dancing in silence (as in the PowerBeats tool): a phrase is a rest when more than half
    // of it is silent, but a shorter silence inside it (the song stopping before the phrase
    // ends, a break) was danced through. Now a step whose counts reach a silent beat (or the
    // end of the song) gives way to a rest of its length. A pose needs only the counts it is
    // hit on to sound; it may be held into the silence.
    const silentBeat = (b) => b > endBeat || b >= song.beats || !!song.silent[Math.floor(b)];
    function countSilent(u) {                    // u: a count (units from the song's beat 0)
      const b0 = u * k;
      for (let b = Math.floor(b0 + 1e-6); b < b0 + k - 1e-6; b++) if (silentBeat(b)) return true;
      return false;
    }
    // the counts a step is hit on, from its start: up to its last hit (some moves hit the
    // count after their end, a rail's end hit)
    const hitCache = new Map();
    function hitCounts(st) {
      if (st.rest) return 0;
      if (st.pose) return st.prep ? beatsOf(st) / 2 + 1 : 1;
      const key = `${st.move || st.body}/${st.stretch || 1}/${st.beats || ''}`;
      if (!hitCache.has(key)) {
        const ex = D.expandPhrase({ steps: [Object.assign({}, st, { mirror: false, size: 1 }), { rest: 8 }] });
        let last = 0;
        for (const h of ['R', 'L', 'B']) for (const tr of ex[h]) for (const pt of tr.points) last = Math.max(last, pt[0]);
        hitCache.set(key, Math.max(beatsOf(st), Math.floor(last + 1e-6) + 1));
      }
      return hitCache.get(key);
    }
    // steps from count at0 -> { steps, cut (steps turned to rests) }
    function silenceCut(steps, at0) {
      const out = [];
      let at = at0, cut = 0;
      for (const st of steps) {
        const len = beatsOf(st), h = hitCounts(st);
        let silent = false;
        for (let u = Math.floor(at + 1e-6); u < at + h - 1e-6 && !silent; u++) silent = countSilent(u);
        if (silent) {
          cut++;
          const last = out[out.length - 1];
          if (last && last.rest) out[out.length - 1] = { rest: last.rest + len }; else out.push({ rest: len });
        } else out.push(st);
        at += len;
      }
      return { steps: cut ? out : steps, cut };
    }
    // the first half of a built phrase, as its steps (null when it does not end on a step boundary
    // at half the phrase, or holds a step unit)
    function firstHalf(steps) {
      const out = [];
      let n = 0;
      for (const st of steps) { if (n >= LEN / 2) break; out.push(st); n += beatsOf(st); }
      return n === LEN / 2 && !out.some((st, i) => st.body || (st.rest && !(para && i)) || st.accent) ? out : null;
    }
    // where each phrase is in its four (see PAIR_CHANCE): counted from the start of the song or
    // where the level or the part of the song changes (a rest or a link starts over)
    let groupPos = 0, rhythm = null;          // rhythm: the main one of the part being danced
    // opts.para: the shape of the four phrases being danced (PARA_FORMS), and for the one at slot i
    // the phrase it takes up again: { src, whole }, or null for a new one
    let form = null;
    function formOf(i) {
      const p = groupPos % 4, c = form && form[p], q = p && c ? form.slice(0, p).toUpperCase().lastIndexOf(c.toUpperCase()) : -1;
      const src = q >= 0 ? phrases[phrases.length - (p - q)] : null, sl = slots[i];
      if (!src || !(src.kind === 'move' || src.kind === 'copy') || src.level !== sl.level || (sl.auto != null && src.danced !== sl.level) || src.beats !== sl.len / k || src.still || src.silenced) return null;
      return { src, whole: c === c.toUpperCase() };
    }
    // opts.para: something else to open with, where the first step of a repeat cannot be reached:
    // a move or one or two poses as long as it, that join the hands before and the next step
    function paraOpen(first, after, prev, tail, at0, level, past) {
      const next = after[0], before = lastOn(past.steps);
      const S = first.stretch || 1, Z = first.size || 1, n = beatsOf(first), tries = [];
      const poses = [1, 2].flatMap((l) => (l === 1 || level === 2 ? FRAG_POSES[l] : [])).filter((id) => D.poseIndex[id].level <= cap && wantPose(id, level) > 0 && kimeOk(id)).flatMap((id) => (poseSym(id) ? [{ pose: id }] : [{ pose: id }, { pose: id, mirror: true }]));
      for (const m of S === 1 ? pool : poolSlow) if (m.beats * S === n && wantOf(m, level) > 0) for (const mirror of [false, true]) if (info(m.id, mirror, S, Z).ok) tries.push([sized({ move: m.id, mirror }, S, Z)]);
      if (n <= 2 * S) for (const a of poses) { tries.push([Object.assign({ beats: n }, a)]); if (n === 2 * S) for (const b of poses) if (a.pose !== b.pose) tries.push([Object.assign({ beats: S }, a), Object.assign({ beats: S }, b)]); }
      const good = [];
      for (const list of tries) {
        let p = prev, tl = tail, at = at0, f = 0, ok = true, last = null;
        for (const st of list) {
          const e = trimmedEnds(D.expandPhrase({ steps: [st] }));
          if (!check(p, tl, st, e, at).ok) { ok = false; break; }
          f += flow(p, e, false) / list.length;
          p = mergeLast(p, lastOf(e, at)); if (st.pose) p = asHit(p);
          tl = extend(tl, st); at += beatsOf(st);
        }
        if (!ok || joinsLong(past, list.concat(after))) continue;
        if (next && !next.rest) { const tr = check(p, tl, next, trimmedEnds(D.expandPhrase({ steps: [next] })), at); if (tr.fast || tr.sameSpot) continue; }
        good.push({ list, w: Math.exp(FLOW_SHARPNESS * f) * list.reduce((w, st) => { const id = st.move || st.pose, x = w * (paraPart.moves[id] ? PARA_AGAIN : 1) * (st.pose ? paraPose(id, last) : 2) * nextFit(last || before, st); last = st; return x; }, 1) ** (1 / list.length) });
      }
      const g = wpick(rng, good, (x) => x.w);
      return g && g.list;
    }
    const goesOn = (i) => i > 0 && !slots[i - 1].short && !slots[i].part && slots[i - 1].level === slots[i].level && slots[i].level >= 0;
    // the sounds of the part starting at slot i; the loud parts share a rhythm, so also their sounds
    function soundFrom(i) {
      if (!songRhythmPull) return null;
      if (slots[i].level === 2) return barSound(song, slots.filter((s) => s.level === 2));
      let to = i + 1;
      while (to < slots.length && goesOn(to)) to++;
      return barSound(song, slots.slice(i, to));
    }
    slots.forEach((slot, i) => {
      const at0 = slot.start / k;
      const was = slots[i - 1];
      const units = slot.len / k;
      groupPos = goesOn(i) ? groupPos + 1 : 0;
      if (!groupPos && !slot.short && slot.level >= 0) rhythm = pickRhythm(slot.level, rhythm, soundFrom(i));
      if (para && !groupPos && !(was && was.short)) paraPart = { all: 0, moves: {} };
      if (para && groupPos % 4 === 0) { const f = PARA_FORMS[span >= 16 ? 16 : 8]; form = wpick(rng, Object.keys(f), (x) => f[x]); }
      const taken = para && !slot.short && slot.level >= 0 && !repeatAt(slot.start) ? formOf(i) : null;   // not where the repeats are set by hand
      const past = para ? pastOf(phrases.slice(-4).flatMap((p) => p.steps)) : null;
      // danced: the level its steps were made for (those of a repeat may be of another level);
      // tune: the start of the first phrase with this music
      const ph = { start: slot.start, beats: units, short: slot.short, level: slot.level, danced: slot.level, tune: slot.start, kind: 'move', steps: null, copyOf: null, autoLevel: slot.auto != null ? slot.auto : slot.level,
        accents: slot.level >= 0 ? standouts(song, slot.start * 2, (slot.start + slot.len) * 2) : [] };
      if (slot.level < 0) {
        ph.kind = 'rest'; ph.steps = [{ rest: units }]; prev = null; tail = [];
      } else {
        const still = stillCounts(at0, units), sameStops = (a) => String(a.still || '') === String(still || '');
        if (still) ph.still = still;
        const bar = slot.start / 4;
        const lag = song.lag && bar < song.lag.length ? song.lag[bar] : 0;
        const rep = repeatAt(slot.start);
        let src = rep ? (rep.of == null ? null : byStart.get(slot.start - (rep.from - rep.of)) || null)
          : lag > 0 ? byStart.get(slot.start - 4 * lag) : null;
        if (src && !rep) ph.tune = src.tune;
        // A level set by hand is danced at that level, also where the music comes again: not with the
        // steps of a louder or quieter part, but with those of the last time this music was danced
        // at this level, or with new ones.
        if (src && !rep && slot.auto != null && src.danced !== slot.level) {
          src = phrases.slice().reverse().find((q) => q.tune === ph.tune && q.danced === slot.level && q.beats === units) || null;
        }
        if (rep) ph.repeatSet = rep.of == null ? 'none' : 'copy';
        const next = slots[i + 1];
        const before = phrases[phrases.length - 1];
        // a chorus marked by hand starts; the hook belongs to the marked ones, if there are any
        const opens = !!slot.chorus && slot.level === 2 && (!was || was.chorus !== slot.chorus);
        const hooky = !slot.short && slot.level === 2 && (!anyChorus || !!slot.chorus);
        if (src && !(opens && hook && !rep && !slot.short && sameStops(hook)) && src.kind !== 'rest' && src.beats === units && (rep || (sameStops(src) && sameWants(src.level, slot.level) && !(para && dull(past.counts, countsOf(src.full || src.steps)))))) {
          // the same part of the song comes again: dance it the same way
          ph.kind = 'copy'; ph.copyOf = src.start; ph.steps = src.full || src.steps; ph.wall = src.wall;
        } else if (hook && sameStops(hook) && !slot.short && slot.level === 2 && (opens || !(before && before.level === 2)) && !(rep && rep.of == null)) {
          // a loud part starts: open with the chorus hook (the first loud phrase)
          ph.kind = 'copy'; ph.copyOf = hook.start; ph.steps = hook.full || hook.steps; ph.wall = hook.wall; ph.hook = true;
          stats.hooks++;
        } else if (taken && taken.whole && !still && !stale(past, taken.src.steps)) {
          // "once more": the same again, or with the hands changed if they cannot get to its start
          const steps = taken.src.steps, fits = (list) => { const st = list[0]; if (!prev || st.rest) return !st.rest; const tr = check(prev, tail, st, trimmedEnds(D.expandPhrase({ steps: [st] })), at0); return !(tr.fast || tr.sameSpot); };
          ph.kind = 'copy'; ph.copyOf = taken.src.start; ph.again = true; ph.wall = taken.src.wall; stats.again = (stats.again || 0) + 1;
          const other = fits(steps) ? null : flipCombo(steps);
          if (other && !other.some((st) => st.body) && fits(other)) { ph.steps = other; ph.flipped = true; } else ph.steps = steps;
        } else if (!para && !slot.short && !still && opts.walls && wallsK > 0 && difficulty !== 'Easy' && danced >= 2 && slot.level <= 1 && next && next.level === 2 && sinceWall >= Math.max(2, Math.round(4 / Math.max(1, wallsK))) && (wallsK >= 1 || rng() < wallsK)) {
          ph.kind = 'wall'; ph.wall = true;
          const fits = wallPhrases.filter((w) => w.every((st) => !st.pose || wantPose(st.pose, slot.level) > 0));
          ph.steps = fits[Math.floor(rng() * fits.length)].map((st) => sized(st, LEN / PHRASE));
        } else {
          // a clear start: the first phrase opens with the ready pose
          let prefix = started ? [] : [{ pose: 'neutral', beats: 2 }], presized = false;
          // once more: the second of two keeps the first half of the phrase before (same level,
          // not itself a pair) and closes it with a set more often; the first of two ends open
          const second = !slot.short && groupPos % 2 === 1;
          const half = !para && second && !still && before && !before.still && before.kind === 'move' && before.pairOf == null && before.level === slot.level && firstHalf(before.steps);
          if (half && rng() < pairChance[slot.level]) { prefix = half; presized = true; ph.pairOf = before.start; stats.pairs++; }
          const part = taken && !still ? firstHalf(taken.src.steps) : null;
          if (part && !stale(past, part)) { prefix = part; presized = true; ph.pairOf = taken.src.start; stats.pairs++; }
          const role = { echo: para, past };
          if (second) role.kime = KIME_CLOSE[slot.level];
          else if (next && next.level === slot.level) role.kime = KIME_OPEN * KIME_CHANCE[slot.level];
          // the build-up before a loud part; the chorus hook
          if (!para && slot.level < 2 && next && next.level === 2 && rng() < BUILD_CHANCE) role.build = true;
          if (!hook && slot.level === 2 && (!anyChorus || slot.chorus)) { role.hook = true; role.kime = 1; }
          // a link: moves only (or the build-up), no set at its end
          if (slot.short) { role.len = units; role.kime = 0; role.hook = false; }
          if (rhythm) { role.rhythm = rhythm; ph.rhythm = rhythm; }
          role.accents = ph.accents;
          role.still = still;
          canStep = !para && !(opens && !hook) && danced >= 2 && sinceWall >= (wallsK >= 1.5 ? 1 : 2);
          const combo = started && !slot.short && ph.pairOf == null && !role.build && !role.hook && !still ? pickCombo(slot.level, at0, prev, tail, rhythm, ph.accents, past) : null;
          if (combo) {
            prefix = combo.steps; ph.combo = combo.id; ph.comboName = combo.name;
            for (const st of prefix) if (st.move) used[st.move] = (used[st.move] || 0) + 1;
          }
          const built = buildPhrase(slot.level, at0, prev, tail, prefix, presized, role);
          ph.steps = built.steps;
          if (built.build) ph.build = true;
          if (built.stepped || built.steps.some((st) => st.body || st.lean)) ph.wall = true;
          if (!hook && hooky && !ph.wall && !still) hook = ph;
        }
        // the first marked chorus dances an earlier part again: that is its hook then
        if (!hook && opens && hooky && ph.kind === 'copy' && !ph.wall && !still) hook = ph;
        if (ph.kind === 'copy') ph.danced = byStart.get(ph.copyOf).danced;
        // silence inside the phrase: those steps become rests (a copy keeps the full steps of
        // its source for the next copy)
        const sc = silenceCut(ph.steps, at0);
        if (sc.cut) {
          ph.full = ph.steps; ph.steps = sc.steps; ph.silenced = sc.cut; stats.silenced += sc.cut;
          ph.wall = ph.steps.some((st) => st.body || st.lean);
        }
      }
      if (slot.level >= 0 && ph.steps.every((st) => st.rest)) {
        ph.kind = 'rest'; ph.danced = -1; ph.steps = [{ rest: units }]; prev = null; tail = [];
      } else if (slot.level >= 0) {
        // the opening step of a wall or repeated phrase was not chosen for where the hands are:
        // if it is a repeat of the same spot or too fast to reach, wait instead
        const first = ph.steps[0];
        if (first && !first.rest && prev) {
          const ends = (st) => trimmedEnds(D.expandPhrase({ steps: [st] }));
          const beats = beatsOf(first);
          const tr = check(prev, tail, first, ends(first), at0);
          // opts.para: a part danced again can also go on too long with what comes before it
          if (tr.sameSpot || tr.fast || (para && joinsLong(past, ph.steps))) {
            let open = [{ rest: beats }];
            if (first.pose && beats >= 2 && !tr.sameSpot) {
              // a pose held two counts: hit it a count later
              const later = { pose: first.pose, beats: beats - 1 };
              if (!check(prev, extend(tail, { rest: 1 }), later, ends(later), at0 + 1).fast) open = [{ rest: 1 }, later];
            }
            const own = para && paraOpen(first, ph.steps.slice(1), prev, tail, at0, slot.level, past);
            ph.steps = (own || open).concat(ph.steps.slice(1));
          }
        }
        // opts.para: still too long with a rest there, or the part starts with a rest: rest on until
        // it is not
        for (let i = 0; para && i < ph.steps.length && joinsLong(past, ph.steps); i++) {
          if (PM.overrun(past.units, unitsOf(ph.steps)) || unitsOf([ph.steps[i]]).some(PM.turning)) ph.steps = ph.steps.map((st, x) => (x === i ? { rest: beatsOf(st) } : st));
        }
        prev = mergeLast(prev, lastOf(trimmedEnds(D.expandPhrase({ steps: ph.steps })), at0));
        if (ph.steps[ph.steps.length - 1].pose) prev = asHit(prev);
        for (const st of ph.steps) tail = extend(tail, st);
        started = true; danced++;
        sinceWall = ph.wall ? 0 : sinceWall + 1;
      }
      if (para && slot.level >= 0) { countNext(past.steps, ph.steps); paraAdd(paraUse[slot.level], ph.steps); paraAdd(paraPart, ph.steps); }
      phrases.push(ph);
      byStart.set(slot.start, ph);
    });
    // drop trailing rests, and the walls of a last phrase (the map must end with a note)
    while (phrases.length && phrases[phrases.length - 1].kind === 'rest') phrases.pop();

    const u0 = phrases.length ? phrases[0].start / k : start / k;   // where the item starts (units)
    // every step in order with where it starts (units from the song's beat 0);
    // pi / si: its phrase and its index there (-1 for the rests between phrases)
    function flatten() {
      const out = [];
      let cursor = phrases.length ? phrases[0].start : start;
      phrases.forEach((ph, pi) => {
        if (ph.start > cursor) out.push({ st: { rest: (ph.start - cursor) / k }, at: cursor / k, pi: -1, si: -1 });
        let at = ph.start / k;
        ph.steps.forEach((st, si) => { out.push({ st, at, pi, si }); at += beatsOf(st); });
        cursor = ph.start + ph.beats * k;
      });
      return { out, cursor };
    }
    // where the hands are after `before` (steps from the item start), as transition() wants it
    function handsAfter(before) {
      const last = before[before.length - 1];
      if (!before.length || (last.rest && last.rest >= LEN)) return { prev: null, tail: [] };
      let tl = [];
      for (const st of before) tl = extend(tl, st);
      return { prev: lastOf(trimmedEnds(D.expandPhrase({ steps: before })), u0), tail: tl };
    }

    // a clear end: a final pose on the next downbeat, if the song is still playing. The pose
    // is a big one (both arms far out: the "kime"), in an order drawn once per seed, so a
    // swap by hand keeps it unless the hands can no longer reach it in time.
    const finRng = mulberry32((opts.seed || 1) * 104729 + DIFFICULTIES.indexOf(difficulty) * 31 + 7);
    const finales = [];
    const endLevel = phrases.length ? phrases[phrases.length - 1].level : 1;
    for (const left = FINALES.filter((f) => styled(f) && wantPose(f.pose, endLevel) > 0); left.length;) {
      const f = wpick(finRng, left, (x) => x.weight * wantPose(x.pose, endLevel));
      finales.push(f); left.splice(left.indexOf(f), 1);
    }
    // opts.para: the shares danced and the ones aimed at, for the levels of this song
    if (para) {
      const got = { all: 0, moves: {} }, goal = { hands: 0, hit: 0, circle: 0, trace: 0 };
      for (const ph of phrases) {
        if (ph.level < 0) continue;
        const was = got.all;
        paraAdd(got, ph.steps);
        for (const key in goal) goal[key] += (got.all - was) * PARA_SHARE[ph.level][key];
      }
      const n = got.all || 1, of = (x) => (x || 0) / n;
      for (const key in goal) goal[key] /= n;
      stats.para = { got: { hands: of((got.one || 0) + (got.alt || 0)), hit: of(got.hit), circle: of(got.circle), trace: of(got.trace) }, goal };
    }
    const result = { phrases, steps: null, item: null, danceStep: k, danceBpm, stats, settings: { countStep, step, mixed, k, phraseRest, maxHandSpeed, heads } };
    // The song ends before the downbeat after the last phrase: then the end of that phrase gives
    // way to the final pose, on its last count still in the song. Moves are not cut in half:
    // whole steps go, a rest fills up to the pose, and the pose may come a count or two earlier
    // if the hands cannot get there in time. At least half of the phrase is kept. Steps (walls)
    // at the end go too, so the map never ends on a wall. Returns { steps, si, name } or null.
    // the final pose f from its start (2 counts, the start at count t), after the steps
    // `before`, if its start joins them and the move to the pose is within the hand speed
    function prepFinale(before, f, t) {
      if (!D.poseIndex[f.pose].prep || !kimeOk(f.pose, true)) return null;
      const st = { pose: f.pose, mirror: f.mirror, prep: true, beats: 2 };
      const h = handsAfter(before);
      if (h.prev) {
        const tr = check(h.prev, h.tail, st, trimmedEnds(D.expandPhrase({ steps: [st] })), t);
        if (tr.fast || tr.sameSpot) return null;
      }
      return st;
    }
    function finaleInside(out) {
      const pi = phrases.length - 1, ph = phrases[pi];
      if (ph.kind === 'rest') return null;
      const S = stretchOf(ph.level), p0 = ph.start / k, p1 = p0 + ph.beats;
      const last = Math.min(endBeat / k, p1 - 1);
      for (let t = p0 + Math.floor((last - p0) / S) * S; t >= p0 + ph.beats / 2; t -= S) {
        if (countSilent(t)) continue;           // the pose is hit where the song still sounds
        const r = out.findIndex((e) => e.pi === pi && e.at + beatsOf(e.st) > t);
        if (r < 0) return null;
        const kept = out.slice(0, r).map((e) => e.st);
        const gap = t - (r ? out[r - 1].at + beatsOf(out[r - 1].st) : p0);
        if (gap > 0) kept.push({ rest: gap });
        const h = handsAfter(kept);
        const fin = finales.find((f) => {
          if (!h.prev) return true;
          const st = { pose: f.pose, mirror: f.mirror, beats: 1 };
          const tr = check(h.prev, h.tail, st, trimmedEnds(D.expandPhrase({ steps: [st] })), t);
          return !(tr.fast || tr.sameSpot);
        });
        if (fin) {
          const st = { pose: fin.pose, mirror: fin.mirror, beats: 1 };
          // a count of rest or more before it: the hands set at the pose's start on its last count
          if (gap >= 1 && !countSilent(t - 1)) {
            const before = kept.slice(0, -1).concat(gap > 1 ? [{ rest: gap - 1 }] : []);
            const pr = prepFinale(before, fin, t - 1);
            if (pr) return { steps: before.concat([pr]), si: out[r].si, name: stepName(pr) };
          }
          return { steps: kept.concat([st]), si: out[r].si, name: stepName(st) };
        }
      }
      return null;
    }
    // which side a step ends on: +1 right, -1 left, 0 neither (see LEAN_CHANCE). Its last
    // points: one hand at least 0.6 out to a side, the hands on the whole that side (mean x
    // at least 0.35) and neither out the other way.
    function sideOf(st) {
      const ex = D.expandPhrase({ steps: [Object.assign({}, st, { lean: undefined })] });
      const xs = [];
      for (const h of ['R', 'L', 'B']) {
        const pts = ex[h].filter((t) => !t.endHit).flatMap((t) => t.points);
        if (!pts.length) continue;
        const last = pts.reduce((a, b) => (b[0] >= a[0] ? b : a));
        xs.push(last[1]);
        if (h === 'B') xs.push(last[1]);
      }
      if (!xs.length) return { side: 0 };
      const side = Math.sign(xs.reduce((a, b) => a + b, 0));
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      if (!side || Math.max(...xs.map((x) => x * side)) < 0.6 || mean * side < 0.35 || xs.some((x) => x * side < -0.35)) return { side: 0 };
      // would the standing reach pull these notes in?
      let pulled = false;
      if (scale.limits) {
        for (const h of ['R', 'L', 'B']) for (const t of ex[h]) for (const q of t.points) {
          const [gx, gy] = D.toGrid(t, q[1], q[2], scale);
          if (L.armFactor(gx, gy, h, scale.limits) < 0.999) pulled = true;
        }
      }
      return { side, pulled };
    }
    // Repeats danced a little differently (opts.vary). Done when all phrases stand, with draws of
    // its own, so the rest of the map is the same with and without it.
    function varyRepeats() {
      stats.repeats = 0; stats.varied = 0;
      if (!varyK) return;
      const vrng = mulberry32((opts.seed || 1) * 15485863 + DIFFICULTIES.indexOf(difficulty) * 53 + 11);
      const endsOf = (st) => trimmedEnds(D.expandPhrase({ steps: [st] }));
      const stepOk = (st) => {
        if (st.move) return info(st.move, !!st.mirror, st.stretch || 1, st.size || 1).ok;
        const m = L.measure(D.expandPhrase({ steps: [st] }), scale, danceBpm);
        return !m.head && !m.gap && !m.eye;
      };
      // do the steps `changed` (a Set) and the ones after them, up to the next one of each hand,
      // join what comes before?
      function joins(changed) {
        const { out } = flatten();
        let p = null, tl = [], after = '';               // after: the hands not used again yet
        for (const e of out) {
          const st = e.st;
          if (st.rest) { if (st.rest >= LEN) { p = null; tl = []; after = ''; } else tl = extend(tl, st); continue; }
          const ends = endsOf(st), mine = changed.has(st);
          if ((mine || after) && p) {
            const tr = check(p, tl, st, ends, e.at);
            if (mine && st.move ? !tr.ok : tr.fast || tr.sameSpot) return false;
          }
          p = mergeLast(p, lastOf(ends, e.at));
          if (st.pose) p = asHit(p);
          tl = extend(tl, st);
          after = mine ? 'RL' : [...after].filter((h) => !ends.first[h]).join('');
        }
        return true;
      }
      // the phrases take these steps if all of it can be danced; else they keep theirs
      function take(changes, changed) {
        const old = changes.map(([ph]) => ph.steps);
        changes.forEach(([ph, steps]) => { ph.steps = steps; });
        if (joins(changed)) return true;
        changes.forEach(([ph], i) => { ph.steps = old[i]; });
        return false;
      }
      phrases.forEach((ph, pi) => {
        const pair = ph.kind === 'move' && ph.pairOf != null;
        const copy = ph.kind === 'copy' && !ph.hook && ph.repeatSet !== 'copy' && !(hook && ph.copyOf === hook.start);
        if (ph.short || !(pair || copy)) return;
        stats.repeats++;
        if (vrng() >= varyK) return;
        const options = [];
        // the first half of the phrase before, small, so that this one looks bigger
        const first = pair && ph.level < 2 ? phrases[pi - 1] : null;
        if (first && first.start === ph.pairOf && !first.vary && first !== hook) {
          let n = 0;
          const steps = first.steps.map((st) => {
            const here = n < LEN / 2;
            n += beatsOf(st);
            return here && !st.rest && !st.body && !st.lean && (st.size || 1) >= 0.9 ? Object.assign({}, st, { size: Math.round((st.size || 1) * VARY_SMALL * 100) / 100 }) : st;
          });
          const changed = steps.filter((st, i) => st !== first.steps[i]);
          if (changed.length && changed.every(stepOk)) options.push({ kind: 'grow', steps, changed, w: VARY_WEIGHT.grow });
        }
        // one move, with the answer of the other hand if it has one
        let at = 0;
        ph.steps.forEach((st, i) => {
          const from = at, next = ph.steps[i + 1], was = ph.steps[i - 1];
          at += beatsOf(st);
          if (!st.move || st.lean || !D.variants[st.move] || (pair && from >= LEN / 2)) return;
          const answers = (a, b) => a && b && a.move === b.move && !!a.mirror !== !!b.mirror;
          for (const [kind, id] of Object.entries(D.variants[st.move])) {
            // one side then both hands; the other changes for both sides alike
            if (kind === 'both' ? answers(st, next) : answers(was, st)) continue;
            const n = kind !== 'both' && answers(st, next) ? 2 : 1;
            if (n === 2 && next.lean) continue;
            const steps = ph.steps.slice(), changed = steps.slice(i, i + n).map((x) => Object.assign({}, x, { move: id }));
            steps.splice(i, n, ...changed);
            const w = VARY_WEIGHT[kind] * wantOf(D.moveIndex[id], ph.level);
            if (w > 0 && changed.every(stepOk)) options.push({ kind, steps, changed, w });
          }
        });
        while (options.length) {
          // the kind first: most moves can go backwards, few can be danced with both hands
          const o = wpick(vrng, options, (x) => x.w / options.filter((y) => y.kind === x.kind).length);
          options.splice(options.indexOf(o), 1);
          if (o.kind === 'grow') {
            const old = first.steps;
            if (!take([[first, o.steps]], new Set(o.changed))) continue;
            first.vary = 'small';
            // danced the same way where that part of the song comes again
            for (const x of phrases) if (x.steps === old && take([[x, o.steps]], new Set(o.changed))) x.vary = 'small';
          } else if (!take([[ph, o.steps]], new Set(o.changed))) continue;
          ph.vary = o.kind; stats.varied++;
          break;
        }
      });
    }
    function leanWalls() {
      stats.lean = 0;
      const chance = (LEAN_CHANCE[difficulty] || 0) * (freq.walls / 5);
      if (!opts.walls || chance <= 0) return;
      const { out } = flatten();
      const lastAt = out.length ? out[out.length - 1].at : 0;
      // the walls there already, in units: body steps (step units, wall phrases) and the leans of combinations
      const walls = [];
      for (const e of out) if (e.st.body || e.st.lean) walls.push(e.at);
      const gap = LEAN_GAP * LEN / PHRASE;            // counts -> units
      const near = (at) => walls.some((w) => Math.abs(w - at) < gap);
      // two walls of the same kind with no hit between them (a rest there), see DanceLayout.checkWalls
      const steps = out.map((e) => e.st);
      const unhit = () => {
        const ex = D.expandPhrase({ steps }), hits = ['R', 'L', 'B'].flatMap((h) => ex[h].map((t) => t.points[0][0]));
        const ws = ex.walls.sort((a, b) => a.beat - b.beat);
        return ws.some((w, i) => i && w.wall === ws[i - 1].wall && !hits.some((t) => t > ws[i - 1].beat && t < w.beat));
      };
      for (const e of out) {
        const st = e.st, ph = phrases[e.pi];
        if (e.pi < 0 || !ph || ph.kind === 'rest' || ph.kind === 'wall' || st.lean || st.rest || st.body) continue;
        const lastOfPhrase = e.si === ph.steps.length - 1;
        if (!st.pose && !(st.move && lastOfPhrase)) continue;
        // a repeated phrase shares its steps with the one it repeats (danced the same way), so
        // the step leans in every place it is danced: all of them must be clear of other walls
        const ats = out.filter((x) => x.st === st).map((x) => x.at);
        if (ats.some((at) => at >= lastAt || near(at))) continue;   // the map ends with a note, not a wall
        const sd = sideOf(st);
        if (!sd.side) continue;
        if (rng() >= Math.min(0.9, chance * (sd.pulled ? 2 : 1))) continue;
        st.lean = sd.side > 0 ? 'right' : 'left';
        if (unhit()) { delete st.lean; continue; }
        walls.push(...ats); stats.lean++;
      }
    }
    function assemble(first) {
      const { out, cursor } = flatten();
      let steps = out.map((e) => e.st);
      result.finale = null; result.finaleCut = null;
      // the downbeat after the last phrase is past the song, or silent (the song stopped
      // inside the last phrase): the pose goes inside it
      if (opts.finale === false || !finales.length) { /* no set pose at the end: the song ends on the last phrase */ }
      else if (phrases.length && (cursor > endBeat || countSilent(cursor / k))) {
        const f = finaleInside(out);
        if (f) { steps = f.steps; result.finale = f.name; result.finaleCut = { pi: phrases.length - 1, si: f.si }; }
      } else if (phrases.length) {
        // where the hands are after the last step (not the composer's running state: rest
        // phrases at the end, dropped above, reset it and let any pose through)
        const h = handsAfter(steps);
        const joins = h.prev && phrases[phrases.length - 1].kind !== 'rest';
        const fits = (f) => {
          if (!joins) return true;
          const st = { pose: f.pose, mirror: f.mirror, beats: 1 };
          const tr = check(h.prev, h.tail, st, trimmedEnds(D.expandPhrase({ steps: [st] })), cursor / k);
          return !(tr.fast || tr.sameSpot);
        };
        const fin = finales.find(fits);
        // none in time: the first one a count later, from its start if the hands can get there
        if (fin) steps.push({ pose: fin.pose, mirror: fin.mirror, beats: 1 });
        else if (cursor + k <= endBeat && !countSilent(cursor / k + 1)) {
          const pr = prepFinale(steps, finales[0], cursor / k);
          steps.push(...(pr ? [pr] : [{ rest: 1 }, { pose: finales[0].pose, mirror: finales[0].mirror, beats: 1 }]));
        }
        result.finale = steps[steps.length - 1].pose ? stepName(steps[steps.length - 1]) : null;
        // the song ends on that very beat and no pose can be reached by then: inside the last phrase
        if (!fin && !result.finale) {
          const f = finaleInside(out);
          if (f) { steps = f.steps; result.finale = f.name; result.finaleCut = { pi: phrases.length - 1, si: f.si }; }
        }
      }
      const ex = D.expandPhrase({ steps });
      result.steps = steps;
      // how many times each move is used (a move answered by its mirror counts twice)
      result.counts = {};
      for (const st of steps) if (st.move) { const id = D.moveIndex[st.move].of || st.move; result.counts[id] = (result.counts[id] || 0) + 1; }
      result.item = { startBeat: phrases.length ? phrases[0].start : start, ex, walls: ex.walls, beatScale: k, bpm: song.bpm };
      for (const ph of phrases) {
        ph.label = ph.kind === 'rest' ? '休み'
          : ph.kind === 'wall' ? '壁'
          : ph.kind === 'copy' ? 'くり返し'
          : LEVEL_NAMES[ph.level];
        ph.moves = ph.steps.filter((st) => st.move || st.body || st.pose).map(stepName);
      }
    }
    varyRepeats();
    leanWalls();
    assemble(true);
    stats.usable = pool.length; stats.available = pool0.length; stats.levelCap = cap;
    stats.quietLifted = quietLifted; stats.quietDb = quietDb; stats.levelEdits = levelEdits;
    // how the phrases sit on the song: its clear edges, and how many of them start a phrase
    if (edges && phrases.length) {
      const z = phrases[phrases.length - 1], clear = [];
      for (let b = phrases[0].start + 4; b < z.start + z.beats * k; b += 4) if (edgeAt(b) >= PART_EDGE) clear.push(b);
      stats.edges = clear.length; stats.edgeHeads = clear.filter((b) => byStart.has(b)).length;
    }
    // the gaps in the music that are held still (one across two phrases counts once)
    const held = phrases.filter((ph) => ph.still);
    for (let i = 0; stopsOn && i < song.stops.length; i++) {
      if (!song.stops[i]) continue;
      let e = i;
      while (song.stops[e]) e++;
      if (held.some((ph) => ph.start * 2 < e && (ph.start + ph.beats * k) * 2 > i)) stats.stops++;
      i = e;
    }
    stats.links = phrases.filter((ph) => ph.short && ph.kind !== 'rest').length;
    stats.quiet = slots.filter((sl) => sl.level === 0).length; stats.slots = slots.filter((sl) => sl.level >= 0).length;
    result.pool = pool.map((m) => m.id);

    // ---- swapping a part by hand ------------------------------------------------------
    // The parts that fit in place of step si of phrase pi: the same length (one move, or a
    // 2-count move answered by its mirror), within the hand speed, and joining the step before
    // and the step after by the same rules as the composer. Returns
    // { length, options: [{ steps, name, ok, why }] } (ok ones first).
    function swapOptions(pi, si) {
      const ph = phrases[pi], cur = ph && ph.steps[si];
      if (!cur || cur.rest || cur.body) return null;
      const len = beatsOf(cur);
      const S = cur.move ? (cur.stretch || 1) : ph.kind === 'wall' ? LEN / PHRASE : stretchOf(ph.level);
      const Z = cur.move ? (cur.size || 1) : 1;
      const { out } = flatten();
      const idx = out.findIndex((e) => e.pi === pi && e.si === si);
      const at = out[idx].at;
      const { prev: p0, tail: t0 } = handsAfter(out.slice(0, idx).map((e) => e.st));
      const next = out.slice(idx + 1).find((e) => !e.st.rest);
      const seqs = [];
      for (const m of S === 1 ? pool : poolSlow) {
        for (const mirror of [false, true]) {
          if (m.beats * S === len) seqs.push([sized({ move: m.id, mirror }, S, Z)]);
          else if (m.beats * S * 2 === len && m.beats <= 2) seqs.push([sized({ move: m.id, mirror }, S, Z), sized({ move: m.id, mirror: !mirror }, S, Z)]);
        }
      }
      const same = (a, b) => a.length === 1 && a[0].move === b.move && !!a[0].mirror === !!b.mirror;
      const options = [];
      for (const seq of seqs) {
        if (same(seq, cur)) continue;
        let prv = p0, tl = t0, pos = at, why = null;
        for (const st of seq) {
          const it = info(st.move, st.mirror, S, Z);
          if (!it.ok) { why = it.turns ? '短い往復が続く' : '手が速すぎる'; break; }
          if (prv && !check(prv, tl, st, it.ends, pos).ok) { why = pos === at ? '前の動きとつながらない' : '左右のつなぎ'; break; }
          prv = mergeLast(prv, lastOf(it.ends, pos)); tl = extend(tl, st); pos += beatsOf(st);
        }
        if (!why && next) {
          const e = trimmedEnds(D.expandPhrase({ steps: [next.st] }));
          if (!check(prv, tl, next.st, e, next.at).ok) why = '次の動きとつながらない';
        }
        const m = D.moveIndex[seq[0].move];
        options.push({ steps: seq, name: m.name + (seq.length > 1 ? '・左右で' : seq[0].mirror ? '・左右逆' : ''), group: m.group, set: m.set || '', ok: !why, why });
      }
      options.sort((a, b) => (b.ok - a.ok) || a.name.localeCompare(b.name, 'ja'));
      return { length: len, current: stepName(cur) + (cur.mirror ? '・左右逆' : ''), options };
    }
    // put `seq` in place of step si of phrase pi. all: also in the repeats of that part of the
    // song (they share the steps); otherwise only here.
    function swap(pi, si, seq, all = true) {
      const ph = phrases[pi];
      if (!ph || !ph.steps[si]) return false;
      if (seq.reduce((n, st) => n + beatsOf(st), 0) !== beatsOf(ph.steps[si])) return false;
      if (!all) ph.steps = ph.steps.slice();
      ph.steps.splice(si, 1, ...seq.map((st) => Object.assign({}, st)));
      assemble(false);
      return true;
    }
    result.swapOptions = swapOptions;
    result.swap = swap;
    return result;
  }

  function stepName(st) {
    const lean = st.lean ? `・体を${st.lean === 'right' ? '右' : '左'}へ` : '';
    if (st.move) return D.moveIndex[st.move].name + lean;
    if (st.body) return D.bodyIndex[st.body].name;
    return D.poseIndex[st.pose].name + (st.prep ? '・起点から' : '') + lean;
  }

  return { compose, PREFER, preferTable, preferWeight, tagShare, GENRES, PARA_OFF, DIFFICULTIES, LEVEL_CAP, EXCLUDE, PHRASE, FAST_BPM, DEFAULTS, MIXED, MIXED_UNIT, AUTO_MIXED, FINALES };
});
