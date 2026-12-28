// ---------- GNOME Terminal & Bash shell engine (shared by local Terminal and SSH sessions) ----------
const CMDS = {};
const MAN_PAGES = {};

function createBashContext(opts = {}) {
  const user = opts.user || (RT.session && RT.session.user) || MASTER;
  const u = userByName(user);
  const home = u ? u.home : '/home/' + user;
  const T = {
    user,
    root: user === 'root',
    cwd: opts.cwd && getNode(opts.cwd) ? normPath(opts.cwd) : home,
    prevCwd: home,
    env: Object.assign({
      HOME: home, USER: user, LOGNAME: user, SHELL: '/bin/bash',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      TERM: 'xterm-256color', LANG: 'en_US.UTF-8',
    }, opts.env || {}),
    aliases: { ll: 'ls -alF', la: 'ls -A', l: 'ls -CF' },
    hist: [],
    hi: 0,
    lastExit: 0,
    sudoUntil: user === 'root' ? Infinity : 0,
    busy: false,
    cancel: false,
    _wakers: [],
    tty: opts.tty || 'pts/0',
    rhost: opts.rhost || '',
    remote: !!opts.remote,
    pid: opts.pid || 0,
    tok: () => makeToken(T.user, T.root),
    print: opts.print || (() => {}),
    clear: opts.clear || (() => {}),
    exit: opts.onExit || (() => {}),
  };
  try {
    const hFile = getNode(home + '/.bash_history');
    if (hFile && hFile.text) {
      T.hist = hFile.text.split('\n').filter(Boolean);
      T.hi = T.hist.length;
    }
  } catch (e) {}
  return T;
}

function attachTerminalUI(container, opts = {}) {
  const T = createBashContext(opts);
  const term = h('div', { class: 'term' + (opts.remote ? ' remote' : ''), tabindex: 0 });
  const pr = h('span', { class: 'pr' });
  const inp = h('input', { spellcheck: 'false', autocomplete: 'off' });
  const row = h('div', { class: 'inrow' }, pr, inp);
  container.appendChild(term);
  term.appendChild(row);
  T.termEl = term;

  // Text goes in line by line. nonl keeps the last line open, so the next text or the prompt continues it.
  T.print = (s, cls, nonl) => {
    String(s).split('\n').forEach((line, i, all) => {
      if (T.openLn && i === 0) ansiInto(T.openLn, line, cls);
      else { T.openLn = null; const d = h('div', { class: 'ln' }); ansiInto(d, line, cls); term.insertBefore(d, row); if (i === all.length - 1) T.openLn = d; }
      if (i < all.length - 1 || !nonl) T.openLn = null;
    });
    while (term.children.length > 3500) term.removeChild(term.firstChild);
    term.scrollTop = term.scrollHeight;
  };
  T.cols = () => {
    const m = h('span', { style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre' } }, '0'.repeat(100));
    term.appendChild(m); const w = m.getBoundingClientRect().width / 100; m.remove();
    return w ? Math.max(20, Math.floor((term.clientWidth - 24) / w)) : 80;
  };
  T.clear = () => { while (term.firstChild !== row) term.removeChild(term.firstChild); T.openLn = null; };
  const shortCwd = () => {
    const home = T.env.HOME || '/home/' + T.user;
    return T.cwd === home ? '~' : T.cwd.startsWith(home + '/') ? '~' + T.cwd.slice(home.length) : T.cwd;
  };
  const promptEls = () => T.more
    ? ['> ']
    : [h('span', { class: T.user === 'root' ? 'pr-root' : 'pu' }, `${T.user}@${ST.hostname}`), ':', h('span', { class: 'pp' }, shortCwd()), T.user === 'root' ? '# ' : '$ '];
  T.promptText = () => T.more ? '> ' : `${T.user}@${ST.hostname}:${shortCwd()}${T.user === 'root' ? '#' : '$'} `;
  const echoLine = txt => { term.insertBefore(h('div', { class: 'ln pr' }, pr.dataset.pre || '', promptEls(), txt), row); T.openLn = null; term.scrollTop = term.scrollHeight; };
  function drawPrompt() {
    clear(pr);
    pr.dataset.pre = '';
    if (T.openLn) { pr.dataset.pre = T.openLn.textContent; T.openLn.remove(); T.openLn = null; pr.append(pr.dataset.pre); }
    pr.append(...promptEls());
    row.style.display = '';
    term.scrollTop = term.scrollHeight;
    if (!opts.noFocus) inp.focus();
    if (opts.onPrompt) opts.onPrompt(T);
  }
  // One line from the keyboard for read, cat, passwords. Ctrl+D gives null.
  const ask = (label, secret) => new Promise(res => {
    if (T.cancel || T.closed) { res(null); return; }
    const prevDisp = row.style.display;
    clear(pr);
    if (T.openLn) { label = T.openLn.textContent + label; T.openLn.remove(); T.openLn = null; }
    pr.textContent = label;
    if (T.typeAhead && T.typeAhead.length > 1) { const v = T.typeAhead.shift(); T.print(label + (secret ? '' : v)); res(v); return; } // answer was pasted too
    inp.type = secret ? 'password' : 'text';
    inp.value = T.typeAhead && T.typeAhead.length ? T.typeAhead.shift() : '';
    row.style.display = '';
    term.scrollTop = term.scrollHeight;
    inp.focus();
    T.askSecret = !!secret;
    T.pwResolve = val => {
      T.pwResolve = null;
      inp.type = 'text';
      inp.value = '';
      row.style.display = prevDisp;
      res(val);
    };
  });
  T.askPassword = label => ask(label, true);
  T.askLine = (label, secret) => ask(label, secret);

  if (opts.banner) T.print(opts.banner, 'muted');
  T.interrupt = () => {
    if (term.querySelector('.term-ov')) return;
    if (T.pwResolve) { T.print(pr.textContent + (T.askSecret ? '' : inp.value) + '^C'); T.cancel = true; T.lastExit = 130; T.pwResolve(null); return; }
    if (T.busy) {
      if (T.cancel) return;
      T.cancel = true;
      T.lastExit = 130;
      T.print('^C');
      for (const w of (T._wakers || []).splice(0)) w();
      return;
    }
    echoLine(inp.value + '^C');
    T.more = '';
    inp.value = '';
    T.lastExit = 130;
    drawPrompt();
  };
  const hasSel = () => !!(window.getSelection && window.getSelection().toString());
  const onCtrlC = e => {
    if (!(e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && lc(e.key) === 'c')) return false;
    if (e.__termCtrlC) return false;
    if (term.querySelector('.term-ov')) return false;
    if (!T.busy && !T.pwResolve && hasSel()) return false;
    e.__termCtrlC = true;
    e.preventDefault();
    T.interrupt();
    return true;
  };
  T._handleCtrlC = onCtrlC;
  T.runLine = async line => {
    if (window.getSelection) try { window.getSelection().removeAllRanges(); } catch (err) {}
    echoLine(line);
    const full = T.more ? T.more + '\n' + line : line;
    if (bashNeedsMore(full)) { T.more = full; T.hi = T.hist.length; drawPrompt(); return; }
    T.more = '';
    row.style.display = 'none';
    T.busy = true; T.cancel = false;
    term.focus();
    try { await runBashLine(T, full); } catch (err) { T.print(String(err.message || err), 'err'); T.lastExit = 1; }
    if (T.cancel) T.lastExit = 130;
    T.busy = false;
    if (!T.closed) drawPrompt();
  };
  // Several pasted lines run one after the other, like in a real terminal.
  inp.addEventListener('paste', async e => {
    const txt = (e.clipboardData || window.clipboardData).getData('text').replace(/\r\n?/g, '\n');
    if (!txt.includes('\n') || T.pwResolve) return;
    e.preventDefault();
    const all = (inp.value.slice(0, inp.selectionStart) + txt + inp.value.slice(inp.selectionEnd)).split('\n');
    inp.value = '';
    T.typeAhead = all;
    while (T.typeAhead.length > 1 && !T.closed) { await T.runLine(T.typeAhead.shift()); if (T.cancel) T.typeAhead = ['']; }
    inp.value = T.typeAhead[0] || ''; T.typeAhead = null;
  });
  term.addEventListener('mouseup', () => { if (!hasSel() && !term.querySelector('.term-ov')) (T.busy && !T.pwResolve ? term : inp).focus(); });
  term.addEventListener('keydown', e => { onCtrlC(e); });

  inp.addEventListener('keydown', async e => {
    if (onCtrlC(e)) return;
    if (T.pwResolve) {
      if (e.key === 'Enter') { const v = inp.value; T.print(pr.textContent + (T.askSecret ? '' : v)); T.pwResolve(v); }
      else if (e.ctrlKey && lc(e.key) === 'd') { e.preventDefault(); if (inp.value === '') T.pwResolve(null); }
      return;
    }
    if (e.ctrlKey && lc(e.key) === 'd' && !T.busy && inp.value === '') { e.preventDefault(); T.more = ''; await T.runLine('exit'); return; }
    if (e.ctrlKey && lc(e.key) === 'u' && !T.busy) { e.preventDefault(); inp.value = inp.value.slice(inp.selectionStart); inp.setSelectionRange(0, 0); return; }
    if (e.ctrlKey && lc(e.key) === 'r' && !T.busy) { e.preventDefault(); const q = inp.value; for (let i = T.hi - 1; i >= 0; i--) if (T.hist[i].includes(q)) { T.hi = i; inp.value = T.hist[i]; break; } return; }
    if (e.key === 'l' && e.ctrlKey && !T.busy) { e.preventDefault(); T.clear(); return; }
    if (e.key === 'ArrowUp' && !T.busy) { e.preventDefault(); if (T.hist.length) { T.hi = Math.max(0, T.hi - 1); inp.value = T.hist[T.hi] || ''; } return; }
    if (e.key === 'ArrowDown' && !T.busy) { e.preventDefault(); T.hi = Math.min(T.hist.length, T.hi + 1); inp.value = T.hist[T.hi] || ''; return; }
    if (e.key === 'Tab' && !T.busy) { e.preventDefault(); bashTabComplete(T, inp); return; }
    if (e.key !== 'Enter' || T.busy) return;

    const line = inp.value; inp.value = '';
    await T.runLine(line);
  });

  drawPrompt();
  return T;
}

// Puts text with ANSI color codes (ESC[...m) into an element
function ansiInto(el, text, cls) {
  let c = cls || '';
  for (const part of String(text).split(/(\x1b\[[\d;]*[A-Za-z])/)) {
    const m = part.match(/^\x1b\[([\d;]*)([A-Za-z])$/);
    if (!m) { if (part) el.appendChild(c ? h('span', { class: c }, part) : document.createTextNode(part)); continue; }
    if (m[2] !== 'm') continue;
    const set = new Set(c.split(' ').filter(x => x.startsWith('sg')));
    for (const k of (m[1] || '0').split(';').map(Number)) {
      if (k === 0) set.clear();
      else { if (k >= 30 && k < 40 || k >= 90) for (const x of [...set]) if (/^sg(3|9)\d/.test(x)) set.delete(x); if (k !== 39 && k !== 49) set.add('sg' + k); }
    }
    c = [...set].join(' ') || cls || '';
  }
}

function openTerminal(c) {
  const win = openWin({ title: `${c.user}@${ST.hostname}: ~`, icon: 'terminal', app: 'terminal', proc: c.pid, w: 860, h: 500, dark: true, minW: 420, minH: 260 });
  const T = attachTerminalUI(win.body, {
    user: c.user, cwd: c.cwd, pid: c.pid,
    onPrompt: ctx => win.setTitle(`${ctx.user}@${ST.hostname}: ${ctx.cwd}`),
    onExit: () => win.close(),
  });
  attachTermFontBar(win, T.termEl);
  const docKey = e => {
    if (WM.active !== win || win.closed || win.min || win.blockedBy) return;
    const ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && !win.el.contains(ae)) return;
    T._handleCtrlC(e);
  };
  document.addEventListener('keydown', docKey);
  win.subs.push(() => {
    T.closed = true; T.cancel = true;
    for (const w of (T._wakers || []).splice(0)) w();
    document.removeEventListener('keydown', docKey);
  });
  if (c.args) setTimeout(() => { T.runLine(c.args); }, 50);
  return win;
}

function bashTabComplete(T, inp) {
  const v = inp.value, sp = v.lastIndexOf(' ');
  const head = v.slice(0, sp + 1), part = v.slice(sp + 1);
  if (sp < 0 && !part.includes('/')) {
    const names = uniq([...Object.keys(CMDS), ...Object.keys(BASH_BUILTINS), ...Object.keys(T.aliases), ...Object.keys(T.fn || {})]).filter(n => n.startsWith(part)).sort();
    if (names.length === 1) inp.value = names[0] + ' ';
    else if (names.length > 1) T.print(T.promptText() + v + '\n' + names.join('  '));
    return;
  }
  const dirPart = part.includes('/') ? part.slice(0, part.lastIndexOf('/') + 1) : '';
  const prefix = part.slice(dirPart.length);
  const base = normPath(dirPart || '.', T.cwd, T.user);
  try {
    const kids = fsList(base, T.tok(), true).filter(n => n.n.startsWith(prefix));
    if (kids.length === 1) {
      const n = kids[0];
      inp.value = head + dirPart + n.n + (n.t === 'd' ? '/' : ' ');
    } else if (kids.length > 1) {
      T.print(T.promptText() + v + '\n' + kids.map(k => k.n + (k.t === 'd' ? '/' : '')).join('  '));
    }
  } catch (e) {}
}

// ---------- Interactive terminal overlays (nano / vi / less / man) ----------
function openTermEditor(T, mode, path) {
  if (!T.termEl) return;
  const abs = path ? normPath(path, T.cwd, T.user) : null;
  let initial = '';
  if (abs && getNode(abs)) {
    try { initial = fsRead(abs, T.tok()); } catch (e) { T.print(`${mode}: ${e.message}`, 'err'); T.lastExit = 1; return Promise.resolve(); }
  }
  return new Promise(res => {
    const ov = h('div', { class: 'term-ov' });
    const ta = h('textarea', { spellcheck: 'false', value: initial });
    const msg = h('span', { class: 'term-ov-msg' });
    let curPath = abs;
    const save = () => {
      if (!curPath) { msg.textContent = 'No filename specified'; return false; }
      try { fsWrite(curPath, ta.value, T.tok()); msg.textContent = `[ Wrote ${ta.value.split('\n').length} lines to ${curPath} ]`; return true; }
      catch (e) { msg.textContent = e.message; return false; }
    };
    const close = () => { ov.remove(); const inp = T.termEl.querySelector('.inrow input'); if (inp) inp.focus(); res(); };
    if (mode === 'nano') {
      ov.append(
        h('div', { class: 'term-ov-top' }, h('span', null, '  GNU nano 7.2'), h('span', null, curPath || 'New Buffer'), h('span', null, '')),
        ta,
        h('div', { class: 'term-ov-bar' },
          h('button', { onclick: save }, '^O Write Out'),
          h('button', { onclick: () => { if (save()) close(); } }, 'Save & Exit'),
          h('button', { onclick: close }, '^X Exit'),
          msg));
      ta.addEventListener('keydown', e => {
        if (e.ctrlKey && lc(e.key) === 'o') { e.preventDefault(); save(); }
        if (e.ctrlKey && lc(e.key) === 'x') { e.preventDefault(); close(); }
      });
    } else {
      const cmdInp = h('input', { placeholder: ':w (save)   :q (quit)   :wq (save & quit)   :q! (force quit)' });
      ov.append(
        h('div', { class: 'term-ov-top' }, h('span', null, 'VIM - Vi IMproved'), h('span', null, curPath || '[No Name]'), h('span', null, 'Esc -> command')),
        ta,
        h('div', { class: 'term-ov-bar' }, cmdInp,
          h('button', { onclick: () => { if (save()) close(); } }, ':wq'),
          h('button', { onclick: close }, ':q!'),
          msg));
      ta.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); cmdInp.focus(); } });
      cmdInp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          const c = cmdInp.value.trim(); cmdInp.value = '';
          if (c === ':w') save();
          else if (c === ':q' || c === ':q!') close();
          else if (c === ':wq' || c === ':x') { if (save()) close(); }
          else msg.textContent = `Not an editor command: ${c}`;
        }
      });
    }
    T.termEl.appendChild(ov);
    setTimeout(() => ta.focus(), 20);
  });
}

function openTermPager(T, title, text) {
  if (!T.termEl) { T.print(text); return Promise.resolve(); }
  return new Promise(res => {
    const ov = h('div', { class: 'term-ov', tabindex: 0 });
    const pre = h('div', { class: 'term-ov-pre' }, text);
    const close = () => { ov.remove(); const inp = T.termEl.querySelector('.inrow input'); if (inp) inp.focus(); res(); };
    ov.append(
      h('div', { class: 'term-ov-top' }, h('span', null, title), h('span', null, 'Press q to quit')),
      pre,
      h('div', { class: 'term-ov-bar' }, h('button', { onclick: close }, 'Quit (q)')));
    ov.addEventListener('keydown', e => { if (lc(e.key) === 'q' || e.key === 'Escape') { e.preventDefault(); close(); } });
    T.termEl.appendChild(ov);
    setTimeout(() => ov.focus(), 20);
  });
}
