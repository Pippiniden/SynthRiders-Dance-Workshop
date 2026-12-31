/*
 * Dance dictionary for SynthRiders Dance Workshop.
 *
 * Coordinates are "body coordinates", seen from the player (right hand on the right):
 *   x: 0 = body center, +1 = right arm fully out to the side, -1 = left arm out
 *   y: 0 = chest height, +1 = arm straight up, -1 = arm straight down
 * They are converted to Synth Riders grid units with a scale (see DEFAULT_SCALE / toGrid).
 *
 * Time is in beats from the start of the move.
 *
 * Tracks:
 *   kind "notes": every point is a note the hand hits.
 *   kind "rail":  the first point is the rail head, the rest is the path the hand follows.
 *   interp "smooth" (Catmull-Rom) or "linear" (sharp corners, used for tutting).
 *   pivot [x, y] (optional): the track is a shape (circle, wave, box...). Its position
 *     follows the reach scale, but the shape itself is scaled the same in x and y so
 *     circles stay round.
 * Hands: R = right, L = left, B = both-hands note (Synth Riders' two-hand note).
 * L: "mirror" means the left hand mirrors the right hand.
 * walls (optional, moves): [{ beat, wall }], walls that come during the move.
 * Any move or pose can be mirrored as a whole (swap hands, flip x).
 *
 * Design rules learned from the first Quest playtest (Normal reach):
 *   - every rail ends on a hit note, so the end of a motion is visible;
 *   - no note is repeated at the same spot without a visible motion in between;
 *   - shapes are big enough to read (circles at least ~30 cm radius);
 *   - "start -> finish" hits (thrusts, punches) are the most fun.
 */
(function (global) {
  'use strict';

  const DEG = Math.PI / 180;
  const r3 = (v) => Math.round(v * 1000) / 1000;

  // ---- path helpers -------------------------------------------------------
  // angles in degrees: 0 = outward right, 90 = up, 180 = left, 270 = down
  // dir: +1 = counterclockwise on screen, -1 = clockwise
  function circle({ cx, cy, r, beats, turns = 1, start = 270, dir = 1, t0 = 0, stepsPerTurn = 8 }) {
    const n = Math.max(2, Math.round(stepsPerTurn * turns));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const a = (start + dir * 360 * turns * t) * DEG;
      pts.push([r3(t0 + beats * t), r3(cx + r * Math.cos(a)), r3(cy + r * Math.sin(a))]);
    }
    return pts;
  }

  // figure eight lying on its side, starting at the center
  function figureEight({ cx, cy, w, h, beats, steps = 16 }) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 2 * Math.PI;
      pts.push([r3(beats * i / steps), r3(cx + w * Math.sin(t)), r3(cy + h * Math.sin(t) * Math.cos(t))]);
    }
    return pts;
  }

  // hand travels from x0 to x1 while bobbing up and down
  function wave({ x0, x1, y, amp, beats, cycles = 1, steps = 8 }) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push([r3(beats * t), r3(x0 + (x1 - x0) * t), r3(y + amp * Math.sin(2 * Math.PI * cycles * t))]);
    }
    return pts;
  }

  // a rail whose shape is kept in proportion (see "pivot" above)
  const shape = (points, pivot, interp = 'smooth') => ({ kind: 'rail', interp, points, pivot });
  const rail = (points, interp = 'smooth') => ({ kind: 'rail', interp, points });
  const notes = (points) => ({ kind: 'notes', points });
  // a closed curve around [cx, cy] as a shape: f(u) = [dx, dy] for u 0..1 (tilted circle, tall eight)
  const loop = (cx, cy, beats, steps, f) => shape(Array.from({ length: steps + 1 }, (_, i) => {
    const [x, y] = f(i / steps); return [r3(beats * i / steps), r3(cx + x), r3(cy + y)];
  }), [cx, cy]);
  const TURN = 2 * Math.PI, DIAG = Math.SQRT1_2;
  // romance: point up and out on each of these counts, back to the chest half a count later (k: side)
  const pointAndPull = (hits, k) => hits.flatMap((t) => [[t, 0.8 * k, 0.85], [t + 0.5, 0.3 * k, 0.1]]);
  // a path with sharp corners, as one straight rail per side: every corner is a new
  // rail head, so the player sees where to turn (one long linear rail was hard to read)
  const corners = (points, pivot) => points.slice(1).map((p, i) => shape([points[i], p], pivot, 'linear'));
  // a circle cut at its four quarter points: each quarter is its own rail, so every
  // quarter point is a note. times: the 5 times of the quarter points (start .. back to start)
  function quarterCircle({ cx, cy, r, dir = -1, start = 270, times }) {
    return times.slice(1).map((t1, i) => shape(circle({ cx, cy, r, beats: t1 - times[i], turns: 0.25,
      start: start + dir * 90 * i, dir, t0: times[i], stepsPerTurn: 16 }), [cx, cy]));
  }

  // ---- kinds of dance ----------------------------------------------------
  // source: the kind of dance a pose or move was taken from. also: other kinds it was seen in
  // too (docs/dictionary.md, "ダンスの種類"). A kind can be left out of the maps made by the main
  // tool (compose's offStyles): a pose or move goes when every kind it belongs to is left out.
  const STYLES = {
    parapara: 'パラパラ', cheer: 'チア', wotagei: 'ヲタ芸', dancegame: 'ダンスゲーム', simai: '音ゲー',
    popping: 'ポッピング', locking: 'ロッキング', waacking: 'ワッキング',
    tutting: 'タッティング', poi: 'ポイ', conducting: '指揮', theory: 'タイミング',
  };
  // the kinds of a pose or move; of a combination or phrase, those its moves were taken from
  function stylesOf(x) {
    if (!x.steps) return x.source ? [x.source].concat(x.also || []) : [];
    const own = x.steps.filter((st) => st.move).map((st) => moveIndex[st.move]);
    const parts = own.length ? own : x.steps.filter((st) => st.pose && st.pose !== 'neutral').map((st) => poseIndex[st.pose]);
    return Object.keys(STYLES).filter((k) => parts.some((p) => p.source === k));
  }
  // the ready pose belongs to every kind
  const styleUsed = (x, offStyles) => !offStyles.size || x.id === 'neutral' || !x.source || stylesOf(x).some((k) => !offStyles.has(k));

  // ---- poses (cheer motions) ---------------------------------------------
  // A pose is hit with both hands on one count. Right-lead versions only for
  // asymmetric poses; the left-lead version is the mirror.
  // prep (optional): the start the hands are set at a count before, as cheer sets the hands
  // (most often in front of the chest) before hitting a pose. { R, L } like the pose itself.
  // The hands stay apart there (a yellow note needs them open a beat before, and two notes
  // need a hand's width between them), and it is a clear move away from the pose.
  const poses = [
    { id: 'neutral', name: '構え', source: 'cheer', level: 1,
      desc: '両手を体の前、腰より少し上に置く。フレーズの始まりと休みの形。',
      R: [0.3, -0.35], L: 'mirror' },
    { id: 'high_v', name: 'ハイV', source: 'cheer', also: ['parapara'], level: 1,
      desc: '両腕を斜め上に伸ばしてV字。',
      R: [0.7, 0.9], L: 'mirror', prep: { R: [0.2, 0.0], L: 'mirror' } },
    { id: 'low_v', name: 'ローV', source: 'cheer', also: ['parapara'], level: 1,
      desc: '両腕を斜め下に伸ばして逆V字。',
      R: [0.7, -0.8], L: 'mirror', prep: { R: [0.25, 0.45], L: 'mirror' } },
    { id: 't', name: 'T', source: 'cheer', also: ['parapara'], level: 1,
      desc: '両腕を真横に伸ばす。',
      R: [1.0, 0.25], L: 'mirror', prep: { R: [0.2, 0.0], L: 'mirror' } },
    { id: 'broken_t', name: 'ブロークンT', source: 'cheer', also: ['parapara'], level: 1,
      desc: '肘を曲げ、拳を肩の前に。Tの腕を半分に畳んだ形。',
      R: [0.4, 0.25], L: 'mirror', prep: { R: [0.35, -0.5], L: 'mirror' } },
    { id: 'touchdown', name: 'タッチダウン', source: 'cheer', also: ['parapara'], level: 1,
      desc: '両腕を肩幅より少し外で真上に伸ばす。',
      R: [0.3, 1.0], L: 'mirror', prep: { R: [0.25, 0.05], L: 'mirror' } },
    { id: 'low_touchdown', name: 'ロータッチダウン', source: 'cheer', level: 1,
      desc: '両腕を真下に伸ばす。',
      R: [0.25, -1.0], L: 'mirror', prep: { R: [0.25, 0.45], L: 'mirror' } },
    { id: 'daggers', name: 'ダガー', source: 'cheer', level: 1,
      desc: '肘を曲げて下に向け、両方の拳を肩の前、あごの高さに構える。',
      R: [0.25, 0.4], L: 'mirror', prep: { R: [0.8, 0.25], L: 'mirror' } },
    { id: 'hips', name: '腰に手', source: 'cheer', also: ['parapara'], level: 1,
      desc: '両手を腰に。',
      R: [0.45, -0.6], L: 'mirror', prep: { R: [0.2, 0.05], L: 'mirror' } },
    { id: 'clap', name: '手拍子', source: 'cheer', also: ['parapara'], level: 1,
      desc: '胸の前で両手を合わせる。',
      B: [0, 0.0], prep: { R: [0.65, 0.15], L: 'mirror' } },
    { id: 'diagonal', name: 'ダイアゴナル', source: 'cheer', also: ['parapara'], level: 2,
      desc: '右腕は右斜め上、左腕は左斜め下。両腕で斜めの一直線。',
      R: [0.75, 0.85], L: [-0.75, -0.75], prep: { R: [0.2, 0.0], L: 'mirror' } },
    { id: 'punch', name: 'パンチ', source: 'cheer', also: ['parapara'], level: 2,
      desc: '右腕を真上に突き上げ、左手は腰。',
      R: [0.3, 1.0], L: [-0.45, -0.6], prep: { R: [0.3, 0.3], L: [-0.2, 0.0] } },
    { id: 'k', name: 'K', source: 'cheer', level: 2,
      desc: '右腕は斜め上、左腕は体の前を横切って右斜め下。アルファベットのKの形。',
      R: [0.7, 0.9], L: [0.4, -0.7], prep: { R: [0.2, 0.0], L: 'mirror' } },
    { id: 'l', name: 'L', source: 'cheer', also: ['parapara'], level: 2,
      desc: '右腕を真横、左腕を真上。',
      R: [1.0, 0.25], L: [-0.3, 1.0], prep: { R: [0.2, 0.0], L: 'mirror' } },
    { id: 'bow', name: '弓矢', source: 'cheer', also: ['parapara'], level: 2,
      desc: '右腕を真横に伸ばし、左の拳は左胸の前、肘は肩の高さで横に張る。両手を右に寄せた起点から、左手を引いて弓を引く。',
      R: [1.0, 0.25], L: [-0.16, 0.22], prep: { R: [0.65, 0.25], L: [0.3, 0.25] } },
    // set 'web': single figures seen in para para videos (sources: docs/dictionary.md), chosen on
    // the ideas page on 2026-12-23. Not played on Quest yet.
    { id: 'diag_bow', set: 'web', name: '斜めの弓', source: 'parapara', level: 2,
      desc: '片腕を斜め上へ伸ばし切り、反対の前腕は胸の前でたたむ。',
      R: [0.8, 0.9], L: [0.12, 0.15], prep: { R: [-0.2, -0.1], L: [0.15, -0.4] } },
    { id: 'side_pair', set: 'web', name: '両腕そろえて真横', source: 'parapara', level: 2,
      desc: '両腕を同じ側の真横へ、平行に伸ばす。体ごと横へ行く。',
      R: [1.0, 0.25], L: [0.5, 0.15], prep: { R: [-0.05, 0.1], L: [-0.45, 0.1] } },
    { id: 'up_pair', set: 'web', name: '両腕そろえて斜め上', source: 'parapara', level: 2,
      desc: '反対側の低い所から振り上げ、両腕を平行に斜め上へ伸ばす。',
      R: [0.85, 0.85], L: [0.3, 0.9], prep: { R: [0.1, -0.5], L: [-0.35, -0.6] } },
    { id: 'over_front', set: 'web', name: '頭の上と胸の前', source: 'parapara', level: 1,
      desc: '片方の前腕を頭の上、もう片方を胸の前で、どちらも水平に。',
      R: [0.08, 0.92], L: [0.12, -0.1], prep: { R: [0.65, 0.25], L: [-0.6, -0.1] } },
    { id: 'elbow_up', set: 'web', name: '肘を支えて前腕を立てる', source: 'parapara', level: 1,
      desc: '片方の前腕を顔の横に立て、反対の手をその肘に添える。',
      R: [0.45, 0.6], L: [0.15, -0.02], prep: { R: [0.5, -0.3], L: [-0.45, 0.1] } },
    // danced in combinations only (round 5): the hands are about 15 cm from the daggers
    { id: 'ears', set: 'web', name: '両手を頭の横', source: 'parapara', level: 1,
      desc: '肘を曲げて、両手を頭の左右に構える。コンビネーションの中だけで使う。',
      R: [0.5, 0.65], L: 'mirror', prep: { R: [0.2, 0], L: 'mirror' } },
  ];
  // Arms straight up are not stretched out any farther (DanceLayout.oneWay): looked at beside how
  // they were on the ideas page, and put back (2026-12-31).
  for (const p of poses) if (['l', 'punch', 'touchdown'].includes(p.id)) p.close = true;

  // ---- moves --------------------------------------------------------------
  // groups used to sort moves (and to split trial maps)
  const groups = [
    { id: 'hit', name: '突き出す系', desc: '起点から終点へ打ち抜く動き。' },
    { id: 'circle', name: '回す系', desc: '腕で円や8の字を描く動き。' },
    { id: 'trace', name: 'なぞる系', desc: '波、弧、直角の線をなぞる動き。' },
  ];

  const moves = [
    // 突き出す・打ち抜く（起点から終点へ。試遊で一番楽しかった型）
    { id: 'push_up', group: 'hit', name: '上に突き上げる', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '1拍目で拳を肩の前に、2拍目で真上へ突き上げる。',
      R: notes([[0, 0.3, 0.15], [1, 0.3, 1.0]]),
      L: 'mirror' },
    { id: 'alt_punch_up', group: 'hit', name: '交互に突き上げる', source: 'cheer', beats: 4, level: 2, energy: 'high',
      desc: '片手を突き上げる間、反対の手は肩の前に引く。1拍ごとに入れ替える。',
      R: notes([[0, 0.3, 0.1], [1, 0.35, 1.0], [2, 0.3, 0.1], [3, 0.35, 1.0]]),
      L: notes([[0, -0.35, 1.0], [1, -0.3, 0.1], [2, -0.35, 1.0], [3, -0.3, 0.1]]) },
    { id: 'diag_punch', group: 'hit', name: '斜め上に突き出す', source: 'cheer', beats: 2, level: 1, energy: 'mid',
      desc: '胸の前から両腕を斜め上へ突き出す。',
      R: notes([[0, 0.25, 0.05], [1, 0.75, 0.85]]),
      L: 'mirror' },
    { id: 'punch_down', group: 'hit', name: '下へ突き下ろす', source: 'cheer', beats: 2, level: 1, energy: 'mid',
      desc: '肩の上から両腕を斜め下へ突き下ろす。',
      R: notes([[0, 0.3, 0.45], [1, 0.4, -0.85]]),
      L: 'mirror' },
    { id: 'push_side', group: 'hit', name: '横に押し出す', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で手を胸の前に、2拍目で真横へ押し出す。',
      R: notes([[0, 0.3, 0.1], [1, 0.95, 0.2]]),
      L: 'mirror' },
    { id: 'alt_side_punch', group: 'hit', name: '左右交互に横へ突き出す', source: 'cheer', beats: 4, level: 2, energy: 'high',
      desc: '片手を真横へ突き出す間、反対の手は胸の前に引く。1拍ごとに入れ替える。',
      R: notes([[0, 0.25, 0.05], [1, 1.0, 0.25], [2, 0.25, 0.05], [3, 1.0, 0.25]]),
      L: notes([[0, -1.0, 0.25], [1, -0.25, 0.05], [2, -1.0, 0.25], [3, -0.25, 0.05]]) },
    { id: 'point_diag', group: 'hit', name: '斜め上を指差す', source: 'locking', beats: 2, level: 1, energy: 'mid',
      desc: '1拍目で手を胸の前に、2拍目で右斜め上を指差す。左手は休み。',
      R: notes([[0, 0.25, 0.0], [1, 0.85, 0.8]]) },
    { id: 'cross_open', group: 'hit', name: '交差して開く', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で手首を胸の前で交差、2拍目で真横に開く。',
      R: notes([[0, -0.15, 0.05], [1, 0.9, 0.25]]),
      L: 'mirror' },
    { id: 'alt_up_down', group: 'hit', name: '交互に上下', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '片手が上なら反対の手は下。1拍ごとに入れ替える。',
      R: notes([[0, 0.45, 0.7], [1, 0.45, -0.5], [2, 0.45, 0.7], [3, 0.45, -0.5]]),
      L: notes([[0, -0.45, -0.5], [1, -0.45, 0.7], [2, -0.45, -0.5], [3, -0.45, 0.7]]) },
    // A clap is a yellow note with the hands wide apart a beat before (Quest: a yellow note
    // reached from the previous move only brought the hands together, not a clap).
    { id: 'clap_open', group: 'hit', name: '開いて手拍子', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で両手を横に大きく開き、2拍目で胸の前で手を叩く。',
      R: notes([[0, 0.65, 0.15]]), L: 'mirror',
      B: notes([[1, 0, 0]]) },

    // 回す（終わりに決めのノーツ）
    { id: 'arm_circle_out', group: 'circle', name: '両腕の外回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両腕で大きな円を描く。体の内側を通って上がり、外側を通って下りる。2拍で1周。',
      R: shape(circle({ cx: 0.6, cy: 0.15, r: 0.38, beats: 2, start: 270, dir: -1 }), [0.6, 0.15]),
      L: 'mirror' },
    { id: 'arm_circle_in', group: 'circle', name: '両腕の内回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '外回しの逆。外側を通って上がり、内側を通って下りる。',
      R: shape(circle({ cx: 0.6, cy: 0.15, r: 0.38, beats: 2, start: 270, dir: 1 }), [0.6, 0.15]),
      L: 'mirror' },
    { id: 'one_arm_circle', group: 'circle', name: '片腕回し', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '右腕だけで大きな円。左手は休み。',
      R: shape(circle({ cx: 0.62, cy: 0.1, r: 0.38, beats: 2, start: 270, dir: -1 }), [0.62, 0.1]) },
    { id: 'big_alt_circles', group: 'circle', name: '大きな交互回し', source: 'wotagei', beats: 2, level: 3, energy: 'high',
      desc: '両腕で大きな円を描く。左右は半周ずらす。ヲタ芸の動き。',
      R: shape(circle({ cx: 0.6, cy: 0.0, r: 0.4, beats: 2, start: 270, dir: -1 }), [0.6, 0.0]),
      L: shape(circle({ cx: -0.6, cy: 0.0, r: 0.4, beats: 2, start: 90, dir: 1 }), [-0.6, 0.0]) },
    { id: 'waack_alt', group: 'circle', name: '交互に腕を回す', source: 'waacking', beats: 2, level: 4, energy: 'high',
      desc: '肩の上で腕を素早く1周。1拍目は右、2拍目は左。ワックの動き。',
      R: shape(circle({ cx: 0.6, cy: 0.4, r: 0.3, beats: 1, dir: -1 }), [0.6, 0.4]),
      L: shape(circle({ cx: -0.6, cy: 0.4, r: 0.3, beats: 1, dir: 1, t0: 1, start: 270 }), [-0.6, 0.4]) },
    { id: 'figure_eight', group: 'circle', name: '8の字', source: 'popping', beats: 4, level: 3, energy: 'mid',
      desc: '横向きの大きな8の字を4拍で1回描く。',
      R: shape(figureEight({ cx: 0.6, cy: -0.05, w: 0.33, h: 0.55, beats: 4 }), [0.6, -0.05]),
      L: 'mirror' },

    // 波・振る
    { id: 'arm_wave', group: 'trace', name: '腕のウェーブ', source: 'popping', beats: 2, level: 2, energy: 'mid',
      desc: '手を体の中心から外へ、大きく波打たせながら運ぶ。',
      R: shape(wave({ x0: 0.15, x1: 1.0, y: 0.0, amp: 0.25, beats: 2 }), [0.575, 0.0]),
      L: 'mirror' },
    { id: 'hand_wave', group: 'trace', name: '手を振る', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '頭より高い位置で手を左右に振る。半拍で片道。',
      R: shape([[0, 0.5, 0.88], [0.5, 0.9, 0.93], [1, 0.5, 0.88], [1.5, 0.9, 0.93], [2, 0.5, 0.88]], [0.7, 0.88]),
      L: 'mirror' },
    { id: 'sway_both', group: 'trace', name: '両手を揃えて左右に振る', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両手を同じ向きに動かす。右から左へ弧を描いて移り、また戻る。',
      R: rail([[0, 0.85, 0.15], [0.5, 0.55, 0.0], [1, 0.25, 0.15], [1.5, 0.55, 0.0], [2, 0.85, 0.15]]),
      L: rail([[0, -0.25, 0.15], [0.5, -0.55, 0.0], [1, -0.85, 0.15], [1.5, -0.55, 0.0], [2, -0.25, 0.15]]) },
    { id: 'cross_swap', group: 'trace', name: '左右を入れ替える', source: 'parapara', beats: 2, level: 3, energy: 'mid',
      desc: '右手は上、左手は下を通って左右が入れ替わり、次の拍で逆を通って戻る。',
      R: rail([[0, 0.5, -0.15], [0.5, 0, 0.08], [1, -0.5, -0.15], [1.5, 0, -0.4], [2, 0.5, -0.15]]),
      L: rail([[0, -0.5, -0.15], [0.5, 0, -0.4], [1, 0.5, -0.15], [1.5, 0, 0.08], [2, -0.5, -0.15]]) },
    { id: 'scoop', group: 'trace', name: 'すくい上げる', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '腰の前から外側へ大きく弧を描いて、斜め上まで両腕を振り上げる。',
      R: rail([[0, 0.25, -0.75], [0.5, 0.7, -0.6], [1, 0.95, -0.05], [1.5, 0.85, 0.55], [2, 0.5, 0.95]]),
      L: 'mirror' },
    { id: 'pull_down', group: 'trace', name: '外から引き下ろす', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: 'すくい上げの逆。頭の斜め上から外側へ大きく弧を描いて、腰の前まで両腕を下ろす。',
      R: rail([[0, 0.5, 0.95], [0.5, 0.85, 0.55], [1, 0.95, -0.05], [1.5, 0.7, -0.6], [2, 0.25, -0.75]]),
      L: 'mirror' },

    // タッティング
    { id: 'tut_box', group: 'trace', name: '箱を描く', source: 'tutting', beats: 4, level: 2, energy: 'low',
      desc: '直角に曲がりながら四角形を描く。1拍で1辺。',
      R: corners([[0, 0.2, -0.7], [1, 0.2, 0.05], [2, 0.9, 0.05], [3, 0.9, -0.7], [4, 0.2, -0.7]], [0.55, -0.3]),
      L: 'mirror' },
    { id: 'tut_steps', group: 'trace', name: '階段', source: 'tutting', beats: 4, level: 2, energy: 'low',
      desc: '上と横に交互に直角で進み、階段を上る形。',
      R: corners([[0, 0.1, -0.75], [1, 0.1, -0.3], [2, 0.5, -0.3], [3, 0.5, 0.15], [4, 0.9, 0.15]], [0.5, -0.3]),
      L: 'mirror' },

    // パラパラの講習ページから拾った短いパーツ（流れは使わない）。set: 'lesson' で試作7にまとめる。
    // 奥行きを使わない形、頭の前を避ける形に直してある。
    { id: 'gassho_circle', group: 'circle', set: 'lesson', name: '合掌回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、胸の前で大きな円を描く。2拍で1周。',
      B: shape(circle({ cx: 0, cy: -0.4, r: 0.3, beats: 2, start: 270, dir: 1 }), [0, -0.4]) },
    { id: 'shoulder_push_up', group: 'hit', set: 'lesson', name: '肩から突き上げ', source: 'parapara', beats: 4, level: 1, energy: 'high',
      desc: '手を肩に置き、次の拍でそのまま斜め上へ突き上げる。右、左の順。',
      R: notes([[0, 0.3, 0.12], [1, 0.45, 0.95]]),
      L: notes([[2, -0.3, 0.12], [3, -0.45, 0.95]]) },
    { id: 'open_close', group: 'hit', set: 'lesson', name: '開いて閉じる', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '片手は斜め上、片手は斜め下に開き、次の拍で胸の前で両手を合わせる。2回目は上下が逆。',
      R: notes([[0, 0.7, 0.6], [2, 0.65, -0.55]]),
      L: notes([[0, -0.65, -0.55], [2, -0.7, 0.6]]),
      B: notes([[1, 0, -0.15], [3, 0, -0.15]]) },
    { id: 'diagonal_slash', group: 'trace', set: 'lesson', name: '斜めに振り下ろす', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '両手をそろえて、右肩の上から左下へ振り下ろす。次は左肩の上から右下へ。',
      B: [rail([[0, 0.5, 0.6], [1, -0.65, -0.7]], 'linear'), rail([[2, -0.5, 0.6], [3, 0.65, -0.7]], 'linear')] },
    { id: 'wave_down', group: 'trace', set: 'lesson', name: '振りながら下ろす', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '手を細かく左右に振りながら、上から下へ下ろす。',
      R: rail([[0, 0.6, 0.95], [0.5, 0.9, 0.6], [1, 0.55, 0.25], [1.5, 0.9, -0.1], [2, 0.6, -0.5]]),
      L: 'mirror' },
    { id: 'extend_fold', group: 'hit', set: 'lesson', name: '伸ばして折る', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '腕を真横に伸ばし、次の拍で肘を直角に曲げて手を上に立てる。右、左の順。',
      R: notes([[0, 0.95, 0.05], [1, 0.55, 0.65]]),
      L: notes([[2, -0.95, 0.05], [3, -0.55, 0.65]]) },
    { id: 'kazasu', group: 'hit', set: 'lesson', name: 'かざす', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '反対側の腰のあたりから引いてきて、頭の横に手をかざして止める。右、左の順。',
      R: shape([[0, -0.3, -0.55], [1, 0.42, 0.62]], undefined, 'linear'),
      L: shape([[2, 0.3, -0.55], [3, -0.42, 0.62]], undefined, 'linear') },
    { id: 'guts', group: 'hit', set: 'lesson', name: 'ガッツ', source: 'parapara', beats: 4, level: 1, energy: 'high',
      desc: '下に構えた拳を、肩の高さまで引き上げる。右、左の順。',
      R: notes([[0, 0.45, -0.45], [1, 0.42, 0.4]]),
      L: notes([[2, -0.45, -0.45], [3, -0.42, 0.4]]) },
    { id: 'point_twice', group: 'hit', set: 'lesson', name: '指差し2回', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '斜め上を指し、胸の近くに引いて、もう一度もっと遠くを指す。右、左の順。',
      R: notes([[0, 0.7, 0.45], [0.5, 0.3, 0.0], [1, 0.9, 0.75]]),
      L: notes([[2, -0.7, 0.45], [2.5, -0.3, 0.0], [3, -0.9, 0.75]]) },
    { id: 'circle_meet_open', group: 'circle', set: 'lesson', name: '回して合わせて開く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手で外側を1拍で回って肩の上で止める。2拍目で胸の前で合わせ、上下に開く。',
      // the circle stops wide apart, so the yellow note is clearly where the hands meet
      // (ending the circle near the centre left the hands almost together before the yellow note)
      // the circle takes one beat, so the yellow note comes a beat after its end (a note half a
      // beat after a rail's end was hard to hit)
      R: [rail([[0, 0.2, -0.45], [0.333, 0.65, -0.35], [0.667, 0.8, 0.15], [1, 0.55, 0.55]]), notes([[3, 0.35, 0.95]])],
      L: [rail([[0, -0.2, -0.45], [0.333, -0.65, -0.35], [0.667, -0.8, 0.15], [1, -0.55, 0.55]]), notes([[3, -0.35, -0.75]])],
      B: notes([[2, 0, -0.05]]) },
    // Yellow notes alone only move both hands together (Quest: did not feel like clapping),
    // so the hands open wide between claps.
    { id: 'clap_moving', group: 'hit', set: 'lesson', name: '場所を変える手拍子', source: 'parapara', beats: 8, level: 1, energy: 'low',
      desc: '両手を大きく開いて叩く。叩く場所は左下、右下、右上、左上の順。2拍で1回。',
      R: notes([[0, 0.75, -0.45], [2, 0.75, -0.45], [4, 0.8, 0.6], [6, 0.8, 0.6]]),
      L: notes([[0, -0.75, -0.45], [2, -0.75, -0.45], [4, -0.8, 0.6], [6, -0.8, 0.6]]),
      B: notes([[1, -0.35, -0.45], [3, 0.35, -0.45], [5, 0.4, 0.62], [7, -0.4, 0.62]]) },

    // One-hand parts (set: 'onehand'). In the para para lesson pages about 55-60% of the
    // counts are danced with one hand, answered by the other hand ("then the same on the
    // left"), against about 25% with both hands; the maps had both hands 60%+ of the time.
    // Each is the right hand alone; the composer answers it with its mirror (the left hand).
    // The kinds are the most frequent one-hand words of the pages (Y, open, bring down,
    // chop, point), each a short part on its own, never a sequence from a song.
    { id: 'y_up', group: 'hit', set: 'onehand', name: '片手Y', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '胸の前から、右手を右斜め上に突き上げる。左手は休み。',
      R: notes([[0, 0.3, -0.2], [1, 0.8, 0.8]]) },
    { id: 'open_one', group: 'trace', set: 'onehand', name: '片手で開く', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '右手を体の左から右へ、胸の高さで1拍かけて大きく開く。左手は休み。',
      R: rail([[0, -0.25, 0.05], [1, 0.95, 0.2]]) },
    { id: 'shoulder_drop', group: 'hit', set: 'onehand', name: '肩から降ろす', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '右手で右肩の前を打ち、右斜め下へ降ろす。左手は休み。',
      R: notes([[0, 0.25, 0.45], [1, 0.75, -0.6]]) },
    { id: 'chop_down', group: 'trace', set: 'onehand', name: '片手で振り下ろす', source: 'parapara', beats: 2, level: 2, energy: 'high',
      desc: '右手を頭の右上から左下へ、1拍で斜めに振り下ろす。左手は休み。',
      R: rail([[0, 0.55, 0.75], [1, -0.2, -0.6]]) },
    { id: 'point_side_low', group: 'hit', set: 'onehand', name: '横と下を指す', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '右手で真横を指し、次の拍で右斜め下を指す。左手は休み。',
      R: notes([[0, 0.95, 0.15], [1, 0.55, -0.7]]) },
    // "the right hand stays, the left joins": one hand goes, the other follows to the mirror
    // spot (about 70 times in the pages), then both hands go on together, as the pages
    // most often do next (bring them down, cross them). Ending apart from the both-hands pose
    // lets the mirrored answer start somewhere new.
    { id: 'y_join', group: 'hit', set: 'onehand', name: '右Yから両Yで降ろす', source: 'parapara', beats: 4, level: 1, energy: 'high',
      desc: '右手を右斜め上、次の拍で左手も左斜め上に突き上げてYの形。3拍目で両手を斜め下に降ろす。',
      R: notes([[0, 0.8, 0.8], [2, 0.4, -0.6]]), L: notes([[1, -0.8, 0.8], [2, -0.4, -0.6]]) },
    { id: 'open_join', group: 'hit', set: 'onehand', name: '右に開いて左も、胸でクロス', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '右手、左手の順に真横へ開き、3拍目で両手を胸の前で交差する。',
      R: notes([[0, 0.95, 0.1], [2, -0.15, 0.0]]), L: notes([[1, -0.95, 0.1], [2, 0.15, 0.0]]) },

    // set 'parts2': the para para parts of trial 8, played on Quest (mostly fine), in the main tool.
    // Candidates (set: 'candidate'): kept out of the main tool until played on Quest
    // (trial 9 was hard to read on Quest and stays here).
    // Trial 8 = para para parts from the song pages (parts only, never their order),
    // reworked against the playtest rules. Trial 9 = moves from docs/movement-theory.md.
    // Dropped from the first list (see docs/dictionary.md): 頭上で流す (a rail above the
    // head is hard to see), ×を描く (a jump with no note between the strokes; the
    // diagonal strokes are already in 斜めに振り下ろす), 高く回して手拍子 (small fast
    // circles at head height).

    // -- trial 8: para para parts, reworked --
    { id: 'flow_side', group: 'trace', set: 'parts2', name: '横に流す', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '右手を体の左から右へ、胸の高さで2拍かけてすべらせる。次は左手で逆へ。',
      R: rail([[0, -0.35, -0.05], [1, 0.3, 0.05], [2, 0.95, 0.15]]),
      L: rail([[2, 0.35, -0.05], [3, -0.3, 0.05], [4, -0.95, 0.15]]) },
    { id: 'long_rise', group: 'trace', set: 'parts2', name: '斜めに長く流し上げる', source: 'parapara', beats: 8, level: 1, energy: 'low',
      desc: '右手を左下から右上へ、8拍かけてゆっくり流す。静かな区間や曲の終わりに合う。',
      R: rail([[0, -0.55, -0.7], [4, 0.3, -0.1], [8, 0.85, 0.7]]) },
    { id: 'wave2_clap', group: 'trace', set: 'parts2', name: '波2つで手拍子', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で左から右へ大きな波を2つ描き、3拍目までに左手を左へ開く。4拍目に体の右寄りで手を叩く。',
      R: shape(wave({ x0: -0.3, x1: 0.75, y: -0.3, amp: 0.25, beats: 2, cycles: 2, steps: 16 }), [0.22, -0.3]),
      L: notes([[2, -0.5, 0.1]]),
      B: notes([[3, 0.25, -0.05]]) },
    { id: 'draw_z', group: 'trace', set: 'parts2', name: 'Zを描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手でZの字を描く。体の右半分、肩の高さから下。',
      R: corners([[0, 0.25, 0.2], [1.5, 1.0, 0.2], [2.5, 0.25, -0.65], [3.5, 1.0, -0.65]]) },
    { id: 'draw_triangle', group: 'hit', set: 'parts2', name: '三角を描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で上、左下、右下、上と、三角の角を1拍ずつ叩く。',
      R: notes([[0, 0.4, 0.85], [1, -0.1, -0.45], [2, 0.95, -0.45], [3, 0.4, 0.85]]) },
    { id: 'draw_heart', group: 'trace', set: 'parts2', name: '両手でハートを描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手を胸の中央から外へ広げて上に弧を描き、下の中央へ寄せる。',
      R: rail([[0, 0.1, 0.1], [0.75, 0.35, 0.45], [1.5, 0.7, 0.25], [2.25, 0.6, -0.2], [3, 0.3, -0.55], [3.5, 0.12, -0.8]]),
      L: 'mirror' },
    { id: 'throw_diag', group: 'hit', set: 'parts2', name: '飛んでけ', source: 'parapara', beats: 4, level: 1, energy: 'high',
      desc: '両手をそろえて胸の前から右斜め上へ投げ出す。次は左斜め上へ。',
      B: notes([[0, 0.1, -0.2], [1, 0.75, 0.85], [2, -0.1, -0.2], [3, -0.75, 0.85]]) },
    { id: 'side_circles', group: 'circle', set: 'parts2', name: '横で両手回し', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手を同じ向きに、体の右側で1周、次に左側で1周。体ごと左右に寄る。',
      // circles a little low and not too far apart, so the hand inside does not pass the
      // head and the move to the other side stays under the speed limit
      R: [shape(circle({ cx: 0.6, cy: -0.35, r: 0.28, beats: 1, start: 270, dir: -1 }), [0.6, -0.35]),
          shape(circle({ cx: -0.1, cy: -0.35, r: 0.28, beats: 1, start: 270, dir: 1, t0: 2 }), [-0.1, -0.35])],
      L: [shape(circle({ cx: 0.1, cy: -0.35, r: 0.28, beats: 1, start: 270, dir: -1 }), [0.1, -0.35]),
          shape(circle({ cx: -0.6, cy: -0.35, r: 0.28, beats: 1, start: 270, dir: 1, t0: 2 }), [-0.6, -0.35])] },
    { id: 'diag_alt_112', group: 'hit', set: 'parts2', name: '斜めに交互', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '右手が右上、左手が左下。次の拍で入れ替え、3拍目で戻して止める。',
      R: notes([[0, 0.7, 0.75], [1, 0.6, -0.6], [2, 0.7, 0.75]]),
      L: notes([[0, -0.6, -0.6], [1, -0.7, 0.75], [2, -0.6, -0.6]]) },
    { id: 'open_3steps', group: 'hit', set: 'parts2', name: '3段で開く', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '斜め下に開く、胸の前で叩く、肩幅に開く、いっぱいまで広げる、を1拍ずつ。',
      R: notes([[0, 0.7, -0.5], [2, 0.35, -0.05], [3, 0.95, 0.05]]),
      L: 'mirror',
      B: notes([[1, 0, -0.1]]) },
    { id: 'cross_rise', group: 'hit', set: 'parts2', name: '反対側から斜め上へ', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '右手を左胸の前から右斜め上へ振り上げる。',
      R: rail([[0, -0.4, -0.45], [1, 0.85, 0.8]], 'linear') },
    { id: 'point_opposite', group: 'hit', set: 'parts2', name: '対角を指す', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '右手で右斜め上を2拍、左斜め下を2拍指す。',
      R: notes([[0, 0.85, 0.8], [2, -0.5, -0.7]]) },
    { id: 'cross_strike_down', group: 'hit', set: 'parts2', name: '横切って斜め下へ', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '右手を左下へ、左手を右下へ、1拍ずつ打ち下ろして腕を交差する。3拍目で両手を外へ開く。',
      R: notes([[0, -0.55, -0.65], [2, 0.85, -0.2]]),
      L: notes([[1, 0.55, -0.65], [2, -0.85, -0.2]]) },
    { id: 'cross_high', group: 'hit', set: 'parts2', name: '斜め上で交差', source: 'parapara', beats: 4, level: 3, energy: 'mid',
      desc: '右手を左斜め上へ、左手を右斜め上へ、1拍ずつ出して頭の上で交差する。3拍目で両手を外へ開く。',
      R: notes([[0, -0.55, 0.8], [2, 0.85, 0.45]]),
      L: notes([[1, 0.55, 0.8], [2, -0.85, 0.45]]) },
    { id: 'cross_open_high', group: 'hit', set: 'parts2', name: '頭上で交差して開く', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '頭の上で手首を交差し、次の拍で斜め上に開く。',
      R: notes([[0, -0.12, 0.95], [1, 0.75, 0.8]]),
      L: 'mirror' },
    { id: 'clap_high_down', group: 'trace', set: 'parts2', name: '頭上で手拍子して下ろす', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '両手を頭の上で開いて叩き、合わせたまま外へ弧を描いて胸の前まで下ろす。',
      R: notes([[0, 0.55, 0.8]]), L: 'mirror',
      B: rail([[1, 0.05, 0.95], [2.25, 0.55, 0.45], [3.5, 0.25, -0.3]]) },
    { id: 'low_join_rise', group: 'trace', set: 'parts2', name: '下で合わせて振り上げる', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '両手を体の下で合わせ、ゆっくり動き出してから右上まで一気に振り上げる。',
      B: rail([[0, 0, -0.8], [1, 0.15, -0.72], [2.75, 0.7, 0.25], [3.5, 0.45, 0.85]]) },
    { id: 'knee_shoulder', group: 'hit', set: 'parts2', name: '膝と肩', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手で膝の上あたりを叩き、次に肩の高さを叩く。2回。',
      R: notes([[0, 0.4, -0.95], [1, 0.35, 0.2], [2, 0.4, -0.95], [3, 0.35, 0.2]]),
      L: 'mirror' },
    { id: 'pendulum', group: 'trace', set: 'parts2', name: '振り子', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手をそろえて、左上から下を通って右上へ振る。',
      B: rail([[0, -0.8, 0.5], [1.5, 0, -0.65], [3, 0.8, 0.5]]) },

    // -- trial 9: from docs/movement-theory.md --
    // poi: the two missing timings of two-hand circles (same direction; together / split).
    // Mirrored circles (opposite direction) are already 両腕の外回し and 大きな交互回し.
    { id: 'poi_same_together', group: 'circle', set: 'candidate', name: '両手を同じ向きに回す', source: 'poi', beats: 2, level: 2, energy: 'mid',
      desc: '両腕で同じ大きさの円を、どちらも時計回りに同時に回す。',
      R: shape(circle({ cx: 0.6, cy: 0.05, r: 0.38, beats: 2, start: 270, dir: -1 }), [0.6, 0.05]),
      L: shape(circle({ cx: -0.6, cy: 0.05, r: 0.38, beats: 2, start: 270, dir: -1 }), [-0.6, 0.05]) },
    { id: 'poi_same_split', group: 'circle', set: 'candidate', name: '同じ向きで半周ずらす', source: 'poi', beats: 2, level: 3, energy: 'mid',
      desc: '両腕を時計回りに、左手だけ半周先から回す。片手が上のとき、もう片手は下。',
      R: shape(circle({ cx: 0.6, cy: 0.05, r: 0.38, beats: 2, start: 270, dir: -1 }), [0.6, 0.05]),
      L: shape(circle({ cx: -0.6, cy: 0.05, r: 0.38, beats: 2, start: 90, dir: -1 }), [-0.6, 0.05]) },
    // conducting: the beat points (ictus) are notes, the rebound between them is the rail.
    // 3/4 time is left out: it does not fit 4/4 songs.
    { id: 'conduct_2', group: 'trace', set: 'candidate', name: '指揮・2拍子', source: 'conducting', beats: 2, level: 1, energy: 'mid',
      desc: '1拍目に下へ打ち、外へ弧を描いて跳ね上がり、2拍目は上で止める。左手は鏡写し。',
      R: rail([[0, 0.35, -0.45], [0.5, 0.65, -0.1], [1, 0.5, 0.45]]),
      L: 'mirror' },
    { id: 'conduct_4', group: 'trace', set: 'candidate', name: '指揮・4拍子', source: 'conducting', beats: 4, level: 2, energy: 'mid',
      desc: '下、内、外、上の4点を1拍ずつ打つ。左手は鏡写し。',
      R: [rail([[0, 0.35, -0.45], [0.5, 0.32, -0.12], [1, 0.18, -0.3]]),
          rail([[1, 0.18, -0.3], [1.5, 0.5, -0.02], [2, 0.88, -0.25]]),
          rail([[2, 0.88, -0.25], [2.5, 0.82, 0.15], [3, 0.5, 0.5]])],
      L: 'mirror' },
    // timing: the same big circle, notes at the four quarter points, two timings
    { id: 'circle_even', group: 'circle', set: 'candidate', name: '等間隔の円', source: 'theory', beats: 4, level: 1, energy: 'low',
      desc: '右腕で大きな円を1周する。下、内、上、外の4点を等しい間隔で叩く。',
      R: quarterCircle({ cx: 0.55, cy: -0.25, r: 0.42, dir: -1, start: 270, times: [0, 0.75, 1.5, 2.25, 3] }) },
    { id: 'circle_whip', group: 'circle', set: 'candidate', name: '投げる円', source: 'theory', beats: 4, level: 2, energy: 'high',
      desc: '右腕で大きな円を1周する。ゆっくり振りかぶり、加速して投げる。',
      R: quarterCircle({ cx: 0.55, cy: -0.25, r: 0.42, dir: -1, start: 270, times: [0, 1.25, 2, 2.5, 3] }) },

    // -- trial 12: types counted in simai charts (docs/simai-analysis.md) --
    // set 'simai': played on Quest in trial 12 (mostly fine), in the main tool like 'parts2'.
    // The eight buttons of the ring, as body positions (right side; the left mirrors x):
    //   1 = up (0.35, 0.95), 2 = side a little up (0.9, 0.4),
    //   3 = side a little down (0.9, -0.35), 4 = down (0.35, -0.9).
    // Only general types are used (how the hands step around the ring), never a chart's order.
    { id: 'fan_open', group: 'hit', set: 'simai', name: '扇のように交互に開く', source: 'simai', beats: 4, level: 3, energy: 'high',
      desc: '右、左と半拍ずつ交互に叩きながら、下から外を回って上へ開いていく。',
      R: notes([[0, 0.35, -0.9], [1, 0.9, -0.35], [2, 0.9, 0.4], [3, 0.35, 0.95]]),
      L: notes([[0.5, -0.35, -0.9], [1.5, -0.9, -0.35], [2.5, -0.9, 0.4], [3.5, -0.35, 0.95]]) },
    { id: 'windmill', group: 'hit', set: 'simai', name: '風車', source: 'simai', beats: 4, level: 2, energy: 'mid',
      desc: '右手が上、左手が下の一直線から、両手を同時に時計回りへ45度ずつ動かす。',
      R: notes([[0, 0.35, 0.95], [1, 0.9, 0.4], [2, 0.9, -0.35], [3, 0.35, -0.9]]),
      L: notes([[0, -0.35, -0.9], [1, -0.9, -0.35], [2, -0.9, 0.4], [3, -0.35, 0.95]]) },
    { id: 'relay_circle', group: 'circle', set: 'simai', name: 'リレー回し', source: 'simai', beats: 8, level: 2, energy: 'mid',
      desc: '右手が上から横を通って下まで、1拍ずつ外周を下りる。下で左手が引き継ぎ、左の横を通って上まで上る。2本の手で順番に1つの円を描く。',
      R: notes([[0, 0.35, 0.95], [1, 0.9, 0.4], [2, 0.9, -0.35], [3, 0.35, -0.9]]),
      L: notes([[4, -0.35, -0.9], [5, -0.9, -0.35], [6, -0.9, 0.4], [7, -0.35, 0.95]]) },
    { id: 'sym_steps_down', group: 'hit', set: 'simai', name: '対称に4段で下ろす', source: 'simai', beats: 4, level: 1, energy: 'low',
      desc: '真上、横の少し上、横の少し下、真下と、両手を左右対称に1拍ずつ下ろす。',
      R: notes([[0, 0.35, 0.95], [1, 0.9, 0.4], [2, 0.9, -0.35], [3, 0.35, -0.9]]),
      L: 'mirror' },
    { id: 'base_one_hand', group: 'hit', set: 'simai', name: '構えを叩いて片手ずつ', source: 'simai', beats: 4, level: 1, energy: 'mid',
      desc: '両手を下で叩き、右手だけ斜め上。もう一度下で叩き、左手だけ斜め上。',
      R: notes([[0, 0.35, -0.9], [1, 0.8, 0.7], [2, 0.35, -0.9]]),
      L: notes([[0, -0.35, -0.9], [2, -0.35, -0.9], [3, -0.8, 0.7]]) },
    { id: 'tap_hold_flow', group: 'trace', set: 'simai', name: '叩いて溜めてから流す', source: 'simai', beats: 4, level: 2, energy: 'low',
      desc: '右手で左の少し上を叩いて1拍止め、3拍かけて右下へまっすぐ流す。',
      R: rail([[0, -0.6, 0.3], [1, -0.6, 0.3], [4, 0.85, -0.6]], 'linear') },
    { id: 'pull_center_out', group: 'trace', set: 'simai', name: '胸に引いて反対へ', source: 'simai', beats: 2, level: 2, energy: 'mid',
      desc: '右手を右の横から胸の前へ引き、折り返して左斜め上へ打ち出す。1拍ずつ。',
      R: corners([[0, 0.9, 0.3], [1, 0.05, -0.15], [2, -0.6, 0.5]]) },

    // -- trial 14: parts read from a dance game's pictograms (set 'jdc') --
    // NOT IMPLEMENTED: kept out of the main tool and the composer until played on Quest
    // (PREVIEW_ONLY_SETS). The player picked the ones the game can show: only where the hands
    // go and the path between (no body facing, elbow shape or small shakes). Only the hand
    // paths are used, never a song's order. Pairs are defined for the right side; the trial
    // answers each with its mirror. Parts that the dictionary already has (one-arm circle,
    // open one, punch, clap, cross and open...) are not repeated here.
    { id: 'jd_elbow_jab', group: 'hit', set: 'jdc', name: '肘で横へ突き出す', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '右手を胸の左から右へ、半拍で短く突き出す。左手は休み。',
      R: rail([[0, -0.15, -0.05], [0.5, 0.6, 0.0]], 'linear') },
    { id: 'jd_hip_rise', group: 'trace', set: 'jdc', name: '腰から上へ', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '両手を腰の横から肩の少し下まで、1拍でまっすぐ引き上げる。',
      R: rail([[0, 0.4, -0.65], [1, 0.45, 0.2]], 'linear'), L: 'mirror' },
    { id: 'jd_head_flutter', group: 'hit', set: 'jdc', name: '頭の横で細かく', source: 'dancegame', beats: 2, level: 2, energy: 'mid',
      desc: '右手で頭の右横の2か所を、半拍ずつ交互に叩く。',
      R: notes([[0, 0.55, 0.35], [0.5, 0.72, 0.5], [1, 0.55, 0.35], [1.5, 0.72, 0.5]]) },
    { id: 'jd_half_circle', group: 'trace', set: 'jdc', name: '片手で下の半円', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '右手を右から体の下を通って左まで、半円を描いて1拍半で運ぶ。',
      R: shape(circle({ cx: 0, cy: -0.3, r: 0.5, beats: 1.5, turns: 0.5, start: 0, dir: -1, stepsPerTurn: 16 }), [0, -0.3]) },
    { id: 'jd_hat', group: 'trace', set: 'jdc', name: '下から頭上へ外回り', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '右手を腰の前から外側を回して頭の上まで、1拍半で上げる。',
      R: rail([[0, 0.3, -0.6], [0.5, 0.85, -0.2], [1, 0.95, 0.4], [1.5, 0.45, 0.95]]) },
    { id: 'jd_elbow_flap', group: 'hit', set: 'jdc', name: '曲げて伸ばしてをくり返す', source: 'dancegame', beats: 4, level: 1, energy: 'mid',
      desc: '両肘を直角に曲げて手を上に立て、真横に伸ばす。2回くり返す。',
      R: notes([[0, 0.55, 0.65], [1, 0.95, 0.25], [2, 0.55, 0.65], [3, 0.95, 0.25]]), L: 'mirror' },
    { id: 'jd_cactus', group: 'hit', set: 'jdc', name: 'サボテン', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '胸の前から、両肘を直角に曲げて手を上に立てた形へ。',
      R: notes([[0, 0.3, -0.3], [1, 0.6, 0.65]]), L: 'mirror' },
    { id: 'jd_s_flow', group: 'trace', set: 'jdc', name: 'S字で右下へ流す', source: 'dancegame', beats: 4, level: 2, energy: 'mid',
      desc: '右手を頭の右上から右下へ、S字を描いて3拍で流す。',
      R: rail([[0, 0.2, 0.95], [0.75, 0.7, 0.8], [1.5, 0.4, 0.3], [2.25, 0.8, -0.15], [3, 0.55, -0.65]]) },
    { id: 'jd_low_cross', group: 'hit', set: 'jdc', name: '腰の前で交差', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '両手を斜め下に開いてから、腰の前で手首を交差させる。',
      R: notes([[0, 0.75, -0.35], [1, -0.12, -0.6]]), L: 'mirror' },
    { id: 'jd_big_drop', group: 'trace', set: 'jdc', name: '頭上から大きく下ろす', source: 'dancegame', beats: 4, level: 1, energy: 'mid',
      desc: '両手を頭の上から外側を大きく回して、腰の前まで3拍かけて下ろす。',
      R: rail([[0, 0.25, 0.95], [1, 0.85, 0.65], [2, 1.0, -0.1], [3, 0.35, -0.85]]), L: 'mirror' },
    { id: 'jd_gather_chest', group: 'trace', set: 'jdc', name: '外から胸へ寄せる', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '真横に開いた両手を、1拍で胸の前へ寄せる。',
      R: rail([[0, 0.95, 0.2], [1, 0.15, 0.0]]), L: 'mirror' },
    { id: 'jd_drop_turns', group: 'trace', set: 'jdc', name: '片手ずつ落とす', source: 'dancegame', beats: 4, level: 1, energy: 'mid',
      desc: '右手を肩の上から真下へ1拍で落とし、続けて左手も落とす。',
      R: rail([[0, 0.6, 0.55], [1, 0.6, -0.5]], 'linear'), L: rail([[1, -0.6, 0.55], [2, -0.6, -0.5]], 'linear') },
    { id: 'jd_getdown', group: 'trace', set: 'jdc', name: 'しゃがみながら片手を落とす', source: 'dancegame', beats: 2, level: 2, energy: 'mid',
      desc: '右手を頭の横から腰より下まで落とす。',
      R: rail([[0, 0.5, 0.7], [1, 0.5, -0.85]], 'linear') },
    { id: 'jd_tarzan', group: 'hit', set: 'jdc', name: '斜め上へ素早く', source: 'dancegame', beats: 2, level: 2, energy: 'high',
      desc: '両手を胸の前から斜め上へ、半拍で素早く突き出す。',
      R: rail([[0, 0.15, 0.0], [0.5, 0.75, 0.85]], 'linear'), L: 'mirror' },
    { id: 'jd_overhead', group: 'trace', set: 'jdc', name: '片手を外回りで上げる', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '右手を腰の前から外を回って頭の上まで上げる。左手は下。',
      R: rail([[0, 0.35, -0.6], [0.5, 0.8, 0.1], [1, 0.4, 0.95]]), L: notes([[0, -0.6, -0.4]]) },
    { id: 'jd_scoop_hip', group: 'trace', set: 'jdc', name: '片手を腰に当ててすくい上げる', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '右手を体の下から胸の右へすくい上げる。左手は腰。',
      R: rail([[0, 0.1, -0.6], [0.5, 0.45, -0.3], [1, 0.45, 0.3]]), L: notes([[0, -0.45, -0.6]]) },
    { id: 'jd_wipe_over', group: 'trace', set: 'jdc', name: '窓ふき', source: 'dancegame', beats: 2, level: 2, energy: 'mid',
      desc: '右手を頭の左上から右上へ、頭より高い弧で運ぶ。',
      R: rail([[0, -0.4, 0.78], [0.5, 0.05, 1.0], [1, 0.5, 0.78]]) },
    { id: 'jd_double_arc', group: 'trace', set: 'jdc', name: '両手そろえて外回りに下ろす', source: 'dancegame', beats: 4, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、右上から外側を回って腰の前まで2拍で下ろす。',
      B: rail([[0, 0.55, 0.85], [0.75, 0.95, 0.3], [1.5, 0.8, -0.3], [2, 0.4, -0.6]]) },
    { id: 'jd_punch_hold', group: 'hit', set: 'jdc', name: '片手を止めて突き上げ', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '右手を肩の前から真上へ突き上げる。左手は腰で止める。',
      R: notes([[0, 0.3, 0.1], [1, 0.35, 1.0]]), L: rail([[0, -0.45, -0.6], [1, -0.45, -0.6]], 'linear') },
    // Two punches up, one a beat, then a rest. Timed on the video it was read from (159 BPM): the
    // hand is up on the beat, by the shoulder half a beat before, and stays up after the second.
    // maxBpm: not danced faster than there (see the composer)
    { id: 'jd_double_punch', group: 'hit', set: 'jdc', name: '顔の横から2連続で突き上げ', source: 'dancegame', beats: 4, maxBpm: 160, level: 2, energy: 'high',
      desc: '右手を肩の上から真上へ、2拍目と3拍目に突き上げる。4拍目と左手は休み。',
      R: notes([[0.5, 0.35, 0.3], [1, 0.45, 0.95], [1.5, 0.35, 0.3], [2, 0.45, 0.95]]) },
    { id: 'jd_double_punch_both', group: 'hit', set: 'jdc', name: '両手で2連続の突き上げ', source: 'dancegame', beats: 4, maxBpm: 160, level: 2, energy: 'high',
      desc: '両手を肩の上から真上へ、2拍目と3拍目に突き上げる。4拍目は休み。',
      R: notes([[0.5, 0.35, 0.3], [1, 0.45, 0.95], [1.5, 0.35, 0.3], [2, 0.45, 0.95]]), L: 'mirror' },
    { id: 'jd_wave_overhead', group: 'trace', set: 'jdc', name: '頭上で両手を横へ振る', source: 'dancegame', beats: 2, level: 2, energy: 'mid',
      desc: '両手を頭の上に上げたまま、左から右へ1拍でそろえて振る。',
      R: rail([[0, 0.1, 0.9], [0.5, 0.45, 0.98], [1, 0.8, 0.85]]),
      L: rail([[0, -0.8, 0.85], [0.5, -0.45, 0.98], [1, -0.1, 0.9]]) },
    { id: 'jd_robot', group: 'hit', set: 'jdc', name: 'ロボット', source: 'dancegame', beats: 2, level: 1, energy: 'mid',
      desc: '右手は胸の前、左手は斜め下。次の拍で入れ替える。',
      R: notes([[0, 0.2, 0.05], [1, 0.6, -0.6]]), L: notes([[0, -0.6, -0.6], [1, -0.2, 0.05]]) },
    { id: 'jd_pump_hold', group: 'trace', set: 'jdc', name: '置いて片手だけ引き上げる', source: 'dancegame', beats: 2, level: 2, energy: 'mid',
      desc: '両手を右下に置き、右手だけ肩の高さまで引き上げる。左手は右下で止める。',
      R: rail([[0, 0.75, -0.6], [1, 0.4, 0.3]], 'linear'), L: rail([[0, 0.2, -0.65], [1, 0.2, -0.65]], 'linear') },
    { id: 'jd_two_circles', group: 'circle', set: 'jdc', name: '右下と左上で2つの円', source: 'dancegame', beats: 2, level: 3, energy: 'mid',
      desc: '右手は体の右下で、左手は左上で、同時に1拍で1周する。',
      R: shape(circle({ cx: 0.55, cy: -0.4, r: 0.3, beats: 1, start: 270, dir: -1 }), [0.55, -0.4]),
      L: shape(circle({ cx: -0.6, cy: 0.65, r: 0.3, beats: 1, start: 270, dir: 1 }), [-0.6, 0.65]) },
    { id: 'jd_flat_round', group: 'trace', set: 'jdc', name: '両手で胸の前を横切る', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '両手を合わせたまま、胸の前を左から右へ浅い弧で横切る。',
      B: rail([[0, -0.5, -0.25], [0.5, 0, -0.45], [1, 0.5, -0.25]]) },
    { id: 'jd_low_swing', group: 'trace', set: 'jdc', name: '低く小さく横へ回す', source: 'dancegame', beats: 2, level: 1, energy: 'low',
      desc: '両手をそろえて、腰の高さで左から右へ小さな弧を描く。',
      R: rail([[0, -0.05, -0.45], [0.5, 0.35, -0.7], [1, 0.8, -0.45]]),
      L: rail([[0, -0.6, -0.45], [0.5, -0.2, -0.7], [1, 0.25, -0.45]]) },
    { id: 'jd_circle_down_up', group: 'circle', set: 'jdc', name: '大きな円を下回り、次に上回り', source: 'dancegame', beats: 4, level: 2, energy: 'mid',
      desc: '右手で体の前に大きな円を下回りに1周、続けて上回りに1周。2拍ずつ。',
      // centred off the body midline and a little low, so the top of the circle stays off the head
      R: [shape(circle({ cx: 0.55, cy: -0.2, r: 0.42, beats: 2, start: 270, dir: -1 }), [0.55, -0.2]),
          shape(circle({ cx: 0.55, cy: -0.2, r: 0.42, beats: 1.5, start: 270, dir: 1, t0: 2 }), [0.55, -0.2])] },
    { id: 'jd_side_arc_up', group: 'trace', set: 'jdc', name: '両手そろえて横を下から上へ', source: 'dancegame', beats: 4, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、腰の前から右の外側を通って頭の上まで2拍で大きな弧を描く。',
      B: rail([[0, 0.3, -0.7], [0.75, 0.95, -0.1], [1.5, 0.8, 0.5], [2, 0.4, 0.95]]) },

    // set 'angle': moves of the dictionary danced at another angle, chosen on the ideas page
    // (ideas.html). Not played on Quest yet.
    { id: 'low_punch', set: 'angle', group: 'hit', name: '左右交互に斜め下へ突き出す', source: 'cheer', beats: 4, level: 2, energy: 'mid',
      desc: '片手を斜め下へ突き出す間、反対の手は胸の前に引く。1拍ごとに入れ替える。',
      R: notes([[0, 0.25, 0.05], [1, 0.8, -0.6], [2, 0.25, 0.05], [3, 0.8, -0.6]]),
      L: notes([[0, -0.8, -0.6], [1, -0.25, 0.05], [2, -0.8, -0.6], [3, -0.25, 0.05]]) },
    { id: 'fan_punch', set: 'angle', group: 'hit', name: '角度を上げながら交互に突き出す', source: 'cheer', beats: 4, level: 2, energy: 'high',
      desc: '右を真横、左を真横、右を斜め上、左を斜め上。使わない手は胸の前へ引く。',
      R: notes([[0, 0.95, 0.2], [1, 0.25, 0.0], [2, 0.75, 0.82], [3, 0.25, 0.0]]),
      L: notes([[0, -0.25, 0.0], [1, -0.95, 0.2], [2, -0.25, 0.0], [3, -0.75, 0.82]]) },
    { id: 'diag_open', set: 'angle', group: 'hit', name: '斜め一直線に押し出す', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '胸の前から、右手は斜め上、左手は斜め下へ同時に押し出す。胸へ戻して、逆の斜めへ。',
      R: notes([[0, 0.25, 0.05], [1, 0.75, 0.82], [2, 0.25, 0.05], [3, 0.72, -0.65]]),
      L: notes([[0, -0.25, 0.05], [1, -0.72, -0.65], [2, -0.25, 0.05], [3, -0.75, 0.82]]) },
    { id: 'cross_low_v', set: 'angle', group: 'hit', name: '低く交差してVに開く', source: 'parapara', beats: 2, level: 1, energy: 'high',
      desc: '腰の前で手首を交差し、次の拍で両手を斜め上へ大きく開く。',
      R: notes([[0, -0.15, -0.55], [1, 0.75, 0.82]]), L: 'mirror' },
    { id: 'side_down', set: 'angle', group: 'hit', name: '両手をそろえて斜め下へ', source: 'cheer', beats: 4, level: 2, energy: 'high',
      desc: '肩の上から、両手をそろえて右下へ突き下ろす。肩へ戻して、左下へ。',
      R: notes([[0, 0.3, 0.45], [1, 0.88, -0.45], [2, 0.3, 0.45], [3, -0.2, -0.7]]),
      L: notes([[0, -0.3, 0.45], [1, 0.2, -0.7], [2, -0.3, 0.45], [3, -0.88, -0.45]]) },
    { id: 'propeller', set: 'angle', group: 'hit', name: 'プロペラ', source: 'simai', beats: 4, level: 2, energy: 'mid',
      desc: '両腕を横一直線に開き、一直線のまま45度ずつ縦まで回して、1つ戻す。',
      R: notes([[0, 0.95, 0.15], [1, 0.72, -0.62], [2, 0.3, -0.95], [3, 0.72, -0.62]]),
      L: notes([[0, -0.95, 0.15], [1, -0.72, 0.8], [2, -0.3, 0.98], [3, -0.72, 0.8]]) },
    { id: 'side_triangle', set: 'angle', group: 'hit', name: '横向きの三角', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '片手で真下、真横、真上、真下と、横に尖った三角の角を1拍ずつ叩く。',
      R: notes([[0, 0.32, -0.85], [1, 0.95, 0.1], [2, 0.35, 0.95], [3, 0.32, -0.85]]) },
    { id: 'cross_fall', set: 'angle', group: 'trace', name: '反対側から斜め下へ', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '右手を左の胸の前から右斜め下へ、1拍で払う。左手は休み。',
      R: rail([[0, -0.4, 0.05], [1, 0.8, -0.62]], 'linear') },
    { id: 'diag_sway', set: 'angle', group: 'trace', name: '両手をそろえて斜めに振る', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両手をそろえて左下から右上へ、1拍で振り上げる。次は右下から左上へ。後ろの手は胸の高さまで。',
      R: rail([[0, 0.1, -0.7], [0.5, 0.6, -0.2], [1, 0.88, 0.5]]),
      L: rail([[0, -0.6, -0.7], [0.5, -0.15, -0.45], [1, 0.2, -0.05]]) },
    { id: 'tilt_circle', set: 'angle', group: 'circle', name: '斜めに倒した両腕回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '腰の前から斜め上へ長く伸びる円を、両腕で描く。内側を上がって外側を下りる。',
      R: loop(0.55, -0.02, 2, 12, (u) => { const a = 0.5 * -Math.cos(TURN * u), b = 0.26 * Math.sin(TURN * u); return [DIAG * (a - b), DIAG * (a + b)]; }),
      L: 'mirror' },
    { id: 'side_start_circle', set: 'angle', group: 'circle', name: '横から始める両腕回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '腕を横に開いた所から、下、内側、上と回って横へ戻る。',
      R: loop(0.58, 0.05, 2, 8, (u) => [0.38 * Math.cos(TURN * u), -0.38 * Math.sin(TURN * u)]),
      L: 'mirror' },
    { id: 'tall_eight', set: 'angle', group: 'circle', name: '縦の8の字', source: 'popping', beats: 4, level: 3, energy: 'mid',
      desc: '両手で縦長の8の字を3拍で1回描く。上の輪、下の輪の順。4拍目は止める。',
      R: loop(0.6, 0.0, 3, 16, (u) => { const a = TURN * u; return [0.55 * Math.sin(a) * Math.cos(a), 0.45 * Math.sin(a)]; }),
      L: 'mirror' },
    { id: 'l_switch', set: 'angle', group: 'hit', name: 'Lを左右で入れ替える', source: 'cheer', beats: 4, level: 2, energy: 'high',
      desc: '片手は真横、反対の手は真上。1拍ごとに入れ替える。両腕がいつも直角になる。',
      R: notes([[0, 0.95, 0.2], [1, 0.32, 0.98], [2, 0.95, 0.2], [3, 0.32, 0.98]]),
      L: notes([[0, -0.32, 0.98], [1, -0.95, 0.2], [2, -0.32, 0.98], [3, -0.95, 0.2]]) },
    { id: 'rising_wave', set: 'angle', group: 'trace', name: '斜め上へのウェーブ', source: 'popping', beats: 4, level: 2, energy: 'mid',
      desc: '両手を腰の前から斜め上へ、3拍かけて1回波打たせながら運ぶ。4拍目は止める。',
      R: rail(Array.from({ length: 9 }, (_, i) => { const u = i / 8, w = 0.17 * Math.sin(TURN * u); return [r3(3 * u), r3(0.15 + 0.62 * u + w), r3(-0.65 + 1.45 * u - w)]; })),
      L: 'mirror' },
    { id: 'growing_pendulum', set: 'angle', group: 'trace', name: '大きくなる振り子', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、低く小さく右へ振り、戻りは大きく左上まで振り上げる。',
      B: [rail([[0, -0.4, -0.4], [0.5, 0, -0.62], [1, 0.4, -0.4]]), rail([[1, 0.4, -0.4], [2, -0.1, -0.68], [3, -0.85, 0.4]])] },

    // set 'web': single parts read about on the web (sources: docs/dictionary.md), put into body
    // coordinates here and chosen on the ideas page. Not played on Quest yet.
    { id: 'bow_switch', set: 'web', group: 'hit', name: '弓を左右に引く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右の弓矢の形、ダガー、左の弓矢の形、ダガーと1拍ずつ。',
      R: notes([[0, 1, 0.25], [1, 0.25, 0.4], [2, 0.16, 0.22], [3, 0.25, 0.4]]),
      L: notes([[0, -0.16, 0.22], [1, -0.25, 0.4], [2, -1, 0.25], [3, -0.25, 0.4]]) },
    { id: 's_switch', set: 'web', group: 'hit', name: 'シェー', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '片手は頭の真上、反対の手はおへその上。腕がSの形になり、次の拍で左右を入れ替える。',
      R: notes([[0, 0.1, 1], [1, 0.12, -0.3]]), L: notes([[0, -0.12, -0.3], [1, -0.1, 1]]) },
    { id: 'rosario', set: 'web', group: 'circle', name: 'ロザリオ', source: 'wotagei', beats: 4, level: 3, energy: 'high',
      desc: '高く上げた手を1周回し、そのまま一気に下へ振り下ろす。4拍目は止める。',
      R: rail([...Array.from({ length: 9 }, (_, i) => [i / 4, r3(0.65 + 0.22 * Math.sin(TURN * i / 8)), r3(0.68 + 0.22 * Math.cos(TURN * i / 8))]), [2.5, 0.6, 0.25], [3, 0.45, -0.6]]) },
    { id: 'ppph', set: 'web', group: 'hit', name: 'パン・パパン・ヒュー', source: 'wotagei', beats: 4, level: 2, energy: 'high',
      desc: '左の胸の下で1回、右の胸の下で2回手を叩き、4拍目に片手を真上へ突き上げる。',
      B: notes([[0, -0.4, -0.2], [1, 0.25, -0.35], [1.5, 0.5, -0.1]]), R: notes([[3, 0.3, 1]]), L: notes([[3, -0.45, -0.6]]) },
    { id: 'romance', set: 'web', group: 'hit', name: 'ロマンス', source: 'wotagei', beats: 8, level: 3, energy: 'high',
      desc: '斜め上を指して胸へ引く、を1拍に1回。順番は 左左右右左右左左。',
      R: notes(pointAndPull([2, 3, 5], 1)), L: notes(pointAndPull([0, 1, 4, 6, 7], -1)) },
    { id: 'waack_lines', set: 'web', group: 'hit', name: '腕の線', source: 'waacking', beats: 4, level: 2, energy: 'mid',
      desc: '伸ばした両腕で、下、真横、真上、真横と1拍ずつ線を作る。',
      R: notes([[0, 0.3, -0.95], [1, 1, 0.25], [2, 0.3, 1], [3, 1, 0.25]]), L: 'mirror' },
    { id: 'hitch_hike', set: 'web', group: 'hit', name: 'ヒッチハイク', source: 'locking', beats: 4, level: 1, energy: 'mid',
      desc: '親指を外へ向け、片手を3回に分けて外へ出していく。4拍目は止める。次は反対の手。',
      R: notes([[0, 0.35, -0.1], [1, 0.65, 0.1], [2, 0.98, 0.3]]) },
    // after single figures of para para videos, chosen on the ideas page (round 4)
    { id: 'stack_slash', set: 'web', group: 'hit', name: '重ねて、片腕を払う', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '胸の前で前腕を重ね、右腕を斜め上へ伸ばし切る。もう一度重ねて、次は左腕。',
      R: notes([[0, -0.15, 0.1], [1, 0.8, 0.9], [2, -0.15, -0.2]]), L: notes([[0, 0.15, -0.2], [2, 0.15, 0.1], [3, -0.8, 0.9]]) },
    { id: 'slash_up_down', set: 'web', group: 'hit', name: '重ねて、上へ下へ払う', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '前腕を重ねて片腕を斜め上へ、もう一度重ねて同じ腕を斜め下へ。体が片側へ大きく伸びる。',
      R: notes([[0, -0.15, 0.1], [1, 0.8, 0.9], [2, -0.15, -0.15], [3, 0.8, -0.7]]), L: notes([[0, 0.15, -0.2], [2, 0, -0.4]]) },
    { id: 'prayer_up', set: 'web', group: 'hit', name: '合掌を頭の上へ', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '胸の前で合わせた手をそのまま頭の上へ突き上げ、開いて、下ろす。',
      R: notes([[2, 0.75, 0.85], [3, 0.7, -0.55]]), L: 'mirror', B: notes([[0, 0, -0.05], [1, 0, 0.98]]) },
    { id: 'scoop_over', set: 'web', group: 'trace', name: 'すくって、反対の斜め上へ', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '合わせた両手で斜め下からすくい、体の前を低く通って反対の斜め上まで振り上げる。',
      B: rail([[0, -0.65, -0.45], [0.75, 0, -0.75], [1.5, 0.6, -0.1], [2.25, 0.6, 0.85]]) },
    { id: 'claw_pull', set: 'web', group: 'trace', name: '爪でかき下ろす', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '両手を同じ側の頭の上に構え、1拍でかき下ろす。右、左の順。',
      R: [rail([[0, 0.8, 0.9], [1, 0.65, -0.05]]), rail([[2, -0.3, 0.95], [3, -0.2, -0.15]])],
      L: [rail([[0, 0.3, 0.95], [1, 0.2, -0.15]]), rail([[2, -0.8, 0.9], [3, -0.65, -0.05]])] },
    { id: 'elbow_fan', set: 'web', group: 'trace', name: '肘を支えて扇を開く', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '片手で反対の肘を支え、支えられた前腕を胸の前から外へゆっくり開く。',
      R: rail([[0, -0.2, -0.3], [0.75, 0.2, -0.05], [1.5, 0.55, 0.1], [2.5, 0.85, 0.4]]), L: notes([[0, 0.2, -0.5]]) },
    // after lesson videos, chosen on the ideas page (round 6)
    { id: 'head_open', set: 'web', group: 'trace', name: '頭に手を添えて、反対を開く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手を頭の横に添えて2回軽く弾ませ、その間に左手を胸の前から真横へ開く。2拍ごとに左右を入れ替える。',
      R: [notes([[0, 0.42, 0.62], [1, 0.5, 0.78]]), rail([[2, 0.2, 0.05], [3, 0.95, 0.2]])],
      L: [rail([[0, -0.2, 0.05], [1, -0.95, 0.2]]), notes([[2, -0.42, 0.62], [3, -0.5, 0.78]])] },
    { id: 'one_flap', set: 'web', group: 'trace', name: '片手で2回羽ばたいて伸ばす', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手を肩の前から外の下へ、1拍ずつ2回羽ばたかせる。4拍目に斜め上へ伸ばす。左手は休み。',
      R: [rail([[0, 0.42, 0.4], [0.5, 0.8, 0.02], [1, 0.42, 0.4], [1.5, 0.8, 0.02], [2, 0.42, 0.4]]), notes([[3, 0.85, 0.8]])] },
  ];

  // ---- movement qualities ---------------------------------------------------
  // The six qualities of dance teaching (NSW HSC Dance, "Time and dynamics"): percussive
  // (sharp, start-stop), sustained (smooth, continuous), swinging (to and fro, circling),
  // suspended (hanging, hovering), collapse (falling, sinking) and vibratory (trembling).
  // Each move gets its main quality, and a second one where it is both. The composer weighs
  // them by the genre the player picks (docs/choreography-theory.md, chapter 7).
  const QUALITIES = ['percussive', 'sustained', 'swinging', 'suspended', 'collapse', 'vibratory'];
  const QUALITY = {
    push_up: ['percussive'], alt_punch_up: ['percussive'], diag_punch: ['percussive'], punch_down: ['percussive', 'collapse'],
    push_side: ['percussive'], alt_side_punch: ['percussive'], point_diag: ['percussive'], cross_open: ['percussive'],
    alt_up_down: ['percussive'], clap_open: ['percussive'],
    arm_circle_out: ['swinging'], arm_circle_in: ['swinging'], one_arm_circle: ['swinging'], big_alt_circles: ['swinging'],
    waack_alt: ['swinging', 'percussive'], figure_eight: ['sustained', 'swinging'],
    arm_wave: ['sustained'], hand_wave: ['vibratory'], sway_both: ['swinging'], cross_swap: ['swinging'],
    scoop: ['sustained'], pull_down: ['collapse', 'sustained'], tut_box: ['percussive'], tut_steps: ['percussive'],
    gassho_circle: ['swinging'], shoulder_push_up: ['percussive'], open_close: ['percussive'], diagonal_slash: ['percussive', 'collapse'],
    wave_down: ['vibratory', 'collapse'], extend_fold: ['percussive'], kazasu: ['suspended'], guts: ['percussive'],
    point_twice: ['percussive'], circle_meet_open: ['swinging', 'percussive'], clap_moving: ['percussive'],
    y_up: ['percussive'], open_one: ['sustained'], shoulder_drop: ['percussive', 'collapse'], chop_down: ['percussive', 'collapse'],
    point_side_low: ['percussive'], y_join: ['percussive'], open_join: ['percussive'],
    flow_side: ['sustained'], long_rise: ['sustained', 'suspended'], wave2_clap: ['swinging'], draw_z: ['percussive'],
    draw_triangle: ['percussive'], draw_heart: ['sustained'], throw_diag: ['percussive'], side_circles: ['swinging'],
    diag_alt_112: ['percussive', 'suspended'], open_3steps: ['percussive'], cross_rise: ['swinging'], point_opposite: ['percussive'],
    cross_strike_down: ['percussive', 'collapse'], cross_high: ['percussive'], cross_open_high: ['percussive'],
    clap_high_down: ['collapse', 'sustained'], low_join_rise: ['suspended', 'sustained'], knee_shoulder: ['percussive', 'collapse'],
    pendulum: ['swinging'],
    poi_same_together: ['swinging'], poi_same_split: ['swinging'], conduct_2: ['swinging'], conduct_4: ['percussive'],
    circle_even: ['sustained'], circle_whip: ['swinging'],
    fan_open: ['percussive', 'vibratory'], windmill: ['percussive'], relay_circle: ['swinging'], sym_steps_down: ['percussive', 'collapse'],
    base_one_hand: ['percussive'], tap_hold_flow: ['suspended', 'sustained'], pull_center_out: ['percussive'],
    jd_elbow_jab: ['percussive'], jd_hip_rise: ['sustained'], jd_head_flutter: ['vibratory'], jd_half_circle: ['swinging'],
    jd_hat: ['swinging'], jd_elbow_flap: ['percussive'], jd_cactus: ['percussive'], jd_s_flow: ['sustained'],
    jd_low_cross: ['percussive'], jd_big_drop: ['collapse', 'sustained'], jd_gather_chest: ['sustained'], jd_drop_turns: ['collapse'],
    jd_getdown: ['collapse'], jd_tarzan: ['percussive'], jd_overhead: ['swinging'], jd_scoop_hip: ['sustained'],
    jd_wipe_over: ['swinging'], jd_double_arc: ['swinging', 'collapse'], jd_punch_hold: ['percussive', 'suspended'],
    jd_double_punch: ['vibratory', 'percussive'], jd_double_punch_both: ['vibratory', 'percussive'], jd_wave_overhead: ['swinging'],
    jd_robot: ['percussive'], jd_pump_hold: ['suspended'],
    jd_two_circles: ['swinging'], jd_flat_round: ['swinging'], jd_low_swing: ['swinging'], jd_circle_down_up: ['swinging'],
    jd_side_arc_up: ['sustained'],
    low_punch: ['percussive'],
    fan_punch: ['percussive'],
    diag_open: ['percussive'],
    cross_low_v: ['percussive'],
    side_down: ['percussive', 'collapse'],
    propeller: ['percussive'],
    side_triangle: ['percussive'],
    cross_fall: ['swinging', 'collapse'],
    diag_sway: ['swinging'],
    tilt_circle: ['swinging'],
    side_start_circle: ['swinging'],
    tall_eight: ['sustained', 'swinging'],
    growing_pendulum: ['swinging'],
    l_switch: ['percussive'], rising_wave: ['sustained'],
    bow_switch: ['percussive'], s_switch: ['percussive'], rosario: ['swinging', 'collapse'], ppph: ['percussive'],
    romance: ['percussive'], waack_lines: ['percussive'], hitch_hike: ['percussive'],
    stack_slash: ['percussive'], slash_up_down: ['percussive'], prayer_up: ['percussive', 'suspended'],
    scoop_over: ['swinging', 'sustained'], claw_pull: ['percussive', 'collapse'], elbow_fan: ['sustained'],
    head_open: ['sustained'], one_flap: ['swinging'],
  };
  for (const m of moves) m.quality = QUALITY[m.id] || [];

  // What the composer never picks on its own: the set 'candidate' (preview and trial maps only) and
  // the two lists below. The parts of trial 14 (set 'jdc') were adopted on the ideas page on
  // 2026-12-23, but for those whose hands stay within about 25 cm of a move that is here already:
  //  - at another timing: danced inside a combination only (see combos)
  //  - at the same timing: not used (cactus is diag_punch, robot the first half of low_punch)
  // romance fills a whole phrase, so it is danced as a combination too
  const PREVIEW_ONLY_SETS = new Set(['candidate']);
  const COMBO_ONLY = new Set(['jd_hip_rise', 'jd_big_drop', 'jd_tarzan', 'jd_double_punch_both', 'jd_flat_round', 'romance']);
  const TOO_ALIKE = new Set(['jd_cactus', 'jd_robot']);
  const comboOnly = (m) => COMBO_ONLY.has(m.id);
  const tooAlike = (m) => TOO_ALIKE.has(m.id);
  const previewOnly = (m) => PREVIEW_ONLY_SETS.has(m.set) || comboOnly(m) || tooAlike(m);

  // ---- body moves (walls) -------------------------------------------------
  // wall: the wall that makes the move (synth-writer kinds). A 'right' wall makes the
  // player lean left (checked on Quest: hits on the left never touched the wall).
  // Other kinds seen on Quest: 'center' is a thin wall that can be dodged to either side;
  // 'angle_right' / 'angle_left' are dodged by leaning a little diagonally away from them.
  // Those are not used as moves yet.
  // R / L: optional hits on the far side of the wall, in time with it (1 beat long).
  const body = [
    { id: 'lean_left', name: '体を左に傾ける', wall: 'right', beats: 1,
      desc: '右側から壁が来て、体を左へ傾けて避ける。手は左側で打つ。',
      R: notes([[0, -0.35, -0.4]]), L: notes([[0, -0.95, 0.0]]) },
    { id: 'lean_right', name: '体を右に傾ける', wall: 'left', beats: 1,
      desc: '左側から壁が来て、体を右へ傾けて避ける。手は右側で打つ。',
      R: notes([[0, 0.95, 0.0]]), L: notes([[0, 0.35, -0.4]]) },
    { id: 'squat', name: '膝を曲げる', wall: 'crouch', beats: 1,
      desc: '頭上の壁をしゃがんで避ける。手は低い位置で打つ。',
      R: notes([[0, 0.45, -0.85]]), L: 'mirror' },
  ];
  // The hits of a body move may go beyond the reach limits: the body leans, steps or
  // squats toward them, so the reach measured standing does not apply (free: true).
  for (const b of body) for (const h of ['R', 'L']) if (b[h] && b[h] !== 'mirror') b[h].free = true;

  // ---- phrases (8 counts) -------------------------------------------------
  // step: { move: id } or { pose: id, beats: n }; mirror: true flips that step.
  const phrases = [
    { id: 'basic_push', name: '押し出しの基本', level: 1, energy: 'low',
      steps: [{ move: 'push_side' }, { move: 'push_side' }, { move: 'push_up' }, { move: 'push_up' }] },
    { id: 'punch_rush', name: '突き上げラッシュ', level: 2, energy: 'high',
      steps: [{ move: 'alt_punch_up' }, { move: 'diag_punch' }, { move: 'punch_down' }] },
    { id: 'cheer_hits', name: 'チアのヒット', level: 1, energy: 'mid',
      steps: [{ pose: 'high_v' }, { pose: 'low_v' }, { pose: 't' }, { pose: 'daggers' },
              { pose: 'diagonal' }, { pose: 'diagonal', mirror: true }, { pose: 'touchdown' }, { pose: 'hips' }] },
    { id: 'parapara_circles', name: 'パラパラ回し', level: 2, energy: 'mid',
      steps: [{ move: 'arm_circle_out' }, { move: 'arm_circle_out' }, { move: 'diag_punch' }, { move: 'diag_punch' }] },
    { id: 'wave_clap', name: 'ウェーブと手拍子', level: 2, energy: 'mid',
      steps: [{ move: 'arm_wave' }, { move: 'clap_open' }, { move: 'sway_both' }, { move: 'clap_open' }] },
    { id: 'tutting_set', name: 'タッティング', level: 2, energy: 'low',
      steps: [{ move: 'tut_box' }, { move: 'tut_steps' }] },
    { id: 'chorus_hook', name: 'サビの決め', level: 2, energy: 'high',
      steps: [{ move: 'sway_both' }, { move: 'sway_both', mirror: true }, { move: 'point_diag' }, { move: 'point_diag', mirror: true }] },
    { id: 'waack_set', name: 'ワック', level: 4, energy: 'high',
      steps: [{ move: 'waack_alt' }, { move: 'waack_alt' }, { move: 'pull_down' }, { move: 'push_up' }] },
  ];

  // ---- combinations (8 counts) ----------------------------------------------
  // Chosen on the ideas page. Unlike the example phrases above, the composer dances these whole
  // as a phrase (COMBO_CHANCE in src/composer.js), as they are or mirrored.
  const combos = [
    { id: 'rising_punch', name: '下から上へ突き上がる', level: 2, energy: 'high',
      desc: '斜め下、真横、斜め上と、突き出す角度を8カウントかけて上げる。',
      steps: [{ move: 'low_punch', mirror: true }, { move: 'fan_punch' }] },
    { id: 'one_one_both', name: '右、左、両手', level: 1, energy: 'high',
      desc: '片手のYを右、左と見せてから、両手で大きく開いて突き下ろす。',
      steps: [{ move: 'y_up' }, { move: 'y_up', mirror: true }, { move: 'cross_low_v' }, { move: 'punch_down' }] },
    { id: 'sway_clap', name: '斜めに揺れて手拍子', level: 2, energy: 'mid',
      desc: '斜めの振りを右、左。開いて手拍子し、下のVで決める。',
      steps: [{ move: 'diag_sway' }, { move: 'diag_sway', mirror: true }, { move: 'clap_open' }, { pose: 'low_v', prep: true, beats: 2 }] },
    { id: 'eight_diag', name: '8の字から斜めの一直線', level: 3, energy: 'mid',
      desc: 'なめらかな縦の8の字のあと、鋭い斜めの押し出しで締める。',
      steps: [{ move: 'tall_eight' }, { move: 'diag_open' }] },
    { id: 'quiet_flow', name: '流して払う', level: 1, energy: 'low',
      desc: '横へゆっくり流し、右、左と斜め下へ払う。',
      steps: [{ move: 'flow_side' }, { move: 'cross_fall' }, { move: 'cross_fall', mirror: true }] },
    { id: 'corners', name: '三角から対角へ', level: 2, energy: 'mid',
      desc: '右手で横向きの三角を刻み、左手が対角を大きく指す。',
      steps: [{ move: 'side_triangle' }, { move: 'point_opposite', mirror: true }] },
    { id: 'both_hands', name: '両手をそろえた8カウント', level: 2, energy: 'mid',
      desc: '両手をそろえて小さく、大きくと振ってから、右上、左上へ投げる。',
      steps: [{ move: 'growing_pendulum' }, { move: 'throw_diag' }] },
    { id: 'drop_rise', name: 'しゃがんで立ち上がる', level: 2, energy: 'high',
      desc: '突き下ろした勢いで壁の下にしゃがみ、両手を合わせて真上まで振り上げる。',
      steps: [{ move: 'punch_down' }, { body: 'squat' }, { move: 'low_join_rise' }, { rest: 1 }] },
    { id: 'lean_reach', name: '傾いて遠くへ', level: 2, energy: 'high',
      desc: '斜め上へ振り上げながら、壁を避けて体を右、左へ傾ける。斜めの一直線で締める。',
      steps: [{ move: 'cross_rise', lean: 'right' }, { move: 'cross_rise', mirror: true, lean: 'left' }, { move: 'diag_open' }] },
    // adopted on the ideas page, 2026-12-23
    { id: 'slash_open', name: '切って、交差から開く', level: 2, energy: 'high',
      desc: '片手で振り下ろした先がそのまま交差の形になり、一気にVへ開く。最後は斜めの決め。',
      steps: [{ move: 'chop_down' }, { move: 'cross_low_v' }, { move: 'punch_down' }, { pose: 'diagonal', prep: true, beats: 2 }] },
    { id: 'straight_lines', name: '一直線と直角', level: 2, energy: 'mid',
      desc: '両腕の一直線を回すプロペラから、直角のL、下のVへ。',
      steps: [{ move: 'propeller' }, { pose: 'l', prep: true, beats: 2 }, { pose: 'low_v', prep: true, beats: 2 }] },
    { id: 'circle_hit', name: '倒した円から真上の決め', level: 2, energy: 'mid',
      desc: '斜めの円を2回まわして勢いをつけ、1拍溜めてから真上で決める。',
      steps: [{ move: 'tilt_circle' }, { move: 'tilt_circle' }, { rest: 1 }, { pose: 'touchdown', prep: true, beats: 2 }, { rest: 1 }] },
    { id: 'romance_eight', name: 'ロマンス', level: 3, energy: 'high',
      desc: '斜め上を指して胸へ引く、を8回。順番は 左左右右左右左左。ヲタ芸の代表的な技。',
      steps: [{ move: 'romance' }] },
    // moves that seldom fit between others, danced right and left as a whole phrase
    { id: 'ppph_twice', name: '左右でパン・パパン・ヒュー', level: 2, energy: 'high',
      desc: '手拍子3回から片手の突き上げを、右、左と続ける。',
      steps: [{ move: 'ppph' }, { move: 'ppph', mirror: true }] },
    { id: 'circles_turn', name: '左右で大きな円', level: 2, energy: 'mid',
      desc: '片手の大きな円を下回り、上回りと続け、反対の手でくり返す。',
      steps: [{ move: 'jd_circle_down_up' }, { move: 'jd_circle_down_up', mirror: true }] },
    // built from the parts that are like another move but at another timing (COMBO_ONLY). No part
    // starts where the one before ended: the composer takes that for hitting a spot twice
    { id: 'punch_rush', name: '片手、両手で2連続', level: 2, energy: 'high',
      desc: '2連続の突き上げを片手で、1拍休んで両手で。',
      steps: [{ move: 'jd_double_punch' }, { move: 'jd_double_punch_both' }] },
    { id: 'arc_drop', name: '頭上の弧から大きく下ろす', level: 2, energy: 'mid',
      desc: '頭の上で右手、左手と順に弧を描き、両手で外側を大きく回して3拍かけて下ろす。',
      steps: [{ move: 'jd_wipe_over' }, { move: 'jd_wipe_over', mirror: true }, { move: 'jd_big_drop' }] },
    { id: 'cross_burst', name: '低く交差して弾ける', level: 2, energy: 'high',
      desc: '右、左と横へ短く突き、腰の前で交差して、斜め上へ一気に弾ける。',
      steps: [{ move: 'jd_elbow_jab' }, { move: 'jd_elbow_jab', mirror: true }, { move: 'jd_low_cross' }, { move: 'jd_tarzan' }] },
    { id: 'round_rise', name: '両手で横切って振り上げる', level: 2, energy: 'mid',
      desc: '両手を合わせて胸の下を横切り、外側を通って頭の上まで振り上げ、Tで決める。',
      steps: [{ move: 'jd_flat_round' }, { move: 'jd_side_arc_up' }, { pose: 't', prep: true, beats: 2 }] },
    { id: 'lift_drop', name: '引き上げて片手ずつ落とす', level: 1, energy: 'mid',
      desc: '両手を腰から肩まで引き上げ、右、左と真下へ落とし、真上で決める。',
      steps: [{ move: 'jd_hip_rise' }, { move: 'jd_drop_turns' }, { pose: 'touchdown', prep: true, beats: 2 }] },
    // round 4: with the figures of the para para videos (put together here, no routine is copied)
    { id: 'k_diag_bow', name: 'K と斜めの弓で伸ばし切る', level: 2, energy: 'high',
      desc: 'K を右、左、斜めの弓を右、左。どれも体を片側へ傾けて、腕を伸ばし切る。',
      steps: [{ pose: 'k', prep: true, beats: 2 }, { pose: 'k', prep: true, beats: 2, mirror: true }, { pose: 'diag_bow', prep: true, beats: 2 }, { pose: 'diag_bow', prep: true, beats: 2, mirror: true }] },
    { id: 'slash_pair', name: '払って、両腕をそろえる', level: 2, energy: 'high',
      desc: '重ねた腕を右、左と払い、両腕をそろえて真横へ、反対の斜め上へ。',
      steps: [{ move: 'stack_slash' }, { pose: 'side_pair', prep: true, beats: 2 }, { pose: 'up_pair', prep: true, beats: 2, mirror: true }] },
    { id: 'prayer_claw', name: '合掌から爪', level: 2, energy: 'high',
      desc: '合掌を突き上げて開いて下ろし、頭の上から右、左とかき下ろす。',
      steps: [{ move: 'prayer_up' }, { move: 'claw_pull' }] },
    { id: 'scoop_punch', name: 'すくって、高く決める', level: 2, energy: 'mid',
      desc: '両手ですくい上げ、反対の斜め上へ両腕を振り、最後は片腕を真上に、反対の手は腰。',
      steps: [{ move: 'scoop_over' }, { pose: 'up_pair', prep: true, beats: 2, mirror: true }, { pose: 'punch', prep: true, beats: 2 }] },
    // round 5, adopted 2026-12-31: what para para videos have often and our maps hardly (beside
    // the head, a high V, a T), finer first and slower at the end
    { id: 'ears_v_t', name: '頭の横から V、T', level: 1, energy: 'high',
      desc: '頭の横、大きなV と1拍ずつ動き、T で2拍止める。2回目は下に開いて止める。',
      steps: [{ pose: 'ears', beats: 1 }, { pose: 'high_v', beats: 1 }, { pose: 't', beats: 2 }, { pose: 'ears', beats: 1 }, { pose: 'high_v', beats: 1 }, { pose: 'low_v', beats: 2 }] },
    { id: 'up_guard', name: '真上から交差、構えて V', level: 1, energy: 'mid',
      desc: '真上、頭の横、胸で交差、横に開く、を1拍ずつ。肩の横で2拍構え、大きなV で2拍止める。',
      steps: [{ pose: 'touchdown', beats: 1 }, { pose: 'ears', beats: 1 }, { move: 'cross_open' }, { pose: 'broken_t', beats: 2 }, { pose: 'high_v', beats: 2 }] },
    { id: 'flap_v', name: 'はばたいて、V で止める', level: 1, energy: 'high',
      desc: '頭の横と T を1拍ずつ2回くり返す。大きなV で2拍、肩の横で2拍止める。',
      steps: [{ move: 'jd_elbow_flap' }, { pose: 'high_v', beats: 2 }, { pose: 'broken_t', beats: 2 }] },
    { id: 'kazasu_v', name: 'かざして、V、T', level: 2, energy: 'mid',
      desc: '右手、左手の順に、反対側の腰から頭の横へ2拍ずつなぞり上げる。大きなV、T と2拍ずつゆっくり開く。',
      steps: [{ move: 'kazasu' }, { pose: 'high_v', beats: 2 }, { pose: 't', beats: 2 }] },
    { id: 'cross_up', name: '胸で重ねて、上へ開く', level: 1, energy: 'mid',
      desc: '右、左と1拍ずつ横に開き、胸で重ねて2拍止める。頭の横、真上と1拍ずつ動き、大きなV で2拍止める。',
      steps: [{ move: 'open_join' }, { pose: 'ears', beats: 1 }, { pose: 'touchdown', beats: 1 }, { pose: 'high_v', beats: 2 }] },
    { id: 'three_lines', name: '線を3つつなぐ', level: 2, energy: 'mid',
      desc: '右手、左手の順に、頭の横から下へ1拍ずつ落とす。1拍待ち、両手で下から斜め上へ3拍かけて大きく広げる。',
      steps: [{ move: 'jd_drop_turns' }, { move: 'rising_wave' }] },
  ];

  // ---- expansion ----------------------------------------------------------
  const mirrorPt = (p) => [p[0], -p[1], p[2]];
  const mirrorTrack = (t) => t && {
    ...t,
    points: t.points.map(mirrorPt),
    ...(t.pivot ? { pivot: [-t.pivot[0], t.pivot[1]] } : {}),
  };

  // a hand's part of a move is one track or a list of tracks
  const list = (x) => (x ? (Array.isArray(x) ? x : [x]) : []);
  const mirrorList = (x) => list(x).map(mirrorTrack);

  // returns { beats, R: [tracks], L: [tracks], B: [tracks] }
  function resolveMove(move, mirror = false) {
    let R = list(move.R), L = move.L === 'mirror' ? mirrorList(move.R) : list(move.L), B = list(move.B);
    if (mirror) [R, L, B] = [mirrorList(L), mirrorList(R), mirrorList(B)];
    return { beats: move.beats, R, L, B };
  }

  // prep: the hands are set at the pose's start (pose.prep) first, and hit the pose halfway
  // through `beats` (a 2-count pose: the start on 1, the pose on 2)
  function resolvePose(pose, mirror = false, beats = 1, prep = false) {
    const left = (p) => (p.L === 'mirror' ? p.R && [-p.R[0], p.R[1]] : p.L);
    const at = prep && pose.prep ? beats / 2 : 0;
    const pts = (xy, from) => {
      const out = [];
      if (from && at) out.push([0, from[0], from[1]]);
      if (xy) out.push([at, xy[0], xy[1]]);
      return out.length ? Object.assign(notes(out), pose.close ? { close: true } : {}) : null;
    };
    const pr = prep && pose.prep ? { R: pose.prep.R, L: left(pose.prep) } : {};
    return resolveMove({ beats, R: pts(pose.R, pr.R), L: pts(left(pose), pr.L), B: pts(pose.B) }, mirror);
  }

  const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  const poseIndex = byId(poses), moveIndex = byId(moves), bodyIndex = byId(body);

  // Time a hand gets to travel from the end of one move to the start of the next,
  // when the two do not meet at the same spot.
  const TRANSITION_BEATS = 0.5;
  const samePlace = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]) < 0.02;
  const sameTime = (a, b) => Math.abs(a - b) < 1e-6;

  // Puts one hand's tracks in order. If the next hit (of this hand, or a both-hands
  // note) comes sooner than TRANSITION_BEATS after a track ends and somewhere else,
  // the tail of the track is cut so the hand has time to get there.
  // A rail that ends exactly where and when the next rail starts is left as is:
  // the next rail's head then marks the end (repeated circles get one head per turn).
  function joinTracks(tracks, barriers = []) {
    // notes are separate hits: split them so one note never trims the notes after it
    const own = tracks.flatMap((tr) => (tr.kind === 'notes'
      ? tr.points.map((p) => ({ ...tr, points: [p.slice()] }))
      : [{ ...tr, points: tr.points.slice() }]))
      .sort((a, b) => a.points[0][0] - b.points[0][0]);
    const out = [];
    own.forEach((tr, i) => {
      const t0 = tr.points[0][0];
      const next = own.slice(i + 1).concat(barriers)
        .map((x) => x.points.find((p) => p[0] > t0 + 1e-6))
        .filter(Boolean)
        .sort((a, b) => a[0] - b[0])[0];
      // a rail that runs straight into the next one (same time, same spot: a chain of
      // rails such as the quarters of a circle) needs no room to move between them
      const z = tr.points[tr.points.length - 1];
      const chained = next && tr.kind === 'rail' && sameTime(z[0], next[0]) && samePlace(z, next);
      if (next && !chained) {
        const limit = next[0] - TRANSITION_BEATS;
        const tooClose = (p) => p[0] > limit + 1e-6 && !(sameTime(p[0], next[0]) && samePlace(p, next));
        const kept = tr.points.filter((p) => !tooClose(p));
        if (!kept.length) return;
        tr.points = kept;
        if (tr.kind === 'rail' && kept.length < 2) tr.kind = 'notes';  // too short to stay a rail
      }
      out.push(tr);
    });
    return out;
  }

  // Beats within which the hand's next hit at the same spot already marks a rail's end.
  const END_MARK_BEATS = 1;

  // Every rail ends on a hit note, unless
  //  - something of the same hand (or a both-hands note) is already there at that moment, or
  //  - the hand's next hit is at the same spot within END_MARK_BEATS (it marks the end,
  //    and an extra note would make the hand hit the same spot twice).
  function addEndHits(tracks, barriers = []) {
    const out = tracks.slice();
    const others = tracks.concat(barriers);
    for (const tr of tracks) {
      if (tr.kind !== 'rail') continue;
      const end = tr.points[tr.points.length - 1];
      const taken = others.some((o) => o !== tr && o.points.some((p) => sameTime(p[0], end[0])));
      const next = others.filter((o) => o !== tr).map((o) => o.points[0])
        .filter((p) => p[0] > end[0] + 1e-6).sort((a, b) => a[0] - b[0])[0];
      const marked = next && next[0] - end[0] <= END_MARK_BEATS + 1e-6 && samePlace(next, end);
      if (!taken && !marked) out.push({ kind: 'notes', points: [end.slice()], endHit: true, ...(tr.pivot ? { pivot: tr.pivot } : {}) });
    }
    return out.sort((a, b) => a.points[0][0] - b.points[0][0]);
  }

  // concatenates the steps of a phrase into one { beats, R:[tracks], L:[...], B:[...] }
  const MIRROR_WALL = { right: 'left', left: 'right', angle_right: 'angle_left', angle_left: 'angle_right' };

  // steps: { move } | { pose, beats, prep } | { body } (a wall with hits) | { rest: beats }
  // (any but a rest may also have mirror, stretch and size; a move also snap)
  // lean: 'left' | 'right' on a pose or move (after its mirror): the body leans that way, with a
  // wall from the other side when the hands are farthest out that way, and the step's notes
  // reach that much farther (its tracks get lean: +1 right / -1 left, see DanceLayout.toObjects)
  // out.walls lists the walls of body steps and leaning steps: { beat, wall }
  function expandPhrase(phrase, mirror = false) {
    const out = { beats: 0, R: [], L: [], B: [], walls: [] };
    for (const step of phrase.steps) {
      if (step.rest) { out.beats += step.rest; continue; }
      const flip = !!step.mirror !== !!mirror;
      let res;
      if (step.pose) res = resolvePose(poseIndex[step.pose], flip, step.beats || 1, !!step.prep);
      else if (step.body) {
        const b = bodyIndex[step.body];
        res = resolveMove(b, flip);
        if (b.wall) out.walls.push({ beat: out.beats, wall: flip ? (MIRROR_WALL[b.wall] || b.wall) : b.wall });
        if (step.beats) res.beats = step.beats;
      } else {
        const mv = moveIndex[step.move];
        res = resolveMove(mv, flip);
        for (const w of mv.walls || []) out.walls.push({ beat: r3(out.beats + w.beat * (step.stretch || 1)), wall: flip ? (MIRROR_WALL[w.wall] || w.wall) : w.wall });
      }
      // stretch: n times slower (a move danced at half speed in a calmer part of the song)
      if (step.stretch && step.stretch !== 1) {
        const k = step.stretch;
        const st = (t) => ({ ...t, points: t.points.map((p) => [p[0] * k, p[1], p[2]]) });
        res = { ...res, R: res.R.map(st), L: res.L.map(st), B: res.B.map(st), beats: res.beats * k };
      }
      // snap: every rail is drawn in this share of its time, and the hands stay where it ends
      if (step.snap && step.snap !== 1) {
        const sn = (t) => (t.kind !== 'rail' ? t : { ...t, points: t.points.map((p) => [t.points[0][0] + (p[0] - t.points[0][0]) * step.snap, p[1], p[2]]) });
        res = { ...res, R: res.R.map(sn), L: res.L.map(sn), B: res.B.map(sn) };
      }
      // size: smaller around the body center (a calmer part of the song danced smaller)
      if (step.size && step.size !== 1) {
        const z = step.size;
        const sz = (t) => ({ ...t, points: t.points.map((p) => [p[0], r3(p[1] * z), r3(p[2] * z)]), ...(t.pivot ? { pivot: [t.pivot[0] * z, t.pivot[1] * z] } : {}) });
        res = { ...res, R: res.R.map(sz), L: res.L.map(sz), B: res.B.map(sz) };
      }
      // leaning: the wall comes when the hands are farthest out to the lean side
      const lean = step.lean && !step.body ? (step.lean === 'right') !== !!mirror ? 1 : -1 : 0;
      if (lean) {
        let best = null;
        for (const h of ['R', 'L', 'B']) for (const t of res[h]) for (const p of t.points) if (!best || p[1] * lean > best[1] * lean + 1e-9 || (Math.abs(p[1] * lean - best[1] * lean) < 1e-9 && p[0] > best[0])) best = p;
        if (best) out.walls.push({ beat: r3(out.beats + best[0]), wall: lean > 0 ? 'left' : 'right' });
      }
      for (const h of ['R', 'L', 'B']) {
        for (const t of res[h]) out[h].push({ ...t, ...(lean ? { lean } : {}), points: t.points.map((p) => [r3(p[0] + out.beats), p[1], p[2]]) });
      }
      out.beats += res.beats;
    }
    // both-hands rails (yellow) also end on a note, unless a hand is busy at that moment
    out.B = addEndHits(joinTracks(out.B, out.R.concat(out.L)), out.R.concat(out.L));
    out.R = addEndHits(joinTracks(out.R, out.B), out.B);
    out.L = addEndHits(joinTracks(out.L, out.B), out.B);
    return out;
  }

  // a single pose or move, expanded the same way as a phrase
  // prep: a pose from its start, over 2 counts (see resolvePose)
  const expandItem = (type, id, mirror = false, prep = false) =>
    expandPhrase({ steps: [type === 'pose' ? (prep && poseIndex[id].prep ? { pose: id, prep: true, beats: 2 } : { pose: id }) : { move: id }] }, mirror);

  // ---- rail geometry -----------------------------------------------------
  function catmull(p0, p1, p2, p3, u) {
    const u2 = u * u, u3 = u2 * u;
    return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  }
  // [x, y] on a rail track at beat t (t is clamped to the rail)
  function railAt(track, t) {
    const P = track.points;
    if (P.length === 1) return [P[0][1], P[0][2]];
    let i = 0;
    while (i < P.length - 2 && t > P[i + 1][0]) i++;
    const a = P[i], b = P[i + 1];
    const u = b[0] === a[0] ? 0 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    if (track.interp === 'linear') return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    const p0 = P[Math.max(0, i - 1)], p3 = P[Math.min(P.length - 1, i + 2)];
    return [catmull(p0[1], a[1], b[1], p3[1], u), catmull(p0[2], a[2], b[2], p3[2], u)];
  }

  // body coordinates -> Synth Riders grid units (1 unit = 0.1365 m).
  // Normal reach of the first Quest trial (89 x 55 cm) felt right.
  const DEFAULT_SCALE = { x: 6.5, y: 4 };

  // The shoulder line of the body coordinates: an arm straight out to the side (T, L, bow,
  // broken T) is at this y.
  const SHOULDER_LINE = 0.25;
  // The shoulder's distance from the body center: an arm straight up or down (touchdown,
  // punch, the up arm of L, low touchdown) is at about this x.
  const SHOULDER_X = 0.3;

  // body x -> grid x. Without a measured shoulder: x * scale.x. With one (scale.shoulderX,
  // grid units): an arm straight up goes above the player's shoulder, the body center stays
  // in the middle and x = +-1 (an arm straight out) stays where it was.
  function gridX(x, scale) {
    if (scale.shoulderX == null) return x * scale.x;
    const a = Math.abs(x), sx = Math.min(0.8 * scale.x, Math.max(0, scale.shoulderX));
    const g = a <= SHOULDER_X ? a / SHOULDER_X * sx : sx + (a - SHOULDER_X) / (1 - SHOULDER_X) * (scale.x - sx);
    return x < 0 ? -g : g;
  }

  // body y -> grid y. Without a measured shoulder: y * scale.y + scale.dy, the same stretch
  // everywhere. With one (scale.shoulderY, grid units): the shoulder line goes to the measured
  // shoulder, and above / below it the body stretches to the same top (y = 1) and bottom
  // (y = -1) as without it. So an arm out to the side is at the player's shoulder, an arm up
  // still reaches the top, and the chest (y = 0) is below the shoulder.
  function gridY(y, scale) {
    const dy = scale.dy || 0;
    if (scale.shoulderY == null) return y * scale.y + dy;
    const top = scale.y + dy, bottom = -scale.y + dy, span = top - bottom;
    const sh = Math.min(top - 0.1 * span, Math.max(bottom + 0.1 * span, scale.shoulderY));
    return y >= SHOULDER_LINE
      ? sh + (y - SHOULDER_LINE) / (1 - SHOULDER_LINE) * (top - sh)
      : sh + (y - SHOULDER_LINE) / (1 + SHOULDER_LINE) * (sh - bottom);
  }

  // Converts a point of a track. Shapes (tracks with a pivot) keep their proportions:
  // the pivot moves with the reach scale, the shape around it uses scale.x both ways.
  // scale.dy (optional) moves everything up or down, in grid units
  // scale.shoulderY / shoulderX (optional): the measured shoulder, see gridY / gridX
  // scale.clamp (optional): (gx, gy) => [gx, gy], keeps points inside the reach limits
  function toGrid(track, x, y, scale = DEFAULT_SCALE) {
    let g;
    if (track && track.pivot) {
      const [px, py] = track.pivot;
      g = [gridX(px, scale) + (x - px) * scale.x, gridY(py, scale) + (y - py) * scale.x];
    } else g = [gridX(x, scale), gridY(y, scale)];
    // free tracks (hits of a lean / squat) are not pulled in by the reach limits
    return scale.clamp && !(track && track.free) ? scale.clamp(g[0], g[1]) : g;
  }

  // a move danced by one hand only (the other hand can answer it), whatever set it is from
  const oneHandCache = new Map();
  function oneHand(id) {
    if (!oneHandCache.has(id)) {
      const ex = expandPhrase({ steps: [{ move: id }] });
      oneHandCache.set(id, !ex.B.length && (!ex.R.length || !ex.L.length));
    }
    return oneHandCache.get(id);
  }

  // ---- variants: a move danced another way ----------------------------------
  // For repeats that are not quite the same (compose's opts.vary; docs/dance-system.md, V1). Each
  // changes one thing and keeps the rhythm: the hits and the starts of the rails stay on the same
  // beats. A variant is in moveIndex only (id: the move's id + '~' + kind, of: the move's id), so
  // it is never picked by itself. variants: move id -> { kind: variant id }.
  // Moves that draw or stand for something lose it upside down (a heart, a letter, a famous pose).
  const ONE_WAY_UP = ['draw_z', 'draw_triangle', 'draw_heart', 'side_triangle', 'guts', 'conduct_2', 'conduct_4', 'rosario', 'romance', 'ppph', 'hitch_hike', 'jd_cactus', 's_switch', 'l_switch', 'bow_switch', 'hand_wave', 'throw_diag'];
  const VARIANTS = { both: '両手で', flip: '上下を逆に', retro: '逆回し' };
  const variants = {};
  {
    const map = (tracks, f, pivot) => tracks.map((t) => ({ ...t, points: t.points.map(f), ...(t.pivot && pivot ? { pivot: pivot(t.pivot) } : {}) }));
    const down = (p) => [p[0], p[1], -p[2]];
    const starts = (ex) => JSON.stringify([...new Set(['R', 'L', 'B'].flatMap((h) => ex[h].filter((t) => !t.endHit).flatMap((t) => (t.kind === 'rail' ? [t.points[0][0]] : t.points.map((p) => p[0])))))].map((t) => Math.round(t * 48)).sort((a, b) => a - b));
    const shape = (m, mirror) => { const r = resolveMove(m, mirror); return JSON.stringify(['R', 'L', 'B'].map((h) => r[h].map((t) => t.points.map((p) => p.map((v) => Math.round(v * 50) + 0))).sort((a, b) => a[0][0] - b[0][0]))); };
    for (const m of moves) {
      if (m.walls) continue;
      const r = resolveMove(m), ex = expandPhrase({ steps: [{ move: m.id }] }), made = {};
      const pts = ['R', 'L', 'B'].flatMap((h) => r[h].flatMap((t) => t.points)), T = Math.max(...pts.map((p) => p[0]));
      const back = (tracks) => map(tracks, (p) => [r3(T - p[0]), p[1], p[2]], (v) => v.slice()).map((t) => ({ ...t, points: t.points.reverse() }));
      if (oneHand(m.id)) made.both = { R: r.R.concat(mirrorList(r.L)), L: r.L.concat(mirrorList(r.R)), B: [] };
      // the other way up only where it looks different
      if (!ONE_WAY_UP.includes(m.id) && pts.reduce((n, p) => n + Math.abs(p[2]), 0) / pts.length >= 0.3) made.flip = Object.fromEntries(['R', 'L', 'B'].map((h) => [h, map(r[h], down, (v) => [v[0], -v[1]])]));
      made.retro = { R: back(r.R), L: back(r.L), B: back(r.B) };
      for (const [kind, hands] of Object.entries(made)) {
        const v = { ...m, ...hands, id: `${m.id}~${kind}`, of: m.id, variant: kind, name: `${m.name}・${VARIANTS[kind]}` };
        moveIndex[v.id] = v;
        if (starts(expandPhrase({ steps: [{ move: v.id }] })) !== starts(ex) || [false, true].some((x) => shape(v, false) === shape(m, x))) { delete moveIndex[v.id]; continue; }
        (variants[m.id] = variants[m.id] || {})[kind] = v.id;
      }
    }
  }

  // ---- tags: what a move or pose looks like ---------------------------------
  // For asking for more or less of something, in the whole song or in one kind of part (compose's
  // opts.prefer: "banzai often in the chorus"). A move can have several tags. The ones about where
  // the hands are and how they travel are read from the points, so new moves get them by
  // themselves; the ones about what the motion means are lists. The kinds of dance (STYLES) can be
  // asked for in the same way, as 'style:' + kind.
  const TAGS = {
    banzai: { group: '形・高さ', name: '万歳' },
    onehigh: { group: '形・高さ', name: '片手を高く上げる' },
    wide: { group: '形・高さ', name: '横に大きく伸ばす' },
    diagline: { group: '形・高さ', name: '斜め一直線' },
    cross: { group: '形・高さ', name: '腕を交差する' },
    low: { group: '形・高さ', name: '腰から下の低い動き' },
    rise: { group: '動き方', name: '下から上へ上げる' },
    drop: { group: '動き方', name: '上から下へ下ろす' },
    alternate: { group: '動き方', name: '左右交互' },
    onehand: { group: '動き方', name: '片手だけ' },
    joined: { group: '動き方', name: '両手をそろえる' },
    quick: { group: '動き方', name: '細かく刻む' },
    punch: { group: '動作', name: 'パンチ・突き出す' },
    point: { group: '動作', name: '指差し' },
    clap: { group: '動作', name: '手拍子・手を合わせる' },
    slash: { group: '動作', name: '払う・振り下ろす' },
    circle: { group: '動作', name: '腕を回す' },
    wave: { group: '動作', name: 'ウェーブ・流す' },
    sway: { group: '動作', name: '左右に振る' },
    draw: { group: '動作', name: 'ハートや三角を描く' },
  };
  for (const [k, name] of Object.entries(STYLES)) TAGS['style:' + k] = { group: 'ダンスの種類', name };
  const TAG_LISTS = {
    punch: ['push_up', 'alt_punch_up', 'diag_punch', 'punch_down', 'push_side', 'alt_side_punch', 'shoulder_push_up', 'guts', 'throw_diag',
      'jd_elbow_jab', 'jd_punch_hold', 'jd_double_punch', 'jd_double_punch_both', 'low_punch', 'fan_punch', 'diag_open', 'pose:punch'],
    point: ['point_diag', 'point_twice', 'point_side_low', 'point_opposite', 'y_up', 'hitch_hike'],
    clap: ['clap_open', 'clap_moving', 'clap_high_down', 'wave2_clap', 'ppph', 'open_close', 'circle_meet_open', 'open_3steps', 'prayer_up', 'gassho_circle', 'pose:clap'],
    slash: ['diagonal_slash', 'chop_down', 'side_down', 'cross_fall', 'cross_strike_down', 'stack_slash', 'slash_up_down', 'claw_pull', 'shoulder_drop'],
    wave: ['arm_wave', 'rising_wave', 'wave2_clap', 'jd_s_flow', 'flow_side', 'tap_hold_flow', 'long_rise'],
    sway: ['sway_both', 'pendulum', 'growing_pendulum', 'diag_sway', 'jd_low_swing', 'jd_wave_overhead', 'jd_wipe_over'],
    draw: ['draw_z', 'draw_triangle', 'draw_heart', 'side_triangle', 'figure_eight', 'tall_eight'],
  };
  const tagCache = new Map();
  // the tags of a move or pose of the dictionary, as a Set (the ready pose has none)
  function tagsOf(x) {
    const isPose = poseIndex[x.id] === x, key = (isPose ? 'pose:' : '') + x.id;
    if (tagCache.has(key)) return tagCache.get(key);
    const out = new Set();
    tagCache.set(key, out);
    if (isPose && x.id === 'neutral') return out;
    const ex = expandPhrase({ steps: [isPose ? { pose: x.id } : { move: x.id }] }), E = 1e-6;
    for (const [tag, ids] of Object.entries(TAG_LISTS)) if (ids.includes(x.of || key) && !(x.of && x.variant !== 'both' && tag === 'slash')) out.add(tag);
    for (const k of stylesOf(x)) out.add('style:' + k);
    if (x.group === 'circle') out.add('circle');
    if (ex.B.length) out.add('joined');
    // where each hand is: every point it passes, and the ones it starts, hits or stops at
    const pts = (h, all) => ex[h].concat(ex.B).flatMap((tr) => (all || tr.kind !== 'rail' ? tr.points : [tr.points[0], tr.points[tr.points.length - 1]])).sort((a, b) => a[0] - b[0]);
    const all = { R: pts('R', true), L: pts('L', true) }, key2 = { R: pts('R'), L: pts('L') };
    if (!all.R.length || !all.L.length) out.add('onehand');
    const times = [...new Set(all.R.concat(all.L).map((p) => p[0]))];
    // where a hand is at time t: its last point, if not longer than a beat ago
    const at = (h, t) => { const p = all[h].filter((q) => q[0] <= t + E).pop(); return p && t - p[0] <= 1 + E ? p : null; };
    for (const t of times) {
      const r = at('R', t), l = at('L', t);
      if (r && l) {
        if (r[2] >= 0.75 && l[2] >= 0.75 && Math.abs(r[1] + l[1]) < 0.7) out.add('banzai');
        if ((r[1] > 0.25 && r[2] >= 0.6 && l[1] < -0.25 && l[2] <= -0.4) || (l[1] < -0.25 && l[2] >= 0.6 && r[1] > 0.25 && r[2] <= -0.4)) out.add('diagline');
        if (r[1] < l[1] - 0.1) out.add('cross');
      }
      for (const [a, b] of [[r, l], [l, r]]) if (a && a[2] >= 0.75 && !(b && b[2] >= 0.5)) out.add('onehigh');
    }
    for (const h of ['R', 'L']) {
      if (x.group !== 'circle' && key2[h].some((p) => Math.abs(p[1]) >= 0.85 && p[2] >= -0.15 && p[2] <= 0.5)) out.add('wide');
      // up or down: the first long way of each hand, along a rail or from hit to hit (going back
      // to do it again does not count)
      const ways = [], notes = ex[h].concat(ex.B).filter((tr) => tr.kind !== 'rail' && !tr.endHit).flatMap((tr) => tr.points).sort((a, b) => a[0] - b[0]);
      for (const tr of ex[h].concat(ex.B)) if (tr.kind === 'rail') ways.push([tr.points[0], tr.points[tr.points.length - 1]]);
      for (let i = 1; i < notes.length; i++) ways.push([notes[i - 1], notes[i]]);
      const way = ways.sort((a, b) => a[0][0] - b[0][0]).map(([a, b]) => b[2] - a[2]).find((d) => Math.abs(d) >= 0.8);
      if (way) out.add(way > 0 ? 'rise' : 'drop');
      const hits = [...new Set(ex[h].concat(ex.B).filter((tr) => tr.kind !== 'rail' && !tr.endHit).flatMap((tr) => tr.points.map((p) => p[0])))].sort((a, b) => a - b);
      if (hits.some((t, i) => i && t - hits[i - 1] <= 0.5 + E)) out.add('quick');
    }
    if (x.id === 'alt_punch_up') out.delete('drop');          // the hand that starts up only comes back to punch
    const every = all.R.concat(all.L);
    if (every.reduce((n, p) => n + p[2], 0) / every.length <= -0.35) out.add('low');
    // one hand then the other, or both at once with their places swapped at the next hit
    const moves2 = ['R', 'L'].every((h) => key2[h].some((p) => Math.hypot(p[1] - key2[h][0][1], p[2] - key2[h][0][2]) > 0.3));
    if (!isPose && moves2 && !ex.B.length) {
      const near = (p, q) => Math.hypot(p[1] + q[1], p[2] - q[2]) < 0.2;
      const pairs = key2.R.map((p) => [p, key2.L.find((q) => Math.abs(q[0] - p[0]) < 0.26)]).filter(([, q]) => q);
      const swapped = x.group === 'hit' && pairs.length === key2.R.length && !pairs.some(([p, q]) => near(p, q)) && key2.R.every((p) => key2.L.some((q) => near(p, q)));
      if (pairs.length <= Math.max(key2.R.length, key2.L.length) / 2 || swapped) out.add('alternate');
    }
    return out;
  }

  global.DanceDictionary = {
    version: 2,
    poses, moves, groups, body, bodyIndex, phrases, combos,
    poseIndex, moveIndex,
    resolveMove, resolvePose, expandPhrase, expandItem, TRANSITION_BEATS, railAt, toGrid, gridY, gridX, SHOULDER_LINE, SHOULDER_X,
    DEFAULT_SCALE, previewOnly, comboOnly, tooAlike, oneHand, QUALITIES, STYLES, stylesOf, styleUsed, TAGS, tagsOf, VARIANTS, variants,
  };
})(typeof window !== 'undefined' ? window : globalThis);
