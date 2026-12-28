// ---------- filesystem, environment variables, access tokens ----------
class FsError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const C_TOTAL = 498472898560, C_BASE_USED = 104318312448;

function drives() {
  const cShrink = (ST && ST.cShrinkBytes) || 0;
  const list = [{ letter: 'C', label: 'Local Disk', fs: 'NTFS', total: C_TOTAL - cShrink, root: ST.fs, serial: '6A1E-2F44', kind: 'local' }];
  if (ST && ST.extraVols) {
    for (const v of ST.extraVols) {
      if (v.letter && !list.some(x => x.letter === v.letter)) {
        list.push({ letter: v.letter.toUpperCase(), label: v.label || 'New Volume', fs: v.fs || 'NTFS', total: v.size, root: v.root, serial: v.serial || '8D4F-9012', kind: 'extra', volId: v.id });
      }
    }
  }
  if (usbReady()) list.push({ letter: ST.usb.letter, label: USB_DEV.label, fs: 'FAT32', total: USB_DEV.size, root: ST.usb.root, serial: '1A2B-3C4D', kind: 'usb' });
  // mapped network drives (net use Z: \\NAS\Public)
  if (ST.netuse && typeof netDrive === 'function') for (const m of ST.netuse) { const d = m.letter && !list.some(x => x.letter === m.letter) ? netDrive(m) : null; if (d) list.push(d); }
  return list;
}
function usbReady() { return ST.usb.plugged && !ST.dev.disabled.usbdisk && !ST.dev.removed.usbdisk; }
function driveOf(letter) {
  // "\\server\share" is a drive of its own (a network share without a drive letter)
  if (String(letter).startsWith('\\\\')) return typeof uncDrive === 'function' ? uncDrive(letter) : null;
  return drives().find(d => d.letter === String(letter).toUpperCase());
}
// "C" -> "C:\"   "\\NAS\Public" -> "\\NAS\Public\"
const driveRoot = drive => drive.length > 1 ? drive + '\\' : drive + ':\\';
function treeSize(n) { if (!n.d) return fileSize(n); let s = 0; for (const k in n.c) s += treeSize(n.c[k]); return s; }
function fileSize(n) { return n.text != null ? new Blob([n.text]).size : (n.s || 0); }
function driveUsed(d) {
  if (d.kind === 'usb' || d.kind === 'extra') return treeSize(d.root);
  if (d.kind === 'net') return d.self ? driveUsed(drives()[0]) : d.used;
  const pf = ST.fs.c['pagefile.sys'] ? ST.fs.c['pagefile.sys'].s : 0;
  return C_BASE_USED + pf + Math.max(0, treeSize(ST.fs.c.users) - 6e9);
}

// "c:/users/../Users/master\\" -> "C:\Users\Master" (keeps unknown parts as typed)
function normPath(p, cwd) {
  p = String(p || '').trim().replace(/^"(.*)"$/, '$1').replace(/\//g, '\\');
  // \\server\share\... -> the mapped drive (or the local folder of one of WINLAB-PC's own shares)
  if (/^\\\\[^\\]/.test(p) && typeof uncLocal === 'function') { const l = uncLocal(p); if (l) p = l; }
  // still a UNC path: \\server\share\a\..\b -> \\server\share\b
  const unc = p.match(/^\\\\([^\\]+)\\([^\\]+)(.*)$/);
  if (unc) {
    const out = [];
    for (const part of unc[3].split('\\')) { if (!part || part === '.') continue; if (part === '..') { out.pop(); continue; } out.push(part); }
    return canonical('\\\\' + unc[1] + '\\' + unc[2] + (out.length ? '\\' + out.join('\\') : ''));
  }
  cwd = cwd || 'C:\\';
  let drive, rest;
  const m = p.match(/^([a-zA-Z]):(.*)$/);
  if (m) { drive = m[1].toUpperCase(); rest = m[2]; if (!rest.startsWith('\\')) rest = (drive === cwd[0].toUpperCase() ? cwd.slice(2) + '\\' : '\\') + rest; }
  else if (p.startsWith('\\')) { drive = cwd[0].toUpperCase(); rest = p; }
  else { drive = cwd[0].toUpperCase(); rest = cwd.slice(2) + '\\' + p; }
  const out = [];
  for (const part of rest.split('\\')) {
    if (!part || part === '.') continue;
    if (part === '..') { out.pop(); continue; }
    out.push(part.replace(/[. ]+$/, '') || part);
  }
  return canonical(drive + ':\\' + out.join('\\'));
}
function canonical(path) {
  const { drive, parts } = splitPath(path);
  const d = driveOf(drive);
  const root = d && d.unc && drive.length > 1 ? d.unc : drive;   // \\nas\public -> \\NAS\Public
  if (!d) return (driveRoot(root) + parts.join('\\')).replace(/\\$/, drive.length > 1 ? '' : '\\');
  let n = d.root; const out = [];
  for (const p of parts) {
    const c = n && n.d ? n.c[lc(p)] : null;
    out.push(c ? c.n : p); n = c;
  }
  return drive.length > 1 ? root + (out.length ? '\\' + out.join('\\') : '') : drive + ':\\' + out.join('\\');
}
function splitPath(path) {
  const u = String(path).match(/^(\\\\[^\\]+\\[^\\]+)\\?(.*)$/);   // \\server\share\...
  if (u) return { drive: u[1], parts: u[2].split('\\').filter(Boolean) };
  const m = String(path).match(/^([a-zA-Z]):\\?(.*)$/);
  if (!m) return { drive: 'C', parts: [] };
  return { drive: m[1].toUpperCase(), parts: m[2].split('\\').filter(Boolean) };
}
function joinPath(dir, name) { return dir.endsWith('\\') ? dir + name : dir + '\\' + name; }
function parentPath(path) { const { drive, parts } = splitPath(path); parts.pop(); return drive.length > 1 ? drive + (parts.length ? '\\' + parts.join('\\') : '') : drive + ':\\' + parts.join('\\'); }
function baseName(path) { const { drive, parts } = splitPath(path); return parts.length ? parts[parts.length - 1] : drive.length > 1 ? drive.split('\\').pop() : path.slice(0, 2); }
function walk(path) {
  const { drive, parts } = splitPath(path);
  const d = driveOf(drive);
  if (!d) return null;
  // a mapped share of WINLAB-PC's own folder keeps the folders above it (their permissions are inherited)
  const chain = d.baseChain ? d.baseChain.slice() : [d.root]; let n = d.root;
  for (const p of parts) {
    if (!n.d) return null;
    n = n.c[lc(p)];
    if (!n) return null;
    chain.push(n);
  }
  return { node: n, chain, drive: d };
}
const getNode = path => { const w = walk(path); return w ? w.node : null; };
function extOf(name) { const i = name.lastIndexOf('.'); return i > 0 ? lc(name.slice(i + 1)) : ''; }
const TYPES = {
  pf: ['PF File', 'sys'], com: ['MS-DOS Application', 'exe'],
  txt: ['Text Document', 'txt'], log: ['Text Document', 'txt'], ini: ['Configuration settings', 'txt'], exe: ['Application', 'exe'], dll: ['Application extension', 'sys'], sys: ['System file', 'sys'],
  msc: ['Microsoft Common Console Document', 'policy'], cpl: ['Control panel item', 'control'], iso: ['Disc Image File', 'iso'], jpg: ['JPG File', 'img'], jpeg: ['JPEG File', 'img'], png: ['PNG File', 'img'], gif: ['GIF File', 'img'], webp: ['WEBP File', 'img'], bmp: ['Bitmap Image', 'img'], svg: ['SVG Image', 'img'], pdf: ['PDF Document', 'file'],
  pptx: ['Microsoft PowerPoint Presentation', 'file'], evtx: ['Event Log', 'log'], etl: ['Event Trace Log', 'log'], html: ['Microsoft Edge HTML Document', 'edge'], htm: ['Microsoft Edge HTML Document', 'edge'], dat: ['DAT File', 'sys'], tmp: ['TMP File', 'file'], lnk: ['Shortcut', 'lnk'], zip: ['Compressed (zipped) Folder', 'zip'], ttf: ['TrueType font file', 'file'], bat: ['Windows Batch File', 'cmd'], cmd: ['Windows Command Script', 'cmd'], ps1: ['Windows PowerShell Script', 'ps'], sam: ['SAM File', 'file'], xml: ['XML Document', 'txt'], csv: ['CSV File', 'txt'],
  pkt: ['Packet Tracer Network File', 'packettracer'], pktlab: ['Packet Tracer Lab Topology', 'packettracer'],
  pcap: ['Wireshark Capture File', 'wireshark'], pktlog: ['Packet Capture Log', 'wireshark'],
};
function fileType(n) {
  if (n.d) return 'File folder';
  const e = extOf(n.n);
  if (!e) return n.text != null ? 'File' : 'File';
  return TYPES[e] ? TYPES[e][0] : e.toUpperCase() + ' File';
}
function fileIcon(n) {
  if (n.d) return 'folder';
  if (n.icon) return n.icon;
  const e = extOf(n.n);
  if (e === 'exe' && /vlc/i.test(n.n)) return 'vlc';
  if (e === 'exe' && /7z/i.test(n.n)) return 'sevenzip';
  if (e === 'exe' && /notepad\+\+/i.test(n.n)) return 'npp';
  if (e === 'exe' && /putty/i.test(n.n)) return 'putty';
  if (e === 'exe' && /packettracer/i.test(n.n)) return 'packettracer';
  if (e === 'exe' && /wireshark/i.test(n.n)) return 'wireshark';
  if (e === 'exe' && /inetmgr/i.test(n.n)) return 'iis';
  if (e === 'exe' && /onedrive/i.test(n.n)) return 'onedrive';
  if (e === 'exe' && /msedge/i.test(n.n)) return 'edge';
  return TYPES[e] ? TYPES[e][1] : (n.text != null ? 'txt' : 'file');
}

// ---------- environment variables (live from the registry, like Windows) ----------
function envVars(user, extra) {
  user = user || (RT.session && RT.session.user) || MASTER;
  const prof = 'C:\\Users\\' + user;
  const v = {};
  const sysEnv = regKey('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment');
  const setVals = (key) => { if (!key) return; for (const val of regValues(key)) if (val.n) v[val.n] = String(val.d); };
  setVals(sysEnv);
  const fixed = {
    ALLUSERSPROFILE: 'C:\\ProgramData', APPDATA: prof + '\\AppData\\Roaming', CommonProgramFiles: 'C:\\Program Files\\Common Files', 'CommonProgramFiles(x86)': 'C:\\Program Files (x86)\\Common Files',
    CommonProgramW6432: 'C:\\Program Files\\Common Files', COMPUTERNAME: ST.hostname, HOMEDRIVE: 'C:', HOMEPATH: '\\Users\\' + user, LOCALAPPDATA: prof + '\\AppData\\Local',
    LOGONSERVER: '\\\\' + ST.hostname, ProgramData: 'C:\\ProgramData', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramW6432: 'C:\\Program Files',
    PUBLIC: 'C:\\Users\\Public', SESSIONNAME: 'Console', SystemDrive: 'C:', SystemRoot: 'C:\\Windows', USERDOMAIN: ST.hostname, USERDOMAIN_ROAMINGPROFILE: ST.hostname, USERNAME: user, USERPROFILE: prof,
  };
  Object.assign(v, fixed);
  const hive = ST.reg.U[userSid(user)];
  const uEnv = hive ? regFind(hive, 'Environment') : null;
  if (uEnv) for (const val of regValues(uEnv)) {
    if (lc(val.n) === 'path' && v.Path) v.Path = v.Path + ';' + val.d; else v[val.n] = String(val.d);
  }
  if (extra) Object.assign(v, extra);
  // expand nested %VARS% (two passes is enough here)
  for (let i = 0; i < 2; i++) for (const k in v) v[k] = expandWith(v[k], v);
  return v;
}
function envGet(vars, name) { const k = Object.keys(vars).find(x => lc(x) === lc(name)); return k ? vars[k] : undefined; }
function expandWith(s, vars) { return String(s).replace(/%([^%\s]+)%/g, (m, n) => { const x = envGet(vars, n); return x !== undefined ? x : m; }); }
function expandEnv(s, user, extra) { return expandWith(s, envVars(user, extra)); }

// ---------- tokens & access checks ----------
function makeToken(user, elevated) {
  if (user === 'SYSTEM') return { user, sys: true, elevated: true, admin: true, sids: new Set(['SYSTEM', 'Administrators', 'Everyone', 'Authenticated Users', 'Users']) };
  const groups = groupsOf(user);
  const admin = groups.includes('Administrators');
  const elev = admin && (elevated || !ST.cfg.gp.luaActive);
  const sids = new Set([user, 'Everyone', 'Authenticated Users', 'INTERACTIVE', 'Users', ...groups.filter(g => g !== 'Administrators')]);
  if (elev) sids.add('Administrators');
  return { user, admin, elevated: elev, sids };
}
function curToken(elevated) { return makeToken(RT.session ? RT.session.user : MASTER, elevated); }
function effAcl(chain) {
  for (let i = chain.length - 1; i >= 0; i--) if (chain[i].acl) return { acl: chain[i].acl, inherited: i !== chain.length - 1, from: i };
  return { acl: null, inherited: false };
}
function allowedMask(chain, tok, drive) {
  const m = ntfsMask(chain, tok, drive);
  // a network drive also has share permissions: the more restrictive one wins
  return drive && drive.shareMask ? m & drive.shareMask(tok) : m;
}
function ntfsMask(chain, tok, drive) {
  if (drive && drive.fs === 'FAT32') return A.F;
  if (tok.sys) return A.F;
  const { acl } = effAcl(chain);
  if (!acl) return A.F;
  let m = 0;
  for (const e of acl) if (tok.sids.has(e.p)) m |= e.a;
  return m;
}
function canAccess(path, tok, mask) {
  const w = walk(path);
  if (!w) return false;
  return (allowedMask(w.chain, tok, w.drive) & mask) === mask && folderPassable(w, tok);
}
function folderPassable(w, tok) {
  // every folder on the way needs "list/read" (simplified traverse check)
  for (let i = 1; i < w.chain.length - 1; i++) if (!(allowedMask(w.chain.slice(0, i + 1), tok, w.drive) & A.R)) return false;
  return true;
}
const E_DENIED = () => new FsError('EACCES', 'Access is denied.');
const E_NOTFOUND = (p) => new FsError('ENOENT', `The system cannot find the ${p && /\.[a-z0-9]+$/i.test(p) ? 'file' : 'path'} specified.`);
function need(path, tok, mask) {
  const w = walk(path);
  if (!w) throw E_NOTFOUND(path);
  if (!folderPassable(w, tok)) throw E_DENIED();
  if ((allowedMask(w.chain, tok, w.drive) & mask) !== mask) throw E_DENIED();
  return w;
}
function sortedKids(n, showHidden) {
  return Object.values(n.c).filter(k => showHidden || !/h/.test(k.a || '')).sort((a, b) => (b.d ? 1 : 0) - (a.d ? 1 : 0) || a.n.localeCompare(b.n, 'en', { sensitivity: 'base' }));
}
function fsList(path, tok, showHidden) {
  const w = need(path, tok, A.R);
  if (!w.node.d) throw new FsError('ENOTDIR', 'The directory name is invalid.');
  return sortedKids(w.node, showHidden);
}
function fsRead(path, tok) {
  const w = need(path, tok, A.R);
  const n = w.node;
  if (n.d) throw E_DENIED();
  if (n.lockedFile) throw new FsError('EBUSY', 'The process cannot access the file because it is being used by another process.');
  if (n.enc && n.enc !== tok.user) throw E_DENIED();
  return n.text != null ? n.text : null;
}
function binText(n) {
  const e = extOf(n.n);
  if (e === 'exe' || e === 'dll' || e === 'sys') return 'MZ\u0090\u0000\u0003\u0000\u0000\u0000\u0004\u0000\u0000\u0000\u00ff\u00ff\u0000\u0000\u00b8\u0000\u0000\u0000\u0000\u0000\u0000\u0000@\u0000\u0000\u0000\u0000\u0000\u0000\u0000\n\u000e\u001f\u00ba\u000e\u0000\u00b4\t\u00cd!\u00b8\u0001L\u00cd!This program cannot be run in DOS mode.\r\r\n$\u0000\u0000\u0000\u0000\u0000\u0000\u0000PE\u0000\u0000d\u0086\u0007\u0000';
  if (e === 'pf') return 'MAM\u0004´\u0094\u0000\u0000\u0013\u0089\u008cÔ\u0004\u0002å\u000f¡\u0000\u0000\u001e\u0004\u0003\u0016\u0084Â\u000e\u008a\u0006';   // compressed prefetch (read it with a prefetch parser)
  if (e === 'evtx') return 'ElfFile\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0080\u0000\u0001\u0000\u0003\u0000\u0000\u0010\u0000\u0000ElfChnk\u0000';
  return '\u00ff\u00d8\u00ff\u00e0\u0000\u0010JFIF\u0000\u0001\u0001\u0000\u0000\u0001\u0000\u0001\u0000\u0000\u00ff\u00db\u0000C\u0000\u0008\u0006\u0006\u0007\u0006\u0005\u0008';
}
function touch(n) { n.mt = Date.now(); }
function fsWrite(path, text, tok) {
  const w = walk(path);
  const created = !w;
  if (w) {
    if (w.node.d) throw E_DENIED();
    if (w.node.lockedFile) throw new FsError('EBUSY', 'The process cannot access the file because it is being used by another process.');
    if (!folderPassable(w, tok) || !(allowedMask(w.chain, tok, w.drive) & A.W)) throw E_DENIED();
    if (/r/.test(w.node.a || '')) throw E_DENIED();
    if (w.node.enc && w.node.enc !== tok.user) throw E_DENIED();
    w.node.text = text; delete w.node.s; touch(w.node);
  } else {
    const pw = need(parentPath(path), tok, A.W);
    if (!pw.node.d) throw E_NOTFOUND(path);
    const name = baseName(path);
    if (/[<>:"/\\|?*]/.test(name)) throw new FsError('EINVAL', 'The filename, directory name, or volume label syntax is incorrect.');
    const t = Date.now();
    pw.node.c[lc(name)] = { n: name, text, ct: t, mt: t };
    touch(pw.node);
  }
  fsChanged();
  if (created && typeof sysmonFileCreate === 'function') sysmonFileCreate(canonical(path));
  if (typeof avOnWrite === 'function') avOnWrite(path);   // Defender real-time protection looks at new files
}
function fsMkdir(path, tok) {
  if (walk(path)) throw new FsError('EEXIST', `A subdirectory or file ${baseName(path)} already exists.`);
  const pw = need(parentPath(path), tok, A.W);
  const name = baseName(path);
  if (/[<>:"/\\|?*]/.test(name)) throw new FsError('EINVAL', 'The filename, directory name, or volume label syntax is incorrect.');
  pw.node.c[lc(name)] = D(name, [], { ct: Date.now(), mt: Date.now() });
  touch(pw.node); fsChanged();
}
function uniqueName(dir, name, copy) {
  if (!dir.c[lc(name)]) return name;
  const i = name.lastIndexOf('.'), stem = i > 0 && !dir.c[lc(name)].d ? name.slice(0, i) : name, ext = i > 0 && !dir.c[lc(name)].d ? name.slice(i) : '';
  if (copy) { let c = `${stem} - Copy${ext}`; let k = 2; while (dir.c[lc(c)]) c = `${stem} - Copy (${k++})${ext}`; return c; }
  let k = 2; let c = `${stem} (${k})${ext}`; while (dir.c[lc(c)]) c = `${stem} (${++k})${ext}`; return c;
}
function isProtectedPath(path) {
  const p = lc(path);
  return ['c:\\windows', 'c:\\windows\\system32', 'c:\\users', 'c:\\program files', 'c:\\program files (x86)', 'c:\\programdata'].includes(p) || /^c:\\users\\[^\\]+$/.test(p) && getNode(path) && userByName(baseName(path));
}
function fsDelete(path, tok, opts = {}) {
  const w = walk(path);
  if (!w) throw E_NOTFOUND(path);
  if (w.chain.length === 1) throw E_DENIED();
  if (w.node.lockedFile) throw new FsError('EBUSY', 'The action can\'t be completed because the file is open in another program.');
  const parentChain = w.chain.slice(0, -1);
  const okSelf = allowedMask(w.chain, tok, w.drive) & A.D, okParent = allowedMask(parentChain, tok, w.drive) & A.W;
  if (!folderPassable(w, tok) || !(okSelf || okParent) || isProtectedPath(path)) throw E_DENIED();
  if (opts.dirOnlyEmpty && w.node.d && Object.keys(w.node.c).length) throw new FsError('ENOTEMPTY', 'The directory is not empty.');
  const parent = w.chain[w.chain.length - 2];
  delete parent.c[lc(w.node.n)];
  touch(parent);
  if (opts.toBin && w.drive.kind === 'local') ST.bin.push({ node: w.node, from: path, at: Date.now() });
  fsChanged();
}
function fsRename(path, newName, tok) {
  const w = walk(path);
  if (!w) throw E_NOTFOUND(path);
  newName = String(newName).trim();
  if (!newName || /[<>:"/\\|?*]/.test(newName)) throw new FsError('EINVAL', 'A file name can\'t contain any of the following characters:\n\\ / : * ? " < > |');
  if (isProtectedPath(path)) throw E_DENIED();
  const parentChain = w.chain.slice(0, -1);
  if (!(allowedMask(parentChain, tok, w.drive) & A.W) && !(allowedMask(w.chain, tok, w.drive) & A.D)) throw E_DENIED();
  const parent = w.chain[w.chain.length - 2];
  if (lc(newName) !== lc(w.node.n) && parent.c[lc(newName)]) throw new FsError('EEXIST', `There is already a file with the same name in this location.`);
  delete parent.c[lc(w.node.n)];
  w.node.n = newName; parent.c[lc(newName)] = w.node; touch(parent);
  fsChanged();
}
function fsCopy(src, dstDir, tok, move) {
  const s = walk(src);
  if (!s) throw E_NOTFOUND(src);
  if (!folderPassable(s, tok) || !(allowedMask(s.chain, tok, s.drive) & A.R)) throw E_DENIED();
  if (s.node.lockedFile) throw new FsError('EBUSY', 'The process cannot access the file because it is being used by another process.');
  const d = need(dstDir, tok, A.W);
  if (!d.node.d) throw E_NOTFOUND(dstDir);
  if (lc(dstDir + '\\').startsWith(lc(src + '\\'))) throw new FsError('EINVAL', 'The destination folder is a subfolder of the source folder.');
  if (d.drive.fs === 'FAT32') {
    const big = (function find(n) { if (!n.d) return fileSize(n) > 4294967295 ? n : null; for (const k in n.c) { const r = find(n.c[k]); if (r) return r; } return null; })(s.node);
    if (big) throw new FsError('E2BIG', `The file '${big.n}' is too large for the destination file system.`);
  }
  const free = d.drive.total - driveUsed(d.drive);
  if (!move && treeSize(s.node) > free) throw new FsError('ENOSPC', `There is not enough space on ${d.drive.label} (${d.drive.letter}:).`);
  const samePlace = lc(parentPath(src)) === lc(canonical(dstDir));
  if (move && samePlace) return;
  const copy = clone(s.node);
  if (d.drive.fs === 'FAT32') (function strip(n) { delete n.acl; delete n.enc; delete n.comp; delete n.ads; if (n.d) for (const k in n.c) strip(n.c[k]); })(copy);
  if (!move) { const t = Date.now(); copy.ct = t; }
  copy.n = uniqueName(d.node, copy.n, samePlace);
  if (!move || s.drive !== d.drive) delete copy.acl;
  d.node.c[lc(copy.n)] = copy; touch(d.node);
  if (move) { const parent = s.chain[s.chain.length - 2]; delete parent.c[lc(s.node.n)]; touch(parent); }
  fsChanged();
  if (!copy.d && typeof avOnWrite === 'function') avOnWrite(joinPath(canonical(dstDir), copy.n));
  return joinPath(canonical(dstDir), copy.n);
}
function fsChanged() { saveState(); bus.emit('fs'); }
function ensureProfile(user) {
  const users = ST.fs.c.users;
  if (users.c[lc(user)]) return false;
  users.c[lc(user)] = userProfile(user, Date.now());
  fsChanged();
  return true;
}
// display name used in Security tabs
function principalLabel(p) {
  if (['SYSTEM', 'Everyone', 'Authenticated Users', 'INTERACTIVE'].includes(p)) return p;
  if (p === 'TrustedInstaller') return 'TrustedInstaller';
  if (p === 'EventLog') return 'EventLog';
  return `${p} (${ST.hostname}\\${p})`;
}
const PERM_ROWS = [['Full control', A.F], ['Modify', A.M], ['Read & execute', A.RX], ['List folder contents', A.RX, true], ['Read', A.R], ['Write', A.W]];
