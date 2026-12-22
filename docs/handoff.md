# 続きの作業のためのレポート

2026-12-22 時点。次に作業する人（または新しいセッション）が、ここだけ読めば始められるようにまとめたものです。作業が進んだら、この文書を書き直します。

## 1. 今どこか

- **次にやること**：テンポの測り方を、新しい曲で試す（2026-12-23 に18曲）。そのあと変奏（V1・V2）。
- [テンポと半拍のずれ](task-tempo.md)は本体に入れた。テンポが一定の11曲は、耳で確かめた答えと合う。途中でテンポが変わる7曲は、拍を追いかけるようにした（クリック音では大丈夫そうとの感想。Quest では未確認）。
- 目標は「出来るだけリアルなダンスに近づける」こと。理論を6つの層に分けた [dance-system.md](dance-system.md) を地図にして、弱い所（ノリ・音との対応・変奏）を順に埋めている。

| 順 | 作業 | 状態 |
|---|---|---|
| 1 | O1：低音・高音の強さを組み立てに渡す | 済み |
| 2 | M1：譜面の物差し | 済み |
| 3 | N1：マネキンのノリ | 済み |
| 4 | テンポと半拍のずれ | 済み。Beat This! は試していない |
| 5 | F1：リズムの型 | 済み。Quest で比べて、初めの値を5にした |
| 5 | F2：盛り上がりの差 | 済み。Quest で比べて、初めの値を5にした（試した人の好みは10） |
| 5 | O2：目立つ音に合わせて打つ | 済み。Quest の感想で直して、初めの値を5にした |
| 5 | O3：音が抜けたら止める | 済み。Quest の感想で、初めからオンにした |
| 6 | V1・V2：変奏 | 未着手。試作17を遊んでから決める |

## 2. 今回入れたもの

| 入れたもの | 主なファイル | 譜面は変わるか |
|---|---|---|
| 角度を変えた動き12個、コンビネーション9個 | `dictionary/dance-dictionary.js`、`src/composer.js`（`COMBO_CHANCE`・`pickCombo`） | **変わる** |
| 候補を見比べて採用を決めるページ | `ideas.html`、`src/ideas.js`、`src/idea-check.js`、`dictionary/ideas.js`、`tools/check-ideas.js` | 変わらない |
| マネキンの頭身を現実の人に近づけた（約176cm・約7.5頭身） | `src/mannequin.js` | 変わらない |
| O1：半拍ごとの低音・高音の強さ | `src/audio-analysis.js`（`soundAccents`） | 変わらない（まだ選び方に使っていない） |
| M1：譜面の物差し | `src/dance-measure.js`、`src/app.js`、`tools/measure-dance.js` | 変わらない |
| N1：マネキンのノリ | `src/mannequin.js`（`grooveAt`）、各画面の「ノリ」のチェック | 変わらない |
| テンポを1・2・4・8拍のくり返しで選び、曲の最初の音と低音で半拍を決める。「半拍ずらす」ボタンと注意 | `src/audio-analysis.js`（`detectTempo`・`settleHalf`・`tempoMisfit`）、`src/app.js`、`src/editor.js` | 拍やテンポの答えが変わる曲では**変わる** |
| F1：リズムの型をそろえるつまみ（初めは5） | `src/composer.js`（`GROOVE_PULL`・`pickRhythm`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| 曲の0拍目から始まるフレーズの扱いの不具合を直した（辞書のコンビネーションが書き換わることがあった） | `src/composer.js`（`pairOf`） | 0拍目から踊り始める曲だけ**変わる**ことがある |
| F2：盛り上がりの差をつけるつまみ（初めは5） | `src/composer.js`（`CONTRAST_TRAVEL`・`travelFit`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O2：目立つ音に合わせて打つつまみ（初めは5） | `src/composer.js`（`standouts`・`accentFit`・`offbeat`・`holdsOver`）、`index.html`、`src/app.js` | **変わる**（0にすると前の作り方） |
| O3：音が抜けたら止める設定（初めからオン） | `src/audio-analysis.js`（`soundStops`）、`src/composer.js`（`stopPlaces`・`holdStill`）、`index.html`、`src/app.js` | 音が抜ける所のある曲だけ**変わる** |
| 途中でテンポが変わる曲：拍を1つずつ追いかける（合わない曲だけ自動で働く。「曲とテンポ」のチェックで切り替え） | `src/audio-analysis.js`（`trackBeats`・`keepSide`・`pickFollowed`・`thinBeats`・`tempoMisfit`）、`src/tempo-map.js`、`src/composer.js`（`song.times`）、`src/dance-measure.js`、`src/app.js`、`src/editor.js`、`tools/tempo-warp.js` | テンポが変わる曲だけ**変わる** |
| 文書 | [dance-system.md](dance-system.md)、[task-tempo.md](task-tempo.md)、この文書 | — |

使い方の説明は README、動きの一覧は [dictionary.md](dictionary.md) にあります。

## 3. 次の作業の始め方

テンポの直しの細かい数字は [task-tempo.md](task-tempo.md) の「結果」にあります。残りは次のとおりです。

1. **途中でテンポが変わる曲を確かめてもらう**。結果は task-tempo.md の「途中でテンポが変わる曲」に書く。
2. **ほかの曲で拍が外れたら**、方法B（Beat This!）を試す。モデルと実行用の部品のダウンロードが要るので、**先にユーザーの許可を取る**。

確認用のコードは `tools/tempo-proto.js`（前の方法・試作・本体を合成曲52曲で比べる）と `tools/tempo-songs.js`（6曲をまとめて解析）にあります。使い方は task-tempo.md の「材料」。mp3 6曲はリポジトリに入れないので、別のパソコンではユーザーのクラウドから `out/songs/` に置きます。合成曲での確認は mp3 が無くてもできます。

## 4. ユーザーに決めてもらうこと・頼むこと

**決めてもらうこと**

- Beat This! の小さいモデル（約10MB）と実行用の部品をダウンロードして試してよいか。

**耳や Quest で確かめてもらうこと**

- 途中でテンポが変わる曲：クリック音では確認できた。作った譜面を Quest で遊んだときに、最後まで合うか。
- 新しい曲を入れたとき：拍が半拍ずれていないか、テンポが倍や半分でないか。外れた曲名を教えてもらう。
- ノリ：曲を流しながら入れたり切ったりして、大きすぎないか。動きの大きさは仮の値で、本物の曲では見ていない。
- 新しい動き12個とコンビ9個：何をしているか分かるか、動きやすいか、コンビの出る割合（新しく組むフレーズの約2割）がちょうど良いか。
- ほかの未確認は [roadmap.md](roadmap.md) の「Quest で確かめること」にある。

## 5. 分かっている問題

- **手の速さの上限を少し超える譜面がある**：コンビネーションを0にした Master で、48通り中2通り。上限 6 m/秒に対して最大 6.6 m/秒。「腕のウェーブ」などのあとに1拍休んで「K」のポーズを取るつなぎで、前からある問題。直していない。
- **弱起の曲で半拍を外しやすい**：最初の音が拍より前から始まる曲では、手がかりが逆を向く。注意が出ないこともある。
- **拍がはっきりしない曲では、追いかけた拍もあてにならない**：手元では栄光への戦い（約2割の拍）。画面で知らせる。テンポが1〜2割ずつ何度も変わる曲は、始める BPM を選び間違えやすい（作った問題で11曲中4曲しか合わない）。1拍目は曲全体で1回だけ決めるので、途中で小節が半端になる曲では、そのあとの小節の頭がずれるおそれがある。
- **90 BPM 前後の遅い曲を、倍のテンポで取ることがある**（合成曲で4曲）。候補から選べば直る。
- `dictionary/preview.html` には「ノリ」を入れていない。

## 6. 確かめ方

曲が無くても動くものです。

| コマンド | 見ること | 今の結果 |
|---|---|---|
| `node tools/check-ideas.js` | 候補と採用した動きが、辞書の決まりを守っているか | 27行すべて ok |
| `node tools/measure-dance.js` | 仮の曲で作った120譜面の特徴。難易度を付けると1つだけ測れる（例：`node tools/measure-dance.js Normal`） | [dance-system.md](dance-system.md) の5章の表と同じ |

- テンポの確認は、ブラウザで `tools/tempo-proto.js` を読み込んで `await proto.summary()`（本体で、拍も合う曲が 52）。途中でテンポが変わる曲は `tools/tempo-warp.js` を読み込んで `await tempoWarp.run()`（結果は task-tempo.md の表。30秒ほどかかる）。曲の音源が要る。
- 画面は、`index.html`・`editor.html`・`moves.html`・`ideas.html` をブラウザで開いて、エラーが出ないこととスマホの幅（375px）で横にはみ出さないことを見る。
- テンポの直しは、組み立て（`src/composer.js`）を変えない作業なので、`measure-dance.js` の数字は**変わらないのが正しい**。

## 7. 作業の決まり

- **公開しないもの**：`out/`、`docs/simai_sample.txt`、`jdc/`、`jdc_analysis/`。`.gitignore` に入れてある。曲の音源もコミットしない。
- 報告・コミットメッセージ・プルリクエストは日本語で書く。
- ビルドはしない。`src/` は、ブラウザの普通の `<script>` で読める形にする。組み立て・測定などは Node でも動かす。`index.html` はそのまま開いて（`file://`）使えるようにしておく。
- 譜面が変わる改良は、ある・なしの試作を作って Quest で比べてから本体に入れる。試作の組み方は [dictionary.md](dictionary.md) の「試作譜面の組み方」。
- 理論より、安全と読みやすさ（手の速さ・目の高さ・両手の間隔）を先にする。
- 仮の曲・合成曲での数字と、本物の曲や Quest で確かめたことは、分けて書く。
