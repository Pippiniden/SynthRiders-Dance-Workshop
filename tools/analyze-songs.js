/*
 * フォルダの曲をまとめて解析し、テンポ・テンポの変化・半拍の注意・譜面のチェックを1曲ずつ表に足す。
 * Node 22 以上と Chrome（または Edge・Chromium）だけで動く。曲はどこにも送らず、画面も出さない。
 *
 *   node tools/analyze-songs.js <曲のファイルかフォルダ...> [--out 結果.tsv] [--delete]
 *
 * --out     結果のファイル（初めは out/analysis.tsv）。もう載っている曲は飛ばすので、途中から続けられる
 * --delete  結果を書き終えた曲のファイルを消す（ダウンロードした写しに使う。元の曲に使わないこと）
 * --title   表に載せる曲名（1曲だけ渡すとき）
 * ブラウザが見つからないときは、環境変数 CHROME_PATH に場所を入れる。
 */
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), EXT = /\.(mp3|ogg|wav|m4a|flac)$/i;
const COLS = ['曲名', 'BPM', 'ほかの候補', 'テンポの変化', '拍の注意', '半拍の注意', '長さ', '譜面の問題', '聴いて確かめる'];

const args = process.argv.slice(2), take = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const outFile = path.resolve(take('--out') || path.join(ROOT, 'out/analysis.tsv')), title = take('--title');
const del = args.includes('--delete'), inputs = args.filter((a) => a !== '--delete');
if (!inputs.length) { console.error('使い方: node tools/analyze-songs.js <曲のファイルかフォルダ...> [--out 結果.tsv] [--delete]'); process.exit(1); }

const files = inputs.flatMap((p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => EXT.test(f)).sort().map((f) => path.join(p, f)) : [p]).map((f) => path.resolve(f));
const nameOf = (f) => (title && files.length === 1 ? title : path.basename(f)).replace(/[\t\r\n]/g, ' ').replace(EXT, '');

function browserPath() {
  const env = process.env, win = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
    .flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')]);
  const all = [env.CHROME_PATH, ...win, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const found = all.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Chrome が見つかりません。CHROME_PATH に場所を入れてください。');
  return found;
}

// The workshop's own files, and at /song/<n> the n-th song. Only this computer can reach it.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), m = p.match(/^\/song\/(\d+)$/);
  const f = m ? files[+m[1]] : path.join(ROOT, p);
  if (!f || (!m && path.relative(ROOT, f).startsWith('..')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});

// The page itself opens the song (?src=), so the answers are the same as on the screen.
// This runs in the page and waits for the maps of all five difficulties.
async function readPage(limit) {
  const status = () => document.querySelector('#status').textContent, end = Date.now() + limit;
  while (!/譜面ができました|読み込めませんでした/.test(status())) {
    if (Date.now() > end) throw new Error('時間切れ：' + status());
    await new Promise((r) => setTimeout(r, 200));
  }
  if (/読み込めませんでした/.test(status())) throw new Error(status());
  const s = DanceWorkshopState, g = s.grid, t = s.tempo, shown = (id) => { const e = document.querySelector(id); return e.hidden ? '' : e.textContent; };
  return {
    bpm: t.bpm, others: s.an.candidates.slice(1, 4).map((c) => c.bpm), range: g.map.steady ? null : g.map.range(),
    misfit: shown('#misfitNote'), unsure: !!shown('#halfNote'), sec: s.an.buffer.duration,
    problems: Object.entries(s.results).map(([d, r]) => [d, r.problems.length, r.objects.length]),
  };
}

// ---- the browser, over its DevTools protocol ------------------------------------------
async function openBrowser() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'analyze-songs-'));
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--disable-gpu', '--disable-dev-shm-usage'];
  if (process.platform === 'linux' && process.getuid() === 0) flags.push('--no-sandbox');   // Chrome refuses to start as root otherwise
  const proc = spawn(browserPath(), [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((ok, ng) => {
    let text = ''; const timer = setTimeout(() => { proc.kill(); ng(new Error('ブラウザが起動しませんでした。\n' + text)); }, 30000);
    proc.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) { clearTimeout(timer); ok(m[0]); } });
    proc.on('error', ng);
    proc.on('exit', () => { clearTimeout(timer); ng(new Error('ブラウザが終わりました。\n' + text)); });
  });
  const ws = new WebSocket(url), waits = new Map(); let n = 0;
  await new Promise((ok, ng) => { ws.onopen = ok; ws.onerror = () => ng(new Error('ブラウザにつながりません。')); });
  const fail = () => { for (const w of waits.values()) w.ng(new Error('ブラウザが止まりました。')); waits.clear(); };
  ws.onclose = fail;
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waits.get(m.id); if (!w) return; waits.delete(m.id); m.error ? w.ng(new Error(m.error.message)) : w.ok(m.result); };
  const send = (method, params = {}, sessionId) => new Promise((ok, ng) => { waits.set(++n, { ok, ng }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return {
    // each song gets a page of its own, closed afterwards, so memory does not add up
    async run(url, fn, arg) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      try {
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        await send('Page.enable', {}, sessionId);
        await send('Page.navigate', { url }, sessionId);
        for (let i = 0; ; i++) {   // until the page's own script has run
          const r = await send('Runtime.evaluate', { expression: 'location.href !== "about:blank" && !!window.DanceWorkshopState', returnByValue: true }, sessionId).catch(() => null);
          if (r && r.result.value) break;
          if (i > 150) throw new Error('工房の画面が開きません。');
          await new Promise((r) => setTimeout(r, 100));
        }
        const r = await send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true }, sessionId);
        if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
        return r.result.value;
      } finally { await send('Target.closeTarget', { targetId }).catch(() => {}); }
    },
    async close() {
      const gone = new Promise((r) => proc.once('exit', r));
      await Promise.race([send('Browser.close').catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
      await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
      if (proc.exitCode == null) proc.kill();
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* left in the temp folder */ }
    },
  };
}

// ---- the table ------------------------------------------------------------------------
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
function rowOf(name, r) {
  const bad = r.problems.filter(([, p]) => p).map(([d, p]) => `${d} ${p}`), empty = r.problems.filter(([, , n]) => !n).map(([d]) => d);
  const why = [r.misfit && '拍がはっきりしない', r.unsure && '半拍'].filter(Boolean);
  return [name, r.bpm, r.others.join(' / '), r.range ? r.range.map(Math.round).join('〜') : '一定', r.misfit || 'なし', r.unsure ? 'あり' : 'なし', clock(r.sec),
    [...bad, ...empty.map((d) => `${d} 空`)].join('、') || 'なし', why.join('・') || '-'];
}

(async () => {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  if (!fs.existsSync(outFile)) fs.writeFileSync(outFile, COLS.join('\t') + '\n');
  const done = new Set(fs.readFileSync(outFile, 'utf8').split('\n').slice(1).map((l) => l.split('\t')[0]));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await openBrowser();
  let failed = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      const name = nameOf(files[i]), t0 = Date.now();
      if (done.has(name)) { console.log(`${name}：もう載っているので飛ばします`); continue; }
      try {
        const row = rowOf(name, await browser.run(`${base}/index.html?src=/song/${i}`, readPage, 180000));
        fs.appendFileSync(outFile, row.join('\t') + '\n'); done.add(name);
        console.log(`${row.join(' | ')}（${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
        if (del) fs.unlinkSync(files[i]);
      } catch (e) { failed++; console.log(`${name}：失敗（${e.message.split('\n')[0]}）`); }
    }
  } finally { await browser.close(); server.close(); }
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e.message); process.exit(1); });
