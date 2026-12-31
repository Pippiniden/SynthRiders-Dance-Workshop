# 続きの作業のためのレポート

2026-12-24 時点の状態です。この日は、再生の速さ・範囲の指定・上から見た画面・Quest への転送・曲なしの譜面と「曲を合わせる」ページを足し、全部のページの画面と文章をそろえました。次の作業を始めるための文書なので、作業が進んだら書き直します。

## 1. 今どこか

- **次にやること**：急ぎのものは無い。残りは4章の「決めてもらうこと・頼むこと」と、roadmap.md の「Quest で確かめること」。
- [テンポと半拍のずれ](task-tempo.md)は本体に入れた。テンポが一定の11曲は、耳で確かめた答えと合う。途中でテンポが変わる7曲は、拍を追いかけるようにした（Quest でも OK との感想）。
- 目標は「出来るだけリアルなダンスに近づける」こと。理論を6つの層に分けた [dance-system.md](dance-system.md) を地図にして、弱い所（ノリ・音との対応・変奏）を順に埋めている。残りは変奏。

| 順 | 作業 | 状態 |
|---|---|---|
| 1 | O1：低音・高音の強さを組み立てに渡す | 済み |
| 2 | M1：譜面の物差し | 済み |
| 3 | N1：マネキンのノリ | 済み |
| 4 | テンポと半拍のずれ | 済み。途中でテンポが変わる曲も追いかける（Quest でも OK）。Beat This! は試していない |
| 5 | F1：リズムの型 | 済み。Quest で比べて、初期値を5にした |
| 5 | F2：盛り上がりの差 | 済み。Quest で比べて、初期値を5にした（試した人の好みは10） |
| 5 | O2：目立つ音に合わせて打つ | 済み。Quest の感想で直して、初期値を5にした |
| 5 | O3：音が抜けたら止める | 済み。Quest の感想で、初めからオンにした |
| 6 | V1・V2：変奏 | 済み。Quest で比べて、「変奏度」の初期値を5にした |

## 2. 12月22〜23日に入れたもの

| 入れたもの | 主なファイル | 譜面は変わるか |
|---|---|---|
| 角度を変えた動き12個、コンビネーション9個 | `dictionary/dance-dictionary.js`、`src/composer.js`（`COMBO_CHANCE`・`pickCombo`） | **変わる** |
| 採用した動き31個（ほかにコンビの中だけで使う動き6個）、コンビネーション11個、ダガーと弓矢を決めに使う | `dictionary/dance-dictionary.js`（`COMBO_ONLY`・`TOO_ALIKE`）、`src/composer.js` | **変わる** |
| 片腕だけ・両腕が同じ側のときに腕を伸ばし切るつまみ（初期値100%） | `src/layout.js`（`oneWay`・`settle`・`leanFor`）、`src/mannequin.js`（`leanWith`）、`index.html`、`src/app.js`、`src/editor.js` | **変わる**（0にすると前の位置） |
| パラパラの動画を参考にして採用したポーズ5・動き6・コンビ4 | `dictionary/dance-dictionary.js`（`set: 'web'`）、`src/composer.js`（`KIME_POSES`・`FRAG_POSES`・`meanSource`） | **変わる** |
| 5回目・6回目の候補から採用したコンビ6・動き2・ポーズ1（ポーズはコンビの中だけ）。腕を真上へ伸ばすL・パンチ・タッチダウンは、伸ばし切る前の位置に戻した | `dictionary/dance-dictionary.js`（`ears`・`head_open`・`one_flap`・`close`）、`dictionary/ideas.js`、`src/layout.js`、`src/composer.js`（`PARA_MOVE`） | **変わる** |
| ダンスの種類のタグと、種類ごとに外す設定（初期値は全部使う） | `dictionary/dance-dictionary.js`（`STYLES`・`also`・`stylesOf`・`styleUsed`）、`src/composer.js`（`offStyles`）、`index.html`、`src/app.js` | 種類を外したときだけ**変わる** |
| 動きのつなぎ目でも、両手が近すぎないかを見る | `src/composer.js`（`joinFast`） | 約3%の譜面で**変わる**（初期設定で498譜面中14） |
| 「こだわり指定」：曲の場所ごとに、分類の付いた動きを増減する（初期値はオフ） | `dictionary/dance-dictionary.js`（`TAGS`・`tagsOf`）、`src/composer.js`（`PREFER`・`preferTable`）、`index.html`、`src/app.js` | 切っていれば変わらない |
| 「パラパラにする」のボタン（前の名前は「パラパラの割合を優先」。試作。初期値はオフ） | `src/composer.js`（`PARA_` で始まる定数、`paraPick`・`paraCombo`・`formOf`・`paraOpen`・`dull`・`sameStarts`・`stale`・`nextFit`）、`src/para-measure.js`、`index.html`、`src/app.js`（`PARA_FIXED`・`showPara`）、`src/help.js` | 切っていれば変わらない |
| 「パラパラ度」のつまみ（試作。初期値0） | `src/composer.js`（`PHRASING_SHAPE`・`PHRASING_IDLE`・`phrasingFit`）、`index.html`、`src/app.js` | 0のままなら変わらない |
| F3：「ビート合わせ度」のつまみ（試作。初期値0） | `src/composer.js`（`SONG_RHYTHM_PULL`・`barSound`・`soundMiss`・`pickRhythm`）、`index.html`、`src/app.js`、`src/help.js` | 0のままなら変わらない |
| 「変奏度」のつまみ（V1・V2。初期値5） | `dictionary/dance-dictionary.js`（`VARIANTS`・`variants`）、`src/composer.js`（`varyRepeats`）、`index.html`、`src/app.js`、`src/help.js` | **変わる**（0にすると前と同じ） |
| つまみの名前を分かりやすくし、説明を「i」マークから出すようにした | `src/help.js`（説明の文 `TEXT` と部品）、`index.html`、ほかの画面（`data-help`） | 変わらない |
| 1拍の休みをはさんだ移動でも、手の速さを確かめる | `src/composer.js`（`extend`） | 速すぎた所だけ**変わる**（初期設定で、Master の32譜面中1、ほかの難易度は0） |
| 候補を見比べて採用を決めるページ | `ideas.html`、`src/ideas.js`、`src/idea-check.js`、`dictionary/ideas.js`、`tools/check-ideas.js` | 変わらない |
| マネキンの頭身を現実の人に近づけた（約176cm・約7.5頭身） | `src/mannequin.js` | 変わらない |
| O1：半拍ごとの低音・高音の強さ | `src/audio-analysis.js`（`soundAccents`） | 単独では変わらない（O2 が選び方に使う） |
| M1：譜面の物差し | `src/dance-measure.js`、`src/app.js`、`tools/measure-dance.js` | 変わらない |
| 「パラパラらしさ」と「続けすぎ」の表示（[理論9](movement-theory.md)） | `src/para-measure.js`、`src/app.js` | 変わらない |
| 「パラパラにする」のときの待つ手のノーツ（腰の横に、動かないレールと単発。レールの終わりにもノーツ） | `src/wait-notes.js`、`src/app.js`（`finish`・`editorProject`）、`src/front-view.js`・`src/mannequin.js`（点の輪）、`src/editor.js`（チェック） | 「パラパラにする」がオンのときだけ変わる |
| 「パラパラにする」のときの動きの速さと続き方（両手の上げ下げを続けない、両手の線は続けて4拍まで、遅い線はさっと引いて止まる） | `src/composer.js`（`PARA_MOVE`・`PARA_QUICK`・`PARA_SLOW`・`findSnap`）、`src/para-measure.js`（`flowsOn`・`goesBack`）、`dictionary/dance-dictionary.js`（`snap`） | 「パラパラにする」がオンのときだけ変わる |
| N1：マネキンのノリ | `src/mannequin.js`（`grooveAt`）、各画面の「ノリ」のチェック | 変わらない |
| テンポを1・2・4・8拍のくり返しで選び、曲の最初の音と低音で半拍を決める。「半拍ずらす」ボタンと注意 | `src/audio-analysis.js`（`detectTempo`・`settleHalf`・`tempoMisfit`）、`src/app.js`、`src/editor.js` | 拍やテンポの答えが変わる曲では**変わる** |
| F1：リズムの型をそろえるつまみ（初期値5） | `src/composer.js`（`GROOVE_PULL`・`pickRhythm`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| 曲の0拍目から始まるフレーズの扱いの不具合を直した（辞書のコンビネーションが書き換わることがあった） | `src/composer.js`（`pairOf`） | 0拍目から踊り始める曲だけ**変わる**ことがある |
| F2：盛り上がりの差をつけるつまみ（初期値5） | `src/composer.js`（`CONTRAST_TRAVEL`・`travelFit`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O2：目立つ音に合わせて打つつまみ（初期値5） | `src/composer.js`（`standouts`・`accentFit`・`offbeat`・`holdsOver`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O3：音が抜けたら止める設定（初期値オン） | `src/audio-analysis.js`（`soundStops`）、`src/composer.js`（`stopPlaces`・`holdStill`）、`index.html`、`src/app.js` | 音が抜ける所のある曲だけ**変わる** |
| 途中でテンポが変わる曲：拍を1つずつ追いかける（合わない曲だけ自動で働く。「曲とテンポ」のチェックで切り替え） | `src/audio-analysis.js`（`trackBeats`・`keepSide`・`pickFollowed`・`thinBeats`・`tempoMisfit`）、`src/tempo-map.js`、`src/composer.js`（`song.times`）、`src/dance-measure.js`、`src/app.js`、`src/editor.js`、`tools/tempo-warp.js` | テンポが変わる曲だけ**変わる** |
| 画面の直し：テンポを追いかけている曲では、使っている拍に合った注意だけを出す。✋ を片手だけの動きすべてに付ける。「振り付けの雰囲気」の説明に F1・F2・O2・O3 を足す | `src/app.js`（`tempoDoubts`）、`dictionary/dance-dictionary.js`（`oneHand`）、`src/editor.js`、`index.html` | 変わらない |
| 文書 | [manual.md](manual.md)、[parts.md](parts.md)、[dance-system.md](dance-system.md)、[movement-theory.md](movement-theory.md)、[task-tempo.md](task-tempo.md)、この文書 | — |

12月24日に入れたもの（説明は README）：

| 入れたもの | 主なファイル | 譜面は変わるか |
|---|---|---|
| 再生の速さ（0.5〜1.5倍、画面での再生だけ） | `src/slow-play.js`、`src/app.js`、`src/editor.js` | 変わらない |
| サビや盛り上がりをまとめて決める：範囲を選んで決める（前の名前は「サビなどの範囲を決める」） | `src/composer.js`（`levels` の `part`・`chorus`、`MARK_EDGE`）、`src/app.js`（`setMark`） | 範囲を決めたときだけ**変わる** |
| 身長か体の長さで合わせる：身長を入れると、腕の長さ・肩幅・目から肩までが決まる。1つずつ直せる。ほかに体の伸び。測定用の譜面（`calibration/`・`tools/make-calibration.js`）と番号を選ぶ欄は消した | `src/calibration.js`（`BODY`・`fromHeight`・`bodyValues`・`fitBody`）、`index.html`、`src/app.js`、`src/help.js` | 「この長さで合わせる」を押したときだけ**変わる** |
| 届くかを試すテスト用譜面：「体に合わせる」の数値で、腕を伸ばし切った位置を3段階で置く。クリック音だけで約2分半 | `src/reach-test.js`、`tools/make-reach-test.js`、`index.html`、`src/app.js`（`reachTest`）、`src/help.js` | 変わらない |
| 元に戻す・やり直す。全部のページの上にボタンを置き、<kbd>Ctrl</kbd>+<kbd>Z</kbd>・<kbd>Ctrl</kbd>+<kbd>Y</kbd> でも使える | `src/ui.js`（`DanceUI.history`）、`src/app.js`（`capture`・`changeName`・`travel`）、`src/editor.js`・`src/merge.js`・`src/move-editor.js`・`src/ideas.js` | 変わらない |
| 全部の設定に初期値の印 ▲ と「○ に戻す」、まとまりごとと全部の「初期値に戻す」。ジャンルを選ぶと初期値もその値になる | `src/app.js`（`firstOf`・`SONG_FIRST`） | 変わらない |
| こだわり指定と無音とみなす音量を、別の曲を開いたときに初期値へ戻す | `src/app.js`（`loadSong`） | 指定していた曲の次の曲だけ**変わる** |
| 画面・説明・辞書・README・説明書の文章を、7章の書き方で書き直した。動きの名前17個も短くした（id は同じ） | 各ページ、`src/help.js`、`dictionary/dance-dictionary.js` | 変わらない |
| 2連続の突き上げを元の動画に合わせた：拍の上で突き、2回のあとに休む。160 BPM 相当より速い所では使わない | `dictionary/dance-dictionary.js`（`maxBpm`）、`src/composer.js`（`inTempo`） | **変わる** |
| 短い往復の上限：0.25秒以内の折り返しを続けて2回まで。Quest で往復の負担を比べて決めた | `src/layout.js`（`turnsOf`・`MAX_TURNS`）、`src/composer.js`（`info`・`joinFast`・`pickCombo`）、`tools/make-load-test.js` | 速い曲と Master を中心に**変わる** |
| 上から見た画面 | `src/front-view.js`（`drawTop`） | 変わらない |
| Quest に直接送る（実物の Quest で転送できた。続けて送ると切れる問題を直したあとは未確認） | `src/quest-send.js`、`tools/test-quest-send.js` | 変わらない |
| 曲なしの譜面と「曲を合わせる」ページ（Quest ではまだ確かめていない） | `merge.html`、`src/merge.js`、`src/share-map.js`、`src/song-print.js`、`tools/test-merge.js` | 変わらない |
| 全部のページの画面をそろえた（ページ一覧・メッセージ・手直しを守る確認・変えた設定の印） | `src/ui.css`、`src/ui.js`、各ページ | 変わらない |

12月31日に入れたもの：

| 入れたもの | 主なファイル | 譜面は変わるか |
|---|---|---|
| 似た所の候補：範囲を決めると、曲の中の似た所を出し、選んだ所をまとめて同じ種類にする | `src/audio-analysis.js`（`likeParts`）、`src/app.js`（`likePanel`）、`tools/test-sections.js` | 候補を選んだときだけ**変わる** |
| 自動の判定をまとめて変える：静か・普通・盛り上がりを、曲全体で別の強さにする | `src/composer.js`（`levelMap`）、`src/app.js`（`setMap`） | 使ったときだけ**変わる** |
| くり返しの所の強さを手で変えても、元の強さの振りのまま残る不具合を直した | `src/composer.js`（`danced`・`tune`） | 強さを手で変えた所だけ**変わる** |
| 帯のくり返しの所に、下側の色で強さを出す | `src/app.js`（`drawStrip`） | 変わらない |

使い方の説明は README、仕組み全体のまとめは [manual.md](manual.md)（説明書）、パーツ1つずつの動きは [parts.md](parts.md)（パーツ辞典）、動きの由来と決まりは [dictionary.md](dictionary.md) にあります。組み立て・設定の名前・辞書を変えたら、説明書とパーツ辞典も直します。

## 3. 次の作業の始め方

テンポの直しの細かい数字は [task-tempo.md](task-tempo.md) の「結果」にあります。残りは次のとおりです。

1. **新しい18曲での答え合わせ**は済み（7曲を耳で確認。見逃した One-Winged Angel は `beatSlip` で直した）。次に新しい曲が来たら、半拍の余りの判定（1割）が合うかを見る。結果は task-tempo.md に書く。
2. **ほかの曲で拍が外れたら**、方法B（Beat This!）を試す。モデルと実行用の部品のダウンロードが要るので、**先にユーザーの許可を取る**。

確認用のコードは4つあり、使い方は task-tempo.md の「材料」と、それぞれのファイルの先頭にあります。

| コード | すること | 要る曲 |
|---|---|---|
| `tools/tempo-proto.js` | 前の方法・試作・本体を、合成曲52曲で比べる | 無し |
| `tools/analyze-songs.js` | フォルダの曲を、工房の画面を裏で開いて1曲ずつ解析し、BPM・テンポの変化・拍の注意・譜面のチェックを表にする（Node 22 以上と Chrome。使い方はファイルの先頭） | どの曲でもよい |
| `tools/tempo-songs.js` | 曲をまとめて解析する（曲名は6曲ぶんが直に書いてあるので、ほかの曲では書き換える） | `out/songs/` の6曲 |
| `tools/tempo-warp.js` | テンポを途中で変えた問題で、拍を追えるか数える | `out/songs/` の一定の11曲 |

曲の mp3 はリポジトリに入れません（`out/songs/` に18曲、`out/songs2/` にあとから試した18曲）。別のパソコンでは、ユーザーに頼んで置いてもらいます。1曲だけなら、サーバーを立てて `index.html?src=out/songs/曲名.mp3` を開くと、そのまま読み込みます。

変奏（V1・V2）は「変奏度」として入れ、Quest の感想で初期値を5にしました。

## 4. ユーザーに決めてもらうこと・頼むこと

**決めてもらうこと**

- 待つ手を腰の横に下ろす形と、さっと動いて止まる動き方でよいか。`out/wait-test/` の B と C を Quest で比べる（[理論9](movement-theory.md)）。
- 「フリの候補」の一番上にある動き「カモメ」を採用するか（[中身](dictionary.md)）。
- 「パラパラ度」の初期値。どちらもパラパラらしくはなるが、作り直す前の「パラパラの割合を優先」との違いは分からないとの感想（1人）。今は0（[数字](dance-system.md)）。
- 「ビート合わせ度」の初期値。Quest ではまだ比べていない。今は0（[数字](dance-system.md)）。
- 「パラパラにする」の初期値。今はオフ（[数字](movement-theory.md)の理論8・9）。中身を作り直したあとは、まだ Quest で比べていない。
- Beat This! の小さいモデル（約10MB）と実行用の部品をダウンロードして試してよいか。

**耳や Quest で確かめてもらうこと**

やる順と見る所は [quest-check.md](quest-check.md) にまとめてあります。

- 「曲を合わせる」で作った譜面が、いつもの譜面と同じように遊べるか。
- 「曲を合わせる」に、別の店や CD の音源を入れたとき、「同じ曲」と出て、クリック音が合うか。
- 腕を伸ばし切るようにした K・弓矢・振り子が、気持ちよく伸びるか、遠すぎないか。
- 新しい曲を入れたとき：拍が半拍ずれていないか、テンポが倍や半分でないか。外れた曲名を教えてもらう。
- ノリ：曲を流しながら入れたり切ったりして、大きすぎないか。動きの大きさは仮の値で、本物の曲では見ていない。
- 新しい動きとコンビ（[dictionary.md](dictionary.md) の「ダンスゲームのパーツ」「角度を変えた動きとコンビネーション」「ネットで見つけた動き」）：何をしているか分かるか、動きやすいか、コンビの出る割合（新しく組むフレーズの約2割）がちょうど良いか。
- ほかの未確認は [roadmap.md](roadmap.md) の「Quest で確かめること」にある。

## 5. 分かっている問題

- **弱起の曲で半拍を外しやすい**：最初の音が拍より前から始まる曲では、手がかりが逆を向く。注意が出ないこともある。
- **拍がはっきりしない曲では、追いかけた拍もあてにならない**：手元では栄光への戦い（約2割の拍）。「曲とテンポ」の欄と、「動き」の表の上で知らせる。テンポが1〜2割ずつ何度も変わる曲は、始める BPM を選び間違えやすい（作った問題で11曲中4曲しか合わない）。1拍目は曲全体で1回だけ決めるので、途中で小節が半端になる曲では、そのあとの小節の頭がずれるおそれがある。
- **90 BPM 前後の遅い曲を、倍のテンポで取ることがある**（合成曲で4曲）。候補から選べば直る。
- `dictionary/preview.html` には「ノリ」を入れていない。

## 6. 確かめ方

曲が無くても動くものです。

| コマンド | 見ること | 今の結果 |
|---|---|---|
| `node tools/check-ideas.js` | 候補と採用した動きが、辞書の決まりを守っているか | 113行すべて ok |
| `node tools/measure-dance.js` | 仮の曲で作った120譜面の特徴。難易度を付けると1つだけ測れる（例：`node tools/measure-dance.js Normal`） | [dance-system.md](dance-system.md) の5章の「腕を伸ばし切るようにしたとき」の表と同じ |
| `node tools/test-quest-send.js` | 「Quest に送る」の通信 | all ok |
| `node tools/test-merge.js` | 曲なしの譜面と、曲との照合 | all ok |
| `node tools/test-sections.js` | 手で決めた強さ・一括変更・似た所の候補 | all ok |
| `node tools/make-load-test.js --check` | 往復の負担を比べる譜面の位置と速さ | 2つとも ok |
| `node tools/make-reach-test.js --check` | テスト用譜面の位置。身長120〜210cm、体の伸び80・100・120% | all ok (57 bodies) |

- テンポの確認は、ブラウザで `tools/tempo-proto.js` を読み込んで `await proto.summary()`（本体で、拍も合う曲が 52）。途中でテンポが変わる曲は `tools/tempo-warp.js` を読み込んで `await tempoWarp.run()`（結果は task-tempo.md の表。30秒ほどかかる）。`tempo-warp.js` には曲の音源が要る。
- 画面は、`index.html`・`editor.html`・`merge.html`・`moves.html`・`ideas.html` をブラウザで開いて、エラーが出ないこととスマホの幅（375px）で横にはみ出さないことを見る。
- テンポの直しは、組み立て（`src/composer.js`）を変えない作業なので、`measure-dance.js` の数字は**変わらないのが正しい**。

## 7. 作業の決まり

- **公開しないもの**：`out/`、`docs/simai_sample.txt`、`jdc/`、`jdc_analysis/`。`.gitignore` に入れてある。曲の音源もコミットしない。
- 報告・コミットメッセージ・プルリクエストは日本語で書く。
- **画面と説明の文章**：
  - ツールを人のように書かない。「自信がない」「迷う」「〜してくれる」は使わず、状態と操作を書く。
  - カッコの補足を使わない。併記は「・」か「：」にし、長くなるなら文を分ける。
  - 見て分かることは書かない。1文を短くする。文は「です・ます」、ラベルと一覧は名詞で止める。
  - 言葉をそろえる：初期値、初期値に戻す、元に戻す、やり直す、消す、書き出す、入れ替える、オン・オフ、区間（8カウント）、範囲（手で選んだ所）。
- **操作は元に戻せるようにする**：設定や編集を足したら、そのページの履歴（`DanceUI.history` につながる `snapshot` か `capture`）にも入れる。設定には初期値を持たせる。
- **曲ごとの指定は曲と一緒に消す**：別の曲を開いたとき、前の曲だけの指定を残さない。
- ビルドはしない。`src/` は、ブラウザの普通の `<script>` で読める形にする。組み立て・測定などは Node でも動かす。`index.html` はそのまま開いて（`file://`）使えるようにしておく。
- 譜面が変わる改良は、ある・なしの試作を作って Quest で比べてから本体に入れる。試作の組み方は [dictionary.md](dictionary.md) の「試作譜面の組み方」。
- 理論より、安全と読みやすさ（手の速さ・目の高さ・両手の間隔）を先にする。
- 仮の曲・合成曲での数字と、本物の曲や Quest で確かめたことは、分けて書く。
