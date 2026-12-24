/*
 * Small things all the pages share (the looks are in ui.css).
 *
 *   <nav class="tools"></nav>       is filled with the links to the tools, the page itself marked
 *   DanceUI.message(el, text, kind) kind: 'ok' | 'warn' | 'err' | 'busy' | '' ; no text hides it
 *   DanceUI.status(el) -> (text, kind)   the same for the line in the top bar, which stays
 *   DanceUI.files(fn)               files dropped anywhere on the page: fn([File, ...])
 *   DanceUI.time(s) -> '2:47'
 *   DanceUI.history(undo, redo) -> show(a, b)   fills <span class="history"></span> with the two
 *                                   buttons, and gives them Ctrl+Z and Ctrl+Y (Ctrl+Shift+Z).
 *                                   show: what each would bring back, by name ('' = nothing there)
 *   role="tablist" gets the arrow keys
 *
 * Loaded after the body's HTML and before the page's own script. Browser only.
 */
(function (root) {
  'use strict';
  const TOOLS = [
    ['index.html', '譜面工房', '曲から譜面を自動で作る'], ['editor.html', '譜面エディタ', '譜面を細かく直す'], ['merge.html', '曲を合わせる', 'もらった譜面に手持ちの曲を入れる'],
    null,
    ['moves.html', 'フリエディタ', '動きを1つずつ作る'], ['ideas.html', 'フリの候補', '新しい動きを見比べて選ぶ'],
  ];
  const here = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('nav.tools').forEach((nav) => {
    nav.setAttribute('aria-label', '道具');
    for (const t of TOOLS) {
      if (!t) { const gap = document.createElement('span'); gap.className = 'gap'; nav.append(gap); continue; }
      const a = document.createElement('a');
      a.href = t[0]; a.textContent = t[1]; a.title = t[2];
      if (t[0] === here) a.setAttribute('aria-current', 'page');
      nav.append(a);
      if (t[0] === here) requestAnimationFrame(() => { nav.scrollLeft = a.offsetLeft - nav.offsetLeft - 60; });   // a phone shows only some of them
    }
  });

  // what sticks below the top bar needs its height: it wraps to two lines on a narrow window
  const head = document.querySelector('header.top');
  if (head && root.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--head', `${head.offsetHeight}px`)).observe(head);

  // our texts say it this way when something failed
  const FAILED = /ませんでした|開けません|再生できません|使えません|途切れました/;
  function message(el, text, kind) {
    el.textContent = text || '';
    el.dataset.kind = kind || (FAILED.test(text) ? 'err' : '');
    el.hidden = !text;
  }
  const status = (el) => (text, kind) => { message(el, text, kind); el.hidden = false; };

  function files(fn) {
    let over = 0;
    for (const t of ['dragenter', 'dragover', 'dragleave', 'drop']) document.addEventListener(t, (e) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault();
      over = t === 'dragenter' ? over + 1 : t === 'dragleave' ? Math.max(0, over - 1) : t === 'drop' ? 0 : over;
      document.body.classList.toggle('dragging', over > 0);
      if (t === 'drop' && e.dataTransfer.files.length) fn([...e.dataTransfer.files]);
    });
  }

  function history(undo, redo) {
    const box = document.querySelector('.history');
    const make = (name, keys, path, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.disabled = true;
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span>${name}</span>`;
      b.addEventListener('click', fn); box.append(b);
      const set = (what) => { b.disabled = !what; b.title = what && what !== true ? `${name}：${what}　${keys}` : `${name}　${keys}`; b.setAttribute('aria-label', what && what !== true ? `${name}：${what}` : name); };
      set(''); return [b, set];
    };
    const [u, setU] = make('元に戻す', 'Ctrl+Z', 'M8 4 3 9l5 5M3.5 9H14a6 6 0 0 1 0 12h-4', undo), [r, setR] = make('やり直す', 'Ctrl+Y', 'm16 4 5 5-5 5M20.5 9H10a6 6 0 0 0 0 12h4', redo);
    // what is being typed keeps the browser's own undo
    document.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y') || (e.target.matches && e.target.matches('textarea, input[type=text], input[type=number]') && e.target.dataset.typed)) return;
      const b = k === 'y' || e.shiftKey ? r : u;
      e.preventDefault(); if (!b.disabled && b.getClientRects().length) b.click();
    });
    document.addEventListener('input', (e) => { if (e.target.matches('textarea, input[type=text], input[type=number]')) e.target.dataset.typed = '1'; });
    document.addEventListener('focusout', (e) => { if (e.target.dataset) delete e.target.dataset.typed; });
    document.addEventListener('change', (e) => { if (e.target.matches('input[type=text], input[type=number]')) delete e.target.dataset.typed; });
    return (a, b) => { setU(a); setR(b); };
  }

  const time = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

  document.addEventListener('keydown', (e) => {
    const tab = e.target.closest && e.target.closest('[role=tab]'), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!tab || !step) return;
    const all = [...tab.closest('[role=tablist]').querySelectorAll('[role=tab]')], to = all[(all.indexOf(tab) + step + all.length) % all.length];
    e.preventDefault(); e.stopPropagation(); to.focus(); to.click();
  }, true);

  root.DanceUI = { message, status, files, time, history };
})(window);
