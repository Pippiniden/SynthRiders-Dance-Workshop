/*
 * Encodes decoded audio (an AudioBuffer, or { sampleRate, channels: [Float32Array...] }) to
 * Ogg Vorbis, with the vendored wasm-media-encoders (vendor/wasm-media-encoders). Synth Riders
 * on Quest played the OGG maps, but not a map with an MP3 in it (no sound, no cover art), so the
 * tool converts every other format before putting it in the map.
 *
 *   OggEncode.encode(audio, { quality, onProgress }) -> Promise<Uint8Array>
 *
 * quality: Vorbis VBR quality -1..10 (4 is about 128 kbit/s in stereo).
 * onProgress(0..1) is called as the encoding goes; it yields to the page between blocks so the
 * progress bar can move.
 *
 *   OggEncode.info(bytes) -> { rate, channels } of an Ogg Vorbis file, else null
 *
 * Runs in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../vendor/wasm-media-encoders/WasmMediaEncoder.min.js'), require('../vendor/wasm-media-encoders/ogg-wasm.js'));
  } else root.OggEncode = factory(root.WasmMediaEncoder, root.WasmMediaEncoderOggWasm);
})(typeof self !== 'undefined' ? self : this, function (WME, wasmBase64) {
  'use strict';

  const QUALITY = 4;
  const BLOCK = 1 << 16;              // samples per channel given to the encoder at a time

  function wasmBytes() {
    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') return Buffer.from(wasmBase64, 'base64');
    const s = atob(wasmBase64), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  let module = null;                  // the compiled WebAssembly, kept for the next song
  async function encoder() {
    if (!module) module = await WebAssembly.compile(wasmBytes());
    return WME.createEncoder('audio/ogg', module);
  }

  async function encode(audio, opts = {}) {
    const sampleRate = audio.sampleRate;
    const channels = audio.channels || Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    // the encoder takes mono or stereo: of more channels, the front left and right (the first two)
    const pcm = channels.slice(0, 2);
    const enc = await encoder();
    enc.configure({ sampleRate, channels: pcm.length, vbrQuality: opts.quality != null ? opts.quality : QUALITY });
    const parts = [];
    let size = 0;
    const keep = (bytes) => { if (bytes.length) { parts.push(bytes.slice()); size += bytes.length; } };   // the encoder owns its buffer: copy
    const total = pcm[0].length;
    for (let i = 0; i < total; i += BLOCK) {
      keep(enc.encode(pcm.map((ch) => ch.subarray(i, Math.min(total, i + BLOCK)))));
      if (opts.onProgress) { opts.onProgress(Math.min(1, (i + BLOCK) / total)); await new Promise((r) => setTimeout(r, 0)); }
    }
    keep(enc.finalize());
    const out = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  // from its first header, which is near the start of the file
  function info(b) {
    for (let i = 0; i < Math.min(b.length - 16, 4096); i++) {
      if (b[i] === 1 && String.fromCharCode(...b.subarray(i + 1, i + 7)) === 'vorbis') {
        return { channels: b[i + 11], rate: b[i + 12] | b[i + 13] << 8 | b[i + 14] << 16 | b[i + 15] << 24 };
      }
    }
    return null;
  }

  return { encode, info, QUALITY };
});
