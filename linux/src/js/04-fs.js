// ---------- POSIX filesystem, virtual /proc & /dev, permissions, Trash ----------
function fsErr(code, path, detail) {
  const msg = code === 'ENOENT' ? `${path}: No such file or directory`
    : code === 'EACCES' ? `${path}: Permission denied`
    : code === 'EEXIST' ? `${path}: File exists`
    : code === 'EISDIR' ? `${path}: Is a directory`
    : code === 'ENOTDIR' ? `${path}: Not a directory`
    : code === 'ENOTEMPTY' ? `${path}: Directory not empty`
    : code === 'ELOOP' ? `${path}: Too many levels of symbolic links`
    : code === 'EROFS' ? `${path}: Read-only file system`
    : `${path}: ${detail || code}`;
  return Object.assign(new Error(msg), { code });
}

const TOTAL_DISK = 489540000000;
const BASE_DISK_USED = 14820000000;

function makeToken(userName, asRoot) {
  if (asRoot || userName === 'root') return { user: 'root', uid: 0, gid: 0, gids: new Set([0]), root: true };
  const u = userByName(userName);
  if (!u) return { user: userName, uid: 65534, gid: 65534, gids: new Set([65534]), root: false };
  const gids = new Set([u.gid]);
  for (const g of ST.groups) if (g.members.includes(u.name)) gids.add(g.gid);
  return { user: u.name, uid: u.uid, gid: u.gid, gids, root: u.uid === 0 };
}
function curToken() { return RT.session ? makeToken(RT.session.user, false) : makeToken('root', true); }

function expandTilde(p, user) {
  if (!p) return p;
  if (p === '~' || p.startsWith('~/')) {
    const u = userByName(user || (RT.session && RT.session.user) || MASTER);
    return (u ? u.home : '/home/' + MASTER) + p.slice(1);
  }
  const m = p.match(/^~([A-Za-z0-9._-]+)(\/.*)?$/);
  if (m) { const u = userByName(m[1]); if (u) return u.home + (m[2] || ''); }
  return p;
}

function normPath(p, cwd = '/', user) {
  p = expandTilde(String(p || ''), user).trim();
  if (!p) return cwd || '/';
  const full = p.startsWith('/') ? p : (cwd === '/' ? '/' : cwd + '/') + p;
  const out = [];
  for (const part of full.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { out.pop(); continue; }
    out.push(part);
  }
  return '/' + out.join('/');
}
function parentPath(p) { const n = normPath(p); if (n === '/') return '/'; const i = n.lastIndexOf('/'); return i <= 0 ? '/' : n.slice(0, i); }
function baseName(p) { const n = normPath(p); if (n === '/') return '/'; const i = n.lastIndexOf('/'); return n.slice(i + 1); }
function joinPath(a, b) { return a === '/' ? '/' + b : a + '/' + b; }
function extOf(name) { const i = name.lastIndexOf('.'); return i > 0 ? lc(name.slice(i + 1)) : ''; }

// ---------- Virtual /proc and /dev nodes ----------
function virtualNode(path) {
  const p = normPath(path);
  if (p === '/proc') return D('proc', [
    F('cpuinfo', 0), F('meminfo', 0), F('uptime', 0), F('version', 0), F('loadavg', 0), F('swaps', 0), F('mounts', 0),
    D('net', [F('tcp', 0)]),
    ...RT.procs.map(pr => D(String(pr.pid), [])),
  ], { ro: true });
  if (p === '/proc/cpuinfo') {
    const blocks = [];
    for (let i = 0; i < HW.logical; i++) blocks.push(`processor\t: ${i}\nvendor_id\t: GenuineIntel\nmodel name\t: ${HW.cpu}\ncpu MHz\t\t: ${HW.mhz}\ncache size\t: 18432 KB\ncpu cores\t: ${HW.cores}\n`);
    return F('cpuinfo', 0, { text: blocks.join('\n'), mode: 0o444, ro: true });
  }
  if (p === '/proc/meminfo') {
    const tot = HW.ramMB * 1024, used = procMemKB(), free = Math.max(512000, tot - used - 2400000);
    return F('meminfo', 0, { text: `MemTotal:       ${tot} kB\nMemFree:        ${free} kB\nMemAvailable:   ${free + 2100000} kB\nBuffers:          320400 kB\nCached:          2079600 kB\nSwapTotal:       2097152 kB\nSwapFree:        2097152 kB\n`, mode: 0o444, ro: true });
  }
  if (p === '/proc/uptime') {
    const up = Math.max(1, (Date.now() - (RT.bootTime || Date.now())) / 1000).toFixed(2);
    return F('uptime', 0, { text: `${up} ${(up * 8.4).toFixed(2)}\n`, mode: 0o444, ro: true });
  }
  if (p === '/proc/version') return F('version', 0, { text: `Linux version ${OS.kernel} (buildd@lcy02-amd64-042) (x86_64-linux-gnu-gcc-13 (Ubuntu 13.2.0-23ubuntu4) 13.2.0) #48-Ubuntu SMP PREEMPT_DYNAMIC\n`, mode: 0o444, ro: true });
  if (p === '/proc/loadavg') {
    const l = ((RT.cpuTotal || 4) / 100 * 1.4).toFixed(2);
    return F('loadavg', 0, { text: `${l} ${(l * 0.85).toFixed(2)} ${(l * 0.7).toFixed(2)} 1/${RT.procs.length + 120} ${RT.nextPid || 1200}\n`, mode: 0o444, ro: true });
  }
  if (p === '/proc/swaps') return F('swaps', 0, { text: 'Filename\t\t\t\tType\t\tSize\t\tUsed\t\tPriority\n/swap.img                               file\t\t2097148\t\t0\t\t-2\n', mode: 0o444, ro: true });
  if (p === '/proc/mounts') return F('mounts', 0, { text: '/dev/nvme0n1p2 / ext4 rw,relatime,errors=remount-ro 0 0\nproc /proc proc rw,nosuid,nodev,noexec,relatime 0 0\n/dev/nvme0n1p1 /boot/efi vfat rw,relatime 0 0\n', mode: 0o444, ro: true });
  if (p === '/proc/net') return D('net', [F('tcp', 0)], { ro: true });
  if (p === '/proc/net/tcp') {
    const lines = ['  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode'];
    let i = 0;
    for (const c of connections()) if (c.proto === 'TCP') lines.push(`  ${String(i++).padStart(2)}: ${c.la.padEnd(20)} ${c.ra.padEnd(18)} ${c.state === 'LISTEN' ? '0A' : '01'} 00000000:00000000 00:00000000 00000000     0        0 ${10000 + i}`);
    return F('tcp', 0, { text: lines.join('\n') + '\n', mode: 0o444, ro: true });
  }
  const pm = p.match(/^\/proc\/(\d+)(?:\/(cmdline|comm|status|exe))?$/);
  if (pm) {
    const pr = procByPid(+pm[1]);
    if (!pr) return null;
    const u = userByName(pr.user);
    if (!pm[2]) return D(String(pr.pid), [F('cmdline', 0), F('comm', 0), F('status', 0), L('exe', pr.path)], { uid: u ? u.uid : 0, gid: u ? u.gid : 0, ro: true });
    if (pm[2] === 'cmdline') return F('cmdline', 0, { text: (pr.cmd || pr.path || pr.name) + '\n', mode: 0o444, ro: true });
    if (pm[2] === 'comm') return F('comm', 0, { text: pr.name + '\n', mode: 0o444, ro: true });
    if (pm[2] === 'status') return F('status', 0, { text: `Name:\t${pr.name}\nState:\tS (sleeping)\nPid:\t${pr.pid}\nPPid:\t${pr.ppid}\nUid:\t${u ? u.uid : 0}\t${u ? u.uid : 0}\t${u ? u.uid : 0}\t${u ? u.uid : 0}\nVmRSS:\t   ${pr.mem} kB\n`, mode: 0o444, ro: true });
    if (pm[2] === 'exe') return L('exe', pr.path, { ro: true });
  }
  if (p === '/dev') {
    const devs = [
      F('null', 0, { text: '', mode: 0o666, dev: 'chr' }), F('zero', 0, { text: '\0', mode: 0o666, dev: 'chr' }),
      F('urandom', 0, { text: 'random', mode: 0o666, dev: 'chr' }), F('tty', 0, { mode: 0o666, dev: 'chr' }),
      F('nvme0n1', 0, { mode: 0o660, gid: 6, dev: 'blk' }), F('nvme0n1p1', 0, { mode: 0o660, gid: 6, dev: 'blk' }),
      F('nvme0n1p2', 0, { mode: 0o660, gid: 6, dev: 'blk' }),
    ];
    if (ST.usb.plugged) devs.push(F('sdb', 0, { mode: 0o660, gid: 6, dev: 'blk' }), F('sdb1', 0, { mode: 0o660, gid: 6, dev: 'blk' }));
    return D('dev', devs, { ro: true });
  }
  if (p.startsWith('/dev/')) {
    const vd = virtualNode('/dev');
    return vd.c[baseName(p)] || null;
  }
  return null;
}

function usbMountPath() { return '/media/' + MASTER + '/' + USB_DEV.label; }

function walk(path, followLast = true, depth = 0) {
  if (depth > 16) throw fsErr('ELOOP', path);
  const abs = normPath(path);
  const v = virtualNode(abs);
  if (v) return { node: v, parent: null, chain: [v], abs, virt: true };

  // USB mount overlay
  if (ST.usb.plugged && ST.usb.mounted && (abs === usbMountPath() || abs.startsWith(usbMountPath() + '/'))) {
    const rest = abs.slice(usbMountPath().length).split('/').filter(Boolean);
    let n = ST.usb.root; const chain = [n];
    for (const part of rest) {
      if (n.t !== 'd' || !n.c[part]) return null;
      n = n.c[part]; chain.push(n);
    }
    return { node: n, parent: chain.length > 1 ? chain[chain.length - 2] : null, chain, abs, usb: true };
  }

  // NAS / SMB mount overlay
  if (typeof nasWalk === 'function') {
    const nm = nasWalk(abs);
    if (nm) return nm;
  }

  const parts = abs.split('/').filter(Boolean);
  let curPath = '';
  let node = ST.fs;
  const chain = [node];
  for (let i = 0; i < parts.length; i++) {
    if (node.t !== 'd') return null;
    const child = node.c[parts[i]];
    if (!child) return null;
    curPath += '/' + child.n;
    const isLast = i === parts.length - 1;
    if (child.t === 'l' && (!isLast || followLast)) {
      const target = normPath(child.target, parentPath(curPath));
      const rem = parts.slice(i + 1).join('/');
      return walk(rem ? joinPath(target, rem) : target, followLast, depth + 1);
    }
    node = child;
    chain.push(node);
  }
  return { node, parent: chain.length > 1 ? chain[chain.length - 2] : null, chain, abs };
}
const getNode = (p, follow = true) => { try { const w = walk(p, follow); return w ? w.node : null; } catch (e) { return null; } };

// ---------- POSIX Permissions ----------
// bit: 4 = read, 2 = write, 1 = exec
function canAccess(node, tok, bit) {
  if (!node) return false;
  if (!tok || tok.root) return true;
  const m = node.mode !== undefined ? node.mode : (node.t === 'd' ? 0o755 : 0o644);
  if (tok.uid === node.uid) return ((m >> 6) & bit) === bit;
  if (tok.gids && tok.gids.has(node.gid)) return ((m >> 3) & bit) === bit;
  return (m & bit) === bit;
}
function assertAccess(node, tok, bit, path) {
  if (!canAccess(node, tok, bit)) throw fsErr('EACCES', path);
}
function checkParentsExec(path, tok) {
  if (!tok || tok.root) return;
  const abs = normPath(path);
  if (abs === '/' || abs.startsWith('/proc') || abs.startsWith('/dev')) return;
  const w = walk(parentPath(abs));
  if (w && w.node) assertAccess(w.node, tok, 1, parentPath(abs));
}

function modeStr(n) {
  const tc = n.t === 'd' ? 'd' : n.t === 'l' ? 'l' : (n.dev === 'blk' ? 'b' : n.dev === 'chr' ? 'c' : '-');
  const m = n.mode !== undefined ? n.mode : (n.t === 'd' ? 0o755 : 0o644);
  const tri = (shift, specBit, specChar, specCap) => {
    const r = (m >> shift) & 4 ? 'r' : '-';
    const w = (m >> shift) & 2 ? 'w' : '-';
    const x = (m >> shift) & 1;
    let xc = x ? 'x' : '-';
    if (specBit && (m & specBit)) xc = x ? specChar : specCap;
    return r + w + xc;
  };
  return tc + tri(6, 0o4000, 's', 'S') + tri(3, 0o2000, 's', 'S') + tri(0, 0o1000, 't', 'T');
}

function parseMode(expr, curMode) {
  if (/^[0-7]{3,4}$/.test(expr)) return parseInt(expr, 8) & 0o7777;
  let m = curMode !== undefined ? curMode : 0o644;
  for (const clause of expr.split(',')) {
    const cm = clause.match(/^([ugoa]*)([+\-=])([rwxstX]*)$/);
    if (!cm) throw new Error(`chmod: invalid mode: '${expr}'`);
    const who = cm[1] || 'a';
    const op = cm[2];
    const perms = cm[3];
    let bits = 0;
    if (perms.includes('r')) bits |= 4;
    if (perms.includes('w')) bits |= 2;
    if (perms.includes('x') || (perms.includes('X') && ((curMode & 0o111) !== 0))) bits |= 1;
    let mask = 0;
    if (who.includes('a') || who.includes('u')) mask |= (bits << 6);
    if (who.includes('a') || who.includes('g')) mask |= (bits << 3);
    if (who.includes('a') || who.includes('o')) mask |= bits;
    if (perms.includes('s')) { if (who.includes('u') || who.includes('a')) mask |= 0o4000; if (who.includes('g') || who.includes('a')) mask |= 0o2000; }
    if (perms.includes('t')) mask |= 0o1000;
    if (op === '+') m |= mask;
    else if (op === '-') m &= ~mask;
    else if (op === '=') {
      let clearMask = 0;
      if (who.includes('a') || who.includes('u')) clearMask |= 0o4700;
      if (who.includes('a') || who.includes('g')) clearMask |= 0o2070;
      if (who.includes('a') || who.includes('o')) clearMask |= 0o1007;
      m = (m & ~clearMask) | mask;
    }
  }
  return m & 0o7777;
}

function fileSize(n) {
  if (!n) return 0;
  if (n.text != null) return new Blob([n.text]).size;
  return typeof n.s === 'number' && !isNaN(n.s) ? n.s : 0;
}
function treeSize(n) {
  if (!n || n.t !== 'd') return fileSize(n);
  let s = 4096;
  for (const k in n.c) s += treeSize(n.c[k]);
  return s;
}
function diskUsed() {
  const homeSz = treeSize(getNode('/home')) || 0;
  return BASE_DISK_USED + Math.max(0, homeSz - 6e9);
}

// ---------- FS operations ----------
function fsChanged() { saveState(); bus.emit('fs'); }

function fsRead(path, tok) {
  const w = walk(path);
  if (!w) throw fsErr('ENOENT', path);
  if (w.node.t === 'd') throw fsErr('EISDIR', path);
  checkParentsExec(path, tok);
  assertAccess(w.node, tok, 4, path);
  if (typeof auditCheckFile === 'function' && !w.virt) auditCheckFile(w.abs, 'r', tok);
  if (w.node.text != null) return w.node.text;
  if (w.node.bin) return `\x7fELF\x02\x01\x01\x00 [ELF 64-bit LSB pie executable, x86-64: ${w.node.desc || w.node.n}]`;
  return `[binary data: ${w.node.n}, ${fmtSize(fileSize(w.node))}]`;
}

function fsWrite(path, text, tok, opts = {}) {
  const abs = normPath(path);
  const wExisting = walk(abs, false);
  if (wExisting) {
    if (wExisting.virt || wExisting.node.ro) throw fsErr('EROFS', abs);
    if (wExisting.node.t === 'd') throw fsErr('EISDIR', abs);
    checkParentsExec(abs, tok);
    assertAccess(wExisting.node, tok, 2, abs);
    if (wExisting.ro) throw fsErr('EROFS', abs);
    wExisting.node.text = String(text);
    wExisting.node.s = new Blob([wExisting.node.text]).size;
    wExisting.node.mt = Date.now();
    if (opts.mode !== undefined) wExisting.node.mode = opts.mode;
    fsChanged();
    if (typeof auditCheckFile === 'function') auditCheckFile(abs, 'w', tok);
    if (typeof clamOnWrite === 'function' && !wExisting.ro) clamOnWrite(abs);
    return wExisting.node;
  }
  const pPath = parentPath(abs), name = baseName(abs);
  const pw = walk(pPath);
  if (!pw) throw fsErr('ENOENT', abs);
  if (pw.virt || pw.ro) throw fsErr('EROFS', abs);
  if (pw.node.t !== 'd') throw fsErr('ENOTDIR', pPath);
  assertAccess(pw.node, tok, 2 | 1, pPath);
  const uid = tok ? tok.uid : 0, gid = tok ? tok.gid : 0;
  const f = F(name, 0, { text: String(text), s: new Blob([String(text)]).size, uid, gid, mode: opts.mode !== undefined ? opts.mode : 0o644, ct: Date.now(), mt: Date.now() });
  pw.node.c[name] = f; pw.node.mt = Date.now();
  fsChanged();
  if (typeof auditCheckFile === 'function') auditCheckFile(abs, 'w', tok);
  if (typeof clamOnWrite === 'function') clamOnWrite(abs);
  return f;
}

function fsAppend(path, text, tok) {
  const cur = getNode(path) ? fsRead(path, tok) : '';
  return fsWrite(path, cur + text, tok);
}

function fsMkdir(path, tok, recursive = false) {
  const abs = normPath(path);
  if (recursive) {
    const parts = abs.split('/').filter(Boolean);
    let cur = '';
    for (const part of parts) {
      cur += '/' + part;
      if (!getNode(cur)) fsMkdir(cur, tok, false);
    }
    return getNode(abs);
  }
  if (getNode(abs, false)) throw fsErr('EEXIST', abs);
  const pPath = parentPath(abs), name = baseName(abs);
  const pw = walk(pPath);
  if (!pw) throw fsErr('ENOENT', abs);
  if (pw.virt || pw.ro) throw fsErr('EROFS', abs);
  if (pw.node.t !== 'd') throw fsErr('ENOTDIR', pPath);
  assertAccess(pw.node, tok, 2 | 1, pPath);
  const d = D(name, [], { uid: tok ? tok.uid : 0, gid: tok ? tok.gid : 0, mode: 0o755, ct: Date.now(), mt: Date.now() });
  pw.node.c[name] = d; pw.node.mt = Date.now();
  fsChanged();
  return d;
}

function fsRm(path, tok, opts = {}) {
  const abs = normPath(path);
  if (abs === '/') throw fsErr('EACCES', '/');
  const w = walk(abs, false);
  if (!w) { if (opts.force) return; throw fsErr('ENOENT', path); }
  if (w.virt || w.ro) throw fsErr('EROFS', abs);
  const pPath = parentPath(abs);
  const pw = walk(pPath);
  if (!pw) throw fsErr('ENOENT', path);
  assertAccess(pw.node, tok, 2 | 1, pPath);
  // sticky bit check (/tmp)
  if ((pw.node.mode & 0o1000) && tok && !tok.root && w.node.uid !== tok.uid && pw.node.uid !== tok.uid) throw fsErr('EACCES', abs);
  if (w.node.t === 'd' && !opts.recursive && Object.keys(w.node.c).length > 0) throw fsErr('ENOTEMPTY', abs);
  if (w.node.t === 'd' && !opts.recursive && !opts.rmdir) throw fsErr('EISDIR', abs);
  delete pw.node.c[w.node.n];
  pw.node.mt = Date.now();
  fsChanged();
  if (typeof auditCheckFile === 'function') auditCheckFile(abs, 'a', tok);
}

function fsCp(src, dst, tok, opts = {}) {
  const sw = walk(src);
  if (!sw) throw fsErr('ENOENT', src);
  assertAccess(sw.node, tok, 4, src);
  if (sw.node.t === 'd' && !opts.recursive) throw fsErr('EISDIR', src);
  let dstAbs = normPath(dst);
  const dw = walk(dstAbs);
  if (dw && dw.node.t === 'd') dstAbs = joinPath(dstAbs, sw.node.n);
  if (sw.node.t !== 'd') {
    const copy = clone(sw.node);
    copy.n = baseName(dstAbs);
    copy.uid = tok ? tok.uid : 0; copy.gid = tok ? tok.gid : 0;
    copy.ct = copy.mt = Date.now();
    const pPath = parentPath(dstAbs), pw = walk(pPath);
    if (!pw || pw.node.t !== 'd') throw fsErr('ENOENT', dstAbs);
    if (pw.virt || pw.ro) throw fsErr('EROFS', dstAbs);
    assertAccess(pw.node, tok, 2 | 1, pPath);
    pw.node.c[copy.n] = copy; pw.node.mt = Date.now();
    fsChanged();
    if (typeof clamOnWrite === 'function') clamOnWrite(dstAbs);
    return copy;
  }
  if (!getNode(dstAbs)) fsMkdir(dstAbs, tok, true);
  for (const k in sw.node.c) fsCp(joinPath(sw.abs, k), joinPath(dstAbs, k), tok, opts);
}

function fsMv(src, dst, tok) {
  const sw = walk(src, false);
  if (!sw) throw fsErr('ENOENT', src);
  if (sw.virt || sw.ro) throw fsErr('EROFS', src);
  let dstAbs = normPath(dst);
  const dw = walk(dstAbs);
  if (dw && dw.node.t === 'd') dstAbs = joinPath(dstAbs, sw.node.n);
  if (sw.abs === dstAbs) return;
  if ((dstAbs + '/').startsWith(sw.abs + '/')) throw fsErr('EINVAL', dst, 'cannot move a directory into itself');
  const spw = walk(parentPath(sw.abs));
  assertAccess(spw.node, tok, 2 | 1, parentPath(sw.abs));
  const dpw = walk(parentPath(dstAbs));
  if (!dpw || dpw.node.t !== 'd') throw fsErr('ENOENT', dstAbs);
  if (dpw.virt || dpw.ro) throw fsErr('EROFS', dstAbs);
  assertAccess(dpw.node, tok, 2 | 1, parentPath(dstAbs));
  const moved = sw.node;
  delete spw.node.c[sw.node.n];
  moved.n = baseName(dstAbs);
  moved.mt = Date.now();
  dpw.node.c[moved.n] = moved;
  dpw.node.mt = Date.now();
  fsChanged();
}

function fsChmod(path, expr, tok, recursive = false) {
  const w = walk(path);
  if (!w) throw fsErr('ENOENT', path);
  if (w.virt || w.ro) throw fsErr('EROFS', path);
  if (tok && !tok.root && w.node.uid !== tok.uid) throw fsErr('EACCES', path);
  const apply = n => {
    n.mode = typeof expr === 'number' ? expr : parseMode(expr, n.mode);
    n.ct = Date.now();
    if (recursive && n.t === 'd') for (const k in n.c) apply(n.c[k]);
  };
  apply(w.node);
  fsChanged();
  if (typeof auditCheckFile === 'function') auditCheckFile(w.abs, 'a', tok);
}

function fsChown(path, uid, gid, tok, recursive = false) {
  const w = walk(path);
  if (!w) throw fsErr('ENOENT', path);
  if (w.virt || w.ro) throw fsErr('EROFS', path);
  if (tok && !tok.root) throw fsErr('EACCES', path);
  const apply = n => {
    if (uid != null) n.uid = uid;
    if (gid != null) n.gid = gid;
    n.ct = Date.now();
    if (recursive && n.t === 'd') for (const k in n.c) apply(n.c[k]);
  };
  apply(w.node);
  fsChanged();
  if (typeof auditCheckFile === 'function') auditCheckFile(w.abs, 'a', tok);
}

function fsSymlink(target, linkPath, tok) {
  const abs = normPath(linkPath);
  if (getNode(abs, false)) throw fsErr('EEXIST', abs);
  const pPath = parentPath(abs), pw = walk(pPath);
  if (!pw || pw.node.t !== 'd') throw fsErr('ENOENT', abs);
  assertAccess(pw.node, tok, 2 | 1, pPath);
  pw.node.c[baseName(abs)] = L(baseName(abs), target, { uid: tok ? tok.uid : 0, gid: tok ? tok.gid : 0, ct: Date.now(), mt: Date.now() });
  fsChanged();
}

function fsList(path, tok, showHidden = false) {
  const w = walk(path);
  if (!w) throw fsErr('ENOENT', path);
  if (w.node.t !== 'd') return [w.node];
  checkParentsExec(path, tok);
  assertAccess(w.node, tok, 4, path);
  return Object.values(w.node.c)
    .filter(n => showHidden || !n.n.startsWith('.'))
    .sort((a, b) => a.n.localeCompare(b.n));
}

function trashBase(user) {
  const u = userByName(user || (RT.session && RT.session.user) || MASTER);
  return (u ? u.home : '/home/' + MASTER) + '/.local/share/Trash';
}
function trashItems(user) {
  const d = getNode(trashBase(user) + '/files');
  return d && d.t === 'd' ? Object.values(d.c) : [];
}
function fsTrash(path, tok) {
  const abs = normPath(path);
  const tb = trashBase(tok ? tok.user : MASTER);
  fsMkdir(tb + '/files', tok, true);
  fsMkdir(tb + '/info', tok, true);
  let nm = baseName(abs), k = 1;
  while (getNode(tb + '/files/' + nm, false)) nm = baseName(abs) + '.' + (++k);
  fsMv(abs, tb + '/files/' + nm, tok);
  fsWrite(tb + '/info/' + nm + '.trashinfo', `[Trash Info]\nPath=${abs}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`, tok);
}
function fsRestoreTrash(name, tok) {
  const tb = trashBase(tok ? tok.user : MASTER);
  const infoPath = tb + '/info/' + name + '.trashinfo';
  let orig = joinPath(userByName(tok ? tok.user : MASTER).home, name);
  try {
    const m = fsRead(infoPath, tok).match(/^Path=(.+)$/m);
    if (m) orig = m[1].trim();
  } catch (e) {}
  fsMv(tb + '/files/' + name, orig, tok);
  fsRm(infoPath, tok, { force: true });
}
function fsEmptyTrash(tok) {
  const tb = trashBase(tok ? tok.user : MASTER);
  for (const sub of ['files', 'info']) {
    const d = getNode(tb + '/' + sub);
    if (d) for (const k of Object.keys(d.c)) delete d.c[k];
  }
  fsChanged();
}

function ownerName(uid) { const u = ST.users.find(x => x.uid === uid); return u ? u.name : String(uid); }
function groupName(gid) { const g = ST.groups.find(x => x.gid === gid); return g ? g.name : String(gid); }
function fileIcon(n) {
  if (!n) return 'file';
  if (n.t === 'd') return 'folder';
  if (n.t === 'l') return 'symlink';
  if (n.bin || (n.mode & 0o111)) return extOf(n.n) === 'sh' ? 'script' : 'bin';
  const e = extOf(n.n);
  if (e === 'sh' || e === 'py' || e === 'js') return 'script';
  if (['txt', 'md', 'conf', 'cfg', 'yaml', 'yml', 'service', 'rules', 'ini'].includes(e)) return 'txt';
  if (e === 'log') return 'log';
  if (['jpg', 'jpeg', 'png', 'gif', 'svg'].includes(e)) return 'img';
  if (e === 'iso') return 'iso';
  if (['gz', 'tar', 'zip', 'deb', 'xz', 'bz2'].includes(e)) return 'zip';
  return 'file';
}
