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
  // a path with sharp corners, as one straight rail per side: every corner is a new
  // rail head, so the player sees where to turn (one long linear rail was hard to read)
  const corners = (points, pivot) => points.slice(1).map((p, i) => shape([points[i], p], pivot, 'linear'));

  // ---- poses (cheer motions) ---------------------------------------------
  // A pose is hit with both hands on one count. Right-lead versions only for
  // asymmetric poses; the left-lead version is the mirror.
  const poses = [
    { id: 'neutral', name: '構え', source: 'cheer', level: 1,
      desc: '両手を体の前、腰より少し上に。フレーズの始まりや休みに使う。',
      R: [0.3, -0.35], L: 'mirror' },
    { id: 'high_v', name: 'ハイV', source: 'cheer', level: 1,
      desc: '両腕を斜め上に伸ばしてV字。',
      R: [0.7, 0.9], L: 'mirror' },
    { id: 'low_v', name: 'ローV', source: 'cheer', level: 1,
      desc: '両腕を斜め下に伸ばして逆V字。',
      R: [0.7, -0.8], L: 'mirror' },
    { id: 't', name: 'T', source: 'cheer', level: 1,
      desc: '両腕を真横に伸ばす。',
      R: [1.0, 0.25], L: 'mirror' },
    { id: 'broken_t', name: 'ブロークンT', source: 'cheer', level: 1,
      desc: '肘を曲げ、拳を肩の前に。Tの腕を半分に畳んだ形。',
      R: [0.4, 0.25], L: 'mirror' },
    { id: 'touchdown', name: 'タッチダウン', source: 'cheer', level: 1,
      desc: '両腕を真上に。頭の真上は避け、肩幅より少し外にしている。',
      R: [0.3, 1.0], L: 'mirror' },
    { id: 'low_touchdown', name: 'ロータッチダウン', source: 'cheer', level: 1,
      desc: '両腕を真下に伸ばす。',
      R: [0.25, -1.0], L: 'mirror' },
    { id: 'daggers', name: 'ダガー', source: 'cheer', level: 1,
      desc: '拳を胸の前に引きつける。',
      R: [0.15, 0.2], L: 'mirror' },
    { id: 'hips', name: '腰に手', source: 'cheer', level: 1,
      desc: '両手を腰に。',
      R: [0.45, -0.6], L: 'mirror' },
    { id: 'clap', name: '手拍子', source: 'cheer', level: 1,
      desc: '胸の前で両手を合わせる。両手ノーツ1つで表す。続けて使うときは間に別の位置をはさむ。',
      B: [0, 0.0] },
    { id: 'diagonal', name: 'ダイアゴナル', source: 'cheer', level: 2,
      desc: '右腕は右斜め上、左腕は左斜め下。両腕で斜めの一直線。',
      R: [0.75, 0.85], L: [-0.75, -0.75] },
    { id: 'punch', name: 'パンチ', source: 'cheer', level: 2,
      desc: '右腕を真上に突き上げ、左手は腰。',
      R: [0.3, 1.0], L: [-0.45, -0.6] },
    { id: 'k', name: 'K', source: 'cheer', level: 2,
      desc: '右腕は斜め上、左腕は体の前を横切って右斜め下。アルファベットのKの形。',
      R: [0.7, 0.9], L: [0.4, -0.7] },
    { id: 'l', name: 'L', source: 'cheer', level: 2,
      desc: '右腕を真横、左腕を真上。',
      R: [1.0, 0.25], L: [-0.3, 1.0] },
    { id: 'bow', name: '弓矢', source: 'cheer', level: 2,
      desc: '右腕を真横に伸ばし、左の拳を右肩の前に。弓を引く形。',
      R: [1.0, 0.25], L: [0.3, 0.25] },
  ];

  // ---- moves --------------------------------------------------------------
  // groups used to sort moves (and to split trial maps)
  const groups = [
    { id: 'hit', name: '突き出す系', desc: '起点から終点へ打ち抜く。ノーツ中心。' },
    { id: 'circle', name: '回す系', desc: '腕で円や8の字を描く。レール中心。' },
    { id: 'trace', name: 'なぞる系', desc: '波・弧・直角の線をなぞる。レール中心。' },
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
      desc: '胸の前から両腕を斜め上（ハイV）へ突き出す。',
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
    { id: 'clap_open', group: 'hit', name: '手拍子して開く', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で胸の前で手を叩き、2拍目で両手を斜め上に開く。',
      B: notes([[0, 0, 0]]),
      R: notes([[1, 0.6, 0.35]]), L: 'mirror' },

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
    { id: 'big_alt_circles', group: 'circle', name: '大きな交互回し（ヲタ芸風）', source: 'wotagei', beats: 2, level: 3, energy: 'high',
      desc: '両腕で大きな円を描く。左右は半周ずらす。',
      R: shape(circle({ cx: 0.6, cy: 0.0, r: 0.4, beats: 2, start: 270, dir: -1 }), [0.6, 0.0]),
      L: shape(circle({ cx: -0.6, cy: 0.0, r: 0.4, beats: 2, start: 90, dir: 1 }), [-0.6, 0.0]) },
    { id: 'waack_alt', group: 'circle', name: '交互に腕を回す（ワック）', source: 'waacking', beats: 2, level: 4, energy: 'high',
      desc: '肩の上で腕を素早く1周。1拍目は右、2拍目は左。',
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
      desc: '頭より高い位置で手を左右に振る。半拍で片道。目の高さだとレールが見えにくいので高めにしている。',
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
      desc: '直角に曲がりながら四角形を描く。1拍で1辺。角ごとにノーツが来る。',
      R: corners([[0, 0.2, -0.7], [1, 0.2, 0.05], [2, 0.9, 0.05], [3, 0.9, -0.7], [4, 0.2, -0.7]], [0.55, -0.3]),
      L: 'mirror' },
    { id: 'tut_steps', group: 'trace', name: '階段', source: 'tutting', beats: 4, level: 2, energy: 'low',
      desc: '上と横に交互に直角で進み、階段を上る形。角ごとにノーツが来る。',
      R: corners([[0, 0.1, -0.75], [1, 0.1, -0.3], [2, 0.5, -0.3], [3, 0.5, 0.15], [4, 0.9, 0.15]], [0.5, -0.3]),
      L: 'mirror' },

    // パラパラの講習ページから拾った短いパーツ（流れは使わない）。set: 'lesson' で試作7にまとめる。
    // 奥行きを使わない形、頭の前を避ける形に直してある。
    { id: 'gassho_circle', group: 'circle', set: 'lesson', name: '合掌回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両手を合わせたまま、胸の前で大きな円を描く（黄色のレール）。2拍で1周。',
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
      desc: '両手をそろえて、右肩の上から左下へ振り下ろす（黄色のレール）。次は左肩の上から右下へ。',
      B: [rail([[0, 0.5, 0.6], [1, -0.65, -0.7]], 'linear'), rail([[2, -0.5, 0.6], [3, 0.65, -0.7]], 'linear')] },
    { id: 'wave_down', group: 'trace', set: 'lesson', name: '振りながら下ろす', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '手を細かく左右に振りながら、上から下へ下ろす。',
      R: rail([[0, 0.6, 0.95], [0.5, 0.9, 0.6], [1, 0.55, 0.25], [1.5, 0.9, -0.1], [2, 0.6, -0.5]]),
      L: 'mirror' },
    { id: 'extend_fold', group: 'hit', set: 'lesson', name: '伸ばして折る', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '腕を真横に伸ばし、次の拍で肘を曲げて手を上に立てる（L字）。右、左の順。',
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
      desc: '両手で外側を回って肩の上で止め、胸の前で合わせ（黄色）、上下に開く。',
      // the circle stops wide apart, so the yellow note is clearly where the hands meet
      // (ending the circle near the centre left the hands almost together before the yellow note)
      R: [rail([[0, 0.2, -0.45], [0.5, 0.65, -0.35], [1, 0.8, 0.15], [1.5, 0.55, 0.55]]), notes([[3, 0.35, 0.95]])],
      L: [rail([[0, -0.2, -0.45], [0.5, -0.65, -0.35], [1, -0.8, 0.15], [1.5, -0.55, 0.55]]), notes([[3, -0.35, -0.75]])],
      B: notes([[2, 0, -0.05]]) },
    // Yellow notes alone only move both hands together (Quest: did not feel like clapping),
    // so the hands open wide between claps.
    { id: 'clap_moving', group: 'hit', set: 'lesson', name: '場所を変える手拍子', source: 'parapara', beats: 8, level: 1, energy: 'low',
      desc: '両手を大きく開いてから叩く。叩く場所を左下、右下、右上、左上と変える。2拍で1回。',
      R: notes([[1, 0.75, -0.45], [3, 0.8, 0.6], [5, 0.8, 0.6], [7, 0.75, -0.45]]),
      L: notes([[1, -0.75, -0.45], [3, -0.8, 0.6], [5, -0.8, 0.6], [7, -0.75, -0.45]]),
      B: notes([[0, -0.35, -0.45], [2, 0.35, -0.45], [4, 0.4, 0.62], [6, -0.4, 0.62]]) },

    // Candidates from the song pages of the para para lessons (parts only, not their order).
    // set: 'candidate' keeps them out of the main tool and the trial maps until they are
    // tried on Quest; the preview shows them. See docs/dictionary.md.
    { id: 'flow_side', group: 'trace', set: 'candidate', name: '横に流す', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '右手を体の左から右へ、胸の高さで横にすべらせる（2拍）。次は左手で逆（2拍）。',
      R: rail([[0, -0.35, -0.05], [1, 0.3, 0.05], [2, 0.95, 0.15]]),
      L: rail([[2, 0.35, -0.05], [3, -0.3, 0.05], [4, -0.95, 0.15]]) },
    { id: 'flow_overhead', group: 'trace', set: 'candidate', name: '頭上で流す', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手を左上から右上へ、頭より高い所で弧を描いて流す（2拍）。次は左手で逆（2拍）。',
      R: rail([[0, -0.45, 0.85], [1, 0.1, 1.0], [2, 0.7, 0.8]]),
      L: rail([[2, 0.45, 0.85], [3, -0.1, 1.0], [4, -0.7, 0.8]]) },
    { id: 'long_rise', group: 'trace', set: 'candidate', name: '斜めに長く流し上げる', source: 'parapara', beats: 8, level: 1, energy: 'low',
      desc: '右手を左下から右上へ、8拍かけてゆっくり流す。静かな区間や曲の終わりに。',
      R: rail([[0, -0.55, -0.7], [4, 0.35, -0.15], [8, 0.9, 0.85]]) },
    { id: 'wave3_clap', group: 'trace', set: 'candidate', name: '波3つで手拍子', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で左から右へ波を3つ描き、4拍目に体の右で手を叩く（黄色）。3拍動いて1拍で決める。',
      R: shape(wave({ x0: -0.3, x1: 0.7, y: -0.3, amp: 0.18, beats: 2.5, cycles: 3, steps: 12 }), [0.2, -0.3]),
      B: notes([[3, 0.55, -0.15]]) },
    { id: 'draw_z', group: 'trace', set: 'candidate', name: 'Zを描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で左上→右上（2拍）、右上→左下（1拍）、左下→右下（1拍）。角ごとにノーツ。',
      R: corners([[0, -0.3, 0.95], [2, 0.8, 0.95], [3, -0.3, -0.4], [4, 0.8, -0.4]], undefined) },
    { id: 'draw_triangle', group: 'hit', set: 'candidate', name: '三角を描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で上→左下→右下→上と、1拍ずつ三角の角を叩く。',
      R: notes([[0, 0.4, 1.0], [1, -0.1, -0.45], [2, 0.95, -0.45], [3, 0.4, 1.0]]) },
    { id: 'draw_x', group: 'trace', set: 'candidate', name: '×を描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '右手で左上から右下へ（1拍）、右上から左下へ（1拍）、交差する斜めの線を2本描く。',
      R: [rail([[0, 0.05, 0.95], [1, 0.9, -0.35]], 'linear'), rail([[2, 0.9, 0.95], [3, 0.05, -0.35]], 'linear')] },
    { id: 'draw_heart', group: 'trace', set: 'candidate', name: '両手でハートを描く', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手を胸の中央から外へ広げて上に弧を描き、下の中央へ寄せる。左右反転のレール。',
      R: rail([[0, 0.1, 0.1], [0.75, 0.35, 0.45], [1.5, 0.7, 0.25], [2.25, 0.6, -0.2], [3, 0.3, -0.55], [3.5, 0.12, -0.8]]),
      L: 'mirror' },
    { id: 'throw_diag', group: 'hit', set: 'candidate', name: '飛んでけ', source: 'parapara', beats: 4, level: 1, energy: 'high',
      desc: '両手をそろえて胸の前から右斜め上へ投げ出す（黄色）。次は左斜め上へ。',
      B: notes([[0, 0.1, -0.2], [1, 0.75, 0.85], [2, -0.1, -0.2], [3, -0.75, 0.85]]) },
    { id: 'side_circles', group: 'circle', set: 'candidate', name: '横で両手回し', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手を同じ向きに、体の右側で1周、次に左側で1周（2拍ずつ）。体ごと左右に寄る。1周は1.5拍で、残りの半拍で反対側へ移る。',
      // circles a little low and not too far apart, so the hand inside does not pass the
      // head and the move to the other side stays under the speed limit
      R: [shape(circle({ cx: 0.6, cy: -0.35, r: 0.28, beats: 1.5, start: 270, dir: -1 }), [0.6, -0.35]),
          shape(circle({ cx: -0.1, cy: -0.35, r: 0.28, beats: 1.5, start: 270, dir: 1, t0: 2 }), [-0.1, -0.35])],
      L: [shape(circle({ cx: 0.1, cy: -0.35, r: 0.28, beats: 1.5, start: 270, dir: -1 }), [0.1, -0.35]),
          shape(circle({ cx: -0.6, cy: -0.35, r: 0.28, beats: 1.5, start: 270, dir: 1, t0: 2 }), [-0.6, -0.35])] },
    { id: 'overhead_lasso', group: 'circle', set: 'candidate', name: '高く回して手拍子', source: 'parapara', beats: 4, level: 3, energy: 'mid',
      desc: '右手を肩の上で2周回し（3拍）、4拍目に手を叩く（黄色）。元は頭の上で回す動き。',
      R: shape(circle({ cx: 0.6, cy: 0.6, r: 0.3, beats: 2.5, turns: 2, start: 270, dir: -1 }), [0.6, 0.6]),
      B: notes([[3, 0.35, -0.1]]) },
    { id: 'diag_alt_112', group: 'hit', set: 'candidate', name: '斜めに交互（1・1・2）', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '右手が右上・左手が左下 → 逆 → 戻して2拍止める。「交互に上下」の斜め版で、リズムが1・1・2。',
      R: notes([[0, 0.7, 0.75], [1, 0.6, -0.6], [2, 0.7, 0.75]]),
      L: notes([[0, -0.6, -0.6], [1, -0.7, 0.75], [2, -0.6, -0.6]]) },
    { id: 'open_3steps', group: 'hit', set: 'candidate', name: '3段で開く', source: 'parapara', beats: 4, level: 1, energy: 'low',
      desc: '胸の前で合わせる（黄色）→ 肩幅 → いっぱいまで広げる、を1拍ずつ。最後は1拍止める。',
      B: notes([[0, 0, -0.1]]),
      R: notes([[1, 0.35, -0.05], [2, 0.95, 0.05]]),
      L: 'mirror' },
    { id: 'cross_rise', group: 'hit', set: 'candidate', name: '反対側から斜め上へ', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '右手を左胸の前から右斜め上へ振り上げる。体の中心線を越える。元は反対の肩からだが、頭の前を避けて低くした。',
      R: rail([[0, -0.4, -0.45], [1, 0.85, 0.8]], 'linear') },
    { id: 'point_opposite', group: 'hit', set: 'candidate', name: '対角を指す', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '右手で右斜め上を指し（2拍）、次に左斜め下を指す（2拍）。体の中心を通る長い線を折り返す。',
      R: notes([[0, 0.85, 0.8], [2, -0.5, -0.7]]) },
    { id: 'cross_strike_down', group: 'hit', set: 'candidate', name: '横切って斜め下へ', source: 'parapara', beats: 2, level: 2, energy: 'high',
      desc: '右手を左下へ、左手を右下へ、1拍ずつ打ち下ろす。腕が体の前で交差する。',
      R: notes([[0, -0.55, -0.65]]),
      L: notes([[1, 0.55, -0.65]]) },
    { id: 'cross_high', group: 'hit', set: 'candidate', name: '斜め上で交差', source: 'parapara', beats: 2, level: 3, energy: 'mid',
      desc: '右手を左斜め上へ、左手を右斜め上へ、1拍ずつ出す。腕が頭の上で交差する（腕が顔の前を通るので、見えにくさを確かめる）。',
      R: notes([[0, -0.6, 0.9]]),
      L: notes([[1, 0.6, 0.9]]) },
    { id: 'cross_open_high', group: 'hit', set: 'candidate', name: '頭上で交差して開く', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '頭の上で手首を交差し、次の拍で斜め上に開く。「交差して開く」の高い版。',
      R: notes([[0, -0.12, 1.0], [1, 0.75, 0.8]]),
      L: 'mirror' },
    { id: 'clap_high_down', group: 'trace', set: 'candidate', name: '頭上で手拍子して下ろす', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '頭の上で手を叩き、合わせたまま外へ弧を描いて胸の前まで下ろす（黄色のレール）。元は顔の前を下ろすが、頭の前を避けて横に逃がした。',
      B: [notes([[0, 0.05, 1.0]]), rail([[1, 0.05, 1.0], [2, 0.55, 0.5], [3, 0.25, -0.3]])] },
    { id: 'low_join_rise', group: 'trace', set: 'candidate', name: '下で合わせて振り上げる', source: 'parapara', beats: 4, level: 2, energy: 'high',
      desc: '両手を体の下で合わせ、ゆっくり動き出してから右上まで一気に振り上げる（黄色のレール）。溜めてから長く動く。',
      B: rail([[0, 0, -0.8], [1, 0.15, -0.75], [2.5, 0.7, 0.2], [3.5, 0.4, 1.0]]) },
    { id: 'knee_shoulder', group: 'hit', set: 'candidate', name: '膝と肩', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手で膝の高さを叩き、次に肩の高さを叩く。2回。上下に大きく動き、膝を曲げることになる。',
      R: notes([[0, 0.4, -1.1], [1, 0.35, 0.2], [2, 0.4, -1.1], [3, 0.35, 0.2]]),
      L: 'mirror' },
    { id: 'pendulum', group: 'trace', set: 'candidate', name: '振り子', source: 'parapara', beats: 4, level: 2, energy: 'mid',
      desc: '両手をそろえて、左上から下を通って右上へ振る（黄色のレール）。元は横に移動しながら手を下ろして上げる動き。',
      B: rail([[0, -0.8, 0.5], [1.5, 0, -0.65], [3, 0.8, 0.5]]) },
  ];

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
    { id: 'chorus_hook', name: 'サビの決め（例）', level: 2, energy: 'high',
      steps: [{ move: 'sway_both' }, { move: 'sway_both', mirror: true }, { move: 'point_diag' }, { move: 'point_diag', mirror: true }] },
    { id: 'waack_set', name: 'ワック', level: 4, energy: 'high',
      steps: [{ move: 'waack_alt' }, { move: 'waack_alt' }, { move: 'pull_down' }, { move: 'push_up' }] },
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

  function resolvePose(pose, mirror = false, beats = 1) {
    const note = (xy) => xy && notes([[0, xy[0], xy[1]]]);
    const L = pose.L === 'mirror' ? [-pose.R[0], pose.R[1]] : pose.L;
    return resolveMove({ beats, R: note(pose.R), L: note(L), B: note(pose.B) }, mirror);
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
      if (next) {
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

  // steps: { move } | { pose, beats } | { body } (a wall with hits) | { rest: beats }
  // out.walls lists the walls of body steps: { beat, wall }
  function expandPhrase(phrase, mirror = false) {
    const out = { beats: 0, R: [], L: [], B: [], walls: [] };
    for (const step of phrase.steps) {
      if (step.rest) { out.beats += step.rest; continue; }
      const flip = !!step.mirror !== !!mirror;
      let res;
      if (step.pose) res = resolvePose(poseIndex[step.pose], flip, step.beats || 1);
      else if (step.body) {
        const b = bodyIndex[step.body];
        res = resolveMove(b, flip);
        if (b.wall) out.walls.push({ beat: out.beats, wall: flip ? (MIRROR_WALL[b.wall] || b.wall) : b.wall });
        if (step.beats) res.beats = step.beats;
      } else res = resolveMove(moveIndex[step.move], flip);
      for (const h of ['R', 'L', 'B']) {
        for (const t of res[h]) out[h].push({ ...t, points: t.points.map((p) => [r3(p[0] + out.beats), p[1], p[2]]) });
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
  const expandItem = (type, id, mirror = false) =>
    expandPhrase({ steps: [type === 'pose' ? { pose: id } : { move: id }] }, mirror);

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

  // Converts a point of a track. Shapes (tracks with a pivot) keep their proportions:
  // the pivot moves with the reach scale, the shape around it uses scale.x both ways.
  // scale.dy (optional) moves everything up or down, in grid units
  function toGrid(track, x, y, scale = DEFAULT_SCALE) {
    const dy = scale.dy || 0;
    if (track && track.pivot) {
      const [px, py] = track.pivot;
      return [px * scale.x + (x - px) * scale.x, py * scale.y + (y - py) * scale.x + dy];
    }
    return [x * scale.x, y * scale.y + dy];
  }

  global.DanceDictionary = {
    version: 2,
    poses, moves, groups, body, bodyIndex, phrases,
    poseIndex, moveIndex,
    resolveMove, resolvePose, expandPhrase, expandItem, TRANSITION_BEATS, railAt, toGrid,
    DEFAULT_SCALE,
  };
})(typeof window !== 'undefined' ? window : globalThis);
