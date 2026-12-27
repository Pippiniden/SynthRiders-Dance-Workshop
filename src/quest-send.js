/*
 * Sends a map to a Quest on a USB cable, straight from the browser (WebUSB: Chrome and Edge).
 *
 * The headset must be in developer mode (as for SideQuest). The browser speaks adb to it: this is
 * a small adb client of our own, just enough to copy one file. No library and no server; the file
 * goes from this page to the headset and nowhere else. Checked against a made-up headset by
 * tools/test-quest-send.js.
 *
 *   QuestSend.supported()                  can this browser do it?
 *   const q = await QuestSend.connect({ onState })     asks for the headset (needs a click)
 *   await q.exists(name); await q.send(name, bytes, onProgress); await q.close()
 *   QuestSend.button(el, { ready, build, status, note })     a button that does it all
 *
 * The first time, the headset asks whether to allow this computer. The key it then remembers is
 * made here and kept in this browser (src/project-store.js), so it asks once per browser.
 *
 * adb, as used here: every message is 24 bytes (command, two arguments, length, checksum, ~command)
 * and then its data. CNXN opens the connection, AUTH proves the key, OPEN / OKAY / WRTE / CLSE are
 * a stream; on the stream "sync:" STAT, SEND, DATA and DONE copy a file.
 *
 * Everything the headset says has to be read, its answer to the last CLSE too. If something is left
 * when the next CNXN comes, its adb gives up and starts over, and the headset leaves the USB bus for
 * a second or two. A page closed on the way leaves something too, so connect() tries once more.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(globalThis);
  else root.QuestSend = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  const GAME = '/sdcard/SynthRidersUC', FOLDER = `${GAME}/CustomSongs`;
  const FILTER = { classCode: 0xff, subclassCode: 0x42, protocolCode: 1 };       // adb's own interface
  const word = (s) => (s.charCodeAt(0) | s.charCodeAt(1) << 8 | s.charCodeAt(2) << 16 | s.charCodeAt(3) << 24) >>> 0;
  const CNXN = word('CNXN'), AUTH = word('AUTH'), OPEN = word('OPEN'), OKAY = word('OKAY'), WRTE = word('WRTE'), CLSE = word('CLSE');
  const VERSION = 0x01000000, MAX_DATA = 256 * 1024;
  const TOKEN = 1, SIGNATURE = 2, PUBLIC_KEY = 3;
  const SYNC_MAX = 64 * 1024;                  // the most one DATA may carry
  const enc = new TextEncoder(), dec = new TextDecoder();
  const CLOSE_WAIT = 1000, BACK_WAIT = 8000, BACK_STEP = 500;      // ms: for the last answer; for a headset to come back, looking every step
  // what went wrong, in words for the user; code: for the tests
  const fail = (code, text) => Object.assign(new Error(text), { code });
  // the headset left the bus: unplugged, or its adb started over
  const isCut = (e) => e.code === 'cable' || e.name === 'NetworkError' || e.name === 'NotFoundError';
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const bytesOf = (...parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const u32 = (...values) => { const v = new DataView(new ArrayBuffer(values.length * 4)); values.forEach((x, i) => v.setUint32(i * 4, x >>> 0, true)); return new Uint8Array(v.buffer); };

  // ---- the key ----------------------------------------------------------------------------
  const KEY_BYTES = 256;                       // RSA 2048
  const toBig = (b) => BigInt('0x' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
  const fromBig = (n, len) => { const s = n.toString(16).padStart(len * 2, '0'); return Uint8Array.from({ length: len }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16)); };
  const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const toB64 = (b) => btoa(String.fromCharCode(...b));
  function modPow(base, exp, mod) {
    let out = 1n, b = base % mod;
    for (let e = exp; e > 0n; e >>= 1n) { if (e & 1n) out = out * b % mod; b = b * b % mod; }
    return out;
  }
  async function makeKey() {
    const pair = await root.crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' }, true, ['sign', 'verify']);
    const jwk = await root.crypto.subtle.exportKey('jwk', pair.privateKey);
    return { n: jwk.n, d: jwk.d };
  }
  // PKCS#1 v1.5 over the token itself: adb takes its 20 bytes as a finished SHA-1, which
  // crypto.subtle.sign cannot do (it would hash them again)
  const SHA1_INFO = [0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14];
  function sign(key, token) {
    const tail = bytesOf(Uint8Array.from(SHA1_INFO), token), pad = new Uint8Array(KEY_BYTES - tail.length - 3).fill(0xff);
    const block = bytesOf(Uint8Array.of(0, 1), pad, Uint8Array.of(0), tail);
    return fromBig(modPow(toBig(block), toBig(fromB64url(key.d)), toBig(fromB64url(key.n))), KEY_BYTES);
  }
  // Android's own layout: words, -1/n mod 2^32, n and R^2 mod n (least byte first), exponent
  function publicKey(key) {
    const n = toBig(fromB64url(key.n)), two32 = 1n << 32n;
    let inv = 1n;
    for (let i = 0; i < 5; i++) inv = inv * (2n - n * inv % two32 + two32) % two32;      // 1/n mod 2^32
    const raw = bytesOf(u32(KEY_BYTES / 4, Number((two32 - inv) % two32)), fromBig(n, KEY_BYTES).reverse(), fromBig((1n << BigInt(KEY_BYTES * 16)) % n, KEY_BYTES).reverse(), u32(65537));
    return enc.encode(`${toB64(raw)} dance-workshop@browser\0`);
  }
  async function storedKey() {
    const store = root.ProjectStore;
    let key = null;
    try { key = store && await store.load('quest-key'); } catch (e) { /* no storage: a new key each time */ }
    if (!key) { key = await makeKey(); try { if (store) await store.save('quest-key', key); } catch (e) { /* the headset asks again next time */ } }
    return key;
  }

  // ---- the cable --------------------------------------------------------------------------
  function findInterface(device) {
    for (const configuration of device.configurations || []) for (const itf of configuration.interfaces) for (const alt of itf.alternates) {
      if (alt.interfaceClass !== FILTER.classCode || alt.interfaceSubclass !== FILTER.subclassCode || alt.interfaceProtocol !== FILTER.protocolCode) continue;
      const end = (direction) => alt.endpoints.find((e) => e.type === 'bulk' && e.direction === direction);
      if (end('in') && end('out')) return { configuration: configuration.configurationValue, number: itf.interfaceNumber, alternate: alt.alternateSetting, in: end('in'), out: end('out') };
    }
    return null;
  }
  const CUT = 'Quest との通信が途切れました。ケーブルを挿し直してください。';
  async function openCable(device) {
    const itf = findInterface(device);
    if (!itf) throw fail('no-adb', 'Quest の開発者モードがオフです。オンにして、ケーブルを挿し直してください。');
    try {
      if (!device.opened) await device.open();
      if (!device.configuration || device.configuration.configurationValue !== itf.configuration) await device.selectConfiguration(itf.configuration);
      await device.claimInterface(itf.number);
      if (itf.alternate) await device.selectAlternateInterface(itf.number, itf.alternate);
    } catch (e) {
      try { await device.close(); } catch (e2) { /* was not open */ }
      throw fail('busy', '別のアプリが Quest を使用中です。SideQuest を閉じ、タスクマネージャーで「adb.exe」を終了してください。');
    }
    const cut = () => fail('cable', CUT);
    const out = async (data) => { const r = await device.transferOut(itf.out.endpointNumber, data); if (r.status && r.status !== 'ok') throw cut(); };
    return {
      async write(cmd, a, b, data = new Uint8Array(0)) {
        let sum = 0;
        for (const x of data) sum = (sum + x) >>> 0;
        await out(u32(cmd, a, b, data.length, sum, cmd ^ 0xffffffff));
        if (!data.length) return;
        await out(data);
        if (data.length % itf.out.packetSize === 0) await out(new Uint8Array(0));      // so the end is seen
      },
      async read() {
        for (;;) {
          const r = await device.transferIn(itf.in.endpointNumber, itf.in.packetSize), v = r.data;
          if (r.status && r.status !== 'ok') throw cut();
          // anything but a header is left over from an earlier connection
          if (!v || v.byteLength !== 24 || (v.getUint32(0, true) ^ 0xffffffff) >>> 0 !== v.getUint32(20, true)) continue;
          const len = v.getUint32(12, true), msg = { cmd: v.getUint32(0, true), a: v.getUint32(4, true), b: v.getUint32(8, true), data: new Uint8Array(len) };
          for (let at = 0; at < len;) {
            const part = await device.transferIn(itf.in.endpointNumber, len - at);
            if (!part.data || (part.status && part.status !== 'ok')) throw cut();
            msg.data.set(new Uint8Array(part.data.buffer, part.data.byteOffset, part.data.byteLength), at); at += part.data.byteLength;
          }
          return msg;
        }
      },
      async close() { try { await device.releaseInterface(itf.number); } catch (e) { /* gone */ } try { await device.close(); } catch (e) { /* gone */ } },
    };
  }

  // ---- the connection ---------------------------------------------------------------------
  async function login(cable, key, onState) {
    await cable.write(CNXN, VERSION, MAX_DATA, enc.encode('host::\0'));
    let tried = false, asked = false;
    for (;;) {
      const m = await cable.read();
      if (m.cmd === CNXN) return Math.min(MAX_DATA, m.b);
      if (m.cmd !== AUTH || m.a !== TOKEN) continue;
      if (!tried) { tried = true; await cable.write(AUTH, SIGNATURE, 0, sign(key, m.data)); }
      else if (!asked) {
        // a key it does not know: the headset asks its wearer, and answers when that is done
        asked = true; onState('allow');
        await cable.write(AUTH, PUBLIC_KEY, 0, publicKey(key));
      } else throw fail('refused', 'Quest で許可されませんでした。もう一度押し、Quest の中の確認で「許可」を選んでください。');
    }
  }
  // the file service, as a stream of bytes: one message at a time, each answered by an OKAY
  async function openSync(cable, maxData) {
    const mine = 1;
    let theirs = 0, inbox = new Uint8Array(0), closed = false;
    async function take() {                    // one message for this stream
      const m = await cable.read();
      if (m.b !== mine) return null;
      if (m.cmd === WRTE) { inbox = bytesOf(inbox, m.data); await cable.write(OKAY, mine, theirs); }
      else if (m.cmd === CLSE) closed = true;
      return m.cmd;
    }
    await cable.write(OPEN, mine, 0, enc.encode('sync:\0'));
    for (;;) {
      const m = await cable.read();
      if (m.b !== mine) continue;
      if (m.cmd === OKAY) { theirs = m.a; break; }
      if (m.cmd === CLSE) throw fail('no-sync', 'Quest にファイルを送れませんでした。Quest を再起動してください。');
    }
    const ended = () => fail('cable', CUT);
    return {
      async write(data) {
        for (let at = 0; at < data.length; at += maxData) {
          if (closed) throw ended();
          await cable.write(WRTE, mine, theirs, data.subarray(at, at + maxData));
          for (;;) { const c = await take(); if (c === OKAY) break; if (closed) throw ended(); }
        }
      },
      async read(n) {
        while (inbox.length < n) { if (closed) throw ended(); await take(); }
        const out = inbox.slice(0, n); inbox = inbox.slice(n);
        return out;
      },
      // done when the headset has answered; one that does not is not waited for long
      async close() {
        if (closed) return;
        await cable.write(CLSE, mine, theirs);
        const answer = (async () => { while (!closed) await take(); })();
        answer.catch(() => {});                  // the cable is closed under it when the wait is over
        await Promise.race([answer, pause(CLOSE_WAIT)]);
      },
    };
  }

  const num = (b, at) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
  // the same headset, opened again when it is back on the bus; null: it did not come back
  async function reopen(usb, was, wait) {
    for (const end = Date.now() + wait; Date.now() < end;) {
      await pause(BACK_STEP);
      const device = (await usb.getDevices()).find((d) => d.vendorId === was.vendorId && d.serialNumber === was.serialNumber && findInterface(d));
      if (device) try { return await openCable(device); } catch (e) { /* not ready yet */ }
    }
    return null;
  }
  async function connect(opts = {}) {
    const onState = opts.onState || (() => {}), usb = opts.usb || root.navigator.usb;
    onState('pick');
    // one that was allowed before is used without asking again
    const known = (await usb.getDevices()).filter(findInterface);
    let device = known.length === 1 ? known[0] : null;
    if (!device) {
      try { device = await usb.requestDevice({ filters: [FILTER] }); } catch (e) {
        throw e.name === 'NotFoundError' ? fail('none', 'Quest が選ばれていません。一覧に出ないときは、ケーブルと開発者モードを確認してください。') : e;
      }
    }
    onState('connect');
    let cable = await openCable(device), sync = null;
    try {
      const key = opts.key || await storedKey();
      let maxData = 0;
      const start = async () => { maxData = await login(cable, key, onState); sync = await openSync(cable, maxData); };
      try { await start(); } catch (e) {
        if (!isCut(e)) throw e;
        onState('again'); await cable.close();
        const back = await reopen(usb, device, opts.backWait || BACK_WAIT);
        if (!back) throw e;
        cable = back; await start();           // once: a second drop is a real one
      }
      const request = async (id, text) => { const b = enc.encode(text); await sync.write(bytesOf(enc.encode(id), u32(b.length), b)); };
      const stat = async (path) => { await request('STAT', path); const r = await sync.read(16); return { mode: num(r, 4), size: num(r, 8) }; };
      if (!(await stat(`${GAME}/`)).mode) throw fail('no-game', 'Quest に Synth Riders のフォルダーがありません。Quest で Synth Riders を開き、カスタム曲を使える状態にしてください。');
      return {
        exists: async (name) => (await stat(`${FOLDER}/${name}`)).mode !== 0,
        async send(name, bytes, onProgress = () => {}) {
          const path = `${FOLDER}/${name}`;
          await request('SEND', `${path},${0o100644}`);
          // as many DATA parts as one message holds
          const each = Math.min(SYNC_MAX, maxData) - 8, per = Math.max(1, Math.floor(maxData / SYNC_MAX));
          for (let at = 0; at < bytes.length;) {
            const parts = [];
            for (let i = 0; i < per && at < bytes.length; i++) { const p = bytes.subarray(at, at + each); parts.push(enc.encode('DATA'), u32(p.length), p); at += p.length; }
            await sync.write(bytesOf(...parts));
            onProgress(at / bytes.length);
          }
          await sync.write(bytesOf(enc.encode('DONE'), u32(Math.floor(Date.now() / 1000))));
          const r = await sync.read(8);
          if (dec.decode(r.subarray(0, 4)) !== 'OKAY') throw fail('write', `Quest に保存できませんでした。空き容量を確認してください。詳細：${dec.decode(await sync.read(num(r, 4)))}`);
          const got = (await stat(path)).size;
          if (got !== bytes.length) throw fail('size', '転送したファイルが壊れています。もう一度送ってください。');
          return path;
        },
        async close() { try { await sync.close(); } catch (e) { /* gone */ } await cable.close(); },
      };
    } catch (e) {
      try { if (sync) await sync.close(); } catch (e2) { /* gone */ }
      await cable.close(); throw e;
    }
  }

  // ---- the button --------------------------------------------------------------------------
  const supported = () => !!(root.navigator && root.navigator.usb && root.crypto && root.crypto.subtle);
  // a file name the headset can hold
  const fileName = (title) => `${title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 80).trim() || 'Dance Map'}.synth`;
  const STATES = {
    pick: '一覧から Quest を選んでください。',
    connect: 'Quest に接続中…',
    again: 'Quest につなぎ直しています…',
    allow: 'Quest をかぶり、「USB デバッグを許可しますか？」で「常に許可」を選んでください。',
  };
  /*
   * opts: { ready() -> bool (false: do nothing), build() -> { zip, title } or null,
   *         status(text, progress), note: the element for what to do or what went wrong }
   */
  function button(el, opts) {
    const say = (text, kind) => root.DanceUI.message(opts.note, text, kind);
    if (!supported()) { el.disabled = true; say('パソコンの Chrome か Edge が必要です。', ' '); return; }
    let busy = false;
    el.addEventListener('click', async () => {
      if (busy || !opts.ready()) return;
      busy = true; el.disabled = true;
      let quest = null;
      try {
        quest = await connect({ onState: (s) => say(STATES[s], s === 'connect' || s === 'again' ? 'busy' : 'warn') });     // first: the browser only asks right after a click
        say('譜面を準備中…', 'busy');
        const built = await opts.build();
        if (!built) { say('送る譜面がありません。'); return; }
        const name = fileName(built.title);
        if (await quest.exists(name) && !root.confirm(`Quest にある「${name}」を置き換えます。`)) { say('転送を中止しました。', ' '); return; }
        await quest.send(name, built.zip, (p) => { say(`Quest に転送中…${Math.round(p * 100)}%`, 'busy'); opts.status('Quest に転送中…', p); });
        opts.status('Quest に送りました。', 1);
        say(`「${name}」を Quest に送りました。Synth Riders を起動中の場合は、再起動すると一覧に出ます。`, 'ok');
      } catch (e) {
        opts.status('Quest に送れませんでした。', 1);
        say(typeof e.code === 'string' ? e.message : isCut(e) ? CUT : `Quest に送れませんでした：${e.message}`, 'err');
      } finally {
        if (quest) await quest.close();
        busy = false; el.disabled = false;
      }
    });
  }

  return { FOLDER, FILTER, supported, connect, button, fileName, makeKey, sign, publicKey };
});
