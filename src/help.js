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

  const AMOUNT = [['0', '出ません'], ['5', '初めの値'], ['10', '一番よく出ます']];
  const TWICE = [['0', '出ません'], ['5', '初めの値'], ['10', '約2倍出ます']];
  const REACH = '体の中心から、手が楽に届く所までの距離です。これより遠いノーツは、体の中心へ寄せます。';
  const REACH_TIP = '無理なく届く距離が分からないときは、上の「体に合わせる」で測れます。';
  const GROOVE = { lead: 'マネキンの体を、拍に合わせて動かします。', more: ['拍ごとに体がはずみ、4拍で左右にゆれます。手の位置とノーツは変わりません。'] };

  const TEXT = {
    // ---- 動き -------------------------------------------------------------------
    genre: {
      lead: '曲の雰囲気に合う動きを選びやすくします。',
      more: ['選ぶと、「調整」にある動きの出やすさが、そのジャンル向けの値に変わります。あとから自由に動かせます。', '決めポーズの出やすさと、前のフレーズをくり返す割合も少し変わります。'],
      tip: '「指定なし」は、どのジャンルにも寄せません。',
    },
    pattern: {
      lead: '設定はそのままで、別の振り付けに作り直します。',
      more: ['気に入る振りが出るまで、何度でも押せます。◀ で前のパターンに戻ります。', '手で入れ替えた動きは、そのパターンと一緒に覚えています。'],
    },
    section: {
      lead: '8カウントごとの区切りと、その強さです。',
      more: ['押すと、強さ（静か・普通・盛り上がり・休み）と、前と同じ振りにするかを変えられます。'],
    },
    parts: {
      lead: 'その区切りで踊る動きです。押すと、ほかの動きに入れ替えられます。',
      list: [['（左右逆）', '左右を裏返した動き'], ['コンビ：名前', '組んである8カウントの振りを、そのまま使った所'], ['つなぎ', '次の振りを曲の区切りから始めるための、短い振り'], ['↑盛り上げ', '次の盛り上がりへ向けて、ポーズを下から上へ重ねる所'], ['（最後の決め）', '曲の最後を締めるポーズ']],
    },
    mannequin: { lead: '譜面を踊る人の形を表示します。', more: ['腕が届かない所は、赤い点線になります。'] },
    groove: GROOVE,

    // ---- 曲とテンポ ---------------------------------------------------------------
    bpm: {
      lead: '1分あたりの拍の数です。曲を選ぶと自動で測ります。',
      more: ['違うと感じたら、横に並ぶ候補を押すか、数字を入れてください。'],
      tip: '「クリック音で確かめる」で、曲の拍と合っているか聴けます。',
    },
    click: {
      lead: '拍に合わせてクリック音を鳴らし、曲と合っているかを耳で確かめます。',
      list: [['拍と拍のちょうど間で鳴る', '「半拍ずらす」'], ['少しだけ早い・遅い', '「拍の微調整」'], ['だんだんずれていく', 'BPM の別の候補か、「テンポの変化に合わせる」']],
      more: ['鳴っている間は、曲の音を小さくします。'],
    },
    half: { lead: '拍の位置を、半拍ぶんずらします。', more: ['もう一度押すと元に戻ります。'], tip: 'クリック音が、拍と拍のちょうど間で鳴るときに使います。' },
    track: {
      lead: '拍を1つずつ、曲の音に合わせて追いかけます。',
      more: ['途中でテンポが変わる曲や、生演奏でゆれる曲のための設定です。そう聞こえる曲では、自動で入ります。'],
      tip: 'クリック音がだんだんずれていくときに入れてください。',
    },
    nudge: { lead: '拍の位置を、ほんの少し前後にずらします。', scale: [['−', '早くする'], ['0', '測ったまま'], ['＋', '遅くする']], tip: 'クリック音が、曲より少しだけ早い・遅いときに使います。' },
    downbeat: { lead: '4拍のうち、どれを「1」と数えるかです。', tip: '振りが「1・2・3・4」の1から始まっていないように感じたら、選び直します。' },
    heads: {
      lead: '8カウントの振りを、曲のどの小節から始めるかです。',
      list: [['自動', 'サビの入りなど、曲がはっきり変わる所から始めます。半端な小節があると、短い「つなぎ」を入れて合わせ直します'], ['1〜4小節目', 'その小節から数えます。途中で合わせ直しません'], ['合わせない', '曲が始まって2秒後の小節から数えます']],
      tip: 'サビの入りと振りの始まりがずれて感じたら、1〜4小節目を試してください。',
    },
    silence: {
      lead: 'これより小さい音の所を「無音」とみなして、振りを入れません。',
      more: ['無音の所は、曲全体の帯に灰色で出ます。'],
      tip: '曲の終わりの静かな所まで振りが入るときは、右へ動かします。',
    },

    // ---- 難易度ごと ---------------------------------------------------------------
    countStep: {
      lead: '次の動きに移るまでの長さです。短いほど忙しくなります。',
      list: [['1拍', '拍ごとに次の動き'], ['2拍', '1拍の半分の量で、ゆったり'], ['静かな所だけ2拍', 'ほかは1拍'], ['盛り上がりだけ1拍', 'ほかは2拍'], ['盛り上がりは半拍', '盛り上がりだけ倍の速さ、ほかは1拍'], ['自動', '曲の速さで決めます。速い曲ほど長めです']],
      more: ['自動の中身：Easy は 110 BPM 以上で2拍。Normal は「静かな所だけ2拍」で、165 BPM 以上は2拍。Hard・Expert は1拍で、230 BPM 以上は2拍。Master は 150 BPM まで「盛り上がりは半拍」、それより速いと1拍。'],
    },
    phraseRest: { lead: '8カウントの最後に、手を構えに戻して休む長さです。', more: ['長くすると、ひと息つける所が増えます。4カウントにすると、動きは半分になります。'] },
    maxHandSpeed: { lead: '手をこれより速く動かす振りを使いません。', more: ['動きから動きへ移るときも、この速さに収めます。間に合わないときは1カウント待ちます。'], tip: '追いつけないと感じたら下げてください。' },
    maxLevel: { lead: '覚えにくい・複雑な動きを、どこまで使うかです。', more: ['動きには1〜4のレベルがあり、選んだ数字までを使います。'], list: [['初めの値', 'Easy 1・Normal 2・Hard 3・Expert 4・Master 4']] },
    nps: { lead: '今の設定で作った譜面の、1秒あたりのノーツの数です。', more: ['多いほど忙しい譜面です。ここは結果なので、変えられません。'] },
    steady: {
      lead: 'Aメロ・サビなど、曲のまとまりの中で強さを保ちます。',
      more: ['静か・普通・盛り上がりが、まとまりの中で細かく入れ替わるのを防ぎます。強さが大きく変わり続ける所では変えます。', '外すと、8カウントごとに強さを決めます。'],
    },
    quietAbs: {
      lead: '「静か」にするのを、音が本当に小さい所だけにします。',
      more: ['ふだんは曲の中で比べて、一番落ち着いた4分の1を「静か」にします。そのため、ずっと激しい曲でも「静か」の所ができて、動きが減ることがあります。', '入れると、盛り上がりより、「『静か』とみなす音量の差」の分より小さい所だけが「静か」になります。'],
      tip: '激しい曲なのに、動きの少ない所ができるときに入れてください。',
    },
    quietDb: { lead: '盛り上がりより、どれだけ音が小さければ「静か」とみなすかです。', scale: [['3', '少し小さいだけで静か'], ['6', '初めの値'], ['12', 'かなり小さくないと静かにならない']], more: ['「本当に小さい音の所だけ『静か』にする」を入れると使えます。'] },

    // ---- 使う動き -----------------------------------------------------------------
    para: {
      lead: '下の「突き出す・回す・なぞる・片手」の設定より、本物のパラパラ一曲の割合を優先します。',
      list: [['片手ずつ', '約6割。両手は約4割'], ['打つ・ポーズ', '約5割'], ['なぞる', '約3割。静かな所で多め'], ['回す', '約2割。盛り上がりで多め'], ['くり返し', 'Aメロ・サビなどのまとまりごとに、使う動きを5〜6種類にしぼってくり返します']],
      more: ['割合は、パラパラ41曲の振りを1拍ずつ数えたものです。0 にした動きは出ません。切ると、元の設定に戻ります。', '黄色・壁・コンビネーションの設定は、入れている間も効きます。'],
      tip: 'こちらは「どの動きをどれだけ使うか」、「パラパラ度」は「どうつなぐか」です。両方使うと、より近くなります。',
    },
    f_hit: { lead: '突き上げる・押し出す・指差すなど、はっきり打つ動きの出やすさです。', scale: AMOUNT },
    f_circle: { lead: '腕を回す・8の字など、円を描く動きの出やすさです。', scale: AMOUNT },
    f_trace: { lead: '腕の波・手を振る・箱を描くなど、線をなぞる動きの出やすさです。', scale: AMOUNT },
    f_yellow: { lead: '両手をそろえて取る、黄色いノーツのある動きの出やすさです。', scale: AMOUNT },
    f_walls: { lead: '体を傾ける・しゃがむための壁の出やすさです。', scale: TWICE, more: ['Easy には出ません。下の「壁を入れる」を外すと、まったく出なくなります。'] },
    f_onehand: { lead: '片手だけで踊る動き（✋）の出やすさです。', scale: TWICE, more: ['もう片方の手は休みます。'] },
    f_combo: {
      lead: 'つながりを決めて組んである8カウントの振りを、そのまま使う割合です。',
      more: ['「右、左、両手」「しゃがんで立ち上がる」のような、ひと続きの振りです。使った所は、結果に「コンビ：名前」と出ます。'],
      scale: AMOUNT,
    },
    walls: { lead: '体を傾けて避ける壁と、しゃがむ壁を入れます。', more: ['盛り上がる所の前と、手が左右の片側へ大きく出る所に入ります。Normal 以上で使います。'], tip: '腕だけで踊りたいときは外してください。' },
    styles: {
      lead: 'パラパラ・チア・ヲタ芸など、もとのダンスごとに使う・使わないを選びます。',
      more: ['外した種類の動き・ポーズ・コンビは、自動の譜面作りで使いません。数字は、その種類の動きの数です。'],
      tip: '1つだけ使いたいときは、「全部外す」を押してから選びます。',
    },
    moveList: {
      lead: '動きを1つずつ、使う・使わないを選びます。',
      list: [['回数', '今見ている難易度で使った回数'], ['灰色', 'その難易度では使えない動きと、「ダンスの種類」で外した動き'], ['✋', '片手だけの動き'], ['●', '黄色いノーツのある動き']],
    },

    // ---- 振り付けの雰囲気 -----------------------------------------------------------
    phrasing: {
      lead: '動きのつなぎ方を、パラパラの振りに近づけます。上げるほど、次のような踊り方になります。',
      list: [['止まらない', '手を止めて待つ所を減らし、線をなぞって動き続けます'], ['前半は細かく', '4拍・8拍のまとまりの前半は、短い動きを続けます'], ['後半はゆったり', '後半は大きくゆっくり動いて決めます'], ['線のあとは急がない', '線をなぞったすぐあとに、速い動きを続けません']],
      more: ['前半と後半、線のあとの決まりは、パラパラ41曲の振りを数えて決めました。'],
      scale: [['0', '初めの値。何もしません'], ['5', 'ほどよく近づけます'], ['10', 'できるだけ近づけます']],
      tip: '上げるほど、同じリズムのくり返しは減ります。試作中なので、いくつかの値で遊び比べてみてください。',
    },
    accents: {
      lead: 'キックやスネアなど、曲の目立つ音に合わせて打ちます。',
      more: ['まわりより強く聞こえる音を、8カウントに1〜3か所選びます。裏拍の音には、合わせて打つポーズを入れます（Easy 以外）。'],
      scale: [['0', '合わせません'], ['5', '初めの値'], ['10', 'できるだけ合わせます']],
      tip: '裏拍が苦手なら下げてください。',
    },
    contrast: {
      lead: '盛り上がりは大きく、ほかは控えめに踊って、差をつけます。',
      more: ['盛り上がりでは、手が大きく動く動きと、遠くへの移動が増えます。手の速さの上限は変わりません。'],
      scale: [['0', '差をつけません'], ['5', '初めの値'], ['10', 'はっきり差がつきます']],
    },
    rhythm: {
      lead: '同じリズムで踊り続けて、ノリをそろえます。',
      more: ['曲のまとまりごとに「毎拍打つ」「1拍おきに打つ」などの主なリズムを1つ決めて、合う動きを選びます。盛り上がりは、どこも同じリズムになります。'],
      scale: [['0', 'そろえません'], ['5', '初めの値'], ['10', '強くそろえます']],
      tip: '単調に感じたら下げ、リズムがばらばらに感じたら上げてください。',
    },
    kime: {
      lead: '8カウントの最後を、両腕を大きく使うポーズで決めます。',
      more: ['静かな所には入らず、普通の所は約半分、盛り上がりは多めに入ります。サビの最初も決めやすくなります。'],
      scale: [['0', '入れません'], ['5', '初めの値'], ['10', '約2倍入ります']],
    },
    vary: {
      lead: 'くり返しの2回目を、少しだけ変えます。',
      list: [['小→大', '1回目を小さく、2回目を大きく'], ['両手で', '片手の動きを両手で'], ['上下を逆に', '上げる動きを、下げる動きに'], ['逆回し', '終わりから始めへたどる']],
      more: ['変えるのは1つのフレーズで1か所だけで、リズムは同じです。サビの決めの振りと、手で「同じ振り」にした区間は変えません。'],
      scale: [['0', '変えません'], ['5', '初めの値。くり返しの約半分'], ['10', 'できるだけ全部']],
      tip: '変えた区間は「動き」の表に「変奏：」と出ます。同じ振りのほうが覚えやすいと感じたら下げてください。',
    },
    answer: {
      lead: '右でやった動きを、すぐあとに左でもくり返します。',
      more: ['片手だけの動きや、左右で形の違う動きが、片側に偏らないようにします。左右で同じ形の動きには関係ありません。'],
      scale: [['0%', 'くり返しません'], ['100%', '初めの値。必ずくり返します']],
    },
    stops: { lead: '曲の音が急に抜ける所で、ポーズを決めて手も止めます。', more: ['1〜4拍だけ音が抜ける所が対象です。音が戻る拍で、また打ちます。そういう所の無い曲では何も変わりません。'] },
    finale: { lead: '曲の最後を、大きなポーズで締めます。', more: ['外すと、最後のフレーズの動きのまま終わります。'] },

    prefer: {
      lead: '「サビは万歳を多めに」のように、曲の場所ごとに、動きの多さを決めます。',
      list: [['場所', '曲全体か、強さ（静か・普通・盛り上がり）で選びます。サビはたいてい「盛り上がり」、メロは「普通」になります'], ['動き', '形や動作の分類と、ダンスの種類から選びます。1つの動きが、いくつかの分類に入ることもあります'], ['多さ', '「出さない」から「すごく多め」まで']],
      more: ['同じ動きに「曲全体」と場所ごとの両方を決めると、場所ごとの方を使います。', '多めにしても、手が届かない・速すぎる所には入りません。各行の「今の譜面では」で、実際の割合を見られます。'],
      tip: 'サビなのに「普通」になっている所は、「動き」の表の区間を押すと直せます。',
    },

    // ---- 体に合わせる --------------------------------------------------------------
    fit: {
      lead: '腕の長さや肩の高さを測って、無理なく届く譜面にします。',
      list: [['1', '測定用の譜面を Quest で遊ぶ'], ['2', '区間ごとに、楽に届いた番号を数える'], ['3', 'その番号を下で選ぶ（届く距離がすぐ変わります）'], ['4', '「この結果で合わせる」を押す（振りの大きさと高さも決まります）']],
      more: ['「ファとソの間」のように迷ったときは、4.5番目などの間の番号を選べます。', '手は肩を中心に届くので、肩の高さと届く距離から腕の長さを出し、体を横切って遠すぎるノーツも寄せます。'],
    },
    reachSource: { lead: '番号を数えた譜面を選びます。', more: ['譜面によって段階の数と距離が違うので、番号の意味も変わります。'] },
    eyeMeasure: {
      lead: '頭の前を手が通る線を避けるために、目の高さを確かめます。',
      more: ['ゲームがノーツの高さをどう決めているかを知るためのものです。一度確かめれば、遊ぶ人ごとに測る必要はありません。'],
    },

    // ---- 大きさ・高さ・届く範囲 -------------------------------------------------------
    spread: { lead: '振り全体の大きさです。縦も横も一緒に変わります。', scale: [['70%', '小さく'], ['100%', '初めの値'], ['130%', '大きく']], more: ['大きくしても、下の「届く距離」より外には出ません。'] },
    height: { lead: '振りの縦の大きさだけを変えます。', scale: [['70%', '上下を小さく'], ['100%', '初めの値'], ['130%', '上下を大きく']] },
    lift: { lead: '振り全体を、上か下へずらします。', scale: [['−', '下げる'], ['0', '初めの値'], ['＋', '上げる']], tip: '全体に高すぎる・低すぎると感じたときに使います。' },
    shoulderY: { lead: '体の中心から見た、肩の高さです。', more: ['手は肩を中心に届くので、どこまで届くかの計算に使います。'], tip: REACH_TIP },
    shoulderFit: { lead: '腕を真横に伸ばす動きを、上で決めた肩の高さにそろえます。', more: ['「体に合わせる」で肩の高さを選び、「この結果で合わせる」を押すと自動で入ります。'] },
    eye: { lead: '体の中心から見た、目の高さです。', more: ['顔の前を線が横切って見えにくくなるのを、避けるために使います。初めの値の 27cm は仮の値です。'] },
    side: { lead: `真横に届く距離です。${REACH}`, tip: REACH_TIP },
    top: { lead: `真上に届く距離です。${REACH}`, tip: REACH_TIP },
    bottom: { lead: `真下に届く距離です。${REACH}`, tip: REACH_TIP },
    diagUp: { lead: `斜め上に届く距離です。${REACH}`, tip: REACH_TIP },
    diagDown: { lead: `斜め下に届く距離です。${REACH}`, tip: REACH_TIP },
    opposite: {
      lead: '両手を反対の方向へ同時に伸ばすとき、どこまで伸ばすかです。',
      more: ['体を傾けて届かせることができないので、届く距離をこの割合まで縮めます。'],
      scale: [['70%', '控えめ'], ['90%', '初めの値'], ['100%', '縮めません']],
      tip: '両手を広げる所がきついときは下げてください。',
    },
    stretch: {
      lead: '片腕だけ、または両腕が同じ側へ行くとき、どこまで伸ばすかです。',
      more: ['K のポーズや弓矢のように、体も一緒に傾く所では、腕を伸ばし切ると気持ちよく決まります。'],
      scale: [['0%', '伸ばしません'], ['100%', '初めの値。伸ばし切ります']],
    },
    minMove: { lead: '次の動きに移るとき、手が少なくともこれだけ動くようにします。', more: ['同じ場所に手が留まり続けるのを防ぎます。'], tip: '動きが小さくまとまって感じたら上げてください。' },
    maxSpeed: { lead: '次の動きに移るときの、手の速さの上限です。', more: ['難易度ごとの「手の速さの上限」の方が低ければ、そちらに合わせます。'], tip: '動きの切り替わりが忙しいと感じたら下げてください。' },

    // ---- ほかの画面 -----------------------------------------------------------------
    edMeasure: { lead: '曲を聴いて、BPM に合う拍の位置を探します。' },
    edHalf: { lead: '1拍目の位置を、半拍うしろへずらします。', more: ['もう一度押すと元に戻ります。'] },
    edSave: { lead: '動きのまとまり・曲・ジャケットを、1つのファイルに保存します。', more: ['「開く」から選ぶと、続きから直せます。'] },
    edAnswer: { lead: '動きを入れると、すぐあとに左右を逆にした同じ動きも入れます。', more: ['✋ は片手だけの動きです。'] },
    mvSym: { lead: '片手に入れたものを、左右を裏返してもう片方の手にも入れます。' },
    mvAnswer: { lead: '再生するとき、続けて左右を逆にした動きも見せます。', more: ['動きのデータは変わりません。'] },
    prep: { lead: 'ポーズの1拍前に、手を起点へ置いてから決めます（全部で2拍）。' },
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
