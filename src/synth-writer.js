/*
 * Writes Synth Riders .synth files (a zip of beatmap.meta.bin, track.data.json,
 * the audio and the cover image). No dependencies; runs in the browser and in Node.
 *
 * Input objects use grid units for x/y (1 unit = 0.1365 m) and 1/64-beat ticks for time.
 *   { hand: 'R'|'L'|'B', head: { tick, x, y }, nodes: [{ tick, x, y }, ...] | null }
 * nodes != null makes a rail; the head is the first point, nodes are the rest.
 *
 * Walls go in the same list: { wall: <kind>, tick }. They are always centred; the kind
 * decides the shape. 'right' / 'left' / 'crouch' appear in real maps; 'angle_right',
 * 'center' and 'angle_left' were checked in game (see dance-dictionary.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SynthWriter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GRID_M = 0.1365;              // metres per grid unit
  const X_OFFSET = 0.002, Y_OFFSET = 0.0012;  // the editor's grid is shifted by this much
  const Z_PER_SECOND = 20;            // z coordinate = seconds * 20
  const TICKS_PER_BEAT = 64;
  const DIFFICULTIES = ['Easy', 'Normal', 'Hard', 'Expert', 'Master', 'Custom'];
  const TYPE_OF_HAND = { R: 0, L: 1, S: 2, B: 3 };
  const TYPE_NAMES = ['RightHanded', 'LeftHanded', 'OneHandSpecial', 'BothHandsSpecial'];

  const round = (v, d = 9) => { const m = 10 ** d; return Math.round(v * m) / m; };
  const tickToSeconds = (tick, bpm) => tick / TICKS_PER_BEAT * 60 / bpm;
  const position = (p, bpm) => [
    round(p.x * GRID_M + X_OFFSET),
    round(p.y * GRID_M + Y_OFFSET),
    round(tickToSeconds(p.tick, bpm) * Z_PER_SECOND),
  ];

  // objects -> the "Track" dict of one difficulty: { "<tick>": [note, ...] }
  function buildTrack(objects, bpm) {
    const byTick = new Map();
    for (const o of objects) {
      const tick = Math.round(o.head.tick);
      const type = TYPE_OF_HAND[o.hand];
      if (type === undefined) throw new Error(`unknown hand ${o.hand}`);
      const list = byTick.get(tick) || [];
      const same = list.findIndex((n) => n.type === type);
      if (same >= 0) {
        // only one note of a type per tick: a rail wins over a plain note
        if (list[same].rail || !o.nodes) continue;
        list.splice(same, 1);
      }
      list.push({ type, rail: !!(o.nodes && o.nodes.length), o: { ...o, head: { ...o.head, tick } } });
      byTick.set(tick, list);
    }
    const track = {};
    for (const tick of [...byTick.keys()].sort((a, b) => a - b)) {
      const list = byTick.get(tick).sort((a, b) => a.type - b.type);
      track[String(tick)] = list.map((n, i) => ({
        Id: `Note_${tick}${TYPE_NAMES[n.type]}${i}`,
        ComboId: -1,
        Position: position(n.o.head, bpm),
        Segments: n.rail ? n.o.nodes.map((p) => position(p, bpm)) : null,
        Type: n.type,
        Direction: 0,
      }));
    }
    return track;
  }

  const perDifficulty = (fn) => Object.fromEntries(DIFFICULTIES.map((d) => [d, fn(d)]));

  const SLIDE_TYPES = { right: 0, left: 1, angle_right: 2, center: 3, angle_left: 4 };
  const isWall = (o) => o.wall !== undefined;
  const notesOf = (objects) => (objects || []).filter((o) => !isWall(o));
  const wallPosition = (tick, bpm) => [X_OFFSET, Y_OFFSET, round(tickToSeconds(tick, bpm) * Z_PER_SECOND)];

  // walls of one difficulty -> { slides: [...], crouchs: [...] }, in time order
  function buildWalls(objects, bpm) {
    const walls = (objects || []).filter(isWall).sort((a, b) => a.tick - b.tick);
    const slides = [], crouchs = [];
    for (const w of walls) {
      const time = Math.round(w.tick);
      if (w.wall === 'crouch') { crouchs.push({ time, position: wallPosition(time, bpm), initialized: true }); continue; }
      const slideType = SLIDE_TYPES[w.wall];
      if (slideType === undefined) throw new Error(`unknown wall ${w.wall}`);
      slides.push({ time, position: wallPosition(time, bpm), zRotation: 0, initialized: true, slideType });
    }
    return { slides, crouchs };
  }

  /*
   * meta: { name, artist, mapper, bpm, audioName, audioRate, audioChannels,
   *         coverName, coverBase64, customDifficultyName?, customDifficultySpeed? }
   * difficulties: { Easy: [objects], ... }
   */
  function buildBeatmap(meta, difficulties) {
    const walls = perDifficulty((d) => buildWalls(difficulties[d], meta.bpm));
    return {
      Name: meta.name,
      Author: meta.artist,
      Artwork: meta.coverName,
      ArtworkBytes: meta.coverBase64 || '',
      AudioName: meta.audioName,
      AudioData: null,
      AudioFrecuency: meta.audioRate,   // spelling as in the game's format
      AudioChannels: meta.audioChannels,
      BPM: meta.bpm,
      Offset: 0,
      Track: perDifficulty((d) => (difficulties[d] ? buildTrack(notesOf(difficulties[d]), meta.bpm) : {})),
      Effects: perDifficulty(() => []),
      Bookmarks: { BookmarksList: [] },
      Jumps: perDifficulty(() => []),
      Crouchs: perDifficulty((d) => walls[d].crouchs),
      Slides: perDifficulty((d) => walls[d].slides),
      Lights: perDifficulty(() => []),
      Squares: perDifficulty(() => []),
      Triangles: perDifficulty(() => []),
      DrumSamples: null,
      FilePath: 'Redacted',
      IsAdminOnly: false,
      EditorVersion: 'SynthRiders Dance Workshop',
      Beatmapper: meta.mapper || '',
      CustomDifficultyName: meta.customDifficultyName || 'Custom',
      CustomDifficultySpeed: meta.customDifficultySpeed || 1.0,
      UsingBeatMeasure: true,
      UpdatedWithMovementPositions: true,
      ProductionMode: false,
      Tags: [],
      BeatConverted: false,
      BeatModified: false,
      ModifiedTime: Math.floor(Date.now() / 1000),
      Explicit: false,
    };
  }

  function buildTrackData(meta, difficulties, durationSeconds) {
    const s = Math.round(durationSeconds);
    return {
      name: meta.name,
      artist: meta.artist,
      duration: `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`,
      coverImage: meta.coverName,
      audioFile: meta.audioName,
      supportedDifficulties: DIFFICULTIES.map((d) => (difficulties[d] && difficulties[d].length ? d : '')),
      bpm: meta.bpm,
      mapper: meta.mapper || '',
    };
  }

  // ---- text encodings ------------------------------------------------------
  const utf8 = (s) => new TextEncoder().encode(s);
  function utf8Bom(s) {
    const body = utf8(s);
    const out = new Uint8Array(body.length + 3);
    out.set([0xef, 0xbb, 0xbf]); out.set(body, 3);
    return out;
  }
  function utf16leBom(s) {
    const out = new Uint8Array(2 + s.length * 2);
    out[0] = 0xff; out[1] = 0xfe;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      out[2 + i * 2] = c & 0xff; out[3 + i * 2] = c >> 8;
    }
    return out;
  }
  const crlf = (s) => s.replace(/\r?\n/g, '\r\n');

  // ---- zip ---------------------------------------------------------------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function dosDateTime(d) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
  }

  /*
   * files: [{ name, data: Uint8Array }]
   * deflateRaw: optional (Uint8Array) => Uint8Array; without it files are stored uncompressed.
   */
  function makeZip(files, deflateRaw) {
    const { time, date } = dosDateTime(new Date());
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = utf8(f.name);
      const crc = crc32(f.data);
      let body = f.data, method = 0;
      if (deflateRaw) {
        const packed = deflateRaw(f.data);
        if (packed.length < f.data.length) { body = packed; method = 8; }
      }
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);          // file names are UTF-8
      local.setUint16(8, method, true);
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, body.length, true);
      local.setUint32(22, f.data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), name, body);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, method, true);
      cd.setUint16(12, time, true);
      cd.setUint16(14, date, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, body.length, true);
      cd.setUint32(24, f.data.length, true);
      cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);

      offset += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let pos = 0;
    for (const p of parts) { out.set(p, pos); pos += p.length; }
    return out;
  }

  // the files in a .synth, for makeZip. audio / cover: Uint8Array
  function synthFiles({ beatmap, trackData, audio, cover }) {
    const files = [
      { name: 'beatmap.meta.bin', data: utf8Bom(crlf(JSON.stringify(beatmap, null, 2))) },
      { name: 'track.data.json', data: utf16leBom(crlf(JSON.stringify(trackData, null, 4))) },
      { name: beatmap.AudioName, data: audio },
    ];
    if (cover && beatmap.Artwork) files.push({ name: beatmap.Artwork, data: cover });
    return files;
  }

  /*
   * Builds the whole .synth file.
   * audio / cover: Uint8Array. Returns Uint8Array (zip bytes).
   */
  function buildSynth({ meta, difficulties, audio, cover, durationSeconds, deflateRaw }) {
    const beatmap = buildBeatmap(meta, difficulties);
    const trackData = buildTrackData(meta, difficulties, durationSeconds);
    return makeZip(synthFiles({ beatmap, trackData, audio, cover }), deflateRaw);
  }

  return {
    GRID_M, TICKS_PER_BEAT, Z_PER_SECOND, DIFFICULTIES,
    SLIDE_TYPES, buildTrack, buildWalls, buildBeatmap, buildTrackData, makeZip, synthFiles, buildSynth, crc32,
  };
});
