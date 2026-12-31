/*
 * The explanations of the settings, and the "i" marks that show them.
 *
 * An element with data-help="key" gets an "i" button right after it. The text opens when the
 * mouse is on the button, or when the button is tapped, clicked or reached with Tab. A click
 * keeps it open until the next click, a click outside, or Esc.
 *
 * TEXT[key] = {
 *   lead,    // one sentence: what it does
 *   more,    // [sentence or paragraph], how it behaves
 *   list,    // [[word, meaning]], the choices or the cases
 *   scale,   // [[value, meaning]], what the values of a slider mean
 *   tip,     // when to change it
 * }
 * The texts are our own and may hold HTML (<b>, <a>). The title is the name on the screen.
 */
(function (root) {
  'use strict';

  const AMOUNT = [['0', '出ません'], ['10', '最も多く出ます']];
  const TWICE = [['0', '出ません'], ['10', '初期値の約2倍']];
  const REACH = 'これより遠いノーツは、体の中心側へ寄せます。';
  const REACH_TIP = '「体に合わせる」で自動で入ります。';
  const GROOVE = { lead: 'マネキンが拍に合わせてはずみ、4拍で左右にゆれます。', more: ['手の位置とノーツは変わりません。'] };

  const TEXT = {
    // ---- 動き -------------------------------------------------------------------
    genre: {
      lead: '曲の雰囲気に合う動きが増えます。',
      more: ['「調整」の「使う動き」がジャンル向けの値になり、初期値もその値に変わります。決めポーズとくり返しの量も変わります。'],
    },
    pattern: {
      lead: '同じ設定のまま、別の振り付けになります。',
      more: ['◀ で前のパターンに戻ります。入れ替えた動きは、パターンごとに残ります。'],
    },
    section: {
      lead: '8カウントごとの区切りと、曲の強さです。',
      more: ['押すと、強さとくり返しを変えられます。', '広い範囲や曲全体は「サビや盛り上がりをまとめて決める」で変えられます。'],
    },
    share: {
      lead: '同じ曲を持っている人だけが遊べる譜面です。',
      more: ['曲は無音に、ジャケットは曲名の画像に置き換わります。相手は「曲を合わせる」で自分の曲を入れます。', '曲の照合用に、10ミリ秒ごとの音の強まりを数値で入れます。この数値から曲は再生できません。'],
      tip: '同じ曲でも音源や長さが違う場合があります。使った音源をメモに書いておくと確実です。',
    },
    mergeFine: {
      lead: '曲の始まりを前後にずらします。譜面は動きません。',
      list: [['−', 'クリック音が曲の拍より先に鳴るとき'], ['＋', 'クリック音が曲の拍より後に鳴るとき']],
    },
    marks: {
      lead: '曲の範囲を選び、サビや休みに指定します。全難易度に反映されます。',
      list: [['サビ', '盛り上がりの振り。どのサビも同じ決めで始まる'], ['盛り上がり', '大きく速い振り'], ['普通・静か', '控えめな振り'], ['休み', '振りなし'], ['自動に戻す', '選んだ範囲の指定を消す']],
      more: ['「似た所」を押すと、曲の中の似た範囲が候補に出ます。選んだ所は、まとめて同じ種類になります。', '範囲は小節単位です。「8カウントの始まり」が自動なら、範囲の頭が振りの始まりになります。', '2回目以降のサビは「同じ振りにする」で、最初のサビと同じ振りになります。'],
      tip: '範囲を変えると区切りも変わります。動きの入れ替えは、範囲を決めたあとに行います。',
    },
    levelMap: {
      lead: '自動で決めた強さを、曲全体でまとめて別の強さにします。',
      list: [['盛り上がりは「普通にする」', 'メロまで盛り上がりになる曲'], ['普通と盛り上がりを入れ替える', 'サビとメロの判定が逆になる曲']],
      more: ['くり返しの所も、変えた強さの振りになります。', '範囲や区間を手で決めた所は、そちらを優先します。'],
    },
    parts: {
      lead: 'その区間で踊る動きです。押すと入れ替えられます。',
      list: [['左右逆', '左右を裏返した動き'], ['コンビ', '組み合わせの決まった8カウントの振り'], ['つなぎ', '曲の区切りに合わせるための短い振り'], ['変奏', 'くり返しの2回目で少し変えた所'], ['↑盛り上げ', '次の盛り上がりへ向けて、ポーズを下から上へ重ねる所'], ['最後の決め', '曲の最後のポーズ']],
    },
    mannequin: { lead: '譜面を踊る人形です。', more: ['腕が届かない所は、赤い点線になります。', '「パラパラにする」がオンの間は、待つ手のノーツを持っている手を、白い点の輪で示します。'] },
    groove: GROOVE,
    look: {
      lead: '譜面を見る向きです。',
      list: [['正面', '踊る人の後ろから見た図。高さと左右'], ['上から', '真上から見た図。ノーツの順番と左右'], ['両方', '2つを並べて表示']],
      more: ['「上から」では、高いノーツほど大きくなります。横線は拍、太い線は小節の頭です。'],
    },
    rate: {
      lead: '画面での再生だけの速さです。書き出す譜面と曲は変わりません。',
      more: ['音の高さは保たれます。'],
    },

    // ---- 曲とテンポ ---------------------------------------------------------------
    bpm: {
      lead: '1分あたりの拍の数です。初期値は曲から測った値です。',
      more: ['右の数字は、ほかの候補です。'],
    },
    click: {
      lead: '曲に重ねてクリック音を鳴らします。曲の音は小さくなります。',
      list: [['拍と拍の間で鳴る', '「半拍ずらす」'], ['少し早い、遅い', '「拍の微調整」'], ['だんだんずれる', '別の BPM、または「テンポの変化に合わせる」']],
    },
    half: { lead: '拍の位置を半拍ずらします。もう一度押すと戻ります。', tip: 'クリック音が拍と拍の間で鳴るときに使います。' },
    track: {
      lead: '曲の音から、拍の位置を1拍ずつ合わせます。',
      more: ['途中でテンポが変わる曲や生演奏の曲で使います。一定のテンポで合わない曲では、最初からオンになります。'],
    },
    nudge: { lead: '拍の位置を前後にずらします。', scale: [['−', '早く'], ['＋', '遅く']] },
    downbeat: { lead: '4拍のうち、小節の1拍目にする拍です。' },
    heads: {
      lead: '8カウントの振りを始める小節です。',
      list: [['自動', 'サビの入りなど、曲の切り替わりから始める。小節が半端に余る所には、短い「つなぎ」が入る'], ['1〜4小節目', '4小節のうちの決まった小節から始める'], ['合わせない', '曲の始まりから2秒後の小節で始める']],
      tip: '振りの始まりがサビの入りとずれるときは、1〜4小節目から選びます。',
    },
    silence: {
      lead: 'この音量より小さい所には、振りが入りません。0 dB は曲の最大音量です。',
      more: ['無音とみなした所は、曲の帯に灰色で出ます。'],
      tip: '曲の終わりの余韻まで振りが入るときは、右へ動かします。',
    },

    // ---- 難易度ごと ---------------------------------------------------------------
    countStep: {
      lead: '1つの動きにかける長さです。短いほど忙しくなります。',
      list: [['1拍', '1拍ごとに次の動き'], ['2拍', '2拍ごとに次の動き'], ['静かな所だけ2拍', 'ほかは1拍'], ['盛り上がりだけ1拍', 'ほかは2拍'], ['盛り上がりは半拍', 'ほかは1拍'], ['自動', '曲の速さで決まる']],
      more: ['自動の内訳', 'Easy：110 BPM 以上で2拍', 'Normal：静かな所だけ2拍、165 BPM 以上で2拍', 'Hard・Expert：1拍、230 BPM 以上で2拍', 'Master：150 BPM まで盛り上がりは半拍、それより速い曲は1拍'],
    },
    phraseRest: { lead: '8カウントの最後に、手を構えに戻して休む長さです。' },
    maxHandSpeed: { lead: 'これより速く手を動かす振りは使いません。', more: ['次の動きに間に合わない所は、1カウント休みます。'] },
    maxLevel: { lead: '使う動きの難しさの上限です。動きには1〜4のレベルがあります。' },
    nps: { lead: '今の譜面の、1秒あたりのノーツ数です。' },
    steady: {
      lead: 'Aメロ、サビなどのまとまりの中で、振りの強さをそろえます。',
      more: ['オフにすると、8カウントごとに強さが決まります。'],
    },
    quietAbs: {
      lead: '激しい曲で、動きの少ない所ができるのを防ぎます。',
      more: ['オフでは、曲の中で音が小さい方から4分の1が「静か」になります。オンでは、盛り上がりとの音量差が「「静か」にする音量の差」を超える所だけが「静か」になります。'],
    },
    quietDb: { lead: '盛り上がりとの音量差がこれを超える所を「静か」にします。', scale: [['3', '「静か」が増える'], ['12', '「静か」が減る']] },

    // ---- 使う動き -----------------------------------------------------------------
    para: {
      lead: '一番パラパラらしくなる設定にまとめて切り替えます。もとにしたのは、パラパラの講習ページ41曲と動画10本です。',
      list: [['動き', 'パラパラの動きとポーズだけ'], ['くり返し', '同じ振りをもう1度。1つ前か2つ前の8カウントを、丸ごとか前半だけ'], ['割合', '片手ずつを多めに。打つ・なぞる・回すは約5：3：2が目標'], ['拍', '拍の上だけで動き、待つ所を減らす'], ['曲のくり返し', '同じメロディには同じ振り'], ['つながり', '次に来やすい動きを選びやすく。両手で回すのは続けて4拍まで、そのあとは構えや次の形へ'], ['速さ', 'ゆっくりした線は短い時間で引いて、着いた所で止まる。両手の上げ下げは続けない'], ['待つ手', '片手で踊る間、もう片方の手の置き場所を、動かないレールか単発のノーツで示す']],
      more: ['薄くなった設定、ダンスの種類、曲のジャンルは、オンの間は使いません。オフにすると元に戻ります。', 'メリハリ度、決めポーズ度、コンビネーション、壁などは、オンのままで変えられます。'],
      tip: 'くり返しが多すぎると感じたら、オフにして「パラパラ度」だけを上げてください。',
    },
    f_hit: { lead: '突き上げる、押し出す、指差すなど、打つ動きの量です。', scale: AMOUNT },
    f_circle: { lead: '腕回しや8の字など、円を描く動きの量です。', scale: AMOUNT },
    f_trace: { lead: '腕の波や手を振る動きなど、線をなぞる動きの量です。', scale: AMOUNT },
    f_yellow: { lead: '両手をそろえて取る、黄色いノーツの動きの量です。', scale: AMOUNT },
    f_walls: { lead: '体を傾ける壁と、しゃがむ壁の量です。Easy には出ません。', scale: TWICE },
    f_onehand: { lead: '片手だけで踊る動きの量です。', scale: TWICE },
    f_combo: {
      lead: '「右、左、両手」「しゃがんで立ち上がる」など、組み合わせの決まった8カウントの振りの量です。',
      scale: AMOUNT,
    },
    walls: { lead: '体を傾けて避ける壁と、しゃがむ壁を入れます。Easy には出ません。', more: ['盛り上がりの前と、手が片側へ大きく出る所に入ります。'] },
    styles: {
      lead: 'オフにした種類の動き、ポーズ、コンビは使いません。',
      more: ['数字は動きの数です。'],
    },
    moveList: {
      lead: 'オフにした動きは使いません。',
      list: [['回数', '表示中の難易度で使った回数'], ['灰色', 'その難易度か「ダンスの種類」で外れている動き'], ['✋', '片手だけの動き'], ['●', '黄色いノーツのある動き']],
    },

    // ---- 振り付けの雰囲気 -----------------------------------------------------------
    phrasing: {
      lead: '動きのつなぎ方をパラパラに近づけます。',
      list: [['手を止めない', '待つ所が減り、線をなぞる動きが続く'], ['前半は細かく', '4拍・8拍のまとまりの前半は短い動き'], ['後半はゆったり', '後半は大きく動いて決める'], ['線のあとは急がない', '線をなぞったあとに速い動きが来ない']],
      scale: [['0', 'オフ'], ['10', '最も近い']],
      tip: '上げるほど、同じリズムのくり返しは減ります。',
    },
    accents: {
      lead: 'キックやスネアなど、曲の目立つ音に動きを合わせます。',
      more: ['8カウントに1〜3か所です。Easy 以外では、裏拍の音にもポーズが入ります。'],
      scale: [['0', '合わせない'], ['10', 'できるだけ合わせる']],
    },
    contrast: {
      lead: '盛り上がりの動きを大きく、ほかを控えめにします。',
      scale: [['0', '差なし'], ['10', '最大']],
    },
    rhythm: {
      lead: '「毎拍打つ」「1拍おきに打つ」などのリズムを、曲のまとまりごとにそろえます。',
      scale: [['0', 'そろえない'], ['10', '強くそろえる']],
      tip: '下げると変化が増え、上げると単純になります。',
    },
    songRhythm: {
      lead: '「リズム統一度」でそろえるリズムを、曲の低音と高音の鳴り方に近いものにします。',
      scale: [['0', '合わせない'], ['10', '最も近い']],
      tip: '「リズム統一度」が0のときは働きません。',
    },
    kime: {
      lead: '8カウントの最後に入る、大きなポーズの量です。',
      more: ['盛り上がりで多く、静かな所には入りません。'],
      scale: TWICE,
    },
    vary: {
      lead: 'くり返しの2回目を、1か所だけ変えます。',
      list: [['小→大', '1回目を小さく、2回目を大きく'], ['両手で', '片手の動きを両手で'], ['上下を逆に', '上げる動きを下げる動きに'], ['逆回し', '終わりから始めへ']],
      more: ['リズムは同じです。サビの決めと「同じ振り」にした区間は変わりません。'],
      scale: [['0', '変えない'], ['5', 'くり返しの約半分'], ['10', 'ほぼ全部']],
    },
    answer: {
      lead: '左右で形の違う動きを、続けて反対の手でもくり返します。',
      scale: [['0%', 'くり返さない'], ['100%', '必ずくり返す']],
    },
    stops: { lead: '曲の音が1〜4拍抜ける所で、ポーズを決めて手を止めます。' },
    finale: { lead: '曲の最後を大きなポーズで終えます。', more: ['オフにすると、最後の動きのまま終わります。'] },

    prefer: {
      lead: '「サビは万歳を多めに」のように、場所ごとに動きの量を決めます。曲を変えると解除されます。',
      list: [['場所', '曲全体、または区間の強さ'], ['動き', '形や動作の分類、ダンスの種類'], ['量', '「出さない」から「すごく多め」まで']],
      more: ['同じ動きに「曲全体」と場所の両方を指定すると、場所の指定が優先されます。', '手が届かない所や速すぎる所には、多めにしても入りません。'],
      tip: 'サビが「普通」になっているときは、「サビや盛り上がりをまとめて決める」で直せます。',
    },

    // ---- 体に合わせる --------------------------------------------------------------
    fit: {
      lead: '体の長さから、届く距離と振りの大きさを決めます。',
      more: ['身長だけでも、測った長さでも合わせられます。初めに入っている値は、大人の平均です。', '「この長さで合わせる」を押すまで、譜面は変わりません。'],
      tip: 'Synth Riders の高さは、設定の Calibration の「DETECT HEIGHT」で先に合わせておきます。',
    },
    bodyHeight: {
      lead: '身長から、下の3つの長さを平均的な体の比率で決めます。',
      more: ['腕の長さは、同じ身長でも人によって違います。測った長さがあれば、下の欄に入れます。', '身長を変えると、下の3つは計算し直した値に変わります。'],
    },
    bodyArm: { lead: '腕を真横に伸ばし、肩の先の骨から、握った拳の真ん中までを測ります。', scale: [['男性', '61〜64cm'], ['女性', '56〜57cm']] },
    bodyWidth: { lead: '左右の肩の先の骨の間を、まっすぐ測ります。', scale: [['男性', '40cm'], ['女性', '36cm']] },
    bodyEyeDrop: { lead: '目の高さと、肩の先の骨の高さの差です。', more: ['壁を背にして立ち、壁に2つの高さの印を付けると測れます。'], scale: [['男性', '22cm'], ['女性', '20cm']] },
    bodyStretch: {
      lead: '遊ぶときに、肩や体がどれだけ一緒に伸びるかです。',
      scale: [['80%', '近い'], ['120%', '遠い']],
      tip: '「届くかを試す」の譜面で、合う値を調べられます。',
    },
    reachTest: {
      lead: '上の欄の数値で、腕を伸ばし切った手の位置にノーツを置いた譜面です。クリック音だけで、約2分半です。',
      list: [['ド', '「体の伸び」を10%下げた位置'], ['ミ', '今の数値の位置'], ['ソ', '「体の伸び」を10%上げた位置']],
      more: ['真横・斜め上・真上・斜め下・真下の順に、右手・左手・両手で試します。', 'ミで腕が伸び切れば、数値は合っています。ドで伸び切るなら「体の伸び」を10%下げ、ソまで届くなら10%上げます。', '「この長さで合わせる」を押していなくても、欄の数値で作ります。'],
      tip: '足は動かしません。片手のときは、体を少し傾けて構いません。',
    },

    // ---- 大きさ・高さ・届く範囲 -------------------------------------------------------
    spread: { lead: '振り全体の大きさです。「届く距離」より外には出ません。', scale: [['70%', '小さい'], ['130%', '大きい']] },
    height: { lead: '振りの縦だけの大きさです。', scale: [['70%', '小さい'], ['130%', '大きい']] },
    lift: { lead: '振り全体の高さです。', scale: [['−', '低く'], ['＋', '高く']] },
    shoulderY: { lead: '体の中心から測った肩の高さです。手が届く範囲の計算に使います。', tip: REACH_TIP },
    shoulderFit: { lead: '腕を真横に伸ばす動きを、「肩の高さ」にそろえます。' },
    eye: { lead: '体の中心から測った目の高さです。顔の前を通る線を避けるために使います。' },
    side: { lead: `体の中心から、真横に楽に届く距離です。${REACH}`, tip: REACH_TIP },
    top: { lead: `体の中心から、真上に楽に届く距離です。${REACH}`, tip: REACH_TIP },
    bottom: { lead: `体の中心から、真下に楽に届く距離です。${REACH}`, tip: REACH_TIP },
    diagUp: { lead: `体の中心から、斜め上に楽に届く距離です。${REACH}`, tip: REACH_TIP },
    diagDown: { lead: `体の中心から、斜め下に楽に届く距離です。${REACH}`, tip: REACH_TIP },
    opposite: {
      lead: '両手を反対の方向へ伸ばすときの、届く距離に対する割合です。',
      more: ['体を傾けられない姿勢なので、片腕のときより短くします。'],
    },
    stretch: {
      lead: '片腕だけ、または両腕を同じ側へ伸ばすときの伸ばし方です。',
      scale: [['0%', '控えめ'], ['100%', '伸ばし切る']],
    },
    minMove: { lead: '次の動きに移るときに、手が最低限動く距離です。', more: ['手が同じ場所に留まるのを防ぎます。'] },
    maxSpeed: { lead: '次の動きに移るときの、手の速さの上限です。', more: ['「手の速さの上限」の方が低い難易度では、そちらが優先されます。'] },

    // ---- ほかの画面 -----------------------------------------------------------------
    edMeasure: { lead: '今の BPM に合う1拍目の位置を、曲の音から求めます。' },
    edHalf: { lead: '1拍目の位置を半拍後ろへずらします。もう一度押すと戻ります。' },
    quest: {
      lead: 'USB でつないだ Quest に譜面を直接入れます。パソコンの Chrome か Edge が必要です。',
      list: [['1', '開発者モードの Quest をパソコンにつなぐ'], ['2', 'SideQuest を閉じる'], ['3', 'このボタンを押し、一覧から Quest を選ぶ'], ['4', '初回だけ、Quest の中の確認で「常に許可」を選ぶ']],
      more: ['保存先は SynthRidersUC/CustomSongs です。同じ名前の譜面があれば、置き換える前に確認が出ます。'],
      tip: 'つながらないときは、書き出したファイルを SideQuest で入れます。',
    },
    edSave: { lead: '動き、曲、ジャケットを1つのファイルに保存します。続きから編集できます。', tip: '曲が入るので、人に渡すときは「人に渡す」を使います。' },
    edAnswer: { lead: '入れた動きのあとに、左右逆の動きも続けて入れます。' },
    mvSym: { lead: '片手に入れたものを、反対の手にも左右対称に入れます。' },
    mvAnswer: { lead: '再生で、左右逆の動きを続けて表示します。動きのデータは変わりません。' },
    prep: { lead: 'ポーズの1拍前に、手を始めの位置へ置きます。長さは2拍になります。' },
  };

  function render(key, title) {
    const h = TEXT[key];
    const rows = (list, cls) => `<dl class="${cls}">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    return `<b class="t">${title}</b><p class="lead">${h.lead}</p>` +
      (h.list ? rows(h.list, 'list') : '') + (h.more || []).map((p) => `<p>${p}</p>`).join('') +
      (h.scale ? rows(h.scale, 'scale') : '') + (h.tip ? `<p class="tip">${h.tip}</p>` : '');
  }

  const CSS = `
  .info { flex: none; position: relative; display: inline-grid; place-items: center; width: 18px; height: 18px; min-height: 0; margin: 0 0 0 5px; padding: 0; border: 1px solid #a9a49a; border-radius: 50%; background: #fff; color: #62676e; font: italic 700 12px/1 Georgia, "Times New Roman", serif; vertical-align: middle; cursor: help; }
  .info::after { content: ''; position: absolute; inset: -9px -7px; }
  .info:hover, .info[aria-expanded=true] { border-color: var(--accent, #c2410c); background: var(--accent, #c2410c); color: #fff; }
  .with-info { display: inline-flex; align-items: center; }
  #helpPop { position: fixed; z-index: 50; width: min(350px, calc(100vw - 16px)); overflow-y: auto; overscroll-behavior: contain; padding: 11px 14px 12px; border: 1px solid var(--line, #dedbd4); border-radius: 10px; background: #fff; color: #1f2328; box-shadow: 0 8px 28px rgba(30,25,15,.2); font: 13px/1.65 system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif; text-align: left; white-space: normal; }
  #helpPop .t { display: block; font-size: 14px; }
  #helpPop p { margin: 6px 0 0; } #helpPop .lead { margin-top: 2px; font-size: 14px; }
  #helpPop dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 10px; margin: 8px 0 0; }
  #helpPop dt { max-width: 9.5em; font-weight: 600; } #helpPop dd { margin: 0; }
  #helpPop .scale { padding: 7px 10px; border-radius: 7px; background: #f6f5f2; }
  #helpPop .scale dt { color: var(--accent, #c2410c); font-variant-numeric: tabular-nums; }
  #helpPop .tip { padding-top: 6px; border-top: 1px solid var(--line, #dedbd4); color: #62676e; }`;

  function setup(doc) {
    const win = doc.defaultView, style = doc.createElement('style');
    style.textContent = CSS; doc.head.appendChild(style);
    const pop = doc.createElement('div');
    pop.id = 'helpPop'; pop.setAttribute('role', 'note'); pop.hidden = true; pop.style.display = 'none';
    doc.body.appendChild(pop);
    let owner = null, pinned = false, timer = 0;

    function close() {
      clearTimeout(timer);
      if (!owner) return;
      owner.setAttribute('aria-expanded', 'false'); owner.removeAttribute('aria-describedby');
      owner = null; pinned = false; pop.hidden = true; pop.style.display = 'none';
    }
    // below the mark, or above it where there is more room; never under a bar fixed at the bottom
    function place() {
      if (!owner) return;
      const r = owner.getBoundingClientRect(), W = doc.documentElement.clientWidth, bar = doc.querySelector('.player');
      let floor = win.innerHeight;
      if (bar && win.getComputedStyle(bar).position === 'fixed') floor = Math.min(floor, bar.getBoundingClientRect().top);
      if (!r.width || r.bottom < 0 || r.top > floor) { close(); return; }
      pop.style.maxHeight = 'none';
      const h = pop.offsetHeight, w = pop.offsetWidth, below = floor - r.bottom - 14, above = r.top - 14;
      const down = h <= below || below >= above, room = Math.max(80, down ? below : above);
      pop.style.maxHeight = `${room}px`;
      pop.style.top = `${down ? r.bottom + 7 : r.top - 7 - Math.min(h, room)}px`;
      pop.style.left = `${Math.max(8, Math.min(W - w - 8, r.left - 24))}px`;
    }
    function open(btn, pin) {
      clearTimeout(timer);
      if (owner !== btn) {
        close();
        owner = btn; pop.innerHTML = render(btn.dataset.info, btn.dataset.title);
        pop.hidden = false; pop.style.display = 'block'; pop.scrollTop = 0;
        btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-describedby', 'helpPop');
      }
      pinned = pinned || pin; place();
    }
    const later = () => { clearTimeout(timer); if (!pinned) timer = setTimeout(() => { if (!pinned) close(); }, 220); };

    function attach(el) {
      const key = el.dataset.help;
      if (!TEXT[key]) throw new Error(`no help text: ${key}`);
      const name = el.dataset.helpName || el.textContent.trim(), btn = doc.createElement('button');
      btn.type = 'button'; btn.className = 'info'; btn.textContent = 'i'; btn.dataset.info = key; btn.dataset.title = name;
      btn.setAttribute('aria-label', `${name}の説明`); btn.setAttribute('aria-expanded', 'false');
      // a finger has no hover: its tap is the click below
      btn.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch' && !pinned) open(btn, false); });
      btn.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') later(); });
      btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) open(btn, false); });
      btn.addEventListener('blur', later);
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();          // not the summary or the row it is in
        if (owner === btn && pinned) close(); else { pinned = false; open(btn, true); }
      });
      el.after(btn);
    }
    doc.querySelectorAll('[data-help]').forEach(attach);

    pop.addEventListener('pointerenter', () => clearTimeout(timer));
    pop.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') later(); });
    doc.addEventListener('pointerdown', (e) => { if (owner && !pop.contains(e.target) && !e.target.closest('.info')) close(); }, true);
    // Esc closes the text only, not what the page does with the key
    doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && owner) { e.stopPropagation(); close(); } }, true);
    win.addEventListener('scroll', (e) => { if (owner && e.target !== pop) place(); }, true);
    win.addEventListener('resize', place);
    return { close };
  }

  const api = { TEXT, render, setup };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DanceHelp = api;
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', () => setup(root.document));
    else setup(root.document);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
