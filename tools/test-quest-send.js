/*
 * Checks src/quest-send.js against a made-up headset: a USB device that answers like Android's adbd
 * and is strict about it (checksums, one message at a time, a real check of the key). As a real one
 * does, it leaves the bus when a new connection comes while something it said is still unread.
 *   node tools/test-quest-send.js
 * It shows that both sides follow the same rules, not that a real Quest takes the file.
 */
'use strict';
const crypto = require('crypto');
const Q = require('../src/quest-send.js');

const PACKET = 512, enc = (s) => Buffer.from(s);
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b; };

// opts: files (Map path -> Buffer; folders end in '/'), known (the key is allowed already), allow (the wearer says yes),
//       busy, noAdb, junk, zlp, maxData, writeError, unplugAt (bytes), unread (an answer nobody read is left from before),
//       mute (no answer to CLSE), drops (leaves the bus at this many connections, whatever was read), back (ms until it returns; 0: never)
function headset(opts) {
  const files = opts.files || new Map([['/sdcard/SynthRidersUC/', null]]), token = crypto.randomBytes(20);
  const queue = [], waiting = [], seen = { key: null, writes: 0, drops: 0 }, back = opts.back ?? 100;
  let head = null, body = null, tokens = 0, stream = 0, sync = Buffer.alloc(0), waitOkay = false, out = Buffer.alloc(0), file = null, total = 0, dead = false;
  const gone = () => Object.assign(new Error('The device was disconnected.'), { name: 'NotFoundError' });
  const push = (b) => { if (waiting.length) waiting.shift().take(b); else queue.push(b); };
  // off the bus; what comes back is a new device to the browser, and an adb that starts afresh
  function drop() {
    seen.drops++; dead = true; device.opened = false;
    for (const w of waiting.splice(0)) w.no(gone());
    if (!back) return;
    setTimeout(() => {
      queue.length = 0; head = body = null; zeroDue = false; tokens = stream = 0; sync = out = Buffer.alloc(0); waitOkay = false; file = null;
      device = plug(); dead = false;
    }, back);
  }
  const send = (cmd, a, b, data = Buffer.alloc(0)) => {
    const c = enc(cmd).readUInt32LE(0);
    push(Buffer.concat([u32(c, a, b, data.length, data.reduce((n, x) => n + x, 0), c ^ 0xffffffff)]));
    if (data.length) { push(data); if (opts.zlp && data.length % PACKET === 0) push(Buffer.alloc(0)); }
  };
  const online = () => send('CNXN', 0x01000001, opts.maxData || 1024 * 1024, enc('device::ro.product.name=made-up;'));
  const flush = () => { if (out.length && !waitOkay) { waitOkay = true; const p = out.subarray(0, 700); out = out.subarray(p.length); send('WRTE', 77, stream, p); } };
  const reply = (...b) => { out = Buffer.concat([out, ...b]); };
  // Android's layout of a public key -> a node key
  function readKey(data) {
    const raw = Buffer.from(data.toString().split(' ')[0], 'base64');
    if (raw.length !== 524 || raw.readUInt32LE(0) !== 64 || raw.readUInt32LE(520) !== 65537) throw new Error('bad public key layout');
    const n = Buffer.from(raw.subarray(8, 264)).reverse(), big = BigInt('0x' + n.toString('hex'));
    if ((BigInt(raw.readUInt32LE(4)) * big + 1n) % (1n << 32n) !== 0n) throw new Error('bad n0inv');
    if (BigInt('0x' + Buffer.from(raw.subarray(264, 520)).reverse().toString('hex')) !== (1n << 4096n) % big) throw new Error('bad R^2');
    return n.toString('base64url');
  }
  const signedBy = (n, sig) => {
    try {
      const key = crypto.createPublicKey({ key: { kty: 'RSA', n, e: 'AQAB' }, format: 'jwk' });
      const got = crypto.publicDecrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, sig);
      return got.equals(Buffer.concat([Buffer.from('3021300906052b0e03021a05000414', 'hex'), token]));
    } catch (e) { return false; }
  };
  function syncStep() {
    for (;;) {
      if (sync.length < 8) return;
      const id = sync.toString('latin1', 0, 4), len = sync.readUInt32LE(4);
      if (id === 'DONE') {
        sync = sync.subarray(8);
        if (opts.writeError) { const m = enc(opts.writeError); reply(enc('FAIL'), u32(m.length), m); } else { files.set(file.path, Buffer.concat(file.parts)); seen.mode = file.mode; reply(enc('OKAY'), u32(0)); }
        file = null; continue;
      }
      if (id === 'DATA' && len > 64 * 1024) throw new Error('DATA too long');
      if (sync.length < 8 + len) return;
      const data = sync.subarray(8, 8 + len); sync = sync.subarray(8 + len);
      if (id === 'STAT') { const p = data.toString(), f = files.get(p); reply(enc('STAT'), u32(files.has(p) ? (f ? 0o100644 : 0o40771) : 0, f ? f.length : 0, 0)); }
      else if (id === 'SEND') { const s = data.toString(), c = s.lastIndexOf(','); file = { path: s.slice(0, c), mode: +s.slice(c + 1), parts: [] }; }
      else if (id === 'DATA') file.parts.push(Buffer.from(data));
      else throw new Error(`unknown request ${id}`);
    }
  }
  function message(cmd, a, b, data) {
    if (cmd === 'CNXN') {
      if ((queue.length && !opts.junk) || seen.drops < (opts.drops || 0)) { drop(); return; }
      if (data.toString() !== 'host::\0') throw new Error('bad banner');
      tokens = 1; send('AUTH', 1, 0, token);
    } else if (cmd === 'AUTH' && a === 2) {
      if (data.length !== 256) throw new Error('bad signature length');
      if (opts.known && signedBy(opts.known, data)) online(); else { seen.lastSignature = Buffer.from(data); tokens++; send('AUTH', 1, 0, token); }
    } else if (cmd === 'AUTH' && a === 3) {
      seen.key = readKey(data);
      if (!signedBy(seen.key, seen.lastSignature)) throw new Error('the key does not match the signature');
      if (opts.allow) online(); else send('AUTH', 1, 0, token);
    } else if (cmd === 'OPEN') { if (data.toString() !== 'sync:\0') throw new Error('bad service'); stream = a; send('OKAY', 77, stream); }
    else if (cmd === 'WRTE') { if (a !== stream || b !== 77) throw new Error('bad stream'); seen.writes++; sync = Buffer.concat([sync, data]); send('OKAY', 77, stream); syncStep(); flush(); }
    else if (cmd === 'OKAY') { waitOkay = false; flush(); }
    else if (cmd === 'CLSE') { seen.closed = true; if (!opts.mute) send('CLSE', 77, a); }
  }
  const itf = { interfaceNumber: 1, alternates: [{ alternateSetting: 0, interfaceClass: opts.noAdb ? 6 : 0xff, interfaceSubclass: 0x42, interfaceProtocol: 1, endpoints: [{ type: 'bulk', direction: 'in', endpointNumber: 1, packetSize: PACKET }, { type: 'bulk', direction: 'out', endpointNumber: 2, packetSize: PACKET }] }] };
  let zeroDue = false;
  const plug = () => ({
    vendorId: 0x2833, serialNumber: 'made-up', opened: false, configuration: null, configurations: [{ configurationValue: 1, interfaces: [itf] }],
    async open() { if (dead || this !== device) throw gone(); this.opened = true; }, async close() { this.opened = false; seen.released = true; for (const w of waiting.splice(0)) w.no(Object.assign(new Error('The transfer was cancelled.'), { name: 'AbortError' })); }, async selectConfiguration() { this.configuration = this.configurations[0]; },
    async claimInterface() { if (opts.busy) throw new Error('Unable to claim interface.'); if (opts.junk) { push(Buffer.from('left over')); push(Buffer.alloc(24, 7)); } }, async releaseInterface() {},
    async transferOut(ep, data) {
      if (dead || this !== device) throw gone();
      const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); total += b.length;
      if (opts.unplugAt && total > opts.unplugAt) { dead = true; throw gone(); }
      if (zeroDue) { if (b.length) throw new Error('a transfer of whole packets needs an empty one after it'); zeroDue = false; return { status: 'ok' }; }
      if (!head) {
        if (b.length !== 24 || (b.readUInt32LE(0) ^ 0xffffffff) >>> 0 !== b.readUInt32LE(20)) throw new Error('bad header');
        head = { cmd: b.toString('latin1', 0, 4), a: b.readUInt32LE(4), b: b.readUInt32LE(8), len: b.readUInt32LE(12), sum: b.readUInt32LE(16) };
        if (head.len > (opts.maxData || 1024 * 1024)) throw new Error('message too long');
      } else {
        if (b.length !== head.len || b.reduce((n, x) => (n + x) >>> 0, 0) !== head.sum) throw new Error('bad data');
        body = Buffer.from(b); zeroDue = b.length % PACKET === 0;
      }
      if (!head.len || body) { const h = head, d = body || Buffer.alloc(0); head = body = null; message(h.cmd, h.a, h.b, d); }
      return { status: 'ok' };
    },
    async transferIn(ep, len) {
      if (dead || this !== device) throw gone();
      const b = queue.length ? queue.shift() : await new Promise((take, no) => { waiting.push({ take, no }); setTimeout(() => no(new Error('nothing came: both sides wait')), 3000).unref(); });
      return b.length > len ? { status: 'babble' } : { status: 'ok', data: new DataView(Uint8Array.from(b).buffer) };
    },
  });
  let device = plug();
  if (opts.unread) send('CLSE', 77, 1);
  return { get device() { return device; }, files, seen, usb: { getDevices: async () => (opts.paired && !dead ? [device] : []), requestDevice: async () => { if (opts.none) throw Object.assign(new Error('No device selected.'), { name: 'NotFoundError' }); return device; } } };
}

(async () => {
  const key = await Q.makeKey(), other = await Q.makeKey(), song = crypto.randomBytes(5 * 1024 * 1024 + 123), dir = `${Q.FOLDER}/`;
  let bad = 0;
  const check = async (name, opts, run) => { try { await run(headset(opts)); console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '-', e.message); } };
  const must = (ok, text) => { if (!ok) throw new Error(text); };
  const copy = async (h, bytes = song, file = 'Test Map.synth') => {
    const states = [], q = await Q.connect({ usb: h.usb, key, backWait: 1200, onState: (s) => states.push(s) }), steps = [];
    try {                                    // closed whatever happens, as QuestSend.button does
      must(!(await q.exists(file)), 'exists() too early');
      await q.send(file, bytes, (p) => steps.push(p));
      must(await q.exists(file), 'exists() after sending');
    } finally { await q.close(); }
    must(h.files.get(dir + file).equals(Buffer.from(bytes)), 'the file differs'); must(h.seen.mode === 0o100644, 'mode'); must(steps.at(-1) === 1, 'progress'); must(h.seen.released && h.seen.closed, 'not closed');
    return states;
  };
  const fails = (code) => async (h) => { try { await copy(h); } catch (e) { must(e.code === code, `${e.code || e.message} in place of ${code}`); must(h.seen.released || !h.device.opened, 'cable left open'); return; } throw new Error('went through'); };
  // the browser's own error comes through, and the button puts it in words
  const away = async (h) => { try { await copy(h); } catch (e) { must(e.name === 'NotFoundError', e.message); must(h.seen.released, 'cable left open'); return; } throw new Error('went through'); };
  await Promise.all([
    check('a headset that knows the key', { known: key.n }, async (h) => must(!(await copy(h)).includes('allow'), 'asked again')),
    check('a new key, allowed in the headset', { known: other.n, allow: true }, async (h) => { must((await copy(h)).includes('allow'), 'did not ask'); must(h.seen.key === key.n, 'another key'); }),
    check('a device allowed before, no list', { known: key.n, paired: true, none: true }, (h) => copy(h)),
    check('left-overs of an earlier connection', { known: key.n, junk: true }, (h) => copy(h)),
    check('empty packets after whole ones', { known: key.n, zlp: true }, (h) => copy(h)),
    check('small messages (4 KB)', { known: key.n, maxData: 4096 }, (h) => copy(h, song.subarray(0, 300000))),
    check('files of 0, 504, 512 and 65536 bytes', { known: key.n }, async (h) => { for (const n of [0, 504, 512, 65536]) if (n) await copy(headset({ known: key.n }), song.subarray(0, n)); }),
    check('a Japanese name with a comma', { known: key.n }, (h) => copy(h, song.subarray(0, 9000), Q.fileName('アイドル, その2'))),
    check('three maps in a row, on one connection each', { known: key.n, paired: true, none: true }, async (h) => {
      for (const n of ['A', 'B', 'C']) must(!(await copy(h, song, `${n}.synth`)).includes('again'), `${n}: had to connect again`);
      must(h.seen.drops === 0, 'left the bus');
    }),
    check('an answer left unread before: connects again by itself', { known: key.n, paired: true, none: true, unread: true }, async (h) => { must((await copy(h)).includes('again'), 'did not say so'); must(h.seen.drops === 1, `${h.seen.drops} drops`); }),
    check('leaves the bus and stays away', { known: key.n, paired: true, drops: 1, back: 0 }, async (h) => { await away(h); must(h.seen.drops === 1, `${h.seen.drops} drops`); }),
    check('leaves the bus every time: tried twice, no more', { known: key.n, paired: true, drops: 9 }, async (h) => { await away(h); must(h.seen.drops === 2, `${h.seen.drops} drops`); }),
    check('no answer to the last message: not waited for long', { known: key.n, mute: true }, async (h) => { const t = Date.now(); await copy(h, song.subarray(0, 9000)); must(Date.now() - t < 2500, 'waited too long'); }),
    check('refused in the headset', { known: other.n, allow: false }, fails('refused')),
    check('nothing chosen in the list', { none: true }, fails('none')),
    check('held by another program', { busy: true }, fails('busy')),
    check('developer mode off', { noAdb: true }, fails('no-adb')),
    check('the game was never started', { known: key.n, files: new Map() }, fails('no-game')),
    check('no room left', { known: key.n, writeError: 'No space left on device' }, fails('write')),
    check('unplugged on the way', { known: key.n, unplugAt: 1e6 }, async (h) => { try { await copy(h); } catch (e) { must(/disconnected/.test(e.message), e.message); must(h.seen.released, 'cable left open'); return; } throw new Error('went through'); }),
  ]);
  const names = [['a/b:c*?', 'a_b_c__.synth'], ['..x', 'x.synth'], ['', 'Dance Map.synth']];
  for (const [a, b] of names) if (Q.fileName(a) !== b) { bad++; console.log('FAIL fileName', a, Q.fileName(a)); }
  console.log(bad ? `${bad} failed` : 'all ok'); process.exitCode = bad ? 1 : 0;
})();
