/*
 * Ideas to look at and choose from (ideas.html): poses, moves and 8-count combinations, with the
 * mannequin. Loaded after dance-dictionary.js. What the player decides stays in the browser and
 * is copied out as text; the dictionary is then changed by hand.
 * New moves go here first, into DanceDictionary.moveIndex only and not into DanceDictionary.moves,
 * so the main tool never picks them until they are adopted.
 *
 * Round 1 (2026-12-22): 12 moves and 9 combinations adopted (set 'angle' and `combos`).
 * Round 2 (2026-12-23): the parts of trial 14 (set 'jdc'), 7 parts found on the web (set 'web')
 *   and the 6 ideas passed over in round 1, all adopted; big_alt_circles passed over (EXCLUDE in
 *   src/composer.js). What was too much like another move: see COMBO_ONLY and TOO_ALIKE in
 *   dance-dictionary.js.
 * Round 3 (2026-12-23): daggers and bow, put right after photos of the real poses: good. The 7
 *   combinations put together from the parts adopted in round 2 are still here to look at; they
 *   are in the dictionary already.
 * Round 4 (2026-12-23): the poses and moves whose arms are stretched right out now
 *   (DanceLayout.oneWay), beside how they were; and 5 poses, 6 moves and 4 combinations after
 *   single figures seen in para para videos (sources: docs/dictionary.md), adopted (set 'web').
 *   Passed over: the forearm held up in turns, and its combination with the bow. All of it is
 *   in the dictionary and still here to look at.
 * Round 5 (2026-12-23): 6 combinations and the pose they need, waiting for a decision. Made from
 *   what the videos have often and our maps hardly (docs/dictionary.md: beside the head, a high V,
 *   a T) and from how real dances go on (docs/movement-theory.md, theory 6: finer first, slower at
 *   the end, a line after a line).
 *
 * Round 6 (2026-12-30): 3 moves after lesson videos, waiting for a decision (docs/dictionary.md:
 *   what the lesson videos had that the dictionary has not).
 *
 * moves: as in the dictionary, and
 *   from: the move it comes from; angle: what is different, in a few words
 *   answer: false for a move that already alternates the hands: it is repeated as it is, not
 *     mirrored (mirrored, a hand would hit the spot it just hit)
 * combos: { id, name, energy, level, desc, steps } with steps as in DanceDictionary.expandPhrase;
 *   fresh: waiting for a decision, listed first (moves too)
 * poses: as in the dictionary
 * review: [{ id, title, items: [{ id, name, desc, steps, answer, before }] }]; before: shown beside
 *   itself as it was before the arms were stretched (limits.stretch 0)
 */
(function (global) {
  'use strict';
  const D = global.DanceDictionary;

  // ideas not in the dictionary yet: poses (DanceDictionary.poseIndex only), moves, combinations
  const poses = [
    { id: 'ears', name: '両手を頭の横', level: 1, R: [0.5, 0.65], L: 'mirror', prep: { R: [0.2, 0], L: 'mirror' },
      desc: '肘を曲げて、両手を頭の左右に構える。コンビネーションの中だけで使う。' },
  ];
  const rail = (points, interp = 'smooth') => ({ kind: 'rail', interp, points });
  const notes = (points) => ({ kind: 'notes', points });
  const moves = [
    { id: 'idea_head_open', fresh: true, answer: false, group: 'trace', from: 'bow_switch', angle: '反対の手が胸の前 → 頭の横', name: '頭に手を添えて、反対を開く', beats: 4, level: 2, energy: 'mid',
      desc: '右手を頭の横に添えて2回軽く弾ませ、その間に左手を胸の前から真横へ開く。2拍ごとに左右を入れ替える。',
      R: [notes([[0, 0.42, 0.62], [1, 0.5, 0.78]]), rail([[2, 0.2, 0.05], [3, 0.95, 0.2]])],
      L: [rail([[0, -0.2, 0.05], [1, -0.95, 0.2]]), notes([[2, -0.42, 0.62], [3, -0.5, 0.78]])] },
    { id: 'idea_gull', fresh: true, answer: false, group: 'trace', from: 'diag_alt_112', angle: '1拍ずつ叩く → 止めずに流す', name: 'カモメ', beats: 4, level: 1, energy: 'low',
      desc: '右手は斜め上、左手は斜め下から、体の外側を通って2拍で入れ替え、2拍で戻る。イントロや静かな所に合う。',
      R: [rail([[0, 0.7, 0.75], [1, 0.95, 0.08], [2, 0.65, -0.6]]), rail([[2, 0.65, -0.6], [3, 0.95, 0.08], [4, 0.7, 0.75]])],
      L: [rail([[0, -0.65, -0.6], [1, -0.95, 0.08], [2, -0.7, 0.75]]), rail([[2, -0.7, 0.75], [3, -0.95, 0.08], [4, -0.65, -0.6]])] },
    { id: 'idea_one_flap', fresh: true, group: 'trace', from: 'jd_elbow_flap', angle: '両手で横へ → 片手で、最後は斜め上へ', name: '片手で2回羽ばたいて伸ばす', beats: 4, level: 2, energy: 'mid',
      desc: '右手を肩の前から外の下へ、1拍ずつ2回羽ばたかせる。4拍目に斜め上へ伸ばす。左手は休み。',
      R: [rail([[0, 0.42, 0.4], [0.5, 0.8, 0.02], [1, 0.42, 0.4], [1.5, 0.8, 0.02], [2, 0.42, 0.4]]), notes([[3, 0.85, 0.8]])] },
  ];
  // round 3 and 4: in the dictionary already. was: the id it was decided under on the page
  const ROUND4 = { k_diag_bow: 'idea_c_stretch', slash_pair: 'idea_c_slash_pair', prayer_claw: 'idea_c_prayer_claw', scoop_punch: 'idea_c_scoop_punch' };
  const ROUND3 = ['ppph_twice', 'circles_turn', 'punch_rush', 'arc_drop', 'cross_burst', 'round_rise', 'lift_drop'];
  const combos = [
    { id: 'idea_c_ears_v_t', fresh: true, name: '頭の横から V、T', level: 1, energy: 'high',
      desc: '頭の横、大きなV と1拍ずつ動き、T で2拍止める。2回目は下に開いて止める。',
      steps: [{ pose: 'ears', beats: 1 }, { pose: 'high_v', beats: 1 }, { pose: 't', beats: 2 }, { pose: 'ears', beats: 1 }, { pose: 'high_v', beats: 1 }, { pose: 'low_v', beats: 2 }] },
    { id: 'idea_c_up_guard', fresh: true, name: '真上から交差、構えて V', level: 1, energy: 'mid',
      desc: '真上、頭の横、胸で交差、横に開く、を1拍ずつ。肩の横で2拍構え、大きなV で2拍止める。',
      steps: [{ pose: 'touchdown', beats: 1 }, { pose: 'ears', beats: 1 }, { move: 'cross_open' }, { pose: 'broken_t', beats: 2 }, { pose: 'high_v', beats: 2 }] },
    { id: 'idea_c_flap_v', fresh: true, name: 'はばたいて、V で止める', level: 1, energy: 'high',
      desc: '頭の横と T を1拍ずつ2回くり返す。大きなV で2拍、肩の横で2拍止める。',
      steps: [{ move: 'jd_elbow_flap' }, { pose: 'high_v', beats: 2 }, { pose: 'broken_t', beats: 2 }] },
    { id: 'idea_c_kazasu_v', fresh: true, name: 'かざして、V、T', level: 2, energy: 'mid',
      desc: '右手、左手の順に、反対側の腰から頭の横へ2拍ずつなぞり上げる。大きなV、T と2拍ずつゆっくり開く。',
      steps: [{ move: 'kazasu' }, { pose: 'high_v', beats: 2 }, { pose: 't', beats: 2 }] },
    { id: 'idea_c_cross_up', fresh: true, name: '胸で重ねて、上へ開く', level: 1, energy: 'mid',
      desc: '右、左と1拍ずつ横に開き、胸で重ねて2拍止める。頭の横、真上と1拍ずつ動き、大きなV で2拍止める。',
      steps: [{ move: 'open_join' }, { pose: 'ears', beats: 1 }, { pose: 'touchdown', beats: 1 }, { pose: 'high_v', beats: 2 }] },
    { id: 'idea_c_three_lines', fresh: true, name: '線を3つつなぐ', level: 2, energy: 'mid',
      desc: '右手、左手の順に、頭の横から下へ1拍ずつ落とす。1拍待ち、両手で下から斜め上へ3拍かけて大きく広げる。',
      steps: [{ move: 'jd_drop_turns' }, { move: 'rising_wave' }] },
    ...D.combos.filter((c) => ROUND4[c.id]).map((c) => Object.assign({}, c, { id: ROUND4[c.id] })),
    ...D.combos.filter((c) => ROUND3.includes(c.id)),
  ];

  for (const x of poses) { x.source = 'parapara'; D.poseIndex[x.id] = x; }
  // before: shown beside itself without the stretching
  const poseItem = (id, before) => { const x = D.poseIndex[id]; return { id: before ? `reach_${id}` : id, name: x.name, desc: x.desc, before, steps: [{ pose: id, prep: true, beats: 2 }] }; };
  const moveItem = (id) => { const x = D.moveIndex[id]; return { id: `reach_${id}`, name: x.name, desc: x.desc, before: true, steps: [{ move: id }] }; };
  const review = [
    { id: 'reach', title: '腕の範囲を見直したもの', items: [...['k', 'l', 'bow', 'punch', 'touchdown'].map((id) => poseItem(id, true)), ...['side_down', 'pendulum', 'throw_diag', 'point_opposite'].map(moveItem)] },
    { id: 'pose', title: '採用済みのポーズ', items: ['diag_bow', 'side_pair', 'up_pair', 'over_front', 'elbow_up'].map((id) => Object.assign(poseItem(id), { id: `idea_${id}` })) },
    { id: 'done', title: '採用済みの動き', items: ['stack_slash', 'slash_up_down', 'prayer_up', 'scoop_over', 'claw_pull', 'elbow_fan'].map((id) => Object.assign(moveItem(id), { id: `idea_${id}`, before: false, answer: ['stack_slash', 'prayer_up', 'claw_pull'].includes(id) ? false : undefined })) },
  ];

  for (const x of moves) { x.set = 'idea'; x.source = 'parapara'; x.quality = []; D.moveIndex[x.id] = x; }
  global.DanceIdeas = { poses, moves, combos, review };
})(typeof window !== 'undefined' ? window : globalThis);
