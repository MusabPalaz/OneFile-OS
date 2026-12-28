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
  return parts.join('');
}

CMDS.pwd = (T, a, io) => io.print(T.cwd);
CMDS.true = () => 0;
CMDS.false = () => 1;
CMDS.clear = T => T.clear();
CMDS.sleep = async (T, a, io) => { const s = parseFloat(a[0] || '0'); if (s > 0 && !(await io.sleep(Math.min(s * 1000, 60000)))) return 130; return 0; };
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
CMDS.readlink = (T, a, io) => {
  const { flags, pos } = parseFlags(a);
  if (!pos[0]) return 1;
  if (flags.has('f')) { const w = walk(normPath(pos[0], T.cwd, T.user), true); if (!w) return 1; io.print(w.abs); return 0; }
  const w = walk(normPath(pos[0], T.cwd, T.user), false);
  if (!w || w.node.t !== 'l') return 1;
  io.print(w.node.target);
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
CMDS.realpath = (T, a, io) => { const w = walk(normPath(a[0] || '.', T.cwd, T.user)); if (!w) return 1; io.print(w.abs); };
CMDS.nano = async (T, a) => { await openTermEditor(T, 'nano', a[0]); };
CMDS.vi = async (T, a) => { await openTermEditor(T, 'vi', a[0]); };
CMDS.vim = CMDS.vi;

CMDS.python3 = async (T, a, io, stdin) => {
  if (!a.length && stdin) return runPython(T, stdin.join('\n'), io, []);
  if (a[0] === '-V' || a[0] === '--version') { io.print('Python 3.12.3'); return 0; }
  if (a[0] === '-c' && a[1]) return runPython(T, a[1], io, a.slice(2));
  if (a[0] && a[0][0] !== '-') {
    try { return await runPython(T, fsRead(normPath(a[0], T.cwd, T.user), T.tok()), io, a.slice(1)); }
    catch (e) { io.err(`python3: can't open file '${normPath(a[0], T.cwd, T.user)}': [Errno 2] ${why(e)}`); return 2; }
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

