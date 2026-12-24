/*
 * Maps to give to other people: a .synth without its song and jacket, and back again with the
 * song the other person has.
 *
 *   ShareMap.strip({ meta, difficulties, audio, note, cover }) -> Uint8Array (.synth)
 *       audio: the song, to make its print from; cover: a PNG that is ours to give (a drawn one)
 *   ShareMap.open(bytes) -> { map, beatmap, title, artist, mapper, note, seconds, print, bare, ... }
 *       bare: it came without its song. Any other .synth opens too: its song can be replaced.
 *   ShareMap.shifted(audio, lag, seconds) -> { sampleRate, channels }   the song moved to fit the map
 *   ShareMap.join(opened, { audio: { bytes, rate, channels, seconds }, cover }) -> Uint8Array (.synth)
 *
 * A map without its song is still a whole .synth: it has a silent song of the same length, so the
 * game can open it, "[NO AUDIO]" before its title, and one more file (ENTRY) with the print of the
 * song (song-print.js), its length and a note from the maker. join() takes all of these out again.
 * The notes are never touched: the song is moved to them.
 *
 * button() is the "曲なしで書き出す" button. All but it runs in the browser and in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./synth-writer.js'), require('./synth-reader.js'), require('./ogg-encode.js'), require('./song-print.js'));
  } else root.ShareMap = factory(root.SynthWriter, root.SynthReader, root.OggEncode, root.SongPrint);
})(typeof self !== 'undefined' ? self : this, function (W, R, Ogg, Print) {
  'use strict';
  const ENTRY = 'dance-workshop.json', FORMAT = 'dance-workshop-chart';
  const TAG = '[NO AUDIO] ';
  const NOTE_MAX = 200;
  const RATE = 44100;

  const fail = (code, message) => Object.assign(new Error(message), { code });
  const base64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const plain = (title) => (title.startsWith(TAG) ? title.slice(TAG.length) : title);
  const fileName = (title) => `${title} [no audio].synth`;

  // makeZip packs one file after the other without waiting: have them packed before
  async function packer(files) {
    const done = new Map();
    for (const f of files) {
      const s = new Blob([f.data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      done.set(f.data, new Uint8Array(await new Response(s).arrayBuffer()));
    }
    return (data) => done.get(data);
  }

  // ---- without the song ---------------------------------------------------------------------
  async function strip({ meta, difficulties, audio, note, cover, onProgress }) {
    const said = onProgress || (() => {});
    const seconds = audio.duration || audio.channels[0].length / audio.sampleRate;
    const print = await Print.make(audio, { onProgress: (p) => said(p * 0.6) });
    const still = new Float32Array(Math.ceil(seconds * RATE));
    const silent = await Ogg.encode({ sampleRate: RATE, channels: [still, still] }, { quality: -1, onProgress: (p) => said(0.6 + p * 0.4) });
    const m = Object.assign({}, meta, {
      name: TAG + meta.name, audioName: 'song.ogg', audioRate: RATE, audioChannels: 2, coverName: 'cover.png', coverBase64: base64(cover),
    });
    const about = { format: FORMAT, version: 1, title: meta.name, artist: meta.artist, note: String(note || '').trim().slice(0, NOTE_MAX), seconds, print: Print.pack(print) };
    const files = W.synthFiles({
      beatmap: W.buildBeatmap(m, difficulties), trackData: W.buildTrackData(m, difficulties, seconds), audio: silent, cover,
    }).concat({ name: ENTRY, data: new TextEncoder().encode(JSON.stringify(about)) });
    return W.makeZip(files, await packer(files));
  }

  // ---- opening one --------------------------------------------------------------------------
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  async function open(bytes) {
    const map = await R.read(bytes);
    let about = null;
    if (map.files[ENTRY]) {
      try { about = JSON.parse(R.text(map.files[ENTRY])); } catch (e) { /* not ours */ }
      if (!about || about.format !== FORMAT) about = null;
    }
    if (!Object.keys(map.difficulties).length) throw fail('empty', 'ノーツが入っていません');
    return {
      map, beatmap: map.beatmap, bare: !!about || !map.audio,
      title: plain(map.meta.name) || 'Dance Map', artist: map.meta.artist, mapper: map.meta.mapper,
      note: about ? str(about.note, NOTE_MAX) : '',
      seconds: about && about.seconds > 0 && about.seconds < 36000 ? about.seconds : null,
      print: about ? Print.unpack(about.print) : null,
    };
  }

  // ---- with a song --------------------------------------------------------------------------
  // what sounded at t + lag sounds at t; at least `seconds` long, so the last note has music time
  function shifted(audio, lag, seconds) {
    const sr = audio.sampleRate, ch = audio.channels || Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    const off = Math.round(lag * sr), len = Math.max(ch[0].length - off, Math.ceil((seconds || 0) * sr));
    return {
      sampleRate: sr,
      channels: ch.slice(0, 2).map((c) => { const o = new Float32Array(len); o.set(off > 0 ? c.subarray(off) : c, Math.max(0, -off)); return o; }),
    };
  }

  function join(opened, { audio, cover }) {
    const { files, metaName, meta } = opened.map, seconds = Math.round(audio.seconds);
    const beatmap = Object.assign({}, opened.beatmap, {
      Name: opened.title, Artwork: 'cover.png', ArtworkBytes: base64(cover),
      AudioName: 'song.ogg', AudioData: null, AudioFrecuency: audio.rate, AudioChannels: audio.channels, ModifiedTime: Math.floor(Date.now() / 1000),
    });
    const fresh = W.buildTrackData({ name: opened.title, artist: opened.artist, mapper: opened.mapper, bpm: meta.bpm, coverName: 'cover.png', audioName: 'song.ogg' }, opened.map.difficulties, seconds);
    let had = {};
    try { had = JSON.parse(R.text(files['track.data.json'])); } catch (e) { /* none */ }
    const trackData = Object.assign({}, fresh, had, { name: fresh.name, duration: fresh.duration, coverImage: fresh.coverImage, audioFile: fresh.audioFile });
    // whatever else the file had stays in it, but no name that points to another folder
    const ours = new Set([metaName, 'track.data.json', ENTRY, 'song.ogg', 'cover.png', opened.map.audio && opened.map.audio.name, opened.map.cover && opened.map.cover.name]);
    const rest = Object.keys(files).filter((n) => !ours.has(n) && files[n] && !/[\\/]|\.\./.test(n)).map((n) => ({ name: n, data: files[n] }));
    return W.makeZip(W.synthFiles({ beatmap, trackData, audio: audio.bytes, cover }).concat(rest));
  }

  // ---- the button, for the main tool and the editor (browser only) ----------------------------
  const PAGE = 'https://pippiniden.github.io/SynthRiders-Dance-Workshop/merge.html';
  // hands a file to the browser to save; returns the name it gets
  function save(bytes, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return a.download;
  }
  // what to send along with the file. The page the other person opens is the published one,
  // unless this is another copy of the tool on the web.
  function letter(title, note) {
    const web = /^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[::1\])/.test(location.hostname);
    return [`Synth Riders の譜面「${title}」です。曲は入っていません。`, '次のページで手持ちの曲を入れると遊べます。', web ? new URL('merge.html', location.href).href : PAGE,
      ...(note ? [`メモ：${note}`] : [])].join('\n');
  }
  /*
   * opts: { note: the text field, copy: the button for the letter, out: the element for messages,
   *         build() -> { meta, difficulties, audio } or null, status(text, progress) }
   */
  function button(el, opts) {
    const say = (text, kind) => root().DanceUI.message(opts.out, text, kind);
    let busy = false, last = null;
    el.addEventListener('click', async () => {
      if (busy) return;
      busy = true; opts.copy.hidden = true;
      try {
        const built = await opts.build();
        if (!built) { say('書き出す譜面がありません。', 'warn'); return; }
        say('曲なしの譜面を作成中…', 'busy');
        const title = built.meta.name, note = opts.note.value.trim();
        const cover = await root().CoverArt.toPng(null, title);
        const zip = await strip(Object.assign(built, { cover, note, onProgress: (p) => opts.status('曲なしの譜面を作成中…', p) }));
        const name = save(zip, fileName(title));
        last = letter(title, note);
        opts.status('曲なしの譜面を書き出しました。', 1);
        say(`${name} を書き出しました。`, 'ok');
        opts.copy.hidden = false;
      } catch (e) {
        opts.status('曲なしの譜面を書き出せませんでした。', 1);
        say(`書き出せませんでした：${e.message}`, 'err');
      } finally { busy = false; }
    });
    opts.copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(last); say('相手への案内文をコピーしました。', 'ok'); }
      catch (e) { root().prompt('文を選んでコピーしてください。', last.replace(/\n/g, ' ')); }
    });
  }
  const root = () => window;

  return { ENTRY, TAG, NOTE_MAX, fileName, strip, open, shifted, join, save, letter, button };
});
