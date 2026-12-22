/*
 * Ideas to choose from (ideas.html): variations of the dictionary's moves danced at another
 * angle, and 8-count combinations of old and new moves. Loaded after dance-dictionary.js.
 * The moves go into DanceDictionary.moveIndex only, not into DanceDictionary.moves, so the
 * main tool never picks them. A chosen idea is moved into dance-dictionary.js by hand.
 * Round 1 (2026-12-22): 12 moves and 9 combinations were adopted (set 'angle' and `combos` in
 * dance-dictionary.js). What is here was passed over and stays as a record; the next ideas go here.
 *
 * moves: as in the dictionary, and
 *   from: the move it comes from; angle: what is different, in a few words
 *   answer: false for a move that already alternates the hands: it is repeated as it is, not
 *     mirrored (mirrored, a hand would hit the spot it just hit)
 * combos: { id, name, energy, level, desc, steps } with steps as in DanceDictionary.expandPhrase
 */
(function (global) {
  'use strict';
  const D = global.DanceDictionary;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const notes = (points) => ({ kind: 'notes', points });
  const rail = (points, interp = 'smooth') => ({ kind: 'rail', interp, points });
  // a closed curve around [cx, cy] as a shape: f(u) = [dx, dy] for u 0..1
  const loop = (cx, cy, beats, steps, f) => ({ kind: 'rail', interp: 'smooth', pivot: [cx, cy],
    points: Array.from({ length: steps + 1 }, (_, i) => { const [x, y] = f(i / steps); return [r3(beats * i / steps), r3(cx + x), r3(cy + y)]; }) });
  const TURN = 2 * Math.PI, DIAG = Math.SQRT1_2;

  const moves = [
    // ---- hits at another angle
    { id: 'idea_l_switch', answer: false, group: 'hit', from: 'alt_up_down', angle: '上と下 → 上と横（直角）', name: 'Lを左右で入れ替える', beats: 4, level: 2, energy: 'high',
      desc: '片手は真横、反対の手は真上。1拍ごとに入れ替える。両腕がいつも直角になる。',
      R: notes([[0, 0.95, 0.2], [1, 0.32, 0.98], [2, 0.95, 0.2], [3, 0.32, 0.98]]),
      L: notes([[0, -0.32, 0.98], [1, -0.95, 0.2], [2, -0.32, 0.98], [3, -0.95, 0.2]]) },

    // ---- lines and circles at another angle
    { id: 'idea_rising_wave', group: 'trace', from: 'arm_wave', angle: '真横へ → 斜め上へ', name: '斜め上へのウェーブ', beats: 4, level: 2, energy: 'mid',
      desc: '両手を腰の前から斜め上へ、3拍かけて1回波打たせながら運ぶ。4拍目は止める。',
      R: rail(Array.from({ length: 9 }, (_, i) => { const u = i / 8, w = 0.17 * Math.sin(TURN * u); return [r3(3 * u), r3(0.15 + 0.62 * u + w), r3(-0.65 + 1.45 * u - w)]; })),
      L: 'mirror' },
    { id: 'idea_growing_pendulum', group: 'trace', from: 'pendulum', angle: '振れる角度が 小 → 大', name: '大きくなる振り子', beats: 4, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、低く小さく右へ振り、戻りは大きく左上まで振り上げる（黄色のレール）。',
      B: [rail([[0, -0.4, -0.4], [0.5, 0, -0.62], [1, 0.4, -0.4]]), rail([[1, 0.4, -0.4], [2, -0.1, -0.68], [3, -0.85, 0.4]])] },
  ];

  const m = (move, mirror) => (mirror ? { move, mirror: true } : { move });
  const combos = [
    { id: 'combo_slash_open', name: '切って、交差から開く', level: 2, energy: 'high',
      desc: '片手で振り下ろした先がそのまま交差の形になり、一気にVへ開く。最後は斜めの決め。',
      steps: [m('chop_down'), m('cross_low_v'), m('punch_down'), { pose: 'diagonal', prep: true, beats: 2 }] },
    { id: 'combo_straight_lines', name: '一直線と直角', level: 2, energy: 'mid',
      desc: '両腕の一直線を回すプロペラから、直角のL、下のVへ。腕の角度だけで見せる。',
      steps: [m('propeller'), { pose: 'l', prep: true, beats: 2 }, { pose: 'low_v', prep: true, beats: 2 }] },
    { id: 'combo_circle_hit', name: '倒した円から真上の決め', level: 2, energy: 'mid',
      desc: '斜めの円を2回まわして勢いをつけ、1拍溜めてから真上で決める。',
      steps: [m('tilt_circle'), m('tilt_circle'), { rest: 1 }, { pose: 'touchdown', prep: true, beats: 2 }, { rest: 1 }] },
  ];

  for (const x of moves) { x.set = 'idea'; x.source = 'original'; x.quality = []; D.moveIndex[x.id] = x; }
  global.DanceIdeas = { moves, combos };
})(typeof window !== 'undefined' ? window : globalThis);
