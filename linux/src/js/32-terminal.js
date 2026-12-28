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

  T.print = (s, cls) => {
    const lines = String(s).split('\n');
    for (const line of lines) term.insertBefore(h('div', { class: 'ln' + (cls ? ' ' + cls : '') }, line), row);
    while (term.children.length > 3500) term.removeChild(term.firstChild);
    term.scrollTop = term.scrollHeight;
  };
  T.clear = () => { while (term.firstChild !== row) term.removeChild(term.firstChild); };
  T.promptText = () => {
    const u = userByName(T.user);
    const home = (u && u.home) || '/home/' + T.user;
    const p = T.cwd === home ? '~' : T.cwd.startsWith(home + '/') ? '~' + T.cwd.slice(home.length) : T.cwd;
    return `${T.user}@${ST.hostname}:${p}${T.user === 'root' ? '#' : '$'} `;
  };
  function drawPrompt() {
    clear(pr);
    const u = userByName(T.user);
    const home = (u && u.home) || '/home/' + T.user;
    const p = T.cwd === home ? '~' : T.cwd.startsWith(home + '/') ? '~' + T.cwd.slice(home.length) : T.cwd;
    pr.append(
      h('span', { class: T.user === 'root' ? 'pr-root' : 'pu' }, `${T.user}@${ST.hostname}`),
      ':',
      h('span', { class: 'pp' }, p),
      T.user === 'root' ? '# ' : '$ ');
    row.style.display = '';
    term.scrollTop = term.scrollHeight;
    inp.focus();
    if (opts.onPrompt) opts.onPrompt(T);
  }
  T.askPassword = (label) => new Promise(res => {
    const prevType = inp.type;
    const prevDisp = row.style.display;
    clear(pr);
    pr.textContent = label;
    inp.type = 'password';
    inp.value = '';
    row.style.display = '';
    inp.focus();
    T.pwResolve = val => {
      T.pwResolve = null;
      inp.type = prevType;
      inp.value = '';
      row.style.display = prevDisp;
      res(val);
    };
  });

  if (opts.banner) T.print(opts.banner, 'muted');
  T.interrupt = () => {
    if (term.querySelector('.term-ov')) return;
    if (T.pwResolve) { T.print(pr.textContent + '^C'); T.pwResolve(null); return; }
    if (T.busy) {
      if (T.cancel) return;
      T.cancel = true;
      T.lastExit = 130;
      T.print('^C');
      for (const w of (T._wakers || []).splice(0)) w();
      return;
    }
    T.print(T.promptText() + inp.value + '^C');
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
    T.print(T.promptText() + line);
    row.style.display = 'none';
    T.busy = true; T.cancel = false;
    term.focus();
    try { await runBashLine(T, line); } catch (err) { T.print(String(err.message || err), 'err'); T.lastExit = 1; }
    if (T.cancel) T.lastExit = 130;
    T.busy = false;
    if (!T.closed) drawPrompt();
  };
  term.addEventListener('mouseup', () => { if (!hasSel() && !term.querySelector('.term-ov')) (T.busy && !T.pwResolve ? term : inp).focus(); });
  term.addEventListener('keydown', e => { onCtrlC(e); });

  inp.addEventListener('keydown', async e => {
    if (onCtrlC(e)) return;
    if (T.pwResolve) {
      if (e.key === 'Enter') { const v = inp.value; T.print(pr.textContent); T.pwResolve(v); }
      return;
    }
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
    const names = uniq([...Object.keys(CMDS), ...Object.keys(T.aliases)]).filter(n => n.startsWith(part)).sort();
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

// ---------- Bash parser, pipeline, redirection & execution ----------
function splitBashTop(s, ops) {
  const out = []; let cur = '', q = null, escNext = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escNext) { cur += ch; escNext = false; continue; }
    if (ch === '\\' && q !== "'") { cur += ch; escNext = true; continue; }
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '#') { if (i === 0 || /\s/.test(s[i - 1])) break; }
    let matched = null;
    for (const op of ops) if (s.startsWith(op, i)) { matched = op; break; }
    if (matched) { out.push({ text: cur, op: matched }); cur = ''; i += matched.length - 1; continue; }
    cur += ch;
  }
  out.push({ text: cur, op: null });
  return out;
}

function tokenizeBash(str, T) {
  const words = []; let segs = [], cur = '', hasWord = false, q = null, escNext = false;
  const expandVars = s => s.replace(/\$([A-Za-z_][A-Za-z0-9_]*|\?|\$)/g, (_, v) => {
    if (v === '?') return String(T.lastExit);
    if (v === '$') return String(T.pid || 2100);
    if (v === 'PWD') return T.cwd;
    return T.env[v] != null ? T.env[v] : '';
  });
  const pushSeg = (txt, kind) => { if (txt) segs.push({ txt, kind }); cur = ''; };
  const finishWord = () => {
    if (!hasWord) return;
    if (q) pushSeg(cur, q === "'" ? 'single' : 'double');
    else pushSeg(cur, 'unquoted');
    words.push(segs);
    segs = []; cur = ''; hasWord = false; q = null;
  };
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escNext) { cur += ch; hasWord = true; escNext = false; continue; }
    if (ch === '\\' && q !== "'") { escNext = true; hasWord = true; continue; }
    if (q) {
      if (ch === q) {
        pushSeg(cur, q === "'" ? 'single' : 'double');
        q = null;
      } else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (cur) pushSeg(cur, 'unquoted');
      q = ch; hasWord = true; continue;
    }
    if (/\s/.test(ch)) { finishWord(); continue; }
    cur += ch; hasWord = true;
  }
  finishWord();

  const final = [];
  for (const wSegs of words) {
    const hasQuoted = wSegs.some(s => s.kind !== 'unquoted');
    let w = wSegs.map(s => s.kind === 'single' ? s.txt : expandVars(s.txt)).join('');
    if (!hasQuoted && (w === '~' || w.startsWith('~/'))) w = expandTilde(w, T.user);
    if (!hasQuoted && /[*?]/.test(w)) {
      const dirPart = w.includes('/') ? w.slice(0, w.lastIndexOf('/') + 1) : '';
      const pat = w.slice(dirPart.length);
      const base = normPath(dirPart || '.', T.cwd, T.user);
      const re = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
      try {
        const matches = fsList(base, T.tok(), pat.startsWith('.')).filter(n => re.test(n.n)).map(n => dirPart + n.n);
        if (matches.length) { final.push(...matches); continue; }
      } catch (e) {}
    }
    final.push(w);
  }
  return final;
}

function makeBashIo(T, capture) {
  const io = {
    lines: [],
    errLines: [],
    print: s => { if (capture) io.lines.push(...String(s).split('\n')); else T.print(s); },
    err: s => { if (capture) io.errLines.push(...String(s).split('\n')); else T.print(s, 'err'); },
    sleep: ms => new Promise(res => {
      if (T.cancel || T.closed) return res(false);
      const wakers = (T._wakers = T._wakers || []);
      const done = ok => {
        clearTimeout(tid);
        const idx = wakers.indexOf(wake);
        if (idx >= 0) wakers.splice(idx, 1);
        res(ok);
      };
      const wake = () => done(false);
      const tid = setTimeout(() => done(!T.cancel && !T.closed), ms);
      wakers.push(wake);
    }),
    get cancelled() { return T.cancel; },
  };
  return io;
}

async function runBashLine(T, rawLine) {
  let line = String(rawLine || '').trim();
  if (!line || line.startsWith('#')) return;
  if (line === '!!') {
    if (!T.hist.length) { T.print('bash: !!: event not found', 'err'); T.lastExit = 1; return; }
    line = T.hist[T.hist.length - 1];
    T.print(line);
  } else if (/^!\d+$/.test(line)) {
    const idx = +line.slice(1) - 1;
    if (!T.hist[idx]) { T.print(`bash: ${line}: event not found`, 'err'); T.lastExit = 1; return; }
    line = T.hist[idx];
    T.print(line);
  }
  // Persist history
  if (rawLine.trim() && !rawLine.startsWith(' ')) {
    T.hist.push(line); T.hi = T.hist.length;
    try {
      const u = userByName(T.user);
      if (u && getNode(u.home)) fsWrite(u.home + '/.bash_history', T.hist.slice(-500).join('\n') + '\n', T.tok());
    } catch (e) {}
  }

  const seq = splitBashTop(line, ['&&', '||', ';']);
  let prevOp = null;
  for (const part of seq) {
    const cmdText = part.text.trim();
    if (prevOp === '&&' && T.lastExit !== 0) { prevOp = part.op; continue; }
    if (prevOp === '||' && T.lastExit === 0) { prevOp = part.op; continue; }
    if (cmdText) await runPipeline(T, cmdText);
    prevOp = part.op;
    if (T.closed || T.cancel) break;
  }
}

async function runPipeline(T, line) {
  // Handle output redirections at the end of a pipeline: >> file, > file, 2>/dev/null, 2>&1
  let redir = null, errNull = false, errToOut = false;
  if (/\s+2>&1\s*$/.test(line)) { errToOut = true; line = line.replace(/\s+2>&1\s*$/, ''); }
  if (/\s+2>\s*\/dev\/null\s*$/.test(line)) { errNull = true; line = line.replace(/\s+2>\s*\/dev\/null\s*$/, ''); }
  const rm = line.match(/^(.*?)\s*(>>|>)\s*("[^"]+"|'[^']+'|\S+)\s*$/);
  if (rm) {
    line = rm[1];
    redir = { append: rm[2] === '>>', path: rm[3].replace(/^["']|["']$/g, '') };
  }
  const stages = splitBashTop(line, ['|']).map(x => x.text.trim()).filter(Boolean);
  let stdinLines = null;
  for (let i = 0; i < stages.length; i++) {
    const last = i === stages.length - 1;
    const capture = !last || !!redir;
    const io = makeBashIo(T, capture);
    if (errNull) io.err = () => {};
    if (errToOut) io.err = io.print;
    await execSimpleCmd(T, stages[i], io, stdinLines);
    stdinLines = io.lines;
    if (capture && io.errLines.length && !errNull) {
      if (errToOut) stdinLines.push(...io.errLines);
      else for (const el of io.errLines) T.print(el, 'err');
    }
    if (T.cancel || T.closed) return;
  }
  if (redir) {
    if (redir.path === '/dev/null') return;
    const target = normPath(redir.path, T.cwd, T.user);
    const content = stdinLines.join('\n') + (stdinLines.length ? '\n' : '');
    try {
      if (redir.append) fsAppend(target, content, T.tok());
      else fsWrite(target, content, T.tok());
    } catch (e) { T.print(`bash: ${redir.path}: ${e.message}`, 'err'); T.lastExit = 1; }
  }
}

async function execSimpleCmd(T, raw, io, stdin) {
  let toks = tokenizeBash(raw, T);
  if (!toks.length) return;
  // Inline VAR=VAL assignments
  while (toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[0])) {
    const eq = toks[0].indexOf('=');
    const k = toks[0].slice(0, eq), v = toks[0].slice(eq + 1);
    if (toks.length === 1) { T.env[k] = v; T.lastExit = 0; return; }
    toks.shift();
  }
  // Alias expansion
  if (T.aliases[toks[0]]) {
    const al = tokenizeBash(T.aliases[toks[0]], T);
    toks = al.concat(toks.slice(1));
  }
  const cmd = toks[0], args = toks.slice(1);
  if (CMDS[cmd]) {
    const binPath = ['/usr/bin/' + cmd, '/usr/sbin/' + cmd].find(p => getNode(p));
    if (binPath && typeof auditLogExec === 'function') {
      auditLogExec({ pid: newPid(), ppid: T.pid || 1, user: T.user, name: cmd, path: binPath, cmd: [binPath, ...args].join(' ') });
    }
    const code = await CMDS[cmd](T, args, io, stdin);
    T.lastExit = code === undefined ? 0 : code;
    return;
  }
  // Path execution: ./script.sh or /usr/bin/ls
  if (cmd.includes('/')) {
    const abs = normPath(cmd, T.cwd, T.user);
    const n = getNode(abs);
    if (!n) { io.err(`bash: ${cmd}: No such file or directory`); T.lastExit = 127; return; }
    if (n.t === 'd') { io.err(`bash: ${cmd}: Is a directory`); T.lastExit = 126; return; }
    if (!(n.mode & 0o111)) { io.err(`bash: ${cmd}: Permission denied`); T.lastExit = 126; return; }
    const base = baseName(abs);
    if (n.bin && CMDS[base]) {
      const code = await CMDS[base](T, args, io, stdin);
      T.lastExit = code === undefined ? 0 : code;
      return;
    }
    if (n.text != null) {
      const p = spawnProc({ name: base, path: abs, cmd: [abs, ...args].join(' '), user: T.user, ppid: T.pid || 1, tty: T.tty, kind: 'bg' });
      for (const ln of n.text.split(/\r?\n/)) {
        const s = ln.trim();
        if (!s || s.startsWith('#')) continue;
        await runBashLine(T, s);
      }
      killProc(p.pid, 15);
      return;
    }
  }
  io.err(`${cmd}: command not found`);
  T.lastExit = 127;
}
