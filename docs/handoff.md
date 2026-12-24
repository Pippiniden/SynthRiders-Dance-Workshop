# 続きの作業のためのレポート

2026-12-23 時点（「パラパラ度」と「パラパラの割合を優先」を試作として入れ、説明書とパーツ辞典をリポジトリに移したところ）。次に作業する人（または新しいセッション）が、ここだけ読めば始められるようにまとめたものです。作業が進んだら、この文書を書き直します。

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
| 5 | F1：リズムの型 | 済み。Quest で比べて、初めの値を5にした |
| 5 | F2：盛り上がりの差 | 済み。Quest で比べて、初めの値を5にした（試した人の好みは10） |
| 5 | O2：目立つ音に合わせて打つ | 済み。Quest の感想で直して、初めの値を5にした |
| 5 | O3：音が抜けたら止める | 済み。Quest の感想で、初めからオンにした |
| 6 | V1・V2：変奏 | 済み。Quest で比べて、「変奏度」の初めの値を5にした |

## 2. 12月22〜23日に入れたもの

| 入れたもの | 主なファイル | 譜面は変わるか |
|---|---|---|
| 角度を変えた動き12個、コンビネーション9個 | `dictionary/dance-dictionary.js`、`src/composer.js`（`COMBO_CHANCE`・`pickCombo`） | **変わる** |
| 採用した動き31個（ほかにコンビの中だけで使う動き6個）、コンビネーション11個、ダガーと弓矢を決めに使う | `dictionary/dance-dictionary.js`（`COMBO_ONLY`・`TOO_ALIKE`）、`src/composer.js` | **変わる** |
| 片腕だけ・両腕が同じ側のときに腕を伸ばし切るつまみ（初めは100%） | `src/layout.js`（`oneWay`・`settle`・`leanFor`）、`src/mannequin.js`（`leanWith`）、`index.html`、`src/app.js`、`src/editor.js` | **変わる**（0にすると前の位置） |
| パラパラの動画を参考にして採用したポーズ5・動き6・コンビ4 | `dictionary/dance-dictionary.js`（`set: 'web'`）、`src/composer.js`（`KIME_POSES`・`FRAG_POSES`・`meanSource`） | **変わる** |
| ダンスの種類のタグと、種類ごとに外す設定（初めは全部使う） | `dictionary/dance-dictionary.js`（`STYLES`・`also`・`stylesOf`・`styleUsed`）、`src/composer.js`（`offStyles`）、`index.html`、`src/app.js` | 種類を外したときだけ**変わる** |
| 動きのつなぎ目でも、両手が近すぎないかを見る | `src/composer.js`（`joinFast`） | 約3%の譜面で**変わる**（初めの設定で498譜面中14） |
| 「こだわり指定」：曲の場所ごとに、分類の付いた動きを増減する（初めは切） | `dictionary/dance-dictionary.js`（`TAGS`・`tagsOf`）、`src/composer.js`（`PREFER`・`preferTable`）、`index.html`、`src/app.js` | 切っていれば変わらない |
| 「パラパラの割合を優先」のボタン（試作。初めは切） | `src/composer.js`（`PARA_SHARE`・`paraPick`・`paraCombo`）、`index.html`、`src/app.js` | 切っていれば変わらない |
| 「パラパラ度」のつまみ（試作。初めは0） | `src/composer.js`（`PHRASING_SHAPE`・`PHRASING_IDLE`・`phrasingFit`）、`index.html`、`src/app.js` | 0のままなら変わらない |
| 「変奏度」のつまみ（V1・V2。初めは5） | `dictionary/dance-dictionary.js`（`VARIANTS`・`variants`）、`src/composer.js`（`varyRepeats`）、`index.html`、`src/app.js`、`src/help.js` | **変わる**（0にすると前と同じ） |
| つまみの名前を分かりやすくし、説明を「i」マークから出すようにした | `src/help.js`（説明の文 `TEXT` と部品）、`index.html`、ほかの画面（`data-help`） | 変わらない |
| 1拍の休みをはさんだ移動でも、手の速さを確かめる | `src/composer.js`（`extend`） | 速すぎた所だけ**変わる**（初めの設定で、Master の32譜面中1、ほかの難易度は0） |
| 候補を見比べて採用を決めるページ | `ideas.html`、`src/ideas.js`、`src/idea-check.js`、`dictionary/ideas.js`、`tools/check-ideas.js` | 変わらない |
| マネキンの頭身を現実の人に近づけた（約176cm・約7.5頭身） | `src/mannequin.js` | 変わらない |
| O1：半拍ごとの低音・高音の強さ | `src/audio-analysis.js`（`soundAccents`） | 単独では変わらない（O2 が選び方に使う） |
| M1：譜面の物差し | `src/dance-measure.js`、`src/app.js`、`tools/measure-dance.js` | 変わらない |
| N1：マネキンのノリ | `src/mannequin.js`（`grooveAt`）、各画面の「ノリ」のチェック | 変わらない |
| テンポを1・2・4・8拍のくり返しで選び、曲の最初の音と低音で半拍を決める。「半拍ずらす」ボタンと注意 | `src/audio-analysis.js`（`detectTempo`・`settleHalf`・`tempoMisfit`）、`src/app.js`、`src/editor.js` | 拍やテンポの答えが変わる曲では**変わる** |
| F1：リズムの型をそろえるつまみ（初めは5） | `src/composer.js`（`GROOVE_PULL`・`pickRhythm`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| 曲の0拍目から始まるフレーズの扱いの不具合を直した（辞書のコンビネーションが書き換わることがあった） | `src/composer.js`（`pairOf`） | 0拍目から踊り始める曲だけ**変わる**ことがある |
| F2：盛り上がりの差をつけるつまみ（初めは5） | `src/composer.js`（`CONTRAST_TRAVEL`・`travelFit`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O2：目立つ音に合わせて打つつまみ（初めは5） | `src/composer.js`（`standouts`・`accentFit`・`offbeat`・`holdsOver`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O3：音が抜けたら止める設定（初めからオン） | `src/audio-analysis.js`（`soundStops`）、`src/composer.js`（`stopPlaces`・`holdStill`）、`index.html`、`src/app.js` | 音が抜ける所のある曲だけ**変わる** |
| 途中でテンポが変わる曲：拍を1つずつ追いかける（合わない曲だけ自動で働く。「曲とテンポ」のチェックで切り替え） | `src/audio-analysis.js`（`trackBeats`・`keepSide`・`pickFollowed`・`thinBeats`・`tempoMisfit`）、`src/tempo-map.js`、`src/composer.js`（`song.times`）、`src/dance-measure.js`、`src/app.js`、`src/editor.js`、`tools/tempo-warp.js` | テンポが変わる曲だけ**変わる** |
| 画面の直し：テンポを追いかけている曲では、使っている拍に合った注意だけを出す。✋ を片手だけの動きすべてに付ける。「振り付けの雰囲気」の説明に F1・F2・O2・O3 を足す | `src/app.js`（`tempoDoubts`）、`dictionary/dance-dictionary.js`（`oneHand`）、`src/editor.js`、`index.html` | 変わらない |
| 文書 | [manual.md](manual.md)、[parts.md](parts.md)、[dance-system.md](dance-system.md)、[movement-theory.md](movement-theory.md)、[task-tempo.md](task-tempo.md)、この文書 | — |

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

変奏（V1・V2）は「変奏度」として入れ、Quest の感想で初めの値を5にしました。

## 4. ユーザーに決めてもらうこと・頼むこと

**決めてもらうこと**

- 「フリの候補」の一番上にあるコンビ6個とポーズ1個を採用するか（[中身](dictionary.md)）。
- 「パラパラ度」の初めの値。どちらもパラパラらしくはなるが、「割合を優先」との違いは分からないとの感想（1人）。初めは0のまま（[数字](dance-system.md)）。
- 「パラパラの割合を優先」を初めから入れておくか。同じ感想なので、初めは切のまま（[数字](movement-theory.md)の理論7）。
- Beat This! の小さいモデル（約10MB）と実行用の部品をダウンロードして試してよいか。

**耳や Quest で確かめてもらうこと**

- 腕を伸ばし切るようにした K・L・弓矢・振り子が、気持ちよく伸びるか、遠すぎないか。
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
| `node tools/check-ideas.js` | 候補と採用した動きが、辞書の決まりを守っているか | 104行すべて ok |
| `node tools/measure-dance.js` | 仮の曲で作った120譜面の特徴。難易度を付けると1つだけ測れる（例：`node tools/measure-dance.js Normal`） | [dance-system.md](dance-system.md) の5章の「腕を伸ばし切るようにしたとき」の表と同じ |

- テンポの確認は、ブラウザで `tools/tempo-proto.js` を読み込んで `await proto.summary()`（本体で、拍も合う曲が 52）。途中でテンポが変わる曲は `tools/tempo-warp.js` を読み込んで `await tempoWarp.run()`（結果は task-tempo.md の表。30秒ほどかかる）。`tempo-warp.js` には曲の音源が要る。
- 画面は、`index.html`・`editor.html`・`moves.html`・`ideas.html` をブラウザで開いて、エラーが出ないこととスマホの幅（375px）で横にはみ出さないことを見る。
- テンポの直しは、組み立て（`src/composer.js`）を変えない作業なので、`measure-dance.js` の数字は**変わらないのが正しい**。

## 7. 作業の決まり

- **公開しないもの**：`out/`、`docs/simai_sample.txt`、`jdc/`、`jdc_analysis/`。`.gitignore` に入れてある。曲の音源もコミットしない。
- 報告・コミットメッセージ・プルリクエストは日本語で書く。
- ビルドはしない。`src/` は、ブラウザの普通の `<script>` で読める形にする。組み立て・測定などは Node でも動かす。`index.html` はそのまま開いて（`file://`）使えるようにしておく。
- 譜面が変わる改良は、ある・なしの試作を作って Quest で比べてから本体に入れる。試作の組み方は [dictionary.md](dictionary.md) の「試作譜面の組み方」。
- 理論より、安全と読みやすさ（手の速さ・目の高さ・両手の間隔）を先にする。
- 仮の曲・合成曲での数字と、本物の曲や Quest で確かめたことは、分けて書く。
