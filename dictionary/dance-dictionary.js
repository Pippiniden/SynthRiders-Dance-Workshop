/*
 * Dance dictionary for SynthRiders Dance Workshop.
 *
 * Coordinates are "body coordinates", seen from the player (right hand on the right):
 *   x: 0 = body center, +1 = right arm fully out to the side, -1 = left arm out
 *   y: 0 = chest height, +1 = arm straight up, -1 = arm straight down
 * They are converted to Synth Riders grid units with a scale (see DEFAULT_SCALE),
 * so the reach can be tuned once it has been checked in the game.
 *
 * Time is in beats from the start of the move.
 *
 * Tracks:
 *   kind "notes": every point is a note the hand hits.
 *   kind "rail":  the first point is the rail head, the rest is the path the hand follows.
 *   interp "smooth" (Catmull-Rom) or "linear" (sharp corners, used for tutting).
 * Hands: R = right, L = left, B = both-hands note (Synth Riders' two-hand note).
 * L: "mirror" means the left hand mirrors the right hand.
 * Any move or pose can be mirrored as a whole (swap hands, flip x).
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
      desc: '胸の前で両手を合わせる。両手ノーツ1つで表す。',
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
  const moves = [
    // パラパラ
    { id: 'arm_circle_out', name: '両腕の外回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両腕で円を描く。体の内側を通って上がり、外側を通って下りる。2拍で1周。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.5, cy: 0.2, r: 0.3, beats: 2, start: 270, dir: -1 }) },
      L: 'mirror' },
    { id: 'arm_circle_in', name: '両腕の内回し', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '外回しの逆。外側を通って上がり、内側を通って下りる。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.5, cy: 0.2, r: 0.3, beats: 2, start: 270, dir: 1 }) },
      L: 'mirror' },
    { id: 'one_arm_circle', name: '片腕回し', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '右腕だけで大きめの円。左手は休み。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.6, cy: 0.15, r: 0.35, beats: 2, start: 270, dir: -1 }) } },
    { id: 'cross_open', name: '交差して開く', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で手首を胸の前で交差、2拍目で真横に開く。',
      R: { kind: 'notes', points: [[0, -0.15, 0.05], [1, 0.9, 0.25]] },
      L: 'mirror' },
    { id: 'alt_up_down', name: '交互に上下', source: 'parapara', beats: 4, level: 1, energy: 'mid',
      desc: '片手が上なら反対の手は下。1拍ごとに入れ替える。',
      R: { kind: 'notes', points: [[0, 0.45, 0.7], [1, 0.45, -0.5], [2, 0.45, 0.7], [3, 0.45, -0.5]] },
      L: { kind: 'notes', points: [[0, -0.45, -0.5], [1, -0.45, 0.7], [2, -0.45, -0.5], [3, -0.45, 0.7]] } },
    { id: 'push_side', name: '横に押し出す', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍目で手を胸の前に、2拍目で真横へ押し出す。',
      R: { kind: 'notes', points: [[0, 0.3, 0.1], [1, 0.95, 0.2]] },
      L: 'mirror' },
    { id: 'push_up', name: '上に突き上げる', source: 'parapara', beats: 2, level: 1, energy: 'mid',
      desc: '1拍目で拳を肩の前に、2拍目で真上へ突き上げる。',
      R: { kind: 'notes', points: [[0, 0.3, 0.15], [1, 0.3, 1.0]] },
      L: 'mirror' },
    { id: 'hand_wave', name: '手を振る', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '肩より上で手を左右に振る。半拍で片道。',
      R: { kind: 'rail', interp: 'smooth', points: [[0, 0.55, 0.6], [0.5, 0.85, 0.65], [1, 0.55, 0.6], [1.5, 0.85, 0.65], [2, 0.55, 0.6]] },
      L: 'mirror' },
    { id: 'sway_both', name: '両手を揃えて左右に振る', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: '両手を同じ向きに動かす。右から左へ弧を描いて移り、また戻る。',
      R: { kind: 'rail', interp: 'smooth', points: [[0, 0.85, 0.15], [0.5, 0.55, 0.0], [1, 0.25, 0.15], [1.5, 0.55, 0.0], [2, 0.85, 0.15]] },
      L: { kind: 'rail', interp: 'smooth', points: [[0, -0.25, 0.15], [0.5, -0.55, 0.0], [1, -0.85, 0.15], [1.5, -0.55, 0.0], [2, -0.25, 0.15]] } },
    { id: 'cross_swap', name: '左右を入れ替える', source: 'parapara', beats: 2, level: 3, energy: 'mid',
      desc: '右手は上、左手は下を通って左右が入れ替わり、次の拍で逆を通って戻る。',
      R: { kind: 'rail', interp: 'smooth', points: [[0, 0.5, -0.1], [0.5, 0, 0.15], [1, -0.5, -0.1], [1.5, 0, -0.35], [2, 0.5, -0.1]] },
      L: { kind: 'rail', interp: 'smooth', points: [[0, -0.5, -0.1], [0.5, 0, -0.35], [1, 0.5, -0.1], [1.5, 0, 0.15], [2, -0.5, -0.1]] } },
    { id: 'scoop', name: 'すくい上げる', source: 'parapara', beats: 2, level: 2, energy: 'mid',
      desc: 'ローVから外側を回ってハイVまで両腕を上げる。',
      R: { kind: 'rail', interp: 'smooth', points: [[0, 0.7, -0.8], [0.7, 0.88, -0.35], [1.3, 0.9, 0.3], [2, 0.7, 0.9]] },
      L: 'mirror' },
    { id: 'pull_down', name: '引き下ろす', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: 'ハイVから胸の前まで両腕を引き下ろす。頭の前を通らないよう外側から。',
      R: { kind: 'rail', interp: 'smooth', points: [[0, 0.7, 0.9], [1, 0.55, 0.35], [2, 0.35, 0.0]] },
      L: 'mirror' },
    { id: 'clap_chest', name: '胸の前で手拍子', source: 'parapara', beats: 2, level: 1, energy: 'low',
      desc: '1拍ごとに胸の前で手を叩く。',
      B: { kind: 'notes', points: [[0, 0, 0], [1, 0, 0]] } },

    // チア・ロッキング
    { id: 'point_diag', name: '斜め上を指差す', source: 'locking', beats: 2, level: 1, energy: 'mid',
      desc: '1拍目で手を胸の前に、2拍目で右斜め上を指差す。左手は休み。',
      R: { kind: 'notes', points: [[0, 0.25, 0.0], [1, 0.85, 0.8]] } },

    // ポッピング
    { id: 'arm_wave', name: '腕のウェーブ', source: 'popping', beats: 2, level: 2, energy: 'mid',
      desc: '手を体の中心から外へ、波打たせながら運ぶ。',
      R: { kind: 'rail', interp: 'smooth', points: wave({ x0: 0.15, x1: 1.0, y: 0.0, amp: 0.15, beats: 2 }) },
      L: 'mirror' },
    { id: 'wrist_roll', name: '手首回し', source: 'popping', beats: 2, level: 3, energy: 'mid',
      desc: '胸の前で小さな円を1拍に1周。ゲームでは小さすぎる可能性あり（要確認）。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.3, cy: 0.1, r: 0.12, beats: 2, turns: 2, dir: -1 }) },
      L: 'mirror' },
    { id: 'figure_eight', name: '8の字', source: 'popping', beats: 4, level: 3, energy: 'mid',
      desc: '横向きの8の字を4拍で1回描く。',
      R: { kind: 'rail', interp: 'smooth', points: figureEight({ cx: 0.55, cy: 0.0, w: 0.3, h: 0.5, beats: 4 }) },
      L: 'mirror' },

    // タッティング
    { id: 'tut_box', name: '箱を描く', source: 'tutting', beats: 4, level: 2, energy: 'low',
      desc: '直角に曲がりながら四角形を描く。1拍で1辺。',
      R: { kind: 'rail', interp: 'linear', points: [[0, 0.25, -0.25], [1, 0.25, 0.25], [2, 0.65, 0.25], [3, 0.65, -0.25], [4, 0.25, -0.25]] },
      L: 'mirror' },
    { id: 'tut_steps', name: '階段', source: 'tutting', beats: 4, level: 2, energy: 'low',
      desc: '上と横に交互に直角で進み、階段を上る形。',
      R: { kind: 'rail', interp: 'linear', points: [[0, 0.2, -0.3], [1, 0.2, 0.0], [2, 0.5, 0.0], [3, 0.5, 0.3], [4, 0.8, 0.3]] },
      L: 'mirror' },

    // ワッキング・ヲタ芸
    { id: 'waack_alt', name: '交互に腕を回す（ワック）', source: 'waacking', beats: 2, level: 4, energy: 'high',
      desc: '肩の上で腕を素早く1周。1拍目は右、2拍目は左。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.6, cy: 0.45, r: 0.3, beats: 1, dir: -1 }) },
      L: { kind: 'rail', interp: 'smooth', points: circle({ cx: -0.6, cy: 0.45, r: 0.3, beats: 1, dir: 1, t0: 1, start: 270 }) } },
    { id: 'big_alt_circles', name: '大きな交互回し（ヲタ芸風）', source: 'wotagei', beats: 2, level: 3, energy: 'high',
      desc: '両腕で大きな円を描く。左右は半周ずらす。',
      R: { kind: 'rail', interp: 'smooth', points: circle({ cx: 0.55, cy: 0.0, r: 0.35, beats: 2, start: 270, dir: -1 }) },
      L: { kind: 'rail', interp: 'smooth', points: circle({ cx: -0.55, cy: 0.0, r: 0.35, beats: 2, start: 90, dir: 1 }) } },
  ];

  // ---- body moves (walls) -------------------------------------------------
  // How these become walls is not decided yet.
  const body = [
    { id: 'lean_left', name: '体を左に傾ける', desc: '右側から壁が来て、体を左へ傾けて避ける。' },
    { id: 'lean_right', name: '体を右に傾ける', desc: '左側から壁が来て、体を右へ傾けて避ける。' },
    { id: 'squat', name: '膝を曲げる', desc: '頭上の壁をしゃがんで避ける。' },
  ];

  // ---- phrases (8 counts) -------------------------------------------------
  // step: { move: id } or { pose: id, beats: n }; mirror: true flips that step.
  const phrases = [
    { id: 'basic_push', name: '押し出しの基本', level: 1, energy: 'low',
      steps: [{ move: 'push_side' }, { move: 'push_side' }, { move: 'push_up' }, { move: 'push_up' }] },
    { id: 'cheer_hits', name: 'チアのヒット', level: 1, energy: 'mid',
      steps: [{ pose: 'high_v' }, { pose: 'low_v' }, { pose: 't' }, { pose: 'daggers' },
              { pose: 'diagonal' }, { pose: 'diagonal', mirror: true }, { pose: 'touchdown' }, { pose: 'hips' }] },
    { id: 'parapara_circles', name: 'パラパラ回し', level: 2, energy: 'mid',
      steps: [{ move: 'arm_circle_out' }, { move: 'arm_circle_out' }, { move: 'cross_open' }, { move: 'cross_open' }] },
    { id: 'wave_clap', name: 'ウェーブと手拍子', level: 2, energy: 'mid',
      steps: [{ move: 'arm_wave' }, { move: 'clap_chest' }, { move: 'sway_both' }, { move: 'clap_chest' }] },
    { id: 'tutting_set', name: 'タッティング', level: 2, energy: 'low',
      steps: [{ move: 'tut_box' }, { move: 'tut_steps' }] },
    { id: 'chorus_hook', name: 'サビの決め（例）', level: 2, energy: 'high',
      steps: [{ move: 'sway_both' }, { move: 'sway_both', mirror: true }, { move: 'point_diag' }, { move: 'point_diag', mirror: true }] },
    { id: 'waack_set', name: 'ワック', level: 4, energy: 'high',
      steps: [{ move: 'waack_alt' }, { move: 'waack_alt' }, { move: 'pull_down' }, { move: 'push_up' }] },
  ];

  // ---- expansion ----------------------------------------------------------
  const mirrorPt = (p) => [p[0], -p[1], p[2]];
  const mirrorTrack = (t) => t && { ...t, points: t.points.map(mirrorPt) };

  // returns { beats, R, L, B } with explicit tracks (possibly undefined)
  function resolveMove(move, mirror = false) {
    let R = move.R, L = move.L === 'mirror' ? mirrorTrack(move.R) : move.L, B = move.B;
    if (mirror) [R, L, B] = [mirrorTrack(L), mirrorTrack(R), mirrorTrack(B)];
    return { beats: move.beats, R, L, B };
  }

  function resolvePose(pose, mirror = false, beats = 1) {
    const note = (xy) => xy && { kind: 'notes', points: [[0, xy[0], xy[1]]] };
    const L = pose.L === 'mirror' ? [-pose.R[0], pose.R[1]] : pose.L;
    return resolveMove({ beats, R: note(pose.R), L: note(L), B: note(pose.B) }, mirror);
  }

  const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
  const poseIndex = byId(poses), moveIndex = byId(moves);

  // Time a hand gets to travel from the end of one move to the start of the next,
  // when the two do not meet at the same spot.
  const TRANSITION_BEATS = 0.5;
  const samePlace = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]) < 0.02;

  // Joins one hand's tracks in time order:
  //  - a rail that ends where the next rail starts, at the same time, becomes one rail
  //    (repeating a circle gives one continuous circle);
  //  - otherwise the tail of the earlier track is cut so the hand has TRANSITION_BEATS
  //    to reach the next hit. Both-hand notes (barriers) count as the next hit too.
  function joinTracks(tracks, barriers = []) {
    const merged = [];
    for (const tr of tracks) {
      const prev = merged[merged.length - 1];
      if (prev) {
        const end = prev.points[prev.points.length - 1], start = tr.points[0];
        if (prev.kind === 'rail' && tr.kind === 'rail' && prev.interp === tr.interp
            && Math.abs(end[0] - start[0]) < 1e-6 && samePlace(end, start)) {
          prev.points = prev.points.concat(tr.points.slice(1));
          continue;
        }
      }
      merged.push({ ...tr, points: tr.points.slice() });
    }
    const out = [];
    merged.forEach((tr, i) => {
      const t0 = tr.points[0][0];
      const next = merged.slice(i + 1).concat(barriers)
        .map((x) => x.points.find((p) => p[0] > t0 + 1e-6))
        .filter(Boolean)
        .sort((a, b) => a[0] - b[0])[0];
      if (next) {
        const limit = next[0] - TRANSITION_BEATS;
        const tooClose = (p) => p[0] > limit + 1e-6 && !(p[0] === next[0] && samePlace(p, next));
        const kept = tr.points.filter((p) => !tooClose(p));
        if (!kept.length) return;
        tr.points = kept;
        if (tr.kind === 'rail' && kept.length < 2) tr.kind = 'notes';  // too short to stay a rail
      }
      out.push(tr);
    });
    return out;
  }

  // concatenates the steps of a phrase into one { beats, R:[tracks], L:[...], B:[...] }
  function expandPhrase(phrase, mirror = false) {
    const out = { beats: 0, R: [], L: [], B: [] };
    for (const step of phrase.steps) {
      const flip = !!step.mirror !== !!mirror;
      const res = step.pose
        ? resolvePose(poseIndex[step.pose], flip, step.beats || 1)
        : resolveMove(moveIndex[step.move], flip);
      for (const h of ['R', 'L', 'B']) {
        const t = res[h];
        if (t) out[h].push({ ...t, points: t.points.map((p) => [r3(p[0] + out.beats), p[1], p[2]]) });
      }
      out.beats += res.beats;
    }
    out.B = joinTracks(out.B);
    out.R = joinTracks(out.R, out.B);
    out.L = joinTracks(out.L, out.B);
    return out;
  }

  // body coordinates -> Synth Riders grid units (1 unit = 0.1365 m).
  // The default reach matches the range seen in the sample maps; to be checked in game.
  const DEFAULT_SCALE = { x: 5, y: 3 };

  global.DanceDictionary = {
    version: 1,
    poses, moves, body, phrases,
    poseIndex, moveIndex,
    resolveMove, resolvePose, expandPhrase, TRANSITION_BEATS,
    DEFAULT_SCALE,
  };
})(typeof window !== 'undefined' ? window : globalThis);
