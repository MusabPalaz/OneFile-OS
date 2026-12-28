// ---------- Text and file tools: ls, cat, head, tail, grep, awk, sed, cut, sort, find, xargs, diff, jq ... ----------
const emit = (io, s) => { if (s === '') return; if (s.endsWith('\n')) io.print(s.slice(0, -1)); else io.print(s, true); };
const why = e => e.message.split(': ').pop();
const gsize = b => { // size like ls -h: 4.0K, 471K, 5.8G
  if (b < 1024) return String(b); let i = -1; do { b /= 1024; i++; } while (b >= 1024 && i < 3);
  return (b < 10 ? (Math.ceil(b * 10 - 1e-6) / 10).toFixed(1) : String(Math.ceil(b - 1e-6))) + 'KMGT'[i];
};
const sgr = (code, s) => s === '' ? '' : `\x1b[${code}m${s}\x1b[0m`;

// Reads the named files, the pipe, or the keyboard (until Ctrl+D). Returns { text, rc, parts }.
async function readFiles(T, files, stdin, io, cmd) {
  const parts = []; let rc = 0;
  const pipe = async () => {
    if (!stdin && T.askLine && io.tty !== undefined && !T.job) { stdin = []; for (;;) { const l = await T.askLine(''); if (l == null) break; stdin.push(l); } }
    return stdin && stdin.length ? stdin.join('\n') + '\n' : '';
  };
  if (!files.length) parts.push({ name: '-', text: await pipe() });
  for (const f of files) {
    if (f === '-') { parts.push({ name: '-', text: await pipe() }); continue; }
    try { parts.push({ name: f, text: fsRead(normPath(f, T.cwd, T.user), T.tok()) }); }
    catch (e) { io.err(`${cmd}: ${f}: ${why(e)}`); rc = 1; }
  }
  return { text: parts.map(p => p.text).join(''), rc, parts };
}
const linesOf = txt => txt === '' ? [] : txt.replace(/\n$/, '').split('\n');

// POSIX basic (ext = false) or extended regular expression to JavaScript source
function posixRe(p, ext) {
  let r = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '[') {
      let e = i + 1; if (p[e] === '^') e++; if (p[e] === ']') e++;
      while (e < p.length && p[e] !== ']') { if (p[e] === '[' && ':.='.includes(p[e + 1])) { const k = p.indexOf(p[e + 1] + ']', e + 2); e = k < 0 ? p.length : k + 2; } else e++; }
      if (e >= p.length) throw new Error('Unmatched [, [^, [:, [., or [=');
      let b = p.slice(i + 1, e), neg = ''; if (b[0] === '^') { neg = '^'; b = b.slice(1); }
      b = b.replace(/\\(?![dswnt])/g, '\\\\').replace(/^\]/, '\\]').replace(/\[:(\w+):\]/g, (_, c) => ({ digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f' })[c] || '').replace(/\[/g, '\\[');
      r += '[' + neg + b + ']'; i = e; continue;
    }
    if (ch === '\\') {
      const n = p[++i]; if (n === undefined) throw new Error('Trailing backslash');
      if (n === '<' || n === '>') r += '\\b';
      else if ('(){}|+?'.includes(n)) r += ext ? '\\' + n : n;
      else if (/[A-Za-z0-9]/.test(n)) r += /[wWsSdDbBnt1-9]/.test(n) ? '\\' + n : n;
      else r += '\\' + n;
      continue;
    }
    if (!ext && '(){}|+?'.includes(ch)) { r += '\\' + ch; continue; }
    if (ext && ch === '{' && !/^\{\d*,?\d*\}/.test(p.slice(i))) { r += '\\{'; continue; }
    if (ch === '*' && (r === '' || r === '^')) { r += '\\*'; continue; }
    r += ch === '/' ? '\\/' : ch;
  }
  return r;
}

// ===== output =====
const escSeq = s => s.replace(/\\(x[0-9a-fA-F]{1,2}|0?[0-7]{1,3}|[abefnrtv\\])/g, (_, c) => c[0] === 'x' ? String.fromCharCode(parseInt(c.slice(1), 16)) : /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ a: '', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\' })[c]);
CMDS.echo = (T, a, io) => {
  let nl = true, ex = false, i = 0;
  for (; i < a.length && /^-[neE]+$/.test(a[i]); i++) { if (a[i].includes('n')) nl = false; if (a[i].includes('e')) ex = true; if (a[i].includes('E')) ex = false; }
  let s = a.slice(i).join(' '); if (ex) s = escSeq(s);
  if (nl) io.print(s); else if (s) emit(io, s);
};
function sprintf(fmt, args) { // one pass; returns [text, number of arguments used]
  let used = 0;
  const s = fmt.replace(/%(?:%|([-+ 0#]*)(\*|\d+)?(?:\.(\d+))?([sdiufeEgxXocbq]))/g, (all, fl, w, pr, c) => {
    if (all === '%%') return '%';
    fl = fl || ''; if (w === '*') w = args[used++];
    const v = args[used++]; let o;
    const n = v == null || v === '' ? 0 : /^['"]/.test(v) ? v.charCodeAt(1) : Number(v);
    switch (c) {
      case 's': o = v == null ? '' : String(v); if (pr !== undefined) o = o.slice(0, +pr); break;
      case 'b': o = escSeq(String(v ?? '')); break;
      case 'q': o = `'${v ?? ''}'`; break;
      case 'c': o = typeof v === 'number' ? String.fromCharCode(v) : String(v ?? '').slice(0, 1); break;
      case 'd': case 'i': case 'u': o = String(Math.trunc(n) || 0); break;
      case 'x': case 'X': case 'o': o = (Math.trunc(n) || 0).toString(c === 'o' ? 8 : 16); if (c === 'X') o = o.toUpperCase(); if (fl.includes('#')) o = (c === 'o' ? '0' : '0' + c) + o; break;
      case 'f': o = (n || 0).toFixed(pr === undefined ? 6 : +pr); break;
      case 'e': case 'E': o = (n || 0).toExponential(pr === undefined ? 6 : +pr).replace(/e([+-])(\d)$/, 'e$10$2'); break;
      default: o = String(+(n || 0).toPrecision(pr === undefined ? 6 : +pr || 1));
    }
    if ('diufeEg'.includes(c) && fl.includes('+') && n >= 0) o = '+' + o;
    if (w) { w = +w; o = fl.includes('-') ? o.padEnd(w) : fl.includes('0') && !'scbq'.includes(c) ? (o[0] === '-' ? '-' + o.slice(1).padStart(w - 1, '0') : o.padStart(w, '0')) : o.padStart(w); }
    return o;
  });
  return [s, used];
}
CMDS.printf = (T, a, io) => {
  if (!a.length) { io.err('printf: usage: printf [-v var] format [arguments]'); return 2; }
  let v = null; if (a[0] === '-v') { v = a[1]; a = a.slice(2); }
  const fmt = escSeq(a[0]); let rest = a.slice(1), out = '';
  do { const [s, n] = sprintf(fmt, rest); out += s; if (!n) break; rest = rest.slice(n); } while (rest.length);
  if (v) bashSet(T, v, out); else emit(io, out);
};
CMDS.seq = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a.map(x => /^-\d/.test(x) ? '\0' + x : x), ['s', 'f']);
  const n = pos.map(x => +x.replace('\0', '')); const [f, st, l] = n.length === 1 ? [1, 1, n[0]] : n.length === 2 ? [n[0], 1, n[1]] : n;
  if (!n.length || n.some(isNaN) || !st) { io.err('seq: missing operand'); return 1; }
  const out = [], dec = Math.max(...pos.map(x => (x.split('.')[1] || '').length));
  for (let i = 0; i < 100000; i++) { const v = f + i * st; if (st > 0 ? v > l + 1e-9 : v < l - 1e-9) break; out.push(v.toFixed(dec)); }
  const w = flags.has('w') ? Math.max(...out.map(x => x.length)) : 0;
  if (out.length) io.print(out.map(x => x.padStart(w, '0')).join(opts.s === undefined ? '\n' : opts.s));
};
CMDS.yes = async (T, a, io) => { for (let i = 0; !io.cancelled && i < 2000; i++) { io.print(a.join(' ') || 'y'); if (io.tty && !(await io.sleep(15))) break; } };
CMDS.expr = async (T, a, io) => {
  try {
    if (a[0] === 'length') { io.print(String((a[1] || '').length)); return 0; }
    if (a[1] === ':') { const m = a[0].match(new RegExp('^' + posixRe(a[2] || '', false))); io.print(m ? (m[1] !== undefined ? m[1] : String(m[0].length)) : '0'); return m ? 0 : 1; }
    if (a.some(x => x !== '' && !/^(-?\d+|[-+*/%()<>=|&]|[<>!]=)$/.test(x))) { if (a.length === 3 && ['=', '!='].includes(a[1])) { const v = +((a[0] === a[2]) === (a[1] === '=')); io.print(String(v)); return v ? 0 : 1; } io.err(a.length > 1 ? 'expr: non-integer argument' : 'expr: syntax error'); if (a.length === 1) { io.print(a[0]); return 0; } return 2; }
    const v = await bashArith(T, a.map(x => x === '=' ? '==' : x).join(' ')); io.print(String(v)); return v ? 0 : 1;
  } catch (e) { io.err('expr: syntax error'); return 2; }
};
function calc(src) { // floating point calculator used by bc and python3
  const tk = src.match(/\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+|\*\*|\/\/|[-+*/%^()]/g) || []; let i = 0;
  if (tk.join('') !== src.replace(/\s+/g, '')) throw new Error('syntax error');
  const prim = () => { const t = tk[i++]; if (t === '(') { const v = add_(); if (tk[i++] !== ')') throw new Error('syntax error'); return v; } if (t === '-') return -pow(); if (t === '+') return pow(); if (t === undefined || isNaN(+t)) throw new Error('syntax error'); return +t; };
  const pow = () => { const v = prim(); if (tk[i] === '**' || tk[i] === '^') { i++; return v ** pow(); } return v; };
  const mul = () => { let v = pow(); while (['*', '/', '%', '//'].includes(tk[i])) { const o = tk[i++], w = pow(); if (o !== '*' && !w) throw new Error('division by zero'); v = o === '*' ? v * w : o === '/' ? v / w : o === '//' ? Math.floor(v / w) : ((v % w) + w) % w; } return v; };
  const add_ = () => { let v = mul(); while (tk[i] === '+' || tk[i] === '-') v = tk[i++] === '+' ? v + mul() : v - mul(); return v; };
  const v = add_(); if (i < tk.length) throw new Error('syntax error'); return v;
}
CMDS.bc = async (T, a, io, stdin) => {
  let scale = a.includes('-l') ? 20 : 0;
  for (const l of linesOf((await readFiles(T, [], stdin, io, 'bc')).text)) for (const s of l.split(';').map(x => x.trim()).filter(Boolean)) {
    const m = s.match(/^scale\s*=\s*(\d+)$/); if (m) { scale = +m[1]; continue; }
    try { const v = calc(s), k = 10 ** scale; const int = !s.includes('/') && Number.isFinite(v); io.print(int ? String(+v.toFixed(10)) : scale ? (Math.trunc(v * k) / k).toFixed(scale).replace(/^(-?)0\./, '$1.') : String(Math.trunc(v))); }
    catch (e) { io.err(`(standard_in) 1: ${e.message}`); }
  }
};

// ===== files =====
const LS_ARC = /\.(tar|tgz|gz|zip|xz|bz2|7z|deb|rpm|jar)$/i, LS_IMG = /\.(jpe?g|png|gif|svg|bmp|webp|mp4|mkv|avi|mov)$/i, LS_AUD = /\.(mp3|wav|flac|ogg|m4a)$/i;
function lsColor(n, txt) {
  const m = n.mode !== undefined ? n.mode : (n.t === 'd' ? 0o755 : 0o644);
  if (n.t === 'd') return sgr((m & 0o1002) === 0o1002 ? '30;42' : m & 0o002 ? '34;42' : '1;34', txt);
  if (n.t === 'l') return sgr('1;36', txt);
  if (n.dev) return sgr('1;33;40', txt);
  if (m & 0o4000) return sgr('37;41', txt); if (m & 0o2000) return sgr('30;43', txt);
  if (m & 0o111) return sgr('1;32', txt);
  if (LS_ARC.test(n.n)) return sgr('1;31', txt); if (LS_IMG.test(n.n)) return sgr('1;35', txt); if (LS_AUD.test(n.n)) return sgr('36', txt);
  return txt;
}
const nodeSize = n => n.t === 'd' ? 4096 : n.t === 'l' ? n.target.length : fileSize(n);
const nodeLinks = n => n.t === 'd' ? 2 + Object.values(n.c || {}).filter(x => x.t === 'd').length : 1;
const nodeBlocks = n => n.t === 'l' || n.dev ? 0 : Math.ceil(nodeSize(n) / 4096) * 4;
const inode = n => 131072 + (parseInt(md5(new TextEncoder().encode(n.n + (n.ct || 0))).slice(0, 6), 16) % 900000);
const lsTime = t => Date.now() - t > 182 * DAY ? fmtDT(t, 'ls').slice(0, 6) + '  ' + localParts(t).y : fmtDT(t, 'ls');
CMDS.ls = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a);
  const F = f => flags.has(f), col = io.tty && opts.color !== 'never' || opts.color === 'always' || F('color');
  let rc = 0;
  const nm = (n, label) => { let s = label || n.n; if (io.tty && /[\s'"$&()]/.test(s)) s = s.includes("'") ? `"${s}"` : `'${s}'`; return s; };
  const tail_ = n => (F('F') ? n.t === 'd' ? '/' : n.t === 'l' ? '@' : (n.mode || 0) & 0o111 ? '*' : '' : F('p') && n.t === 'd' ? '/' : '');
  const show = (list, dir) => { // list: [node, label]
    if (F('t')) list.sort((x, y) => (y[0].mt || 0) - (x[0].mt || 0));
    else if (F('S')) list.sort((x, y) => nodeSize(y[0]) - nodeSize(x[0]));
    else list.sort((x, y) => (x[1] || x[0].n).replace(/^\./, '').localeCompare((y[1] || y[0].n).replace(/^\./, '')) || 0);
    if (F('r')) list.reverse();
    if (!F('l') && !F('n') && !F('o') && !F('g')) {
      const items = list.map(([n, l]) => { const s = nm(n, l), pre = F('i') ? inode(n) + ' ' : F('s') ? nodeBlocks(n) + ' ' : ''; return { len: [...pre + s + tail_(n)].length, s: pre + (col ? lsColor(n, s) : s) + tail_(n) }; });
      if (!items.length) return;
      if (F('1') || (!io.tty && !F('C'))) { io.print(items.map(x => x.s).join('\n')); return; }
      const W = T.cols ? T.cols() : 80; let rows = 1, wd = [];
      for (;; rows++) { wd = []; for (let i = 0; i < items.length; i += rows) wd.push(Math.max(...items.slice(i, i + rows).map(x => x.len)) + 2); if (wd.reduce((s, x) => s + x, 0) - 2 <= W || rows >= items.length) break; }
      for (let r = 0; r < rows; r++) { let l = ''; for (let c = 0; c < wd.length; c++) { const x = items[c * rows + r]; if (x) l += x.s + (items[(c + 1) * rows + r] ? ' '.repeat(wd[c] - x.len) : ''); } io.print(l); }
      return;
    }
    const sz = n => n.dev ? '1, 3' : F('h') ? gsize(nodeSize(n)) : String(nodeSize(n));
    const rows = list.map(([n, l]) => [F('i') ? inode(n) + ' ' : '', modeStr(n), String(nodeLinks(n)), F('n') ? String(n.uid || 0) : ownerName(n.uid), F('n') ? String(n.gid || 0) : groupName(n.gid), sz(n), lsTime(n.mt || SYS_DATE), n, nm(n, l)]);
    if (dir) io.print(`total ${F('h') ? gsize(list.reduce((s, x) => s + nodeBlocks(x[0]), 0) * 1024) : list.reduce((s, x) => s + nodeBlocks(x[0]), 0)}`);
    const w = i => Math.max(0, ...rows.map(r => r[i].length)), wl = w(2), wo = w(3), wg = w(4), ws = w(5);
    for (const r of rows) io.print(`${r[0]}${r[1]} ${r[2].padStart(wl)} ${F('g') ? '' : r[3].padEnd(wo) + ' '}${F('o') ? '' : r[4].padEnd(wg) + ' '}${r[5].padStart(ws)} ${r[6]} ${col ? lsColor(r[7], r[8]) : r[8]}${r[7].t === 'l' ? ' -> ' + r[7].target : tail_(r[7])}`);
  };
  const files = [], dirs = [];
  for (const t of pos.length ? pos : ['.']) {
    const p = normPath(t, T.cwd, T.user), long = F('l') || F('d');
    const w = walk(p, !(long && !t.endsWith('/'))) || walk(p, false);
    if (!w) { io.err(`ls: cannot access '${t}': No such file or directory`); rc = 2; continue; }
    if (w.node.t === 'd' && !F('d')) dirs.push([p, t]); else files.push([w.node, t]);
  }
  if (files.length) show(files, false);
  const many = pos.length > 1 || F('R'); let first = !files.length;
  const doDir = (p, label) => {
    let items;
    try { items = fsList(p, T.tok(), F('a') || F('A')); } catch (e) { io.err(`ls: cannot open directory '${label}': Permission denied`); rc = 2; return; }
    if (many) { if (!first) io.print(''); io.print(label + ':'); } first = false;
    const list = items.map(n => [n]);
    if (F('a')) { const me = getNode(p), up = getNode(parentPath(p)); if (me) list.push([me, '.']); if (up) list.push([up, '..']); }
    show(list, true);
    if (F('R')) for (const n of items) if (n.t === 'd') doDir(joinPath(p, n.n), (label === '/' ? '' : label) + '/' + n.n);
  };
  for (const [p, l] of dirs) doDir(p, l);
  return rc;
};
CMDS.dir = (T, a, io) => CMDS.ls(T, ['-C', ...a], io);
CMDS.cat = async (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a), r = await readFiles(T, pos, stdin, io, 'cat');
  if (!flags.size) { emit(io, r.text); return r.rc; }
  let n = 0, blank = false; const out = [];
  for (let l of linesOf(r.text)) {
    if (flags.has('s') && l === '' && blank) continue; blank = l === '';
    if (flags.has('T') || flags.has('A')) l = l.replace(/\t/g, '^I');
    if (flags.has('E') || flags.has('A')) l += '$';
    out.push((flags.has('b') ? l !== '' && l !== '$' : flags.has('n')) ? `${String(++n).padStart(6)}\t${l}` : l);
  }
  if (out.length) io.print(out.join('\n')); return r.rc;
};
CMDS.tac = async (T, a, io, stdin) => { const r = await readFiles(T, a, stdin, io, 'tac'), l = linesOf(r.text); if (l.length) io.print(l.reverse().join('\n')); return r.rc; };
CMDS.nl = (T, a, io, stdin) => CMDS.cat(T, [a.includes('-ba') ? '-n' : '-b', ...a.filter(x => x !== '-ba')], io, stdin);
CMDS.rev = async (T, a, io, stdin) => { const r = await readFiles(T, a, stdin, io, 'rev'); for (const l of linesOf(r.text)) io.print([...l].reverse().join('')); return r.rc; };
const numOpt = a => a.map(x => /^-\d+$/.test(x) ? '-n' + x.slice(1) : x);
CMDS.head = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(numOpt(a), ['n', 'c', 'lines', 'bytes']), r = await readFiles(T, pos, stdin, io, 'head');
  const n = +(opts.n ?? opts.lines ?? 10), c = opts.c ?? opts.bytes; let any = false;
  for (const p of r.parts) {
    if (pos.length > 1 && !flags.has('q')) io.print(`${any ? '\n' : ''}==> ${p.name} <==`); any = true;
    if (c !== undefined) { emit(io, p.text.slice(0, +c)); continue; }
    const l = linesOf(p.text).slice(0, n); if (l.length) io.print(l.join('\n'));
  }
  return r.rc;
};
CMDS.tail = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(numOpt(a), ['n', 'c', 'lines', 'bytes']), r = await readFiles(T, pos, stdin, io, 'tail');
  const N = String(opts.n ?? opts.lines ?? 10), c = opts.c ?? opts.bytes, len = new Map(); let last = null;
  const head_ = nm => { if (pos.length > 1 && !flags.has('q')) { io.print(`${last === null ? '' : '\n'}==> ${nm} <==`); last = nm; } };
  for (const p of r.parts) {
    head_(p.name); len.set(p.name, p.text.length);
    if (c !== undefined) { emit(io, String(c)[0] === '+' ? p.text.slice(+c - 1) : p.text.slice(-c)); continue; }
    const all = linesOf(p.text), l = N[0] === '+' ? all.slice(+N - 1) : +N === 0 ? [] : all.slice(-Math.abs(+N)); if (l.length) io.print(l.join('\n'));
  }
  if (!(flags.has('f') || flags.has('F') || flags.has('follow')) || !pos.length) return r.rc;
  while (await io.sleep(400)) for (const p of r.parts) {
    let cur; try { cur = fsRead(normPath(p.name, T.cwd, T.user), T.tok()); } catch (e) { continue; }
    const o = len.get(p.name); if (cur.length === o) continue;
    if (cur.length < o) io.err(`tail: ${p.name}: file truncated`);
    else { if (last !== null && last !== p.name) head_(p.name); io.print(cur.slice(o).replace(/\n$/, '')); }
    len.set(p.name, cur.length);
  }
  return 130;
};

// ===== create, copy, move, delete, rights =====
const absOf = (T, f) => normPath(f, T.cwd, T.user);
const askYes = async (T, q) => !T.askLine || /^y/i.test(await T.askLine(q) || '');
CMDS.touch = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['d', 't', 'r']); let rc = 0; const at = opts.d ? parseWhen(opts.d) : opts.r ? (getNode(absOf(T, opts.r)) || {}).mt : Date.now();
  if (!pos.length) { io.err('touch: missing file operand'); return 1; }
  if (at == null) { io.err(`touch: invalid date format '${opts.d}'`); return 1; }
  for (const f of pos) { const p = absOf(T, f), n = getNode(p); try { if (n) { assertAccess(n, T.tok(), 2, p); n.mt = at; fsChanged(); } else if (!flags.has('c')) fsWrite(p, '', T.tok(), { mode: 0o666 & ~(T.mask ?? 0o022) }).mt = at; } catch (e) { io.err(`touch: cannot touch '${f}': ${why(e)}`); rc = 1; } }
  return rc;
};
CMDS.mkdir = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['m']); let rc = 0; if (!pos.length) { io.err('mkdir: missing operand'); return 1; }
  for (const d of pos) { const p = absOf(T, d); try { if (getNode(p)) { if (flags.has('p')) continue; throw fsErr('EEXIST', p); } fsMkdir(p, T.tok(), flags.has('p')); const n = getNode(p); n.mode = opts.m ? parseMode(opts.m, 0o777) : 0o777 & ~(T.mask ?? 0o022); if (flags.has('v')) io.print(`mkdir: created directory '${d}'`); } catch (e) { io.err(`mkdir: cannot create directory '${d}': ${why(e)}`); rc = 1; } }
  return rc;
};
CMDS.rmdir = (T, a, io) => { let rc = 0; for (const d of a.filter(x => x[0] !== '-')) { const n = getNode(absOf(T, d)); try { if (n && n.t !== 'd') throw fsErr('ENOTDIR', d); fsRm(absOf(T, d), T.tok(), { rmdir: true }); } catch (e) { io.err(`rmdir: failed to remove '${d}': ${why(e)}`); rc = 1; } } return rc; };
for (const c of ['cp', 'mv']) CMDS[c] = async (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['t']), F = f => flags.has(f); let rc = 0; if (opts.t) pos.push(opts.t);
  if (pos.length < 2) { io.err(pos.length ? `${c}: missing destination file operand after '${pos[0]}'` : `${c}: missing file operand`); return 1; }
  const to = pos.pop(), dst = absOf(T, to), dn = getNode(dst); if (pos.length > 1 && !(dn && dn.t === 'd')) { io.err(`${c}: target '${to}': ${dn ? 'Not a directory' : 'No such file or directory'}`); return 1; }
  for (const s of pos) {
    const p = absOf(T, s), n = getNode(p, c === 'cp'), out = dn && dn.t === 'd' ? joinPath(dst, baseName(p)) : dst, show = dn && dn.t === 'd' ? to.replace(/\/$/, '') + '/' + baseName(p) : to;
    if (!n) { io.err(`${c}: cannot stat '${s}': No such file or directory`); rc = 1; continue; }
    if (c === 'cp' && n.t === 'd' && !F('r') && !F('R') && !F('a')) { io.err(`cp: -r not specified; omitting directory '${s}'`); rc = 1; continue; }
    if (p === out) { io.err(`${c}: '${s}' and '${show}' are the same file`); rc = 1; continue; }
    if (F('n') && getNode(out)) continue; if (F('i') && getNode(out) && !(await askYes(T, `${c}: overwrite '${show}'? `))) continue;
    try { const { mt, mode, uid, gid } = n; if (c === 'cp') { fsCp(p, dst, T.tok(), { recursive: true }); const q = getNode(out); if (q && q.t === 'f') { if (F('p') || F('a')) { q.mt = mt; if (T.tok().root) { q.uid = uid; q.gid = gid; } } else q.mode = (mode ?? 0o644) & 0o777 & ~(T.mask ?? 0o022); } } else fsMv(p, dst, T.tok()); if (F('v')) io.print(c === 'cp' ? `'${s}' -> '${show}'` : `renamed '${s}' -> '${show}'`); }
    catch (e) { io.err(c === 'cp' ? `cp: cannot create regular file '${show}': ${why(e)}` : `mv: cannot move '${s}' to '${show}': ${why(e)}`); rc = 1; }
  }
  return rc;
};
CMDS.rm = async (T, a, io) => {
  const { flags, pos } = parseFlags(a), F = f => flags.has(f), rec = F('r') || F('R') || F('recursive'); let rc = 0; if (!pos.length && !F('f')) { io.err('rm: missing operand'); return 1; }
  for (const f of pos) {
    const p = absOf(T, f), n = getNode(p, false); if (p === '/' && rec && !F('no-preserve-root')) { io.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe"); rc = 1; continue; }
    if (!n) { if (!F('f')) { io.err(`rm: cannot remove '${f}': No such file or directory`); rc = 1; } continue; } if (n.t === 'd' && !rec && !F('d')) { io.err(`rm: cannot remove '${f}': Is a directory`); rc = 1; continue; }
    if (F('i') && !(await askYes(T, `rm: remove ${n.t === 'd' ? 'directory' : 'regular file'} '${f}'? `))) continue;
    try { fsRm(p, T.tok(), { recursive: rec, rmdir: F('d') }); if (F('v')) io.print(`removed '${f}'`); } catch (e) { io.err(`rm: cannot remove '${f}': ${why(e)}`); rc = 1; }
  }
  return rc;
};
CMDS.ln = (T, a, io) => {
  const { flags, pos } = parseFlags(a); if (!pos.length) { io.err('ln: missing file operand'); return 1; } const [t, l = baseName(t)] = pos; let p = absOf(T, l); const d = getNode(p); if (d && d.t === 'd') p = joinPath(p, baseName(t));
  try { if (flags.has('f') && getNode(p, false)) fsRm(p, T.tok()); if (flags.has('s')) fsSymlink(t, p, T.tok()); else { if (!getNode(absOf(T, t))) { io.err(`ln: failed to access '${t}': No such file or directory`); return 1; } if (getNode(p, false)) throw fsErr('EEXIST', l); fsCp(absOf(T, t), p, T.tok()); } }
  catch (e) { io.err(`ln: failed to create ${flags.has('s') ? 'symbolic' : 'hard'} link '${l}': ${why(e)}`); return 1; }
};
CMDS.chmod = (T, a, io) => {
  const rec = a.some(x => /^-R$|^-[vc]*R|^--recursive$/.test(x)), v = a.some(x => /^-R?v/.test(x)), p = a.filter(x => !/^-([Rvcf]+|-recursive)$/.test(x)); let rc = 0;
  if (p.length < 2) { io.err(p.length ? `chmod: missing operand after '${p[0]}'` : 'chmod: missing operand'); return 1; } try { parseMode(p[0], 0); } catch (e) { io.err(e.message); return 1; }
  for (const f of p.slice(1)) { const n = getNode(absOf(T, f)); if (!n) { io.err(`chmod: cannot access '${f}': No such file or directory`); rc = 1; continue; } const o = n.mode; try { fsChmod(absOf(T, f), p[0], T.tok(), rec); if (v) io.print(`mode of '${f}' changed from ${pad(o.toString(8), 4)} to ${pad(n.mode.toString(8), 4)}`); } catch (e) { io.err(`chmod: changing permissions of '${f}': Operation not permitted`); rc = 1; } }
  return rc;
};
CMDS.tree = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['L']), F = f => flags.has(f), root = pos[0] || '.', w = getNode(absOf(T, root)); if (!w || w.t !== 'd') { io.print(`${root}  [error opening dir]\n\n0 directories, 0 files`); return 2; }
  let d = 0, f = 0; const c = n => io.tty ? lsColor(n, n.n) : n.n, max = +(opts.L || Infinity); io.print(io.tty ? sgr('1;34', root) : root);
  const go = (n, pre, lv) => { if (lv > max || !canAccess(n, T.tok(), 5)) return; const k = Object.values(n.c).filter(x => (F('a') || x.n[0] !== '.') && (!F('d') || x.t === 'd')).sort((x, y) => x.n.localeCompare(y.n)); k.forEach((x, i) => { const z = i === k.length - 1; io.print(pre + (z ? '└── ' : '├── ') + (F('p') ? `[${modeStr(x)}]  ` : '') + c(x) + (x.t === 'l' ? ' -> ' + x.target : '')); if (x.t === 'd') { d++; go(x, pre + (z ? '    ' : '│   '), lv + 1); } else f++; }); };
  go(w, '', 1); io.print(`\n${d + 1} director${d ? 'ies' : 'y'}${F('d') ? '' : `, ${f} file${f === 1 ? '' : 's'}`}`);
};

// ===== search =====
CMDS.grep = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(numOpt(a).map(x => /^-n\d+$/.test(x) ? '-C' + x.slice(2) : x), ['A', 'B', 'C', 'm', 'e', 'f', 'include', 'exclude', 'regexp']);
  const F = (...f) => f.some(x => flags.has(x));
  let pats = opts.e !== undefined ? [opts.e] : opts.regexp !== undefined ? [opts.regexp] : null;
  if (opts.f) { try { pats = linesOf(fsRead(normPath(opts.f, T.cwd, T.user), T.tok())); } catch (e) { io.err(`grep: ${opts.f}: ${why(e)}`); return 2; } }
  if (!pats) { if (!pos.length) { io.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information."); return 2; } pats = pos.shift().split('\n'); }
  let re;
  try {
    let src = pats.map(p => F('F', 'fixed-strings') ? p.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') : F('P') ? p : posixRe(p, F('E', 'extended-regexp'))).map(p => `(?:${p})`).join('|');
    if (F('w')) src = `(?<![\\w])(?:${src})(?![\\w])`; if (F('x')) src = `^(?:${src})$`;
    re = new RegExp(src, 'g' + (F('i', 'ignore-case') ? 'i' : ''));
  } catch (e) { io.err(`grep: ${/Unmatched|Trailing/.test(e.message) ? e.message : 'Invalid regular expression'}`); return 2; }
  const rec = F('r', 'R', 'recursive'), col = opts.color === 'always' || (opts.color !== 'never' && (io.tty || F('color') && io.tty));
  let any = false, rc = 0; const list = [];
  const addF = (p, l) => { const w = walk(p); if (!w) return; if (w.node.t !== 'd') { if ((opts.include && !globRe(opts.include).test(w.node.n)) || (opts.exclude && globRe(opts.exclude).test(w.node.n))) return; list.push([p, l]); return; } let k = []; try { k = fsList(p, T.tok(), true); } catch (e) { io.err(`grep: ${l}: Permission denied`); rc = 2; } for (const n of k) if (n.t !== 'l') addF(joinPath(p, n.n), l === '.' && !pos.length ? n.n : l.replace(/\/$/, '') + '/' + n.n); };
  for (const f of pos.length ? pos : rec ? ['.'] : []) {
    const p = normPath(f, T.cwd, T.user), n = getNode(p);
    if (!n) { if (!F('s')) io.err(`grep: ${f}: No such file or directory`); rc = 2; continue; }
    if (n.t === 'd' && !rec) { io.err(`grep: ${f}: Is a directory`); continue; }
    if (rec) addF(p, f); else list.push([p, f]);
  }
  const names = F('H') || (!F('h') && (pos.length > 1 || (rec && (list.length > 1 || !pos.length || getNode(normPath(pos[0], T.cwd, T.user)).t === 'd'))));
  const A = +(opts.A ?? opts.C ?? 0), B = +(opts.B ?? opts.C ?? 0), sep = s => col ? sgr('36', s) : s;
  const scan = (txt, label) => {
    const lines = linesOf(txt); let cnt = 0, lastOut = -1; const max = opts.m === undefined ? Infinity : +opts.m;
    const pre = (i, s) => (names ? (col ? sgr('35', label) : label) + sep(s) : '') + (F('n', 'line-number') ? (col ? sgr('32', String(i + 1)) : i + 1) + sep(s) : '');
    for (let i = 0; i < lines.length && cnt < max; i++) {
      re.lastIndex = 0; if (re.test(lines[i]) === F('v', 'invert-match')) continue;
      cnt++; any = true;
      if (F('q', 'quiet', 'silent')) return; if (F('c', 'count') || F('l') || F('L')) continue;
      if (F('o') && !F('v')) { for (const m of lines[i].match(re) || []) if (m) io.print(pre(i, ':') + (col ? sgr('1;31', m) : m)); continue; }
      const from = Math.max(lastOut + 1, i - B); if ((A || B) && lastOut >= 0 && from > lastOut + 1) io.print(sep('--'));
      for (let k = from; k < i; k++) io.print(pre(k, '-') + lines[k]);
      io.print(pre(i, ':') + (col && !F('v') ? lines[i].replace(re, m => sgr('1;31', m)) : lines[i])); lastOut = i;
      for (let k = i + 1; k <= i + A && k < lines.length; k++) { re.lastIndex = 0; if (re.test(lines[k]) !== F('v')) break; io.print(pre(k, '-') + lines[k]); lastOut = k; }
    }
    if (F('l') && cnt) io.print(label); else if (F('L') && !cnt) io.print(label); else if (F('c', 'count')) io.print((names ? label + ':' : '') + cnt);
  };
  if (!pos.length && !rec) scan((await readFiles(T, [], stdin, io, 'grep')).text, '(standard input)');
  else for (const [p, l] of list) { try { scan(fsRead(p, T.tok()), l); } catch (e) { if (!F('s')) io.err(`grep: ${l}: ${why(e)}`); rc = 2; } if (any && F('q')) return 0; }
  return rc || (any ? 0 : 1);
};
CMDS.egrep = (T, a, io, s) => CMDS.grep(T, ['-E', ...a], io, s);
CMDS.fgrep = (T, a, io, s) => CMDS.grep(T, ['-F', ...a], io, s);
CMDS.zgrep = CMDS.grep;

CMDS.find = async (T, a, io) => {
  let i = 0; const roots = []; while (i < a.length && !/^[-(!]/.test(a[i])) roots.push(a[i++]); if (!roots.length) roots.push('.');
  let maxD = Infinity, minD = 0, acts = false, bad = null; const jobs = [], plus = [];
  const cmpN = (s, v) => s[0] === '+' ? v > +s.slice(1) : s[0] === '-' ? v < +s.slice(1) : v === +s;
  const prim = () => {
    const o = a[i++], v = () => { if (a[i] === undefined) { bad = `missing argument to \`${o}'`; return ''; } return a[i++]; };
    switch (o) {
      case '!': case '-not': { const f = prim(); return async n => !(await f(n)); }
      case '(': { const f = or(); i++; return f; }
      case '-name': case '-iname': { const r = globRe(v(), o === '-iname' ? 'i' : ''); return n => r.test(n.node.n); }
      case '-path': case '-ipath': case '-wholename': { const r = globRe(v(), o === '-ipath' ? 'i' : ''); return n => r.test(n.path); }
      case '-regex': { const r = new RegExp('^' + posixRe(v(), false) + '$'); return n => r.test(n.path); }
      case '-type': { const t = v().split(','); return n => t.includes(n.node.dev === 'blk' ? 'b' : n.node.dev === 'chr' ? 'c' : n.node.t); }
      case '-user': { const u = v(); return n => ownerName(n.node.uid) === u || String(n.node.uid) === u; }
      case '-group': { const g = v(); return n => groupName(n.node.gid) === g || String(n.node.gid) === g; }
      case '-nouser': return n => !ST.users.some(u => u.uid === (n.node.uid || 0));
      case '-empty': return n => n.node.t === 'd' ? !Object.keys(n.node.c).length : fileSize(n.node) === 0;
      case '-perm': { const p = v(), any = p[0] === '/', all = p[0] === '-', w = parseMode(any || all ? p.slice(1) : p, 0); return n => { const m = (n.node.mode !== undefined ? n.node.mode : n.node.t === 'd' ? 0o755 : 0o644) & 0o7777; return any ? !w || (m & w) !== 0 : all ? (m & w) === w : m === w; }; }
      case '-size': { const m = v().match(/^([+-]?)(\d+)([bcwkMG]?)$/) || []; const u = { c: 1, w: 2, k: 1024, M: 1048576, G: 1073741824 }[m[3]] || 512; return n => cmpN((m[1] || '') + m[2], Math.ceil(nodeSize(n.node) / u)); }
      case '-mtime': case '-atime': case '-ctime': { const s = v(); return n => cmpN(s, Math.floor((Date.now() - (n.node.mt || 0)) / DAY)); }
      case '-mmin': case '-amin': case '-cmin': { const s = v(); return n => cmpN(s, Math.floor((Date.now() - (n.node.mt || 0)) / 60000)); }
      case '-newer': { const f = v(), r = getNode(normPath(f, T.cwd, T.user)); if (!r) bad = `'${f}': No such file or directory`; return n => (n.node.mt || 0) > ((r || {}).mt || 0); }
      case '-maxdepth': maxD = +v(); return () => true; case '-mindepth': minD = +v(); return () => true;
      case '-print': acts = true; return n => { io.print(n.path); return true; };
      case '-print0': acts = true; return n => { io.print(n.path); return true; };
      case '-printf': { const f = v(); acts = true; return n => { emit(io, escSeq(f).replace(/%([pfsmMuTt]\+?)/g, (_, c) => ({ p: n.path, f: n.node.n, s: nodeSize(n.node), m: (n.node.mode || 0o644).toString(8), M: modeStr(n.node), u: ownerName(n.node.uid) })[c[0]] ?? '')); return true; }; }
      case '-ls': acts = true; return n => { io.print(`${String(inode(n.node)).padStart(9)} ${String(nodeBlocks(n.node)).padStart(6)} ${modeStr(n.node)} ${String(nodeLinks(n.node)).padStart(3)} ${ownerName(n.node.uid).padEnd(8)} ${groupName(n.node.gid).padEnd(8)} ${String(nodeSize(n.node)).padStart(8)} ${lsTime(n.node.mt || SYS_DATE)} ${n.path}`); return true; };
      case '-delete': acts = true; return n => { jobs.push(() => { try { fsRm(n.abs, T.tok(), { rmdir: true }); } catch (e) { io.err(`find: cannot delete '${n.path}': ${why(e)}`); } }); return true; };
      case '-quit': return () => true; case '-prune': return n => { n.prune = true; return true; };
      case '-exec': case '-ok': case '-execdir': { const c = []; while (i < a.length && a[i] !== ';' && !(a[i] === '+' && c[c.length - 1] === '{}')) c.push(a[i++]); if (a[i] === undefined) { bad = `missing argument to \`${o}'`; return () => true; } const many = a[i++] === '+'; acts = true; if (many) { const l = []; plus.push([c, l]); return n => { l.push(n.path); return true; }; } return async n => { await runArgv(T, c.map(x => x.split('{}').join(n.path)), io, null); return T.lastExit === 0; }; }
    }
    bad = /^-/.test(o || '-') ? `unknown predicate \`${o}'` : `paths must precede expression: \`${o}'`; return () => true;
  };
  const and = () => { const l = [prim()]; while (i < a.length && !['-o', '-or', ')'].includes(a[i])) { if (a[i] === '-a' || a[i] === '-and') i++; l.push(prim()); } return async n => { for (const f of l) if (!(await f(n))) return false; return true; }; };
  const or = () => { const l = [and()]; while (a[i] === '-o' || a[i] === '-or') { i++; l.push(and()); } return async n => { for (const f of l) if (await f(n)) return true; return false; }; };
  const test = i < a.length ? or() : () => true;
  if (bad) { io.err(`find: ${bad}`); return 1; }
  let rc = 0;
  const rec = async (node, path, abs, d) => {
    if (io.cancelled) return;
    const n = { node, path, abs }, deep = async () => {
      if (node.t !== 'd' || d >= maxD || n.prune) return;
      let k; try { k = fsList(abs, T.tok(), true); } catch (e) { io.err(`find: '${path}': Permission denied`); rc = 1; return; }
      for (const x of k) await rec(x, path === '/' ? '/' + x.n : path.replace(/\/$/, '') + '/' + x.n, joinPath(abs, x.n), d + 1);
    };
    if (d >= minD && (await test(n)) && !acts) io.print(path);
    await deep();
  };
  for (const r of roots) { const abs = normPath(r, T.cwd, T.user), w = walk(abs, false); if (!w) { io.err(`find: '${r}': No such file or directory`); rc = 1; continue; } await rec(w.node, r, abs, 0); }
  for (const j of jobs.reverse()) j();
  for (const [c, l] of plus) if (l.length) await runArgv(T, c.flatMap(x => x === '{}' ? l : [x]), io, null);
  return rc;
};
CMDS.locate = async (T, a, io) => { if (!a.length) { io.err('locate: no pattern to search for specified'); return 1; } let n = 0; const c = { out: { write: s => { for (const l of String(s).split('\n')) if (l.includes(a[a.length - 1])) { io.print(l); n++; } } }, errs: nullSink }; await CMDS.find(T, ['/'], mkIo(T, c.out, c.errs)); return n ? 0 : 1; };
CMDS.xargs = async (T, a, io, stdin) => {
  let n = Infinity, I = null, i = 0, r = false;
  for (; i < a.length && a[i][0] === '-'; i++) { if (/^-n/.test(a[i])) n = +(a[i].slice(2) || a[++i]); else if (/^-I/.test(a[i])) I = a[i].slice(2) || a[++i]; else if (a[i] === '-r') r = true; else if (a[i] === '-P' || a[i] === '-d') i++; }
  const cmd = a.slice(i).length ? a.slice(i) : ['echo'], txt = (stdin || []); let rc = 0;
  const items = I || a.includes('-0') ? txt.filter(Boolean) : (txt.join('\n').match(/'[^']*'|"[^"]*"|\S+/g) || []).map(x => x.replace(/^(['"])(.*)\1$/, '$2'));
  if (I) for (const it of items) { await runArgv(T, cmd.map(x => x.split(I).join(it)), io, []); if (T.lastExit) rc = 123; }
  else if (!items.length) { if (!r) await runArgv(T, cmd, io, []); }
  else for (let k = 0; k < items.length; k += n === Infinity ? items.length : n) { await runArgv(T, [...cmd, ...items.slice(k, k + n)], io, []); if (T.lastExit) rc = 123; }
  return rc;
};

// ===== filters =====
CMDS.cut = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['d', 'f', 'c', 'b', 'delimiter', 'fields', 'output-delimiter']), r = await readFiles(T, pos, stdin, io, 'cut');
  const d = opts.d ?? opts.delimiter ?? '\t', spec = opts.f ?? opts.fields ?? opts.c ?? opts.b, chars = opts.c ?? opts.b;
  if (!spec) { io.err('cut: you must specify a list of bytes, characters, or fields'); return 1; }
  const rng = spec.split(',').map(x => { const m = x.match(/^(\d*)-(\d*)$/); return m ? [+(m[1] || 1), +(m[2] || Infinity)] : [+x, +x]; });
  const keep = l => l.filter((_, i) => rng.some(([s, e]) => i + 1 >= s && i + 1 <= e) !== flags.has('complement'));
  for (const l of linesOf(r.text)) {
    if (chars) io.print(keep([...l]).join(''));
    else if (!l.includes(d)) { if (!flags.has('s')) io.print(l); } else io.print(keep(l.split(d)).join(opts['output-delimiter'] ?? d));
  }
  return r.rc;
};
CMDS.sort = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['k', 't', 'o', 'T', 'S']), r = await readFiles(T, pos, stdin, io, 'sort');
  let l = linesOf(r.text); const km = (opts.k || '').match(/^(\d+)(?:\.\d+)?([bnrhVf]*)(?:,(\d+)(?:\.\d+)?([bnrhVf]*))?/), kf = km ? (km[2] || '') + (km[4] || '') : '';
  const F = f => flags.has(f) || kf.includes(f), num = s => { const m = s.trim().match(/^-?\d*\.?\d+/); return m ? +m[0] : 0; }, hum = s => { const m = s.trim().match(/^(-?[\d.]+)\s*([KMGT]?)/i); return m ? +m[1] * 1024 ** ' KMGT'.indexOf(m[2].toUpperCase() || ' ') : 0; };
  const key = s => { if (!km) return s; const p = opts.t ? s.split(opts.t) : s.trim().split(/\s+/); return p.slice(km[1] - 1, km[3] ? +km[3] : undefined).join(opts.t || ' '); };
  const cmp = F('n') || F('g') ? (x, y) => num(x) - num(y) : F('h') ? (x, y) => hum(x) - hum(y) : F('V') ? (x, y) => x.localeCompare(y, 'en', { numeric: true }) : F('f') ? (x, y) => lc(x).localeCompare(lc(y)) : (x, y) => x.localeCompare(y, 'en');
  const dec = l.map(s => [key(s), s]); dec.sort((x, y) => { const c = cmp(x[0], y[0]); return (F('r') ? -1 : 1) * (c || (flags.has('s') || flags.has('u') ? 0 : x[1].localeCompare(y[1], 'en'))); });
  if (flags.has('c')) { const i = l.findIndex((s, k) => k && cmp(key(l[k - 1]), key(s)) > 0); if (i > 0) { io.err(`sort: ${pos[0] || '-'}:${i + 1}: disorder: ${l[i]}`); return 1; } return 0; }
  l = dec.filter((x, i) => !flags.has('u') || !i || cmp(dec[i - 1][0], x[0]) !== 0).map(x => x[1]);
  if (opts.o) fsWrite(normPath(opts.o, T.cwd, T.user), l.join('\n') + '\n', T.tok()); else if (l.length) io.print(l.join('\n'));
  return r.rc;
};
CMDS.uniq = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['f', 's', 'w']), r = await readFiles(T, pos.slice(0, 1), stdin, io, 'uniq'), out = [];
  const key = s => { if (opts.f) s = s.trim().split(/\s+/).slice(+opts.f).join(' '); if (opts.s) s = s.slice(+opts.s); if (opts.w) s = s.slice(0, +opts.w); return flags.has('i') ? lc(s) : s; };
  for (const l of linesOf(r.text)) { const p = out[out.length - 1]; if (p && key(p.l) === key(l)) p.c++; else out.push({ l, c: 1 }); }
  const res = out.filter(x => flags.has('d') ? x.c > 1 : flags.has('u') ? x.c === 1 : true);
  if (res.length) io.print(res.map(x => flags.has('c') ? `${String(x.c).padStart(7)} ${x.l}` : x.l).join('\n'));
  return r.rc;
};
CMDS.wc = async (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a), r = await readFiles(T, pos, stdin, io, 'wc'), F = f => flags.has(f), all = !['l', 'w', 'c', 'm', 'L'].some(F);
  const rows = r.parts.map(p => [p.text, p.name === '-' ? '' : p.name]).map(([t, n]) => [[(all || F('l')) && (t.match(/\n/g) || []).length, (all || F('w')) && (t.match(/\S+/g) || []).length, (all || F('c')) && new Blob([t]).size, F('m') && [...t].length, F('L') && Math.max(0, ...linesOf(t).map(x => x.length))].filter(x => x !== false), n]);
  if (rows.length > 1) rows.push([rows[0][0].map((_, i) => rows.reduce((s, x) => s + x[0][i], 0)), 'total']);
  const w = rows.length && (rows[0][0].length > 1 || rows.length > 1) ? Math.max(pos.length ? 1 : 7, ...rows.flatMap(x => x[0].map(v => String(v).length))) : 1;
  for (const [v, n] of rows) io.print(v.map(x => String(x).padStart(w)).join(' ') + (n ? ' ' + n : ''));
  return r.rc;
};
function trSet(s) {
  s = escSeq(s).replace(/\[:(\w+):\]/g, (_, c) => ({ lower: 'a-z', upper: 'A-Z', digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', space: ' \t\n\r\f\v', blank: ' \t', punct: '!-/:-@[-`{-~' })[c] || '');
  const o = []; const c = [...s];
  for (let i = 0; i < c.length; i++) { if (c[i + 1] === '-' && c[i + 2] !== undefined) { for (let k = c[i].charCodeAt(0); k <= c[i + 2].charCodeAt(0); k++) o.push(String.fromCharCode(k)); i += 2; } else o.push(c[i]); }
  return o;
}
CMDS.tr = async (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a), txt = (await readFiles(T, [], stdin, io, 'tr')).text;
  if (!pos.length) { io.err('tr: missing operand'); return 1; }
  const s1 = trSet(pos[0]), s2 = pos[1] !== undefined ? trSet(pos[1]) : null, set = new Set(s1), inS = c => set.has(c) !== (flags.has('c') || flags.has('C')); let out = [];
  for (const c of txt) { if (flags.has('d')) { if (!inS(c)) out.push(c); } else if (s2 && inS(c)) out.push(flags.has('c') ? s2[s2.length - 1] : s2[Math.min(s1.indexOf(c), s2.length - 1)]); else out.push(c); }
  if (flags.has('s')) { const q = s2 ? new Set(s2) : set; out = out.filter((c, i) => !(i && c === out[i - 1] && (s2 ? q.has(c) : inS(c)))); }
  emit(io, out.join(''));
};
CMDS.tee = async (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a), txt = (await readFiles(T, [], stdin, io, 'tee')).text; let rc = 0;
  for (const f of pos) try { const p = normPath(f, T.cwd, T.user); if (flags.has('a')) fsAppend(p, txt, T.tok()); else fsWrite(p, txt, T.tok()); } catch (e) { io.err(`tee: ${f}: ${why(e)}`); rc = 1; }
  emit(io, txt); return rc;
};
CMDS.paste = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['d']), r = await readFiles(T, pos, stdin, io, 'paste'), d = opts.d === undefined ? '\t' : escSeq(opts.d), L = r.parts.map(p => linesOf(p.text));
  if (flags.has('s')) for (const l of L) io.print(l.join(d)); else for (let i = 0; i < Math.max(0, ...L.map(l => l.length)); i++) io.print(L.map(l => l[i] ?? '').join(d));
  return r.rc;
};
CMDS.column = async (T, a, io, stdin) => {
  const { opts, pos } = parseFlags(a, ['s', 'o']), r = await readFiles(T, pos, stdin, io, 'column');
  const rows = linesOf(r.text).filter(Boolean).map(l => opts.s ? l.split(new RegExp('[' + opts.s.replace(/[\]\\^-]/g, '\\$&') + ']')) : l.trim().split(/\s+/)), w = [];
  for (const x of rows) x.forEach((c, i) => { w[i] = Math.max(w[i] || 0, c.length); });
  for (const x of rows) io.print(x.map((c, i) => i === x.length - 1 ? c : c.padEnd(w[i])).join(opts.o ?? '  '));
};
CMDS.fold = async (T, a, io, stdin) => { const { opts, pos } = parseFlags(a, ['w']), w = +(opts.w || 80); for (const l of linesOf((await readFiles(T, pos, stdin, io, 'fold')).text)) io.print(l.match(new RegExp(`.{1,${w}}`, 'g'))?.join('\n') ?? ''); };
CMDS.shuf = async (T, a, io, stdin) => { const { opts, pos } = parseFlags(a, ['n', 'i']); let l = opts.i ? (([s, e]) => Array.from({ length: e - s + 1 }, (_, i) => String(s + i)))(opts.i.split('-').map(Number)) : linesOf((await readFiles(T, pos, stdin, io, 'shuf')).text); l = l.map(x => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map(x => x[1]); if (opts.n) l = l.slice(0, +opts.n); if (l.length) io.print(l.join('\n')); };
CMDS.comm = async (T, a, io) => {
  const { flags, pos } = parseFlags(a), r = await readFiles(T, pos, null, io, 'comm'); if (r.parts.length < 2) return 1;
  const [x, y] = r.parts.map(p => linesOf(p.text)); let i = 0, j = 0; const t1 = flags.has('1') ? '' : '\t', t2 = flags.has('2') ? '' : '\t';
  while (i < x.length || j < y.length) { if (j >= y.length || (i < x.length && x[i] < y[j])) { if (!flags.has('1')) io.print(x[i]); i++; } else if (i >= x.length || y[j] < x[i]) { if (!flags.has('2')) io.print(t1 + y[j]); j++; } else { if (!flags.has('3')) io.print(t1 + t2 + x[i]); i++; j++; } }
};
CMDS.diff = async (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['U']); if (pos.length < 2) { io.err(`diff: missing operand after '${pos[0] || 'diff'}'`); return 2; }
  const r = await readFiles(T, pos.slice(0, 2), null, io, 'diff'); if (r.rc) return 2;
  const nz = s => flags.has('i') ? lc(s) : flags.has('w') ? s.replace(/\s+/g, '') : flags.has('b') ? s.replace(/\s+/g, ' ').trim() : s;
  const x = linesOf(r.parts[0].text), y = linesOf(r.parts[1].text), n = x.length, m = y.length;
  if (r.parts[0].text === r.parts[1].text) return 0;
  if (flags.has('q')) { io.print(`Files ${pos[0]} and ${pos[1]} differ`); return 1; }
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = nz(x[i]) === nz(y[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n || j < m) { if (i < n && j < m && nz(x[i]) === nz(y[j])) { ops.push([' ', x[i], i, j]); i++; j++; } else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { ops.push(['-', x[i], i, j]); i++; } else { ops.push(['+', y[j], i, j]); j++; } }
  if (!ops.some(o => o[0] !== ' ')) return 0;
  const red = s => io.tty && (flags.has('color') || opts.color) ? sgr('31', s) : s, grn = s => io.tty && (flags.has('color') || opts.color) ? sgr('32', s) : s;
  if (flags.has('u') || opts.U || flags.has('unified')) {
    const C = +(opts.U || 3), tm = f => fmtDT((getNode(normPath(f, T.cwd, T.user)) || {}).mt || Date.now(), 'iso_sec') + '.000000000';
    io.print(`--- ${pos[0]}\t${tm(pos[0])}\n+++ ${pos[1]}\t${tm(pos[1])}`);
    for (let k = 0; k < ops.length;) {
      while (k < ops.length && ops[k][0] === ' ') k++; if (k >= ops.length) break;
      const s = Math.max(0, k - C); let e = k, gap = 0; while (e < ops.length && gap <= 2 * C) { gap = ops[e][0] === ' ' ? gap + 1 : 0; e++; } e = Math.min(ops.length, e - gap + Math.min(gap, C));
      const h = ops.slice(s, e), c1 = h.filter(o => o[0] !== '+').length, c2 = h.filter(o => o[0] !== '-').length;
      io.print(`@@ -${h[0][2] + (c1 ? 1 : 0)}${c1 === 1 ? '' : ',' + c1} +${h[0][3] + (c2 ? 1 : 0)}${c2 === 1 ? '' : ',' + c2} @@`);
      for (const o of h) io.print(o[0] === '-' ? red('-' + o[1]) : o[0] === '+' ? grn('+' + o[1]) : ' ' + o[1]); k = e;
    }
    return 1;
  }
  const rg = (s, c) => c <= 1 ? String(s) : `${s},${s + c - 1}`;
  for (let k = 0; k < ops.length;) {
    if (ops[k][0] === ' ') { k++; continue; }
    const st = ops[k], d = [], ad = []; while (k < ops.length && ops[k][0] !== ' ') { (ops[k][0] === '-' ? d : ad).push(ops[k][1]); k++; }
    io.print(d.length && ad.length ? `${rg(st[2] + 1, d.length)}c${rg(st[3] + 1, ad.length)}` : d.length ? `${rg(st[2] + 1, d.length)}d${st[3]}` : `${st[2]}a${rg(st[3] + 1, ad.length)}`);
    for (const l of d) io.print(red('< ' + l)); if (d.length && ad.length) io.print('---'); for (const l of ad) io.print(grn('> ' + l));
  }
  return 1;
};
CMDS.cmp = async (T, a, io) => { const r = await readFiles(T, a.filter(x => x[0] !== '-'), null, io, 'cmp'); if (r.parts.length < 2) return 2; const [x, y] = r.parts.map(p => p.text); if (x === y) return 0; let i = 0; while (x[i] === y[i]) i++; if (i >= Math.min(x.length, y.length)) io.err(`cmp: EOF on ${x.length < y.length ? a[0] : a[1]}`); else io.print(`${a[0]} ${a[1]} differ: byte ${i + 1}, line ${x.slice(0, i).split('\n').length}`); return 1; };

// ===== sed =====
CMDS.sed = async (T, a, io, stdin) => {
  const E = a.some(x => /^-[nis]*[Er]/.test(x) || x === '--regexp-extended'), scr = [], files = []; let quiet = false, inpl = null;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x === '-e' || x === '--expression') scr.push(a[++i]); else if (x === '-f') scr.push(fsRead(normPath(a[++i], T.cwd, T.user), T.tok()).trim());
    else if (/^-i/.test(x) || x === '--in-place') inpl = x.replace(/^-i|^--in-place/, ''); else if (/^-[nErszu]+(i.*)?$/.test(x)) { if (x.includes('n')) quiet = true; const m = x.match(/i(.*)$/); if (m) inpl = m[1]; }
    else if (x === '--quiet' || x === '--silent') quiet = true; else if (x === '--regexp-extended') { /* seen above */ } else files.push(x);
  }
  if (!scr.length) { if (!files.length) { io.err('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...'); return 1; } scr.push(files.shift()); }
  const s = scr.join('\n'); let i = 0; const err = m => { throw new Error(`sed: -e expression #1, char ${i}: ${m}`); };
  const until = d => { let o = ''; while (i < s.length && s[i] !== d) { if (s[i] === '\\') { if (s[i + 1] === d && d !== '|') { o += d === '/' ? '/' : d; i += 2; continue; } o += s[i++]; if (i < s.length) o += s[i++]; continue; } if (s[i] === '[' && d !== '[') { const e = s.indexOf(']', i + 2); if (e > 0 && !s.slice(i, e).includes('\n')) { o += s.slice(i, e + 1); i = e + 1; continue; } } o += s[i++]; } if (s[i] !== d) err("unterminated `s' command"); i++; return o; };
  const ws = () => { while (/[ \t]/.test(s[i] || '')) i++; };
  const addr = () => { const m = s.slice(i).match(/^(\d+)(?:~(\d+))?/); if (m) { i += m[0].length; return m[2] ? { first: +m[1], step: +m[2] } : { n: +m[1] }; } if (s[i] === '$') { i++; return { last: true }; } if (s[i] === '/') { i++; const r = until('/'), I = s[i] === 'I' ? (i++, 'i') : ''; return { re: new RegExp(posixRe(r, E), I) }; } return null; };
  const block = inner => {
    const l = [];
    for (;;) {
      while (/[\s;]/.test(s[i] || '')) i++; if (i >= s.length) { if (inner) err("unmatched `{'"); return l; } if (s[i] === '}') { i++; return l; } if (s[i] === '#') { while (i < s.length && s[i] !== '\n') i++; continue; }
      const c = { a1: addr() }; ws(); if (c.a1 && s[i] === ',') { i++; ws(); if (s[i] === '+') { i++; const m = s.slice(i).match(/^\d+/); c.plus = +m[0]; i += m[0].length; } else c.a2 = addr(); } ws(); while (s[i] === '!') { c.neg = true; i++; } ws();
      const k = c.k = s[i++]; if (k === undefined) err('missing command');
      if (k === '{') c.body = block(true);
      else if (k === 's') { const d = s[i++], p = until(d); c.rep = until(d); const f = s.slice(i).match(/^[gipIew\d]*/)[0]; i += f.length; c.p = f.includes('p'); c.nth = +(f.match(/\d+/) || [0])[0]; c.g = f.includes('g'); c.re = new RegExp(posixRe(p, E), 'g' + (/i/i.test(f) ? 'i' : '')); }
      else if (k === 'y') { const d = s[i++]; c.from = [...until(d)]; c.to = [...until(d)]; }
      else if ('aic'.includes(k)) { ws(); if (s[i] === '\\') { i++; if (s[i] === '\n') i++; } const e = s.indexOf('\n', i); c.text = s.slice(i, e < 0 ? undefined : e); i = e < 0 ? s.length : e; }
      else if ('qQ'.includes(k)) { const m = s.slice(i).match(/^\s*(\d+)/); if (m) { c.code = +m[1]; i += m[0].length; } } else if (!'dpP=nNlhHgGxD'.includes(k)) err(`unknown command: \`${k}'`);
      l.push(c);
    }
  };
  let prog; try { prog = block(false); } catch (e) { io.err(/^sed/.test(e.message) ? e.message : `sed: -e expression #1, char ${i}: Invalid preceding regular expression`); return 1; }
  const r = await readFiles(T, files, stdin, io, "sed: can't read"), run = text => {
    const L = linesOf(text), out = []; let hold = '', q = false; const st = new Map();
    const hit = (x, n, ps) => x.n !== undefined ? n === x.n : x.last ? n === L.length : x.re ? x.re.test(ps) : x.step ? n >= x.first && (n - x.first) % x.step === 0 : n === x.first;
    for (let n = 1; n <= L.length && !q; n++) {
      let ps = L[n - 1], del = false; const after = [];
      const sel = c => { let v = true; if (c.a1) { if (!c.a2 && c.plus === undefined) v = hit(c.a1, n, ps); else { const o = st.get(c); if (o) { v = true; if (c.plus !== undefined ? n >= o + c.plus : c.a2.n !== undefined ? n >= c.a2.n : hit(c.a2, n, ps)) st.delete(c); if (c.plus === undefined && c.a2.n !== undefined && n > c.a2.n) v = false; } else if ((v = hit(c.a1, n, ps))) { if (!(c.a2 && c.a2.n !== undefined && c.a2.n <= n) && c.plus !== 0) st.set(c, n); } } } return v !== !!c.neg; };
      const ex = l => { for (const c of l) {
        if (del || q || !sel(c)) continue;
        switch (c.k) {
          case '{': ex(c.body); break; case 'd': del = true; return; case 'p': out.push(ps); break; case 'P': out.push(ps.split('\n')[0]); break; case '=': out.push(String(n)); break;
          case 'q': q = true; if (!quiet) out.push(ps); del = true; return; case 'Q': q = true; del = true; return;
          case 'n': if (!quiet) out.push(ps); if (n < L.length) ps = L[n++]; else { del = true; return; } break; case 'N': if (n < L.length) ps += '\n' + L[n++]; break;
          case 'h': hold = ps; break; case 'H': hold += '\n' + ps; break; case 'g': ps = hold; break; case 'G': ps += '\n' + hold; break; case 'x': [ps, hold] = [hold, ps]; break;
          case 'a': after.push(c.text); break; case 'i': out.push(c.text); break; case 'c': del = true; if (!st.has(c)) out.push(c.text); return;
          case 'y': ps = [...ps].map(z => c.from.includes(z) ? c.to[c.from.indexOf(z)] : z).join(''); break;
          case 's': { let k = 0, did = false; c.re.lastIndex = 0; ps = ps.replace(c.re, (...m) => { k++; if (!(c.g ? k >= (c.nth || 1) : k === (c.nth || 1))) return m[0]; did = true; let up = ''; return c.rep.replace(/\\([0-9nt&\\/LUE])|\\(.)|&/g, (z, e, o) => { let v = z === '&' ? m[0] : o !== undefined ? o : e === 'n' ? '\n' : e === 't' ? '\t' : '&\\/'.includes(e) ? e : 'LUE'.includes(e) ? (up = e, '') : m[+e] ?? ''; return up === 'U' ? v.toUpperCase() : up === 'L' ? v.toLowerCase() : v; }); }); if (did && c.p) out.push(ps); break; }
        } } };
      ex(prog); if (!del && !quiet) out.push(ps); out.push(...after);
    }
    return out;
  };
  if (inpl !== null) { for (const p of r.parts) { const f = normPath(p.name, T.cwd, T.user); try { if (inpl) fsWrite(f + inpl, p.text, T.tok()); const o = run(p.text); fsWrite(f, o.length ? o.join('\n') + '\n' : '', T.tok()); } catch (e) { io.err(`sed: couldn't open file ${p.name}: ${why(e)}`); return 4; } } return r.rc ? 2 : 0; }
  const o = run(r.text); if (o.length) io.print(o.join('\n')); return r.rc ? 2 : 0;
};

// ===== awk =====
function awkParse(src) {
  const tk = []; let i = 0;
  const KW = new Set(['BEGIN', 'END', 'if', 'else', 'while', 'for', 'do', 'in', 'print', 'printf', 'next', 'exit', 'delete', 'break', 'continue', 'function', 'return', 'getline']);
  while (i < src.length) {
    const r = src.slice(i); let m;
    if ((m = r.match(/^(?:[ \t\r]|\\\n)+|^#[^\n]*/))) { i += m[0].length; continue; }
    if (r[0] === '\n') { tk.push({ t: 'nl', v: '\n' }); i++; continue; }
    if ((m = r.match(/^(?:0x[0-9a-f]+|\d+\.?\d*(?:e[-+]?\d+)?|\.\d+)/i))) { tk.push({ t: 'num', v: +m[0] }); i += m[0].length; continue; }
    if ((m = r.match(/^"((?:\\[^]|[^"\\])*)"/))) { tk.push({ t: 'str', v: escSeq(m[1].replace(/\\(["/])/g, '$1')) }); i += m[0].length; continue; }
    const p = tk[tk.length - 1];
    if (r[0] === '/' && !(p && (p.t === 'num' || p.t === 'str' || p.t === 'id' || p.v === ')' || p.v === ']' || p.v === '$'))) { m = r.match(/^\/((?:\\[^]|\[[^\]]*\]|[^/\\])*)\//); if (!m) throw new Error('unterminated regexp'); tk.push({ t: 're', v: m[1] }); i += m[0].length; continue; }
    if ((m = r.match(/^[A-Za-z_]\w*/))) { tk.push({ t: KW.has(m[0]) ? 'kw' : r[m[0].length] === '(' ? 'fn' : 'id', v: m[0] }); i += m[0].length; continue; }
    m = r.match(/^(?:\+\+|--|\*\*|&&|\|\||[-+*/%^<>=!]=|!~|>>|[-+*/%^<>=!~?:,;{}()[\]$|])/); if (!m) throw new Error(`syntax error near ${r.slice(0, 10)}`); tk.push({ t: 'op', v: m[0] }); i += m[0].length;
  }
  let k = 0; const is = v => tk[k] && tk[k].t !== 'str' && tk[k].t !== 're' && tk[k].v === v, eat = v => is(v) ? (k++, true) : false;
  const need = v => { if (!eat(v)) throw new Error(`syntax error at or near ${tk[k] ? tk[k].v : 'end of program'}`); }, nls = () => { while (tk[k] && (tk[k].t === 'nl' || is(';'))) k++; }, onl = () => { while (tk[k] && tk[k].t === 'nl') k++; };
  const prim = () => {
    const x = tk[k++]; if (!x) throw new Error('syntax error at end of program');
    if (x.t === 'num' || x.t === 'str') return { t: 'c', v: x.v }; if (x.t === 're') return { t: 're', re: new RegExp(posixRe(x.v, true)) };
    if (x.t === 'fn') { need('('); const a = []; onl(); while (!is(')')) { a.push(expr()); onl(); if (!eat(',')) break; onl(); } need(')'); return { t: 'call', n: x.v, a }; }
    if (x.t === 'id') { if (x.v === 'length') return { t: 'call', n: 'length', a: [] }; if (eat('[')) { const a = [expr()]; while (eat(',')) a.push(expr()); need(']'); return { t: 'idx', n: x.v, a }; } return { t: 'v', n: x.v }; }
    if (x.v === '$') return { t: '$', e: incdec() };
    if (x.v === '(') { const e = expr(); if (eat(',')) { const a = [e]; do a.push(expr()); while (eat(',')); need(')'); if (eat('in')) return { t: 'in', a, n: tk[k++].v }; return { t: 'grp', a }; } need(')'); return { t: 'p', e }; }
    if (x.v === '-' || x.v === '+' || x.v === '!') return { t: 'un', o: x.v, e: x.v === '!' ? incdec() : pow() };
    if (x.v === '++' || x.v === '--') return { t: 'pre', o: x.v, e: prim() };
    throw new Error(`syntax error at or near ${x.v === '\n' ? 'newline' : x.v}`);
  };
  const incdec = () => { const e = prim(); if (['v', '$', 'idx'].includes(e.t) && (is('++') || is('--'))) return { t: 'post', o: tk[k++].v, e }; return e; };
  const pow = () => { const l = incdec(); if (eat('^') || eat('**')) return { t: 'b', o: '^', l, r: pow() }; return l; };
  const lv = (f, ops) => () => { let l = f(); while (tk[k] && tk[k].t === 'op' && ops.includes(tk[k].v)) { const o = tk[k++].v; l = { t: 'b', o, l, r: f() }; } return l; };
  const mul = lv(pow, ['*', '/', '%']), addx = lv(mul, ['+', '-']);
  const cat = () => { let l = addx(); while (tk[k] && (['num', 'str', 'id', 'fn'].includes(tk[k].t) || is('$') || is('(') || is('!') && false || is('-') && false)) l = { t: 'cat', l, r: addx() }; return l; };
  let noGt = 0;
  const cmp = () => { const l = cat(); if (tk[k] && tk[k].t === 'op' && (['<', '<=', '==', '!=', '>='].includes(tk[k].v) || (tk[k].v === '>' && !noGt))) { const o = tk[k++].v; return { t: 'b', o, l, r: cat() }; } return l; };
  const mat = () => { let l = cmp(); while (is('~') || is('!~')) { const o = tk[k++].v; l = { t: 'm', o, l, r: cmp() }; } return l; };
  const inn = () => { let l = mat(); while (is('in')) { k++; l = { t: 'in', a: [l], n: tk[k++].v }; } return l; };
  const and = () => { let l = inn(); while (eat('&&')) { onl(); l = { t: '&&', l, r: inn() }; } return l; }, or = () => { let l = and(); while (eat('||')) { onl(); l = { t: '||', l, r: and() }; } return l; };
  const expr = () => { const l = or(); if (eat('?')) { const a = expr(); need(':'); return { t: '?', c: l, a, b: expr() }; } if (tk[k] && tk[k].t === 'op' && /^[-+*/%^]?=$/.test(tk[k].v) && ['v', '$', 'idx'].includes(l.t)) { const o = tk[k++].v; onl(); return { t: '=', o: o.slice(0, -1), l, r: expr() }; } return l; };
  const block = () => { need('{'); const l = []; nls(); while (!is('}')) { l.push(stmt()); nls(); if (k >= tk.length) throw new Error('syntax error: missing }'); } k++; return { t: 'bl', l }; };
  const body = () => { onl(); if (eat(';')) return { t: 'bl', l: [] }; return stmt(); };
  const stmt = () => {
    if (is('{')) return block();
    if (eat('if')) { need('('); const c = expr(); need(')'); const a = body(), s = k; nls(); if (eat('else')) return { t: 'if', c, a, b: body() }; k = s; return { t: 'if', c, a }; }
    if (eat('while')) { need('('); const c = expr(); need(')'); return { t: 'wh', c, a: body() }; }
    if (eat('do')) { const a = body(); nls(); need('while'); need('('); const c = expr(); need(')'); return { t: 'do', c, a }; }
    if (eat('for')) { need('('); if (tk[k] && tk[k].t === 'id' && tk[k + 1] && tk[k + 1].v === 'in' && tk[k + 3] && tk[k + 3].v === ')') { const v = tk[k].v, n = tk[k + 2].v; k += 4; return { t: 'fi', v, n, a: body() }; } const i1 = is(';') ? null : simple(); need(';'); const c = is(';') ? null : expr(); need(';'); const s = is(')') ? null : simple(); need(')'); return { t: 'for', i: i1, c, s, a: body() }; }
    return simple();
  };
  const simple = () => {
    if (is('print') || is('printf')) {
      const f = tk[k++].v, a = []; noGt++;
      if (tk[k] && tk[k].t !== 'nl' && !is(';') && !is('}') && !is('>') && !is('>>') && !is('|')) { const e = expr(); if (e.t === 'grp') a.push(...e.a); else a.push(e); while (eat(',')) { onl(); a.push(expr()); } } noGt--;
      let to = null; if (is('>') || is('>>') || is('|')) { const o = tk[k++].v; to = { o, e: cat() }; } return { t: f, a, to };
    }
    if (eat('next')) return { t: 'next' }; if (eat('break')) return { t: 'break' }; if (eat('continue')) return { t: 'cont' };
    if (eat('exit')) return { t: 'exit', e: tk[k] && tk[k].t !== 'nl' && !is(';') && !is('}') ? expr() : null };
    if (eat('return')) return { t: 'ret', e: tk[k] && tk[k].t !== 'nl' && !is(';') && !is('}') ? expr() : null };
    if (eat('delete')) { const n = tk[k++].v; if (eat('[')) { const a = [expr()]; while (eat(',')) a.push(expr()); need(']'); return { t: 'del', n, a }; } return { t: 'del', n }; }
    return { t: 'e', e: expr() };
  };
  const P = { begin: [], end: [], main: [], fn: {} }; nls();
  while (k < tk.length) {
    if (eat('BEGIN')) P.begin.push(block()); else if (eat('END')) P.end.push(block());
    else if (eat('function')) { const n = tk[k++].v; need('('); const a = []; while (!is(')')) { a.push(tk[k++].v); eat(','); } need(')'); onl(); P.fn[n] = { a, b: block() }; }
    else { const r = {}; if (!is('{')) { r.p = expr(); if (eat(',')) r.p2 = expr(); } if (is('{')) r.b = block(); P.main.push(r); }
    nls();
  }
  return P;
}
CMDS.awk = async (T, a, io, stdin) => {
  const V = { NR: 0, NF: 0, FS: ' ', OFS: ' ', ORS: '\n', RS: '\n', SUBSEP: '\x1c', FILENAME: '', FNR: 0, RSTART: 0, RLENGTH: -1 }, A = {}; let i = 0, prog = null; const files = [];
  const strnum = s => typeof s === 'string' && /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(s) ? Object.assign(new String(s), { n: +s }) : s;
  for (; i < a.length; i++) { if (/^-F/.test(a[i])) V.FS = escSeq(a[i].slice(2) || a[++i]); else if (/^-v/.test(a[i])) { const x = a[i].slice(2) || a[++i], e = x.indexOf('='); V[x.slice(0, e)] = strnum(escSeq(x.slice(e + 1))); } else if (a[i] === '-f') prog = fsRead(normPath(a[++i], T.cwd, T.user), T.tok()); else if (prog === null) prog = a[i]; else files.push(a[i]); }
  if (prog === null) { io.err("usage: awk [-F fs][-v var=value][prog | -f progfile][file ...]"); return 2; }
  let P; try { P = awkParse(prog); } catch (e) { io.err(`awk: line 1: ${e.message}`); return 2; }
  let F = [], line = '', out = '', steps = 0; const redir = {};
  const S = v => v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toPrecision(6))) : String(v), N = v => typeof v === 'number' ? v : v == null ? 0 : (m => m ? +m[0] : 0)(String(v).match(/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/)), B = v => typeof v === 'number' ? v !== 0 : v instanceof String ? v.n !== 0 : !!v;
  const splitF = (s, fs) => s === '' ? [] : fs === ' ' ? s.trim().split(/\s+/).filter(x => x !== '') : fs === '\t' || (fs.length === 1 && fs !== '|' && /[^\\^$.*+?()[\]{}|]/.test(fs)) ? s.split(fs) : fs.length === 1 ? s.split(fs) : s.split(new RegExp(posixRe(fs, true)));
  const setLine = s => { line = s; F = splitF(s, S(V.FS)); V.NF = F.length; }, rebuild = () => { line = F.map(x => x ?? '').join(S(V.OFS)); };
  const RE = e => e.t === 're' ? e.re : new RegExp(posixRe(S(ev(e)), true));
  const L = []; const look = n => { const f = L[L.length - 1]; return f && Object.hasOwn(f, n) ? f : null; };
  const arr = n => { const f = look(n); if (f) { if (f[n] == null) f[n] = {}; return f[n]; } return A[n] = A[n] || Object.create(null); }, sub = x => x.map(e => S(ev(e))).join('\x1c');
  const get = e => e.t === 'v' ? (look(e.n) ? look(e.n)[e.n] : V[e.n]) : e.t === '$' ? (n => n === 0 ? strnum(line) : strnum(F[n - 1] ?? ''))(N(ev(e.e))) : arr(e.n)[sub(e.a)];
  const put = (e, v) => { if (e.t === 'p') return put(e.e, v); if (e.t === 'v') { const f = look(e.n); if (f) f[e.n] = v; else { V[e.n] = v; if (e.n === 'NF') { F.length = N(v); rebuild(); } } } else if (e.t === '$') { const n = N(ev(e.e)); if (n === 0) setLine(S(v)); else { while (F.length < n) F.push(''); F[n - 1] = S(v); V.NF = F.length; rebuild(); } } else arr(e.n)[sub(e.a)] = v; return v; };
  const ar = (o, x, y) => { switch (o) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': if (!y) throw new Error('division by zero'); return x / y; case '%': return x % y; case '^': return x ** y; } };
  const FN = {
    length: x => x.length ? (x[0].t === 'v' && A[x[0].n] ? Object.keys(A[x[0].n]).length : S(ev(x[0])).length) : line.length, substr: x => { const s = S(ev(x[0])), m = Math.round(N(ev(x[1]))), n = x[2] ? Math.round(N(ev(x[2]))) : Infinity; return s.slice(Math.max(0, m - 1), n === Infinity ? undefined : Math.max(0, m - 1 + n)); },
    index: x => S(ev(x[0])).indexOf(S(ev(x[1]))) + 1, toupper: x => S(ev(x[0])).toUpperCase(), tolower: x => S(ev(x[0])).toLowerCase(), int: x => Math.trunc(N(ev(x[0]))), sqrt: x => Math.sqrt(N(ev(x[0]))), log: x => Math.log(N(ev(x[0]))), exp: x => Math.exp(N(ev(x[0]))), sin: x => Math.sin(N(ev(x[0]))), cos: x => Math.cos(N(ev(x[0]))), rand: () => Math.random(), srand: () => 0, systime: () => Math.floor(Date.now() / 1000), strftime: x => fmtDT(x[1] ? N(ev(x[1])) * 1000 : Date.now(), 'iso_sec'),
    split: x => { const s = S(ev(x[0])), p = x[2] ? (x[2].t === 're' ? s === '' ? [] : s.split(x[2].re) : splitF(s, S(ev(x[2])))) : splitF(s, S(V.FS)), o = arr(x[1].n); for (const k in o) delete o[k]; p.forEach((v, k) => { o[k + 1] = strnum(v); }); return p.length; },
    sprintf: x => sprintf(S(ev(x[0])), x.slice(1).map(e => { const v = ev(e); return typeof v === 'number' ? v : S(v); }))[0], match: x => { const m = S(ev(x[0])).match(RE(x[1])); V.RSTART = m ? m.index + 1 : 0; V.RLENGTH = m ? m[0].length : -1; return V.RSTART; },
    sub: (x, g) => { const r = RE(x[0]), rep = S(ev(x[1])), t = x[2] || { t: '$', e: { t: 'c', v: 0 } }; let n = 0; const s = S(ev(t)).replace(new RegExp(r.source, g ? 'g' : ''), m => { n++; return rep.replace(/\\&|&/g, z => z === '&' ? m : '&'); }); if (n) put(t, s); return n; }, gsub: x => FN.sub(x, true),
  };
  const ev = e => {
    switch (e.t) {
      case 'c': return e.v; case 're': return +e.re.test(line); case 'p': return ev(e.e); case 'v': case '$': case 'idx': return get(e);
      case '=': { const v = e.o ? ar(e.o, N(get(e.l)), N(ev(e.r))) : ev(e.r); return put(e.l, v); } case 'cat': return S(ev(e.l)) + S(ev(e.r)); case '?': return B(ev(e.c)) ? ev(e.a) : ev(e.b);
      case '&&': return +(B(ev(e.l)) && B(ev(e.r))); case '||': return +(B(ev(e.l)) || B(ev(e.r))); case 'm': return +(RE(e.r).test(S(ev(e.l))) === (e.o === '~')); case 'in': return +(sub(e.a) in arr(e.n));
      case 'un': { const v = ev(e.e); return e.o === '!' ? +!B(v) : e.o === '-' ? -N(v) : N(v); } case 'pre': return put(e.e, N(get(e.e)) + (e.o === '++' ? 1 : -1)); case 'post': { const v = N(get(e.e)); put(e.e, v + (e.o === '++' ? 1 : -1)); return v; }
      case 'b': { const x = ev(e.l), y = ev(e.r); if ('+-*/%^'.includes(e.o)) return ar(e.o, N(x), N(y)); const nx = typeof x === 'number' || x == null || x instanceof String, ny = typeof y === 'number' || y == null || y instanceof String, [p, q] = nx && ny ? [N(x), N(y)] : [S(x), S(y)]; switch (e.o) { case '<': return +(p < q); case '<=': return +(p <= q); case '==': return +(p === q); case '!=': return +(p !== q); case '>': return +(p > q); default: return +(p >= q); } }
      case 'call': { if (P.fn[e.n]) { const f = P.fn[e.n], fr = {}; f.a.forEach((n, k) => { const x = e.a[k]; fr[n] = x ? (x.t === 'v' && A[x.n] ? A[x.n] : ev(x)) : undefined; }); L.push(fr); try { st(f.b); } catch (z) { if (z.ret === undefined) throw z; return z.ret.v; } finally { L.pop(); } return ''; } if (!FN[e.n]) throw new Error(`function ${e.n} never defined`); return FN[e.n](e.a); }
      case 'grp': return e.a.map(ev).map(S).join(' ');
    }
  };
  const loop = (c, b, s) => { while (!c || B(ev(c))) { if (++steps > 2e6) throw new Error('program stopped: endless loop'); try { st(b); } catch (z) { if (z.k === 'b') break; if (z.k !== 'c') throw z; } if (s) st(s); } };
  const st = s => {
    switch (s.t) {
      case 'bl': for (const x of s.l) st(x); return; case 'e': ev(s.e); return; case 'if': if (B(ev(s.c))) st(s.a); else if (s.b) st(s.b); return;
      case 'wh': loop(s.c, s.a); return; case 'do': try { st(s.a); } catch (z) { if (z.k === 'b') return; if (z.k !== 'c') throw z; } loop(s.c, s.a); return; case 'for': if (s.i) st(s.i); loop(s.c, s.a, s.s); return;
      case 'fi': for (const k of Object.keys(arr(s.n))) { put({ t: 'v', n: s.v }, strnum(k)); try { st(s.a); } catch (z) { if (z.k === 'b') break; if (z.k !== 'c') throw z; } } return;
      case 'print': case 'printf': { const x = s.a.map(ev), o = s.t === 'print' ? (s.a.length ? x.map(S).join(S(V.OFS)) : line) + S(V.ORS) : (() => { const f = S(x[0]); return sprintf(f, x.slice(1).map(v => typeof v === 'number' ? v : S(v)))[0]; })(); if (s.to) { const k = s.to.o + '\0' + S(ev(s.to.e)); redir[k] = (redir[k] || '') + o; } else out += o; return; }
      case 'del': { const o = arr(s.n); if (s.a) delete o[sub(s.a)]; else for (const k in o) delete o[k]; return; } case 'next': throw { k: 'n' }; case 'break': throw { k: 'b' }; case 'cont': throw { k: 'c' }; case 'exit': throw { k: 'x', v: s.e ? N(ev(s.e)) : 0 }; case 'ret': throw { ret: { v: s.e ? ev(s.e) : '' } };
    }
  };
  let rc = 0;
  try {
    try {
      for (const b of P.begin) st(b);
      if (P.main.length || P.end.length) {
        const r = await readFiles(T, files, stdin, io, 'awk: cannot open'); if (r.rc) rc = 2; const act = new Set();
        for (const p of r.parts) { V.FILENAME = p.name === '-' ? '' : p.name; V.FNR = 0; for (const l of S(V.RS) === '\n' ? linesOf(p.text) : p.text.replace(/\n$/, '').split(S(V.RS) || /\n\n+/)) {
          V.NR++; V.FNR++; setLine(l);
          try { for (const m of P.main) { let go = true; if (m.p2) { go = act.has(m) || B(ev(m.p)); if (go) { if (B(ev(m.p2))) act.delete(m); else act.add(m); } } else if (m.p) go = B(ev(m.p)); if (go) { if (m.b) st(m.b); else out += line + '\n'; } } } catch (z) { if (z.k !== 'n') throw z; }
        } }
      }
    } catch (z) { if (z.k !== 'x') throw z; rc = z.v; }
    for (const b of P.end) st(b);
  } catch (z) { if (z.k === 'x') rc = z.v; else if (z instanceof Error) { io.err(`awk: ${z.message}`); rc = 2; } else throw z; }
  emit(io, out);
  for (const k of Object.keys(redir)) { const [o, f] = k.split('\0'); if (o === '|') await runList(subShell(T), parseBash(f), io, linesOf(redir[k])); else if (/^\/dev\/std(out|err)$/.test(f)) emit(io, redir[k]); else try { (o === '>>' ? fsAppend : fsWrite)(normPath(f, T.cwd, T.user), redir[k], T.tok()); } catch (e) { io.err(`awk: cannot redirect to ${f}: ${why(e)}`); rc = 2; } }
  return rc;
};
CMDS.gawk = CMDS.awk;

// ===== jq =====
CMDS.jq = async (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a), prog = pos[0] || '.', r = await readFiles(T, pos.slice(1), stdin, io, 'jq'); if (r.rc) return 2;
  const vals = [], t = r.text.trim(); try { vals.push(JSON.parse(t)); } catch (e) { try { for (const l of t.split('\n')) if (l.trim()) vals.push(JSON.parse(l)); } catch (x) { io.err('jq: parse error: Invalid literal at line 1, column 1'); return 2; } }
  const split = (s, d) => { const o = []; let q = 0, c = '', str = false; for (let i = 0; i < s.length; i++) { const x = s[i]; if (x === '"' && s[i - 1] !== '\\') str = !str; if (!str) { if ('([{'.includes(x)) q++; if (')]}'.includes(x)) q--; if (!q && s.startsWith(d, i)) { o.push(c); c = ''; i += d.length - 1; continue; } } c += x; } return [...o, c]; };
  const bad = m => { throw new Error(m); };
  const ev = (s, v) => {
    s = s.trim(); let p = split(s, '|'); if (p.length > 1) return p.slice(1).reduce((l, x) => l.flatMap(y => ev(x, y)), ev(p[0], v));
    p = split(s, ','); if (p.length > 1) return p.flatMap(x => ev(x, v));
    for (const o of [' or ', ' and ']) { p = split(s, o); if (p.length > 1) { const l = p.map(x => ev(x, v)[0]); return [o === ' or ' ? l.some(Boolean) : l.every(Boolean)]; } }
    for (const o of ['==', '!=', '>=', '<=', '>', '<', '+', ' - ']) { p = split(s, o); if (p.length === 2 && p[0].trim()) { const [x, y] = p.map(z => ev(z, v)[0]); return [{ '==': JSON.stringify(x) === JSON.stringify(y), '!=': JSON.stringify(x) !== JSON.stringify(y), '>=': x >= y, '<=': x <= y, '>': x > y, '<': x < y, '+': (x ?? 0) + (y ?? 0), ' - ': x - y }[o]]; } }
    let m; if ((m = s.match(/^(\w+)\((.*)\)$/s))) { switch (m[1]) { case 'select': return ev(m[2], v)[0] ? [v] : []; case 'map': return [v.flatMap(x => ev(m[2], x))]; case 'test': return [new RegExp(ev(m[2], v)[0]).test(v)]; case 'contains': return [JSON.stringify(v).includes(JSON.stringify(ev(m[2], v)[0]).replace(/^"|"$/g, ''))]; case 'startswith': return [String(v).startsWith(ev(m[2], v)[0])]; case 'has': return [Object.hasOwn(v, ev(m[2], v)[0])]; case 'sort_by': return [v.slice().sort((x, y) => { const [p1, q1] = [ev(m[2], x)[0], ev(m[2], y)[0]]; return p1 < q1 ? -1 : +(p1 > q1); })]; case 'group_by': { const g = {}; for (const x of v) (g[JSON.stringify(ev(m[2], x)[0])] ||= []).push(x); return [Object.values(g)]; } case 'join': return [v.join(ev(m[2], v)[0])]; case 'not': return [!v]; } bad(`${m[1]}/1 is not defined`); }
    switch (s) { case 'keys': return [Object.keys(v).sort()]; case 'length': return [v == null ? 0 : typeof v === 'object' ? Object.keys(v).length : String(v).length]; case 'not': return [!v]; case 'unique': return [uniq(v).sort()]; case 'sort': return [v.slice().sort()]; case 'reverse': return [v.slice().reverse()]; case 'add': return [v.reduce((x, y) => x + y)]; case 'type': return [v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v]; case 'tostring': return [typeof v === 'string' ? v : JSON.stringify(v)]; case 'tonumber': return [+v]; case 'first': return [v[0]]; case 'last': return [v[v.length - 1]]; case '.': return [v]; case 'empty': return []; }
    if (s[0] === '[' && s.endsWith(']')) return [s.length > 2 ? ev(s.slice(1, -1), v) : []]; if (s[0] === '(' && s.endsWith(')')) return ev(s.slice(1, -1), v);
    if (s[0] === '{') { const o = {}; for (const f of split(s.slice(1, -1), ',')) { const c = split(f, ':'), n = c[0].trim().replace(/^"|"$/g, ''); o[n] = ev(c.length > 1 ? c.slice(1).join(':') : '.' + n, v)[0] ?? null; } return [o]; }
    if (/^(-?\d|"|true$|false$|null$)/.test(s)) { try { return [JSON.parse(s)]; } catch (e) { bad('syntax error'); } }
    if (s[0] !== '.') bad(`${s}/0 is not defined`);
    let cur = [v], rest = s; const re = /^\.?(?:([A-Za-z_]\w*)|"([^"]+)"|\[(-?\d+)\]|\[(-?\d*):(-?\d*)\]|\["([^"]+)"\]|(\[\]))\??/;
    while (rest && rest !== '.') { m = rest.match(re); if (!m) bad(`syntax error, unexpected '${rest}'`); rest = rest.slice(m[0].length); const k = m[1] ?? m[2] ?? m[6]; cur = cur.flatMap(x => { if (k !== undefined) { if (x == null) return [null]; if (typeof x !== 'object' || Array.isArray(x)) bad(`Cannot index ${Array.isArray(x) ? 'array' : typeof x} with "${k}"`); return [x[k] ?? null]; } if (m[3] !== undefined) return [(x || []).at(+m[3]) ?? null]; if (m[7]) { if (x == null || typeof x !== 'object') bad(`Cannot iterate over ${x === null ? 'null' : typeof x}`); return Object.values(x); } return [x.slice(m[4] ? +m[4] : 0, m[5] ? +m[5] : undefined)]; }); }
    return cur;
  };
  const show = (v, ind = '') => { const C = (c, s) => io.tty ? sgr(c, s) : s; if (v === null) return C('90', 'null'); if (typeof v === 'string') return C('32', JSON.stringify(v)); if (typeof v !== 'object') return String(v); const K = Object.keys(v), ar = Array.isArray(v); if (!K.length) return ar ? '[]' : '{}'; const c = flags.has('c'), nl = c ? '' : '\n' + ind + '  '; return (ar ? '[' : '{') + K.map(k => nl + (ar ? '' : C('1;34', JSON.stringify(k)) + (c ? ':' : ': ')) + show(v[k], ind + '  ')).join(',') + (c ? '' : '\n' + ind) + (ar ? ']' : '}'); };
  try { for (const v of vals) for (const o of ev(prog, v)) io.print(flags.has('r') && typeof o === 'string' ? o : show(o)); } catch (e) { io.err(`jq: error: ${e.message}`); return 5; }
};

// ===== python3 (small subset: print, numbers, strings, variables) =====
async function runPython(T, src, io, args) {
  const V = { __name__: '__main__' }; let no = 0;
  const lit = s => { s = s.trim(); let m; if ((m = s.match(/^f(["'])(.*)\1$/))) return m[2].replace(/\{([^}:]+)(?::([^}]*))?\}/g, (_, e, f) => { const v = lit(e); return f && /^\.\d+f$/.test(f) ? (+v).toFixed(+f.slice(1, -1)) : py(v); }); if ((m = s.match(/^(["'])((?:\\.|(?!\1).)*)\1$/))) return escSeq(m[2]); if ((m = s.match(/^(["'])((?:\\.|(?!\1).)*)\1\s*\*\s*(\d+)$/))) return m[2].repeat(+m[3]); if ((m = s.match(/^len\((.+)\)$/))) return String(lit(m[1])).length; if ((m = s.match(/^(?:str|int|float)\((.+)\)$/))) { const v = lit(m[1]); return s[0] === 's' ? py(v) : s[0] === 'i' ? Math.trunc(+v) : +v; } if ((m = s.match(/^(.+)\.(upper|lower|strip)\(\)$/))) { const v = String(lit(m[1])); return m[2] === 'upper' ? v.toUpperCase() : m[2] === 'lower' ? v.toLowerCase() : v.trim(); } if (/^[A-Za-z_]\w*$/.test(s)) { if (s in V) return V[s]; if (s === 'True') return true; if (s === 'False') return false; throw new Error(`NameError: name '${s}' is not defined`); } if (/["']/.test(s) && s.includes('+')) return s.split(/\s*\+\s*(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/).map(lit).join(''); try { return calc(s.replace(/[A-Za-z_]\w*/g, w => { if (!(w in V)) throw new Error(`NameError: name '${w}' is not defined`); return V[w]; })); } catch (e) { throw new Error(/^NameError/.test(e.message) ? e.message : e.message === 'division by zero' ? 'ZeroDivisionError: division by zero' : 'NotImplementedError: this lab runs only simple print() and assignment lines'); } };
  const py = v => v === true ? 'True' : v === false ? 'False' : typeof v === 'number' && !Number.isInteger(v) ? String(v) : String(v);
  const argsOf = s => s.trim() === '' ? [] : s.split(/,(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/);
  for (const raw of src.split(/\n|;(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/)) {
    no++; const l = raw.trim(); if (!l || l[0] === '#' || /^(import|from)\s/.test(l)) continue; let m;
    try { if ((m = l.match(/^print\((.*)\)$/))) io.print(argsOf(m[1]).map(x => py(/^\d+\s*\/\s*\d+$/.test(x.trim()) && Number.isInteger(lit(x)) ? lit(x).toFixed(1) : lit(x))).join(' ')); else if ((m = l.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/))) V[m[1]] = lit(m[2]); else lit(l); }
    catch (e) { io.err(`Traceback (most recent call last):\n  File "<string>", line ${no}, in <module>\n${e.message}`); return 1; }
  }
  return 0;
}
