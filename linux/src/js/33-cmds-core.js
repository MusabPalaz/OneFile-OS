// ---------- Core POSIX, file, text-processing, hash, archive, and utility commands ----------
function parseFlags(args, valueFlags = []) {
  const flags = new Set(), opts = {}, pos = [];
  let stopOpts = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (stopOpts || a === '-' || !a.startsWith('-')) { pos.push(a); continue; }
    if (a === '--') { stopOpts = true; continue; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const k = a.slice(2);
        if (valueFlags.includes(k) && i + 1 < args.length) opts[k] = args[++i];
        else flags.add(k);
      }
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const ch = a[j];
      if (valueFlags.includes(ch)) {
        if (j + 1 < a.length) opts[ch] = a.slice(j + 1);
        else if (i + 1 < args.length) opts[ch] = args[++i];
        break;
      }
      flags.add(ch);
    }
  }
  return { flags, opts, pos };
}

function readInputFiles(T, files, stdin, io, cmdName) {
  if (!files.length) return stdin ? stdin.join('\n') : '';
  const parts = [];
  for (const f of files) {
    if (f === '-') { parts.push(stdin ? stdin.join('\n') : ''); continue; }
    try { parts.push(fsRead(normPath(f, T.cwd, T.user), T.tok())); }
    catch (e) { io.err(`${cmdName}: ${e.message}`); return null; }
  }
  return parts.join('\n');
}

CMDS.pwd = (T, a, io) => io.print(T.cwd);
CMDS.true = () => 0;
CMDS.false = () => 1;
CMDS.clear = T => T.clear();
CMDS.exit = (T, a) => { T.closed = true; T.exit(); return +(a[0] || 0); };
CMDS.sleep = async (T, a, io) => { const s = parseFloat(a[0] || '0'); if (s > 0 && !(await io.sleep(Math.min(s * 1000, 60000)))) return 130; return 0; };
CMDS.echo = (T, a, io) => {
  let noNl = false, escMode = false, idx = 0;
  while (idx < a.length && /^-[neE]+$/.test(a[idx])) { if (a[idx].includes('n')) noNl = true; if (a[idx].includes('e')) escMode = true; idx++; }
  let s = a.slice(idx).join(' ');
  if (escMode) s = s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\');
  io.print(s);
};
CMDS.printf = (T, a, io) => {
  if (!a.length) return 0;
  let fmt = a[0].replace(/\\n/g, '\n').replace(/\\t/g, '\t'), i = 1;
  const out = fmt.replace(/%([sdufx])/g, (_, t) => { const v = a[i++] ?? ''; return t === 'd' || t === 'u' ? String(parseInt(v, 10) || 0) : t === 'x' ? (parseInt(v, 10) || 0).toString(16) : String(v); });
  io.print(out.replace(/\n$/, ''));
};
CMDS.cd = (T, a, io) => {
  let target = a[0];
  if (!target) target = T.env.HOME || ('/home/' + T.user);
  else if (target === '-') { target = T.prevCwd || T.cwd; io.print(target); }
  const abs = normPath(target, T.cwd, T.user);
  const w = walk(abs);
  if (!w) { io.err(`bash: cd: ${a[0]}: No such file or directory`); return 1; }
  if (w.node.t !== 'd') { io.err(`bash: cd: ${a[0]}: Not a directory`); return 1; }
  try { assertAccess(w.node, T.tok(), 1, abs); } catch (e) { io.err(`bash: cd: ${e.message}`); return 1; }
  T.prevCwd = T.cwd;
  T.cwd = abs;
  T.env.PWD = abs;
  return 0;
};

CMDS.ls = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  const all = flags.has('a') || flags.has('A'), long = flags.has('l'), hum = flags.has('h'), dirOnly = flags.has('d'), rec = flags.has('R');
  const targets = pos.length ? pos : ['.'];
  let rc = 0;
  const fmtEntry = (n) => {
    if (!long) return n.n + (n.t === 'd' && flags.has('F') ? '/' : n.t === 'l' && flags.has('F') ? '@' : '');
    const sz = hum ? fmtSizeH(fileSize(n)).padStart(5) : String(fileSize(n)).padStart(8);
    const links = n.t === 'd' ? 2 : 1;
    const nm = n.t === 'l' ? `${n.n} -> ${n.target}` : n.n;
    return `${modeStr(n)} ${String(links).padStart(2)} ${ownerName(n.uid).padEnd(8)} ${groupName(n.gid).padEnd(8)} ${sz} ${fmtDT(n.mt || SYS_DATE, 'ls')} ${nm}`;
  };
  const showDir = (p, label) => {
    const w = walk(p);
    if (!w) { io.err(`ls: cannot access '${label}': No such file or directory`); rc = 2; return; }
    if (w.node.t !== 'd' || dirOnly) { io.print(fmtEntry(w.node)); return; }
    let items;
    try { items = fsList(p, T.tok(), all); } catch (e) { io.err(`ls: cannot open directory '${label}': Permission denied`); rc = 2; return; }
    if (flags.has('t')) items.sort((x, y) => (y.mt || 0) - (x.mt || 0));
    else if (flags.has('S')) items.sort((x, y) => fileSize(y) - fileSize(x));
    if (flags.has('r')) items.reverse();
    if (targets.length > 1 || rec) io.print(label + ':');
    if (long) io.print(`total ${Math.ceil(items.reduce((s, n) => s + fileSize(n), 0) / 1024)}`);
    if (long || flags.has('1')) { for (const n of items) io.print(fmtEntry(n)); }
    else if (items.length) io.print(items.map(fmtEntry).join('  '));
    if (rec) for (const n of items) if (n.t === 'd') { io.print(''); showDir(joinPath(p, n.n), joinPath(label, n.n)); }
  };
  targets.forEach((t, i) => { if (i > 0) io.print(''); showDir(normPath(t, T.cwd, T.user), t); });
  return rc;
};

CMDS.cat = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const txt = readInputFiles(T, pos, stdin, io, 'cat');
  if (txt == null) return 1;
  if (flags.has('n')) io.print(txt.split('\n').map((l, i) => `${String(i + 1).padStart(6)}  ${l}`).join('\n'));
  else if (txt) io.print(txt.replace(/\n$/, ''));
};
CMDS.tac = (T, a, io, stdin) => {
  const txt = readInputFiles(T, a, stdin, io, 'tac');
  if (txt == null) return 1;
  io.print(txt.replace(/\n$/, '').split('\n').reverse().join('\n'));
};
CMDS.nl = (T, a, io, stdin) => CMDS.cat(T, ['-n', ...a], io, stdin);

CMDS.head = (T, a, io, stdin) => {
  const { opts, pos } = parseFlags(a, ['n']);
  const dashNum = a.find(x => /^-\d+$/.test(x));
  const n = dashNum ? +dashNum.slice(1) : +(opts.n || 10);
  const files = pos.filter(x => !/^-\d+$/.test(x));
  const txt = readInputFiles(T, files, stdin, io, 'head');
  if (txt == null) return 1;
  io.print(txt.replace(/\n$/, '').split('\n').slice(0, n).join('\n'));
};
CMDS.tail = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['n']);
  const dashNum = a.find(x => /^-\d+$/.test(x));
  const n = dashNum ? +dashNum.slice(1) : +(opts.n || 10);
  const files = pos.filter(x => !/^-\d+$/.test(x));
  const txt = readInputFiles(T, files, stdin, io, 'tail');
  if (txt == null) return 1;
  const lines = txt.replace(/\n$/, '').split('\n');
  io.print(lines.slice(-n).join('\n'));
  if (flags.has('f') && files[0]) {
    const p = normPath(files[0], T.cwd, T.user);
    let lastLen = txt.length;
    while (!io.cancelled && !T.closed) {
      if (!(await io.sleep(600))) break;
      try {
        const cur = fsRead(p, T.tok());
        if (cur.length > lastLen) { io.print(cur.slice(lastLen).replace(/\n$/, '')); lastLen = cur.length; }
      } catch (e) { break; }
    }
  }
};

CMDS.less = async (T, a, io, stdin) => {
  const txt = readInputFiles(T, a, stdin, io, 'less');
  if (txt == null) return 1;
  await openTermPager(T, a[0] || '(stdin)', txt);
};
CMDS.more = CMDS.less;

CMDS.grep = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  if (!pos.length) { io.err('Usage: grep [OPTION]... PATTERNS [FILE]...'); return 2; }
  const pat = pos[0], files = pos.slice(1);
  let re;
  try { re = new RegExp(flags.has('w') ? `\\b${pat}\\b` : pat, flags.has('i') ? 'i' : ''); }
  catch (e) { io.err(`grep: Invalid regular expression: ${pat}`); return 2; }
  const inv = flags.has('v'), cnt = flags.has('c'), num = flags.has('n'), only = flags.has('o');
  let matches = 0;

  const scanFile = (path, label, showName) => {
    let txt;
    try { txt = fsRead(path, T.tok()); } catch (e) { return; }
    const lines = txt.replace(/\n$/, '').split('\n');
    let fc = 0;
    lines.forEach((line, idx) => {
      const hit = re.test(line);
      if (hit !== inv) {
        fc++; matches++;
        if (!cnt) {
          const val = only && !inv ? (line.match(re) || [''])[0] : line;
          io.print((showName ? label + ':' : '') + (num ? (idx + 1) + ':' : '') + val);
        }
      }
    });
    if (cnt) io.print((showName ? label + ':' : '') + fc);
  };

  if (!files.length) {
    const lines = (stdin || []).join('\n').replace(/\n$/, '').split('\n');
    let fc = 0;
    lines.forEach((line, idx) => {
      if (!line && lines.length === 1) return;
      const hit = re.test(line);
      if (hit !== inv) { fc++; matches++; if (!cnt) io.print((num ? (idx + 1) + ':' : '') + (only && !inv ? (line.match(re) || [''])[0] : line)); }
    });
    if (cnt) io.print(String(fc));
  } else if (flags.has('r') || flags.has('R')) {
    const walkGrep = (p, lbl) => {
      const w = walk(p);
      if (!w) return;
      if (w.node.t === 'd') { for (const k of Object.keys(w.node.c)) walkGrep(joinPath(p, k), joinPath(lbl, k)); }
      else scanFile(p, lbl, true);
    };
    for (const f of files) walkGrep(normPath(f, T.cwd, T.user), f);
  } else {
    for (const f of files) {
      const p = normPath(f, T.cwd, T.user);
      if (!getNode(p)) { io.err(`grep: ${f}: No such file or directory`); return 2; }
      scanFile(p, f, files.length > 1);
    }
  }
  return matches > 0 ? 0 : 1;
};
CMDS.egrep = CMDS.grep;

CMDS.awk = (T, a, io, stdin) => {
  const { opts, pos } = parseFlags(a, ['F']);
  if (!pos.length) { io.err('Usage: awk [-F sep] \'{print $1}\' [file]'); return 1; }
  const prog = pos[0], files = pos.slice(1);
  const sep = opts.F ? (opts.F === '\\t' ? '\t' : opts.F) : null;
  const txt = readInputFiles(T, files, stdin, io, 'awk');
  if (txt == null) return 1;
  const lines = txt.replace(/\n$/, '').split('\n');
  const m = prog.match(/^(?:\/([^/]+)\/\s*)?\{\s*print(?:\s+(.*))?\s*\}$/);
  const filterRe = m && m[1] ? new RegExp(m[1]) : null;
  const expr = m ? (m[2] || '$0') : '$0';
  lines.forEach((line, idx) => {
    if (!line && lines.length === 1) return;
    if (filterRe && !filterRe.test(line)) return;
    const fields = sep ? line.split(sep) : line.trim().split(/\s+/);
    const nr = idx + 1, nf = fields.length;
    const out = expr.split(',').map(part => {
      part = part.trim();
      if (part === '$0') return line;
      if (part === 'NR') return nr;
      if (part === 'NF') return nf;
      if (part === '$NF') return fields[nf - 1] || '';
      const fm = part.match(/^\$(\d+)$/);
      if (fm) return fields[+fm[1] - 1] || '';
      return part.replace(/^["']|["']$/g, '');
    }).join(' ');
    io.print(out);
  });
};

CMDS.sed = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  if (!pos.length) { io.err('Usage: sed [OPTION]... script [file]'); return 1; }
  let script = pos[0], files = pos.slice(1);
  if (script === '-e' && files.length) { script = files.shift(); }
  const txt = readInputFiles(T, files, stdin, io, 'sed');
  if (txt == null) return 1;
  let lines = txt.replace(/\n$/, '').split('\n');
  const sub = script.match(/^s(.)(.*?)\1(.*?)\1([gi]*)$/);
  if (sub) {
    const re = new RegExp(sub[2], sub[4].includes('g') ? 'g' : '' + (sub[4].includes('i') ? 'i' : ''));
    lines = lines.map(l => l.replace(re, sub[3]));
  } else if (/^\d+d$/.test(script)) {
    const n = +script.slice(0, -1);
    lines = lines.filter((_, i) => i + 1 !== n);
  } else if (/^\d+p$/.test(script)) {
    const n = +script.slice(0, -1);
    lines = flags.has('n') ? [lines[n - 1] || ''] : lines;
  }
  const out = lines.join('\n');
  if (flags.has('i') && files[0]) fsWrite(normPath(files[0], T.cwd, T.user), out + '\n', T.tok());
  else io.print(out);
};

CMDS.cut = (T, a, io, stdin) => {
  const { opts, pos } = parseFlags(a, ['d', 'f', 'c']);
  const txt = readInputFiles(T, pos, stdin, io, 'cut');
  if (txt == null) return 1;
  const delim = opts.d || '\t';
  const fSpec = opts.f || opts.c || '1';
  const cols = [];
  for (const p of fSpec.split(',')) {
    if (p.includes('-')) { const [s, e] = p.split('-').map(Number); for (let k = s; k <= (e || s + 20); k++) cols.push(k); }
    else cols.push(+p);
  }
  for (const line of txt.replace(/\n$/, '').split('\n')) {
    if (opts.c) io.print(cols.map(c => line[c - 1] || '').join(''));
    else { const parts = line.split(delim); io.print(cols.map(c => parts[c - 1] ?? '').join(delim)); }
  }
};

CMDS.sort = (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['k']);
  const txt = readInputFiles(T, pos, stdin, io, 'sort');
  if (txt == null) return 1;
  let lines = txt.replace(/\n$/, '').split('\n').filter(Boolean);
  const kIdx = opts.k ? parseInt(opts.k, 10) - 1 : -1;
  lines.sort((x, y) => {
    const vx = kIdx >= 0 ? (x.trim().split(/\s+/)[kIdx] || '') : x;
    const vy = kIdx >= 0 ? (y.trim().split(/\s+/)[kIdx] || '') : y;
    return flags.has('n') ? (+vx || 0) - (+vy || 0) : vx.localeCompare(vy);
  });
  if (flags.has('r')) lines.reverse();
  if (flags.has('u')) lines = uniq(lines);
  io.print(lines.join('\n'));
};

CMDS.uniq = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const txt = readInputFiles(T, pos, stdin, io, 'uniq');
  if (txt == null) return 1;
  const lines = txt.replace(/\n$/, '').split('\n').filter(Boolean);
  const out = [];
  for (const l of lines) {
    if (out.length && out[out.length - 1].l === l) out[out.length - 1].c++;
    else out.push({ l, c: 1 });
  }
  const res = out.filter(x => flags.has('d') ? x.c > 1 : flags.has('u') ? x.c === 1 : true);
  io.print(res.map(x => flags.has('c') ? `${String(x.c).padStart(7)} ${x.l}` : x.l).join('\n'));
};

CMDS.wc = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const showAll = !flags.has('l') && !flags.has('w') && !flags.has('c');
  const format = (txt, name) => {
    const l = txt ? (txt.match(/\n/g) || []).length : 0;
    const w = txt.trim() ? txt.trim().split(/\s+/).length : 0;
    const c = new Blob([txt]).size;
    const cols = [];
    if (showAll || flags.has('l')) cols.push(String(l).padStart(4));
    if (showAll || flags.has('w')) cols.push(String(w).padStart(4));
    if (showAll || flags.has('c')) cols.push(String(c).padStart(4));
    if (name) cols.push(name);
    io.print(cols.join(' '));
  };
  if (!pos.length) { format((stdin || []).join('\n') + (stdin && stdin.length ? '\n' : ''), ''); return; }
  for (const f of pos) {
    try { format(fsRead(normPath(f, T.cwd, T.user), T.tok()), f); }
    catch (e) { io.err(`wc: ${e.message}`); return 1; }
  }
};

CMDS.tr = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const txt = (stdin || []).join('\n');
  if (flags.has('d') && pos[0]) { io.print(txt.replace(new RegExp('[' + pos[0].replace(/[[\]]/g, '\\$&') + ']', 'g'), '')); return; }
  if (pos[0] === 'a-z' && pos[1] === 'A-Z') { io.print(txt.toUpperCase()); return; }
  if (pos[0] === 'A-Z' && pos[1] === 'a-z') { io.print(txt.toLowerCase()); return; }
  io.print(txt);
};

CMDS.tee = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const txt = (stdin || []).join('\n') + (stdin && stdin.length ? '\n' : '');
  for (const f of pos) {
    try { if (flags.has('a')) fsAppend(normPath(f, T.cwd, T.user), txt, T.tok()); else fsWrite(normPath(f, T.cwd, T.user), txt, T.tok()); }
    catch (e) { io.err(`tee: ${e.message}`); }
  }
  io.print(txt.replace(/\n$/, ''));
};

CMDS.find = (T, a, io) => {
  let root = '.', i = 0;
  if (a[0] && !a[0].startsWith('-')) { root = a[0]; i = 1; }
  let namePat = null, icase = false, typeF = null, permSpec = null, userF = null, maxDepth = Infinity;
  for (; i < a.length; i++) {
    if (a[i] === '-name') namePat = a[++i];
    else if (a[i] === '-iname') { namePat = a[++i]; icase = true; }
    else if (a[i] === '-type') typeF = a[++i];
    else if (a[i] === '-perm') permSpec = a[++i];
    else if (a[i] === '-user') userF = a[++i];
    else if (a[i] === '-maxdepth') maxDepth = +a[++i];
  }
  const nameRe = namePat ? new RegExp('^' + namePat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', icase ? 'i' : '') : null;
  const startAbs = normPath(root, T.cwd, T.user);
  const w0 = walk(startAbs);
  if (!w0) { io.err(`find: '${root}': No such file or directory`); return 1; }

  const matchNode = (n) => {
    if (nameRe && !nameRe.test(n.n)) return false;
    if (typeF && n.t !== typeF) return false;
    if (userF && ownerName(n.uid) !== userF) return false;
    if (permSpec) {
      const m = n.mode !== undefined ? n.mode : 0o644;
      if (permSpec.startsWith('-') || permSpec.startsWith('/')) {
        const want = parseInt(permSpec.slice(1), 8);
        if (permSpec.startsWith('-') ? (m & want) !== want : (m & want) === 0) return false;
      } else if ((m & 0o7777) !== parseInt(permSpec, 8)) return false;
    }
    return true;
  };
  const walkRec = (n, dispPath, absPath, depth) => {
    if (matchNode(n)) io.print(dispPath);
    if (n.t !== 'd' || depth >= maxDepth) return;
    if (!canAccess(n, T.tok(), 4 | 1)) return;
    if (absPath === '/proc' || absPath === '/sys') return;
    for (const k of Object.keys(n.c).sort()) walkRec(n.c[k], dispPath === '/' ? '/' + k : dispPath.replace(/\/$/, '') + '/' + k, joinPath(absPath, k), depth + 1);
  };
  walkRec(w0.node, root, startAbs, 0);
};

CMDS.which = (T, a, io) => {
  let rc = 0;
  for (const c of a) {
    const p = ['/usr/local/sbin/' + c, '/usr/local/bin/' + c, '/usr/sbin/' + c, '/usr/bin/' + c].find(x => getNode(x));
    if (p) io.print(p); else rc = 1;
  }
  return rc;
};
CMDS.whereis = (T, a, io) => {
  for (const c of a) {
    const hits = ['/usr/bin/' + c, '/usr/sbin/' + c, '/etc/' + c].filter(x => getNode(x));
    io.print(`${c}:${hits.length ? ' ' + hits.join(' ') : ''}`);
  }
};
CMDS.type = (T, a, io) => {
  for (const c of a) {
    if (T.aliases[c]) io.print(`${c} is aliased to \`${T.aliases[c]}'`);
    else if (['cd', 'pwd', 'echo', 'export', 'unset', 'alias', 'history', 'exit', 'true', 'false'].includes(c)) io.print(`${c} is a shell builtin`);
    else {
      const p = ['/usr/sbin/' + c, '/usr/bin/' + c].find(x => getNode(x));
      if (p) io.print(`${c} is ${p}`); else { io.err(`bash: type: ${c}: not found`); return 1; }
    }
  }
};
CMDS.file = (T, a, io) => {
  for (const f of a) {
    const w = walk(normPath(f, T.cwd, T.user), false);
    if (!w) { io.print(`${f}: cannot open (No such file or directory)`); continue; }
    const n = w.node;
    if (n.t === 'd') io.print(`${f}: directory`);
    else if (n.t === 'l') io.print(`${f}: symbolic link to ${n.target}`);
    else if (n.bin) io.print(`${f}: ELF 64-bit LSB pie executable, x86-64, dynamically linked${(n.mode & 0o4000) ? ', setuid' : ''}`);
    else if (n.text != null && n.text.startsWith('#!')) io.print(`${f}: Bourne-Again shell script, ASCII text executable`);
    else if (n.text != null) io.print(`${f}: ASCII text`);
    else io.print(`${f}: data`);
  }
};
CMDS.stat = (T, a, io) => {
  for (const f of a) {
    const w = walk(normPath(f, T.cwd, T.user), false);
    if (!w) { io.err(`stat: cannot stat '${f}': No such file or directory`); return 1; }
    const n = w.node, m = (n.mode !== undefined ? n.mode : 0o644).toString(8).padStart(4, '0');
    io.print(`  File: ${f}${n.t === 'l' ? ' -> ' + n.target : ''}\n  Size: ${fileSize(n)}\t\tBlocks: ${Math.ceil(fileSize(n) / 512)}\tIO Block: 4096   ${n.t === 'd' ? 'directory' : n.t === 'l' ? 'symbolic link' : 'regular file'}\nAccess: (${m}/${modeStr(n)})  Uid: (${String(n.uid).padStart(5)}/${ownerName(n.uid).padStart(8)})   Gid: (${String(n.gid).padStart(5)}/${groupName(n.gid).padStart(8)})\nModify: ${fmtDT(n.mt || SYS_DATE, 'iso_sec')}`);
  }
};

CMDS.touch = (T, a, io) => {
  for (const f of a) {
    if (f.startsWith('-')) continue;
    const p = normPath(f, T.cwd, T.user), n = getNode(p);
    try { if (n) { assertAccess(n, T.tok(), 2, p); n.mt = Date.now(); fsChanged(); } else fsWrite(p, '', T.tok()); }
    catch (e) { io.err(`touch: ${e.message}`); return 1; }
  }
};
CMDS.mkdir = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  for (const d of pos) {
    try { fsMkdir(normPath(d, T.cwd, T.user), T.tok(), flags.has('p')); }
    catch (e) { io.err(`mkdir: ${e.message}`); return 1; }
  }
};
CMDS.rmdir = (T, a, io) => {
  for (const d of a) {
    try { fsRm(normPath(d, T.cwd, T.user), T.tok(), { rmdir: true }); }
    catch (e) { io.err(`rmdir: ${e.message}`); return 1; }
  }
};
CMDS.cp = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (pos.length < 2) { io.err('cp: missing file operand'); return 1; }
  const dst = normPath(pos[pos.length - 1], T.cwd, T.user);
  for (const s of pos.slice(0, -1)) {
    try { fsCp(normPath(s, T.cwd, T.user), dst, T.tok(), { recursive: flags.has('r') || flags.has('R') || flags.has('a') }); }
    catch (e) { io.err(`cp: ${e.message}`); return 1; }
  }
};
CMDS.mv = (T, a, io) => {
  const { pos } = parseFlags(a);
  if (pos.length < 2) { io.err('mv: missing file operand'); return 1; }
  const dst = normPath(pos[pos.length - 1], T.cwd, T.user);
  for (const s of pos.slice(0, -1)) {
    try { fsMv(normPath(s, T.cwd, T.user), dst, T.tok()); }
    catch (e) { io.err(`mv: ${e.message}`); return 1; }
  }
};
CMDS.rm = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  const rec = flags.has('r') || flags.has('R'), force = flags.has('f');
  for (const f of pos) {
    try { fsRm(normPath(f, T.cwd, T.user), T.tok(), { recursive: rec, force }); }
    catch (e) { if (!force) { io.err(`rm: ${e.message}`); return 1; } }
  }
};
CMDS.ln = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (!flags.has('s') || pos.length < 2) { io.err('Usage: ln -s TARGET LINK_NAME'); return 1; }
  try { fsSymlink(pos[0], normPath(pos[1], T.cwd, T.user), T.tok()); }
  catch (e) { io.err(`ln: ${e.message}`); return 1; }
};
CMDS.readlink = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (!pos[0]) return 1;
  if (flags.has('f')) { const w = walk(normPath(pos[0], T.cwd, T.user), true); if (!w) return 1; io.print(w.abs); return 0; }
  const w = walk(normPath(pos[0], T.cwd, T.user), false);
  if (!w || w.node.t !== 'l') return 1;
  io.print(w.node.target);
};
CMDS.chmod = (T, a, io) => {
  const rec = a[0] === '-R' ? (a.shift(), true) : false;
  if (a.length < 2) { io.err('Usage: chmod [-R] MODE FILE...'); return 1; }
  const mode = a[0];
  for (const f of a.slice(1)) {
    try { fsChmod(normPath(f, T.cwd, T.user), mode, T.tok(), rec); }
    catch (e) { io.err(`chmod: ${e.message}`); return 1; }
  }
};
CMDS.chown = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (pos.length < 2) { io.err('Usage: chown [-R] OWNER[:GROUP] FILE...'); return 1; }
  const [un, gn] = pos[0].split(':');
  const u = un ? userByName(un) : null;
  const g = gn ? groupByName(gn) : (un && pos[0].includes(':') && u ? groupByGid(u.gid) : null);
  if (un && !u) { io.err(`chown: invalid user: '${un}'`); return 1; }
  if (gn && !g) { io.err(`chown: invalid group: '${gn}'`); return 1; }
  for (const f of pos.slice(1)) {
    try { fsChown(normPath(f, T.cwd, T.user), u ? u.uid : null, g ? g.gid : null, T.tok(), flags.has('R')); }
    catch (e) { io.err(`chown: ${e.message}`); return 1; }
  }
};
CMDS.chgrp = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (pos.length < 2) return 1;
  const g = groupByName(pos[0]);
  if (!g) { io.err(`chgrp: invalid group: '${pos[0]}'`); return 1; }
  for (const f of pos.slice(1)) {
    try { fsChown(normPath(f, T.cwd, T.user), null, g.gid, T.tok(), flags.has('R')); }
    catch (e) { io.err(`chgrp: ${e.message}`); return 1; }
  }
};

// Hashing, encoding, strings, hexdump, diff, archives
const mkHashCmd = (alg) => (T, a, io, stdin) => {
  if (!a.length) {
    const txt = (stdin || []).join('\n') + (stdin && stdin.length ? '\n' : '');
    io.print(`${HASHERS[alg](new TextEncoder().encode(txt))}  -`);
    return 0;
  }
  let rc = 0;
  for (const f of a) {
    try { io.print(`${hashFile(normPath(f, T.cwd, T.user), T.tok(), alg)}  ${f}`); }
    catch (e) { io.err(`${lc(alg)}sum: ${e.message}`); rc = 1; }
  }
  return rc;
};
CMDS.sha256sum = mkHashCmd('SHA256');
CMDS.sha1sum = mkHashCmd('SHA1');
CMDS.md5sum = mkHashCmd('MD5');

CMDS.base64 = (T, a, io, stdin) => {
  const { flags, pos } = parseFlags(a);
  const txt = readInputFiles(T, pos, stdin, io, 'base64');
  if (txt == null) return 1;
  try { io.print(flags.has('d') ? b64dec(txt) : b64enc(txt.replace(/\n$/, ''))); }
  catch (e) { io.err('base64: invalid input'); return 1; }
};
CMDS.strings = (T, a, io) => {
  if (!a[0]) return 1;
  try {
    const txt = fsRead(normPath(a[0], T.cwd, T.user), T.tok());
    for (const m of txt.match(/[\x20-\x7e]{4,}/g) || []) io.print(m);
  } catch (e) { io.err(`strings: ${e.message}`); return 1; }
};
CMDS.xxd = (T, a, io) => {
  if (!a[0]) return 1;
  try {
    const bytes = new TextEncoder().encode(fsRead(normPath(a[0], T.cwd, T.user), T.tok())).slice(0, 512);
    for (let i = 0; i < bytes.length; i += 16) {
      const slice = Array.from(bytes.slice(i, i + 16));
      const hx = slice.map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(47);
      const asc = slice.map(b => b >= 32 && b < 127 ? String.fromCharCode(b) : '.').join('');
      io.print(`${i.toString(16).padStart(8, '0')}: ${hx}  ${asc}`);
    }
  } catch (e) { io.err(`xxd: ${e.message}`); return 1; }
};
CMDS.hexdump = CMDS.xxd;

CMDS.diff = (T, a, io) => {
  if (a.length < 2) { io.err('diff: missing operand'); return 2; }
  try {
    const l1 = fsRead(normPath(a[0], T.cwd, T.user), T.tok()).split('\n');
    const l2 = fsRead(normPath(a[1], T.cwd, T.user), T.tok()).split('\n');
    let diffs = 0;
    const max = Math.max(l1.length, l2.length);
    for (let i = 0; i < max; i++) {
      if (l1[i] !== l2[i]) {
        diffs++;
        if (l1[i] !== undefined) io.print(`< ${l1[i]}`);
        if (l2[i] !== undefined) io.print(`> ${l2[i]}`);
      }
    }
    return diffs ? 1 : 0;
  } catch (e) { io.err(`diff: ${e.message}`); return 2; }
};

CMDS.tar = (T, a, io) => {
  const { flags, opts, pos } = parseFlags(a, ['f', 'C']);
  const arch = opts.f;
  if (!arch) { io.err('tar: Must specify archive file with -f'); return 2; }
  const archPath = normPath(arch, T.cwd, T.user);
  if (flags.has('c')) {
    const entries = {};
    const pack = (p, rel) => {
      const w = walk(p);
      if (!w) throw fsErr('ENOENT', rel);
      if (w.node.t === 'd') { for (const k of Object.keys(w.node.c)) pack(joinPath(p, k), rel + '/' + k); }
      else entries[rel] = w.node.text != null ? w.node.text : '';
    };
    try {
      for (const t of pos) pack(normPath(t, T.cwd, T.user), t);
      fsWrite(archPath, JSON.stringify({ tarArchive: true, entries }), T.tok());
      if (flags.has('v')) Object.keys(entries).forEach(k => io.print(k));
    } catch (e) { io.err(`tar: ${e.message}`); return 2; }
  } else if (flags.has('t') || flags.has('x')) {
    try {
      const raw = fsRead(archPath, T.tok());
      const data = JSON.parse(raw);
      const destBase = opts.C ? normPath(opts.C, T.cwd, T.user) : T.cwd;
      for (const [k, v] of Object.entries(data.entries || {})) {
        if (flags.has('v') || flags.has('t')) io.print(k);
        if (flags.has('x')) {
          const out = normPath(k, destBase, T.user);
          fsMkdir(parentPath(out), T.tok(), true);
          fsWrite(out, v, T.tok());
        }
      }
    } catch (e) { io.err(`tar: ${e.message}`); return 2; }
  }
};

CMDS.env = (T, a, io) => { for (const [k, v] of Object.entries(T.env)) io.print(`${k}=${v}`); };
CMDS.printenv = (T, a, io) => a.length ? io.print(T.env[a[0]] || '') : CMDS.env(T, a, io);
CMDS.export = (T, a) => { for (const x of a) { const i = x.indexOf('='); if (i > 0) T.env[x.slice(0, i)] = x.slice(i + 1); } };
CMDS.unset = (T, a) => { for (const k of a) delete T.env[k]; };
CMDS.alias = (T, a, io) => {
  if (!a.length) { for (const [k, v] of Object.entries(T.aliases)) io.print(`alias ${k}='${v}'`); return; }
  for (const x of a) { const i = x.indexOf('='); if (i > 0) T.aliases[x.slice(0, i)] = x.slice(i + 1); }
};
CMDS.history = (T, a, io) => {
  if (a[0] === '-c') { T.hist = []; T.hi = 0; return; }
  T.hist.forEach((h, i) => io.print(`${String(i + 1).padStart(5)}  ${h}`));
};
CMDS.date = (T, a, io) => io.print(fmtDT(Date.now(), 'date') + ' ' + ST.tz);
CMDS.cal = (T, a, io) => {
  const p = localParts(Date.now());
  io.print(`    ${MONTHS[p.mo - 1]} ${p.y}`);
  io.print('Su Mo Tu We Th Fr Sa');
  const first = new Date(Date.UTC(p.y, p.mo - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(p.y, p.mo, 0)).getUTCDate();
  let row = '   '.repeat(first);
  for (let d = 1; d <= days; d++) {
    row += String(d).padStart(2, ' ') + ' ';
    if ((first + d) % 7 === 0 || d === days) { io.print(row.trimEnd()); row = ''; }
  }
};
CMDS.basename = (T, a, io) => io.print(baseName(a[0] || ''));
CMDS.dirname = (T, a, io) => io.print(parentPath(a[0] || '.'));
CMDS.realpath = (T, a, io) => { const w = walk(normPath(a[0] || '.', T.cwd, T.user)); if (!w) return 1; io.print(w.abs); };
CMDS.tree = (T, a, io) => {
  const root = normPath(a[0] || '.', T.cwd, T.user);
  const w = walk(root);
  if (!w || w.node.t !== 'd') { io.err(`${a[0] || '.'} [error opening dir]`); return 1; }
  let dirs = 0, files = 0;
  io.print(a[0] || '.');
  const walkT = (n, pref) => {
    const kids = Object.values(n.c).filter(x => !x.n.startsWith('.')).sort((x, y) => x.n.localeCompare(y.n));
    kids.forEach((k, idx) => {
      const last = idx === kids.length - 1;
      io.print(pref + (last ? '└── ' : '├── ') + k.n);
      if (k.t === 'd') { dirs++; walkT(k, pref + (last ? '    ' : '│   ')); } else files++;
    });
  };
  walkT(w.node, '');
  io.print(`\n${dirs} directories, ${files} files`);
};

CMDS.nano = async (T, a) => { await openTermEditor(T, 'nano', a[0]); };
CMDS.vi = async (T, a) => { await openTermEditor(T, 'vi', a[0]); };
CMDS.vim = CMDS.vi;

CMDS.python3 = async (T, a, io) => {
  if (a[0] === '-c' && a[1]) {
    const m = a[1].match(/^print\((["'])(.*)\1\)$/);
    io.print(m ? m[2] : '[python3 executed]');
    return 0;
  }
  if (a[0] === '-m' && a[1] === 'http.server') {
    const port = +(a[2] || 8000);
    const p = spawnProc({ name: 'python3', path: '/usr/bin/python3', cmd: `python3 -m http.server ${port}`, user: T.user, tty: T.tty, kind: 'bg' });
    RT.httpServers[port] = p.pid;
    io.print(`Serving HTTP on 0.0.0.0 port ${port} (http://0.0.0.0:${port}/) ... (Ctrl+C to stop)`);
    while (!io.cancelled && !T.closed) { if (!(await io.sleep(300))) break; }
    delete RT.httpServers[port];
    killProc(p.pid, 15);
    return 0;
  }
  io.print('Python 3.12.3 (main, Ubuntu 24.04) [GCC 13.2.0] on linux\nUse python3 -c "..." or python3 -m http.server 8080.');
};

Object.assign(MAN_PAGES, {
  ls: 'LS(1)\nNAME\n    ls - list directory contents\nSYNOPSIS\n    ls [OPTION]... [FILE]...\nOPTIONS\n    -a    do not ignore entries starting with .\n    -l    use a long listing format\n    -h    with -l, print human readable sizes (e.g., 1K 234M)\n    -R    list subdirectories recursively\n    -t    sort by time, newest first',
  chmod: 'CHMOD(1)\nNAME\n    chmod - change file mode bits\nSYNOPSIS\n    chmod [OPTION]... MODE[,MODE]... FILE...\nEXAMPLES\n    chmod +x script.sh      Add execute bit\n    chmod 755 script.sh     rwxr-xr-x\n    chmod 4755 binary       Set SUID bit',
  find: 'FIND(1)\nNAME\n    find - search for files in a directory hierarchy\nSYNOPSIS\n    find [path...] [expression]\nEXAMPLES\n    find /etc -name "*.conf"\n    find / -perm -4000 2>/dev/null   Find SUID binaries',
  grep: 'GREP(1)\nNAME\n    grep - print lines that match patterns\nOPTIONS\n    -i    ignore case distinctions\n    -n    prefix each line with line number\n    -v    invert match\n    -r    search directories recursively\n    -c    print only a count of matching lines',
});

CMDS.man = async (T, a, io) => {
  const topic = a[0];
  if (!topic) { io.err('What manual page do you want?'); return 1; }
  const txt = MAN_PAGES[topic] || `${topic.toUpperCase()}(1)                 Ubuntu General Commands Manual\n\nNAME\n    ${topic} - Linux command in Linux Lab\n\nDESCRIPTION\n    Run "${topic} --help" or search "${topic}" in Firefox -> SS64 Bash for full flags and examples.`;
  await openTermPager(T, `Manual page ${topic}(1)`, txt);
};
CMDS.help = (T, a, io) => {
  io.print('Linux Lab Bash Built-ins & Available Commands:\n\n' +
    'Files & Text : ls, cd, pwd, cat, head, tail, grep, awk, sed, cut, sort, uniq, wc, find, tree, nano, vi, diff\n' +
    'Perms & Hash : chmod, chown, chgrp, sha256sum, md5sum, sha1sum, base64, strings, file, stat, tar\n' +
    'Users & Sudo : whoami, id, groups, who, w, last, lastb, sudo, su, useradd, usermod, userdel, passwd, faillock\n' +
    'System & Logs: ps, top, kill, systemctl, journalctl, crontab, dmesg, lsblk, df, free, uname, uptime, lsof\n' +
    'Net & SOC    : ip, ss, netstat, ping, traceroute, dig, curl, ufw, iptables, ssh, smbclient, auditctl, ausearch, aureport, clamscan, apt');
};
