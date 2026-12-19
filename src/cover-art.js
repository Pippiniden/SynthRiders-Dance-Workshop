/*
 * Finds the cover picture (jacket) embedded in a song file, so the map can show it in the game
 * instead of a drawn cover.
 *
 *   CoverArt.fromAudio(Uint8Array) -> { mime, bytes } | null
 *
 * Reads ID3v2.2 / 2.3 / 2.4 tags (MP3, also at the head of some WAV/AAC files: PIC / APIC frames),
 * FLAC PICTURE blocks and Ogg Vorbis / Opus METADATA_BLOCK_PICTURE comments. When there are
 * several pictures the front cover (picture type 3) wins, else the first one.
 * Runs in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CoverArt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
  const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
  const u24 = (b, at) => (b[at] << 16) | (b[at + 1] << 8) | b[at + 2];
  const syncsafe = (b, at) => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3];

  // the picture's own signature decides its type (tags often say image/jpg, PNG, or nothing)
  function sniff(bytes) {
    if (bytes.length > 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'image/png';
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
    if (bytes.length > 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
    if (bytes.length > 6 && ascii(bytes, 0, 3) === 'GIF') return 'image/gif';
    return null;
  }
  const pick = (found) => {
    const ok = found.filter((p) => p && p.bytes.length > 100 && (p.mime = sniff(p.bytes)));
    return ok.find((p) => p.type === 3) || ok[0] || null;
  };

  // removes ID3 unsynchronisation (0xFF 0x00 -> 0xFF)
  function unsync(b) {
    const out = new Uint8Array(b.length);
    let n = 0;
    for (let i = 0; i < b.length; i++) { out[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0x00) i++; }
    return out.subarray(0, n);
  }
  // skips a text in the given ID3 encoding (0/3: one 0 byte ends it, 1/2: two)
  function skipText(b, at, enc) {
    if (enc === 1 || enc === 2) { while (at + 1 < b.length && (b[at] || b[at + 1])) at += 2; return at + 2; }
    while (at < b.length && b[at]) at++;
    return at + 1;
  }

  function id3(b) {
    if (b.length < 10 || ascii(b, 0, 3) !== 'ID3') return [];
    const ver = b[3], flags = b[5];
    let tag = b.subarray(10, 10 + syncsafe(b, 6));
    if (flags & 0x80 && ver < 4) tag = unsync(tag);                     // whole-tag unsynchronisation (2.2 / 2.3)
    let at = 0;
    if (flags & 0x40 && ver === 3) at = 4 + u32(tag, 0);                // extended header
    if (flags & 0x40 && ver === 4) at = syncsafe(tag, 0);
    const found = [];
    while (at + (ver === 2 ? 6 : 10) <= tag.length) {
      const id = ascii(tag, at, ver === 2 ? 3 : 4);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;                           // padding
      const size = ver === 2 ? u24(tag, at + 3) : ver === 4 ? syncsafe(tag, at + 4) : u32(tag, at + 4);
      const head = ver === 2 ? 6 : 10;
      let body = tag.subarray(at + head, at + head + size);
      at += head + size;
      if (id !== 'PIC' && id !== 'APIC') continue;
      if (ver === 4) {
        const ff = tag[at - size - 1];                                  // frame format flags
        if (ff & 0x0c) continue;                                        // compressed / encrypted: skip
        if (ff & 0x01) body = body.subarray(4);                         // data length indicator
        if (ff & 0x02) body = unsync(body);
      }
      const enc = body[0];
      let p;
      if (id === 'PIC') p = 4;                                          // 3-letter image format
      else { p = 1; while (p < body.length && body[p]) p++; p++; }      // MIME text
      const type = body[p];
      p = skipText(body, p + 1, enc);                                   // description
      found.push({ type, bytes: body.slice(p) });
    }
    return found;
  }

  // a FLAC / METADATA_BLOCK_PICTURE picture block
  function flacPicture(b) {
    if (b.length < 32) return null;
    const type = u32(b, 0);
    let p = 4;
    p += 4 + u32(b, p);                                                 // MIME
    p += 4 + u32(b, p);                                                 // description
    p += 16;                                                            // width, height, depth, colours
    const n = u32(b, p);
    return { type, bytes: b.slice(p + 4, p + 4 + n) };
  }

  function flac(b) {
    if (ascii(b, 0, 4) !== 'fLaC') return [];
    const found = [];
    for (let at = 4; at + 4 <= b.length;) {
      const last = b[at] & 0x80, kind = b[at] & 0x7f, size = u24(b, at + 1);
      if (kind === 6) found.push(flacPicture(b.subarray(at + 4, at + 4 + size)));
      at += 4 + size;
      if (last) break;
    }
    return found;
  }

  function fromBase64(s) {
    if (typeof atob === 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
    const t = atob(s), out = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
    return out;
  }

  // the comment header is the second packet of the stream: join the pages until it is complete
  function ogg(b) {
    if (ascii(b, 0, 4) !== 'OggS') return [];
    const packets = [];
    let cur = [], size = 0;
    for (let at = 0; at + 27 <= b.length && packets.length < 2 && size < 64 << 20;) {
      if (ascii(b, at, 4) !== 'OggS') break;
      const segs = b[at + 26], table = b.subarray(at + 27, at + 27 + segs);
      let p = at + 27 + segs;
      for (const len of table) {
        cur.push(b.subarray(p, p + len)); size += len; p += len;
        if (len < 255) {
          const pk = new Uint8Array(size); let o = 0;
          for (const c of cur) { pk.set(c, o); o += c.length; }
          packets.push(pk); cur = []; size = 0;
          if (packets.length >= 2) break;
        }
      }
      at = p;
    }
    const c = packets[1];
    if (!c) return [];
    let at;
    if (c[0] === 3 && ascii(c, 1, 6) === 'vorbis') at = 7;
    else if (ascii(c, 0, 8) === 'OpusTags') at = 8;
    else return [];
    const le = (i) => (c[i] | (c[i + 1] << 8) | (c[i + 2] << 16) | (c[i + 3] << 24)) >>> 0;
    at += 4 + le(at);                                                   // vendor
    const n = le(at); at += 4;
    const found = [];
    for (let i = 0; i < n && at + 4 <= c.length; i++) {
      const len = le(at), text = c.subarray(at + 4, at + 4 + len);
      at += 4 + len;
      const key = 'METADATA_BLOCK_PICTURE=';
      if (len > key.length && ascii(text, 0, key.length).toUpperCase() === key) {
        try { found.push(flacPicture(fromBase64(new TextDecoder().decode(text.subarray(key.length)).trim()))); } catch (e) { /* bad base64 */ }
      }
    }
    return found;
  }

  function fromAudio(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    try {
      return pick(id3(b)) || pick(flac(b)) || pick(ogg(b));
    } catch (e) { return null; }
  }

  // The map's jacket as a 512x512 PNG (browser only): the middle square of a picture
  // ({ mime, bytes }), or, without one or if the browser cannot read it, a drawn cover with
  // the title.
  async function toPng(src, title) {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    const png = async () => new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
    if (src) {
      try {
        const img = await createImageBitmap(new Blob([src.bytes], { type: src.mime }));
        const s = Math.min(img.width, img.height);       // the middle square, scaled to 512
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 512, 512);
        img.close();
        return png();
      } catch (err) { /* not an image the browser can read: draw one instead */ }
    }
    const grad = g.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#2b1d4f'); grad.addColorStop(1, '#c2410c');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold 44px system-ui, sans-serif';
    let line = '';
    const lines = [];
    for (const ch of [...title]) { if (g.measureText(line + ch).width > 440) { lines.push(line); line = ''; } line += ch; }
    lines.push(line);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 256, 230 + i * 54 - (Math.min(3, lines.length) - 1) * 27));
    g.font = '24px system-ui, sans-serif'; g.globalAlpha = 0.8; g.fillText('Dance Workshop', 256, 470);
    return png();
  }

  return { fromAudio, toPng, sniff };
});
