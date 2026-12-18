# wasm-media-encoders（OGG への変換に使う部品）

本体が MP3・WAV などの曲を、譜面に入れる前に OGG（Vorbis）へ変換するのに使っています。Quest の Synth Riders で音が鳴ることを確かめた形式は OGG だけのためです。

- 出どころ：npm の [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) 0.7.0（`npm pack wasm-media-encoders@0.7.0`）
- ライセンス：MIT（[LICENSE](LICENSE)）。中の Vorbis の符号化は Xiph.Org Foundation の libogg・libvorbis（BSD 系のライセンス）を WebAssembly にしたものです。

| ファイル | 中身 | sha256（元のファイル） |
|---|---|---|
| `WasmMediaEncoder.min.js` | パッケージの `dist/umd/WasmMediaEncoder.min.js` をそのまま | `dd4e17abf5377dfecc726d6ec5e7b72dab01cf3522974278e5347f4e68480fb3` |
| `ogg-wasm.js` | パッケージの `wasm/ogg.wasm` を base64 にして、`WasmMediaEncoderOggWasm`（Node では `module.exports`）に入れたもの | `cd1f50349e58e650e33e3f0b850a785ed612c4abaa4756e520e50b2583cf07ed` |

`WasmMediaEncoder.createOggEncoder()` は WebAssembly を unpkg.com から取ってくるので使いません。`src/ogg-encode.js` が `createEncoder('audio/ogg', バイト列)` で、手元の `ogg-wasm.js` から読み込みます。外へは何も通信しません。`index.html` をファイルから直接開いても動きます。

上げるときは、同じ手順で新しい版の2つのファイルを取り直し、`ogg-wasm.js` を作り直して、上の表を書き換えてください。
