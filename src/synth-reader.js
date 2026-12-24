/*
 * Reads a .synth file (a zip) back into the objects SynthWriter writes: notes and rails in
 * grid units and 1/64-beat ticks, and walls. For the editor. Browser (DecompressionStream)
 * and Node 18+.
 *
 *   const map = await SynthReader.read(bytes);
 *   // { meta: { name, artist, mapper, bpm, offset, audioName, coverName },
 *   //   difficulties: { Easy: [objects], ... }, audio: { name, bytes } | null,
 *   //   cover: { name, bytes, mime } | null, skipped: { Easy: n, ... } }
 *
 * Times come from each note's z (seconds x 20), so they follow the map's BPM whatever the
 * keys of its track are. Kept: right / left / both-hands notes and rails (one-hand special
 * notes become right-hand notes), crouch walls and the slide walls the writer knows.
 * Skipped (counted in `skipped`): square and triangle walls, jumps, lights, effects.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./synth-writer.js'));
  else root.SynthReader = factory(root.SynthWriter);
})(typeof self !== 'undefined' ? self : this, function (W) {
  'use strict';
  const X_OFFSET = 0.002, Y_OFFSET = 0.0012;   // as in synth-writer.js
  const HAND_OF_TYPE = ['R', 'L', 'R', 'B'];
  const WALL_OF_SLIDE = Object.fromEntries(Object.entries(W.SLIDE_TYPES).map(([k, v]) => [v, k]));

  // ---- zip -----------------------------------------------------------------
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      const zlib = require('zlib');
      return new Uint8Array(zlib.inflateRawSync(bytes));
    }
    const ds = new DecompressionStream('deflate-raw');
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  // { name -> Uint8Array } of every file in the zip
  async function unzip(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('.synth ファイルではないか、ファイルが壊れています');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ファイルが壊れています');
      if (dv.getUint16(p + 8, true) & 1) throw new Error('暗号化された譜面です。暗号化していない譜面が必要です');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const raw = b.subarray(start, start + csize);
      files[name] = method === 0 ? raw.slice() : method === 8 ? await inflateRaw(raw) : null;
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  // text with an optional UTF-8 or UTF-16 byte order mark
  function text(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder().decode(bytes.subarray(3));
    return new TextDecoder().decode(bytes);
  }

  // ---- beatmap -> objects ----------------------------------------------------
  function fromBeatmap(bm) {
    const bpm = +bm.BPM;
    if (!(bpm > 0)) throw new Error('BPM の値が入っていません');
    const tickOf = (z) => Math.round(z / W.Z_PER_SECOND * bpm / 60 * W.TICKS_PER_BEAT);
    const point = (p) => ({ tick: tickOf(p[2]), x: (p[0] - X_OFFSET) / W.GRID_M, y: (p[1] - Y_OFFSET) / W.GRID_M });
    const difficulties = {}, skipped = {};
    for (const d of W.DIFFICULTIES) {
      const out = [];
      let skip = 0;
      const track = (bm.Track || {})[d] || {};
      for (const key of Object.keys(track)) {
        for (const n of track[key] || []) {
          const hand = HAND_OF_TYPE[n.Type];
          if (!hand || !n.Position) { skip++; continue; }
          const nodes = n.Segments && n.Segments.length ? n.Segments.map(point) : null;
          out.push({ hand, head: point(n.Position), nodes });
        }
      }
      for (const c of (bm.Crouchs || {})[d] || []) out.push({ wall: 'crouch', tick: c.position ? tickOf(c.position[2]) : Math.round(c.time) });
      for (const s of (bm.Slides || {})[d] || []) {
        const wall = WALL_OF_SLIDE[s.slideType];
        if (!wall) { skip++; continue; }
        out.push({ wall, tick: s.position ? tickOf(s.position[2]) : Math.round(s.time) });
      }
      for (const k of ['Squares', 'Triangles', 'Jumps']) skip += ((bm[k] || {})[d] || []).length;
      out.sort((a, b) => (a.wall ? a.tick : a.head.tick) - (b.wall ? b.tick : b.head.tick));
      if (out.length) difficulties[d] = out;
      if (skip) skipped[d] = skip;
    }
    const meta = {
      name: bm.Name || '', artist: bm.Author || '', mapper: bm.Beatmapper || '', bpm,
      offset: +bm.Offset || 0, audioName: bm.AudioName || '', coverName: bm.Artwork || '',
    };
    return { meta, difficulties, skipped };
  }

  async function read(bytes) {
    const files = await unzip(bytes);
    const metaName = Object.keys(files).find((n) => /beatmap\.meta\.bin$/i.test(n));
    if (!metaName) throw new Error('Synth Riders の譜面ではありません');
    let bm = null;
    try { bm = JSON.parse(text(files[metaName])); } catch (e) { /* said below */ }
    if (!bm) throw new Error('譜面のデータが壊れています');
    const map = Object.assign(fromBeatmap(bm), { beatmap: bm, files, metaName });      // as they were in the file
    const find = (name) => (name && files[name] ? name : null);
    const audioName = find(map.meta.audioName) || Object.keys(files).find((n) => /\.(ogg|mp3|wav)$/i.test(n));
    map.audio = audioName ? { name: audioName, bytes: files[audioName] } : null;
    const coverName = find(map.meta.coverName) || Object.keys(files).find((n) => /\.(png|jpe?g)$/i.test(n));
    if (coverName) map.cover = { name: coverName, bytes: files[coverName], mime: /\.png$/i.test(coverName) ? 'image/png' : 'image/jpeg' };
    else if (bm.ArtworkBytes) {
      const bin = typeof atob === 'function' ? atob(bm.ArtworkBytes) : Buffer.from(bm.ArtworkBytes, 'base64').toString('binary');
      map.cover = { name: 'cover.png', bytes: Uint8Array.from(bin, (c) => c.charCodeAt(0)), mime: 'image/png' };
    } else map.cover = null;
    return map;
  }

  return { read, unzip, text, fromBeatmap };
});
