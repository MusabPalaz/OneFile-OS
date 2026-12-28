// ---------- terminal window (Command Prompt + PowerShell + reusable pane) ----------
function createTermPane(c, kind, hostWin, hooks = {}) {
  const T = { user: c.user, elevated: !!c.elevated, cwd: c.cwd && getNode(c.cwd) ? canonical(c.cwd) : 'C:\\Users\\' + c.user, env: {}, stack: [], hist: [], hi: 0, busy: false, cancel: false, _wakers: [], ps: null };
  if (c.elevated && !c.cwd) T.cwd = kind === 'ps' ? 'C:\\WINDOWS\\system32' : 'C:\\Windows\\System32';
  T.tok = () => makeToken(T.user, T.elevated);
  const term = h('div', { class: 'term' + (kind === 'ps' ? ' ps' : ''), tabindex: 0 });
  const pr = h('span');
  const inp = h('input', { spellcheck: 'false', autocomplete: 'off' });
  const row = h('div', { class: 'inrow' }, pr, inp);
  const onTitle = hooks.onTitle || (t => hostWin && hostWin.setTitle(t));
  const onClose = hooks.onClose || (() => hostWin && hostWin.close());
  const isActive = hooks.isActive || (() => hostWin && WM.active === hostWin && !hostWin.closed && !hostWin.min && !hostWin.blockedBy);
  const isClosed = hooks.isClosed || (() => !hostWin || hostWin.closed);
  const onFocus = hooks.onFocus || (() => {});
  const closeTerm = () => onClose();
  T.win = hostWin;
  T.close = closeTerm;
  T.print = (s, cls) => {
    for (const line of String(s).split('\n')) term.insertBefore(h('div', { class: 'ln' + (cls ? ' ' + cls : '') }, line), row);
    while (term.children.length > 3000) term.removeChild(term.firstChild);
    term.scrollTop = term.scrollHeight;
  };
  T.clear = () => { while (term.firstChild !== row) term.removeChild(term.firstChild); };
  T.prompt = () => T.mode === 'ps' ? `PS ${psLocText(T)}> ` : T.mode === 'nslookup' ? '> ' : T.mode === 'diskpart' ? 'DISKPART> ' : T.mode === 'ssh' ? (T.ssh && T.ssh.prompt ? T.ssh.prompt() : '$ ') : `${T.cwd.length === 2 ? T.cwd + '\\' : T.cwd}>`;
  T.setTitle = t => onTitle(t);
  const showPrompt = () => { pr.textContent = T.prompt(); row.style.display = ''; term.scrollTop = term.scrollHeight; inp.focus(); };
  T.interrupt = () => {
    if (T.waitKey) { const f = T.waitKey; T.waitKey = null; f(); return; }
    if (T.busy) {
      if (T.cancel) return;
      T.cancel = true;
      for (const w of T._wakers.splice(0)) w();
      return;
    }
    T.print(T.prompt() + inp.value + '^C');
    inp.value = '';
    if (T.mode === 'nslookup') T.mode = 'cmd';
    if (T.mode === 'ssh' && T.ssh && T.ssh.stage === 'pw') { T.mode = T.ssh.prevMode || 'cmd'; T.ssh = null; }
    showPrompt();
  };
  const hasSel = () => !!(window.getSelection && window.getSelection().toString());
  const onCtrlC = e => {
    if (!(e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && lc(e.key) === 'c')) return false;
    if (e.__termCtrlC) return false;
    if (!T.busy && !T.waitKey && hasSel()) return false;
    e.__termCtrlC = true;
    e.preventDefault();
    T.interrupt();
    return true;
  };
  term.addEventListener('mousedown', () => { onFocus(); });
  term.addEventListener('mouseup', () => { onFocus(); if (!hasSel()) (T.busy ? term : inp).focus(); });
  inp.addEventListener('focus', () => { onFocus(); });
  term.addEventListener('keydown', e => {
    if (onCtrlC(e)) return;
    if (T.waitKey && e.target !== inp) { const f = T.waitKey; T.waitKey = null; f(); }
  });
  const docKey = e => {
    if (!isActive()) return;
    const ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && hostWin && !hostWin.el.contains(ae)) return;
    onCtrlC(e);
  };
  document.addEventListener('keydown', docKey);
  inp.addEventListener('keydown', async e => {
    if (onCtrlC(e)) return;
    if (T.waitKey) { const f = T.waitKey; T.waitKey = null; f(); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); if (T.hist.length) { T.hi = Math.max(0, T.hi - 1); inp.value = T.hist[T.hi] || ''; } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); T.hi = Math.min(T.hist.length, T.hi + 1); inp.value = T.hist[T.hi] || ''; return; }
    if (e.key === 'Tab') { e.preventDefault(); tabComplete(T, inp); return; }
    if (e.key !== 'Enter' || T.busy) return;
    const line = inp.value; inp.value = '';
    if (window.getSelection) try { window.getSelection().removeAllRanges(); } catch (err) {}
    T.print(T.prompt() + line);
    if (line.trim()) { T.hist.push(line); T.hi = T.hist.length; }
    if (T.mode === 'ps') psHistoryAdd(T.user, line);   // PSReadLine saves every typed command to ConsoleHost_history.txt
    row.style.display = 'none'; T.busy = true; T.cancel = false;
    term.focus();
    try { await termLine(T, line); } catch (err) { console.error(err); T.print(String(err.message || err), 'err'); }
    if (T.mode === 'cmd' && line.trim() && !isClosed()) T.print('');
    T.busy = false;
    if (!isClosed()) showPrompt();
  });
  term.appendChild(row);
  T.mode = 'cmd';
  const start = async () => {
    if (kind === 'ps') { psStart(T, true); }
    else if (kind === 'diskpart') { diskpartEnter(T, true); showPrompt(); return; }
    else {
      if (ST.cfg.gp.noCmd === 'en') {
        T.print('The command prompt has been disabled by your administrator.\n\nPress any key to continue . . .');
        row.style.display = ''; pr.textContent = ''; inp.focus();
        T.waitKey = () => closeTerm(); return;
      }
      T.print(`Microsoft Windows [Version 10.0.${OS.build}.${ST.upd.ubr}]\n(c) Microsoft Corporation. All rights reserved.\n`);
    }
    const a = String(c.args || '').trim();
    const m = a.match(/^\/([ck])\s+(.*)$/i);
    if (m) {
      row.style.display = 'none'; T.busy = true; T.cancel = false;
      term.focus();
      if (c.opts && c.opts.script) await runScript(T, c.opts.script); else await termLine(T, m[2].replace(/^"(.*)"$/, '$1'));
      T.busy = false;
      if (lc(m[1]) === 'c') { if (!T.cancel) await sleep(c.opts && c.opts.flash ? 900 : 1600); closeTerm(); return; }
    }
    showPrompt();
  };
  start();
  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    T.cancel = true;
    for (const w of T._wakers.splice(0)) w();
    document.removeEventListener('keydown', docKey);
    if (T.mode === 'ps') psExitEvents(T);
  }
  function search(query) {
    const q = lc(String(query || '').trim());
    const hits = [];
    for (const ch of term.children) {
      if (!ch.classList || !ch.classList.contains('ln')) continue;
      ch.classList.remove('wt-hit', 'wt-hit-cur');
      if (q && lc(ch.textContent || '').includes(q)) {
        ch.classList.add('wt-hit');
        hits.push(ch);
      }
    }
    return hits;
  }
  return { term, T, inp, focus: () => (T.busy ? term : inp).focus(), destroy, search };
}

function openTerminal(c, kind) {
  const baseTitle = k => (c.elevated ? 'Administrator: ' : '') + (k === 'ps' ? 'Windows PowerShell' : k === 'diskpart' ? 'C:\\Windows\\System32\\diskpart.exe' : 'Command Prompt');
  const win = openWin({ title: baseTitle(kind), icon: kind === 'ps' ? 'ps' : kind === 'diskpart' ? 'drive' : 'cmd', app: kind === 'ps' ? 'powershell' : kind === 'diskpart' ? 'diskpart' : 'cmd', proc: c.pid, w: 860, h: 480, dark: true });
  const pane = createTermPane(c, kind, win);
  win.body.appendChild(pane.term);
  attachTermFontBar(win, pane.term);
  const conhost = spawnProc({ name: 'conhost.exe', user: c.user, kind: 'bg', mem: 7400, ppid: c.pid, desc: 'Console Window Host', cmd: '\\??\\C:\\Windows\\system32\\conhost.exe 0xffffffff -ForceV1' }, true);
  const proc = procByPid(c.pid);
  if (proc) { const prev = proc.onKill; proc.onKill = w => { killProc(conhost.pid); if (prev) prev(w); }; }
  win.subs.push(() => pane.destroy());
  return win;
}
function tabComplete(T, inp) {
  const v = inp.value, i = v.lastIndexOf(' ');
  const head = v.slice(0, i + 1), part = v.slice(i + 1).replace(/^"/, '');
  if (T.mode === 'ps' && T.ps.reg) return;
  const dirPart = part.includes('\\') ? part.slice(0, part.lastIndexOf('\\') + 1) : '';
  const base = normPath(dirPart || '.', T.cwd);
  try {
    const kids = fsList(base, T.tok(), true).filter(n => lc(n.n).startsWith(lc(part.slice(dirPart.length))));
    if (kids.length) { const nm = dirPart + kids[0].n; inp.value = head + (/\s/.test(nm) ? `"${nm}"` : nm); }
  } catch (e) {}
}
async function runScript(T, path) {
  let text = '';
  try { text = fsRead(path, T.tok()) || ''; } catch (e) { T.print(e.message, 'err'); return; }
  let echo = true;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || /^(rem|::)/i.test(line)) continue;
    if (/^@?echo off$/i.test(line)) { echo = false; continue; }
    if (line.startsWith('@')) line = line.slice(1);
    else if (echo) T.print(T.prompt() + line);
    if (/^pause$/i.test(line)) { T.print('Press any key to continue . . . '); if (!(await makeIo(T, false).sleep(1200))) { T.print('^C'); break; } continue; }
    await termLine(T, line);
    if (T.cancel) break;
  }
}
// one line typed in the window
async function termLine(T, line) {
  if (T.mode === 'ps') return psLine(T, line);
  if (T.mode === 'nslookup') return nslookupInteractive(T, line);
  if (T.mode === 'diskpart') return diskpartLine(T, line);
  if (T.mode === 'ssh' && typeof sshTermLine === 'function') return sshTermLine(T, line);
  for (const part of splitTop(line, /&&|&/)) { const r = await cmdLine(T, part.trim()); if (r === 'exit' || T.cancel) break; }
}
// split on a separator outside quotes (and outside {} for PowerShell)
function splitTop(s, sep) {
  const out = []; let cur = '', q = null, depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '{' || ch === '(') depth++;
    if (ch === '}' || ch === ')') depth--;
    if (depth <= 0) {
      const rest = s.slice(i);
      const m = typeof sep === 'string' ? (rest.startsWith(sep) ? [sep] : null) : rest.match(new RegExp('^(?:' + sep.source + ')'));
      if (m) { out.push(cur); cur = ''; i += m[0].length - 1; continue; }
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}
// split like cmd.exe: quotes may sit inside a word (/C:"Default Gateway" is one argument), and are removed
function argv(s) { const out = []; const re = /(?:"[^"]*"?|[^\s"])+/g; let m; while ((m = re.exec(s))) out.push(m[0].replace(/"/g, '')); return out; }
const sw = (args, name) => args.some(a => lc(a) === '/' + name || lc(a) === '-' + name);
const swv = (args, name) => { const i = args.findIndex(a => lc(a) === '/' + name || lc(a) === '-' + name); if (i >= 0 && args[i + 1]) return args[i + 1]; const m = args.find(a => new RegExp('^[/-]' + name + ':', 'i').test(a)); return m ? m.slice(name.length + 2) : null; };
// io collects output for pipes and redirection
function makeIo(T, capture) {
  const io = {
    lines: [], capture,
    print: s => { if (capture) io.lines.push(...String(s).split('\n')); else T.print(s); },
    err: s => T.print(s, T.mode === 'ps' ? 'err' : ''),
    sleep: ms => new Promise(res => {
      if (T.cancel || (T.win && T.win.closed)) return res(false);
      const wakers = (T._wakers = T._wakers || []);
      const done = ok => {
        clearTimeout(tid);
        const idx = wakers.indexOf(wake);
        if (idx >= 0) wakers.splice(idx, 1);
        res(ok);
      };
      const wake = () => done(false);
      const tid = setTimeout(() => done(!T.cancel && !(T.win && T.win.closed)), ms);
      wakers.push(wake);
    }),
    get cancelled() { return T.cancel; },
  };
  return io;
}
async function cmdLine(T, line) {
  if (!line) return;
  const vars = envVars(T.user, T.env);
  line = line.replace(/%([^%\s]+)%/g, (m, n) => { if (lc(n) === 'cd') return T.cwd; if (lc(n) === 'date') return fmtDT(Date.now(), 'cmddate'); if (lc(n) === 'time') return fmtDT(Date.now(), 'hm24') + ':00.00'; if (lc(n) === 'random') return String(randInt(0, 32767)); if (lc(n) === 'errorlevel') return '0'; const v = envGet(vars, n); return v !== undefined ? v : m; });
  let redir = null;
  const rm = line.match(/^(.*?)\s*(>>|>)\s*("[^"]+"|[^\s|>]+)\s*$/);
  if (rm && !/^\s*echo\s*$/i.test(rm[1])) { line = rm[1]; redir = { append: rm[2] === '>>', path: rm[3].replace(/"/g, '') }; }
  const parts = splitTop(line, '|').map(x => x.trim());
  let input = null;
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    const io = makeIo(T, !last || !!redir);
    const r = await cmdRun(T, parts[i], io, input);
    if (r === 'exit') return 'exit';
    if (T.cancel) return;
    input = io.lines;
  }
  if (redir) {
    const p = normPath(redir.path, T.cwd);
    const text = input.join('\r\n') + (input.length ? '\r\n' : '');
    try {
      const old = getNode(p);
      fsWrite(p, redir.append && old && old.text != null ? old.text + text : text, T.tok());
    } catch (e) { T.print(e.message); }
  }
}
const CMD_HELP = `For more information on a specific command, type HELP command-name
ARP            Displays and modifies the IP-to-Physical address translation tables.
AUDITPOL       Shows or sets the audit policy ( AUDITPOL /GET /CATEGORY:* ). Needs admin.
ATTRIB         Displays or changes file attributes.
CERTUTIL       Computes a file hash ( CERTUTIL -hashfile file SHA256 | SHA1 | MD5 ).
CD             Displays the name of or changes the current directory.
CLS            Clears the screen.
COPY           Copies one or more files to another location.
DATE           Displays the date.
DEL            Deletes one or more files.
DISKPART       Disk partitioning tool ( LIST DISK, LIST VOLUME, SELECT, DETAIL ). Needs admin.
DIR            Displays a list of files and subdirectories in a directory.
ECHO           Displays messages, or turns command echoing on or off.
EXIT           Quits the CMD.EXE program (command interpreter).
FIND/FINDSTR   Searches for strings in files or in command output ( | findstr text ).
GETMAC         Displays the MAC address of network adapters.
GPUPDATE       Refreshes Group Policy settings.
HOSTNAME       Prints the name of the current host.
ICACLS         Displays file and folder permissions (ACLs).
IPCONFIG       Displays IP configuration ( /all /displaydns /flushdns /release /renew ).
MD             Creates a directory.
MORE           Displays output one screen at a time.
MOVE           Moves files.
NET            NET USER, LOCALGROUP, ACCOUNTS, START, STOP, SHARE, SESSION, USE, VIEW.
NETSH          Firewall and network settings ( NETSH ADVFIREWALL, NETSH INTERFACE IP ).
NETSTAT        Displays protocol statistics and current TCP/IP network connections.
NSLOOKUP       Queries the DNS server (does not use the hosts file).
PING           Sends ICMP echo requests ( -n -t -a -4 ).
QUERY          QUERY USER (QUSER) and QUERY SESSION (QWINSTA): who is signed in, Console or RDP.
POWERSHELL     Starts Windows PowerShell.
RD             Removes a directory.
REG            Registry console tool ( REG QUERY / ADD / DELETE ).
REN            Renames a file or files.
ROUTE          Displays the network routing table ( ROUTE PRINT ).
SC             Service control ( SC QUERY / QC / START / STOP / CONFIG / CREATE / DELETE ).
SCHTASKS       Task Scheduler ( /QUERY /CREATE /RUN /DELETE /CHANGE ).
SET            Displays or sets environment variables.
SHUTDOWN       Shuts down, restarts or signs out ( /s /r /l /t /a ).
START          Starts a program, folder or setting.
SYSTEMINFO     Displays machine specific properties and configuration.
TASKKILL       Kills a process ( /PID /IM /F ).
TASKLIST       Displays currently running processes ( /svc /v /fi ).
TSDISCON       Disconnects your Remote Desktop session.
TIME           Displays the system time.
TIMEOUT        Waits for a number of seconds.
TITLE          Sets the window title.
TRACERT        Traces the route to a host ( -d -h ).
TREE           Graphically displays the folder structure.
TYPE           Displays the contents of a text file.
VER            Displays the Windows version.
WHERE          Shows which file a command runs ( WHERE ipconfig ).
VSSADMIN       Volume shadow copies ( VSSADMIN LIST SHADOWS / DELETE SHADOWS ). Needs admin.
WEVTUTIL       Event log tool ( el / qe / gli / cl ).
WHOAMI         Displays user, group and privilege information ( /user /groups /priv /all ).`;
const NOT_REC = n => `'${n}' is not recognized as an internal or external command,\noperable program or batch file.`;
const NEED_ELEV = 'The requested operation requires elevation.';
// command-line programs: their file (in System32) -> the command that runs
const CMD_FILES = {
  'ipconfig.exe': 'ipconfig', 'ping.exe': 'ping', 'whoami.exe': 'whoami', 'hostname.exe': 'hostname', 'netstat.exe': 'netstat', 'tracert.exe': 'tracert', 'nslookup.exe': 'nslookup',
  'tasklist.exe': 'tasklist', 'taskkill.exe': 'taskkill', 'net.exe': 'net', 'net1.exe': 'net', 'schtasks.exe': 'schtasks', 'reg.exe': 'reg', 'sc.exe': 'sc', 'wevtutil.exe': 'wevtutil',
  'systeminfo.exe': 'systeminfo', 'shutdown.exe': 'shutdown', 'arp.exe': 'arp', 'route.exe': 'route', 'getmac.exe': 'getmac', 'diskpart.exe': 'diskpart', 'attrib.exe': 'attrib',
  'icacls.exe': 'icacls', 'findstr.exe': 'findstr', 'find.exe': 'find', 'more.com': 'more', 'sort.exe': 'sort', 'tree.com': 'tree', 'timeout.exe': 'timeout', 'gpupdate.exe': 'gpupdate',
  'certutil.exe': 'certutil', 'quser.exe': 'quser', 'qwinsta.exe': 'qwinsta', 'query.exe': 'query', 'tsdiscon.exe': 'tsdiscon', 'clip.exe': 'clip', 'where.exe': 'where', 'help.exe': 'help', 'auditpol.exe': 'auditpol', 'netsh.exe': 'netsh', 'vssadmin.exe': 'vssadmin', 'mpcmdrun.exe': 'mpcmdrun', 'tar.exe': 'tar', 'curl.exe': 'curl', 'ssh.exe': 'ssh', 'pktmon.exe': 'pktmon',
};
const CMD_FILE_KEYS = new Set(Object.values(CMD_FILES));
// like Windows: a typed name runs the program file found in the current folder or on PATH (so C:\Windows\System32\ipconfig.exe works too)
function cmdProgram(T, token) {
  const f = resolveExeIn(T, token.replace(/"/g, ''));
  const k = f ? CMD_FILES[lc(baseName(f))] || null : null;
  cmdProgram.file = k ? f : null;   // the program file that runs (its process leaves 4688 + Prefetch)
  return k;
}
async function cmdRun(T, line, io, input) {
  const m = line.match(/^("[^"]*"|\S+)\s*(.*)$/);
  if (!m) return;
  let cmd = lc(m[1].replace(/"/g, '')), rest = m[2];
  if (/^[a-z]:$/i.test(cmd)) { const d = driveOf(cmd[0]); if (!d) io.print('The system cannot find the drive specified.'); else T.cwd = d.letter + ':\\'; return; }
  if (cmd.startsWith('cd.') || cmd.startsWith('cd\\')) { rest = cmd.slice(2) + rest; cmd = 'cd'; }
  if (/^echo[.:]/.test(cmd)) { io.print(m[1].slice(5) + (rest ? ' ' + rest : '')); return; }
  const a = argv(rest);
  // built into cmd.exe (dir, cd, echo, type ...)
  if (!/[\\:.]/.test(cmd) && CMDS[cmd] && !CMD_FILE_KEYS.has(cmd)) return CMDS[cmd](T, a, io, rest, input);
  // command-line programs (ipconfig.exe, PING.EXE, tree.com ...)
  const prog = cmdProgram(T, m[1]);
  if (prog) return runAsProcess(T, cmdProgram.file, line.trim(), () => CMDS[prog](T, a, io, rest, input));
  const k = cmd.replace(/\.exe$/, '');
  if (!/[\\:]/.test(cmd) && CMDS[k] && !CMD_FILE_KEYS.has(k)) return CMDS[k](T, a, io, rest, input);
  // programs and scripts
  const exe = resolveExeIn(T, m[1]);
  if (exe) {
    if (lc(baseName(exe)) === '7z.exe' && CMDS['7z']) return runAsProcess(T, exe, line.trim(), () => CMDS['7z'](T, a, io, rest, input));
    const e = extOf(exe);
    if (e === 'bat' || e === 'cmd') { await runScript(T, exe); return; }
    if (e === 'msc' || e === 'cpl' || e === 'exe' || e === 'lnk') { launchExe(exe, rest, { user: T.user, elevated: T.elevated, noPrompt: T.elevated }); return; }
    launchExe(exe, rest, { user: T.user, elevated: T.elevated, noPrompt: T.elevated });
    return;
  }
  io.print(NOT_REC(m[1]));
}
function resolveExeIn(T, name) {
  const n = name.replace(/"/g, '');
  if (/[\\:]/.test(n)) { const p = normPath(n, T.cwd); for (const x of [p, p + '.com', p + '.exe', p + '.bat', p + '.cmd']) if (getNode(x) && !getNode(x).d) return x; return null; }
  for (const x of [n, n + '.com', n + '.exe', n + '.bat', n + '.cmd', n + '.msc', n + '.cpl']) { const p = joinPath(T.cwd, x); if (getNode(p) && !getNode(p).d) return p; }
  return resolveExe(n, T.user);
}
const CMDS = {};
CMDS.help = (T, a, io) => io.print(CMD_HELP);
CMDS.cls = T => T.clear();
CMDS.exit = T => { if (T.stack.length) { T.mode = T.stack.pop(); T.setTitle((T.elevated ? 'Administrator: ' : '') + (T.mode === 'ps' ? 'Windows PowerShell' : 'Command Prompt')); return 'exit'; } T.win.close(); return 'exit'; };
CMDS.echo = (T, a, io, rest) => io.print(rest === '' ? 'ECHO is on.' : rest);
CMDS.ver = (T, a, io) => io.print(`\nMicrosoft Windows [Version 10.0.${OS.build}.${ST.upd.ubr}]\n`);
CMDS.hostname = (T, a, io) => io.print(ST.hostname);
CMDS.title = (T, a, io, rest) => T.setTitle((T.elevated ? 'Administrator: ' : '') + rest);
CMDS.date = (T, a, io) => io.print(sw(a, 't') ? fmtDT(Date.now(), 'cmddate') : `The current date is: ${fmtDT(Date.now(), 'cmddate')}`);
CMDS.time = (T, a, io) => { const p = localParts(Date.now()); io.print(sw(a, 't') ? fmtDT(Date.now(), 'time') : `The current time is: ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}.${pad(randInt(0, 99))}`); };
CMDS.cmd = (T, a, io, rest) => { const m = rest.match(/^\/[ck]\s+(.*)$/i); if (m) return cmdLine(T, m[1].replace(/^"(.*)"$/, '$1')); T.stack.push('cmd'); io.print(`Microsoft Windows [Version 10.0.${OS.build}.${ST.upd.ubr}]\n(c) Microsoft Corporation. All rights reserved.\n`); };
CMDS.powershell = CMDS.pwsh = async (T, a, io, rest) => {
  // powershell [-NoProfile] [-ExecutionPolicy Bypass] [-Command ... | -File x.ps1 | -EncodedCommand ...]
  let r = rest, policy = null, m;
  while ((m = r.match(/^-(noprofile|nop|nologo|noninteractive|noni|sta|windowstyle|w|executionpolicy|ep|exec)\b\s*/i))) {
    r = r.slice(m[0].length);
    if (/^(windowstyle|w|ep|exec|executionpolicy)$/i.test(m[1])) { const v = (r.match(/^\S+\s*/) || [''])[0]; if (/^e/i.test(m[1])) policy = v.trim(); r = r.slice(v.length); }
  }
  m = r.match(/^-(command|c|file|f|encodedcommand|enc|ec|e)\s+([\s\S]*)$/i) || (r && !r.startsWith('-') ? [r, 'c', r] : null);
  if (m) {
    let cmd = m[2].replace(/^"([\s\S]*)"$/, '$1'); const k = lc(m[1]);
    if (/^e/.test(k)) { try { const b = atob(cmd.trim()); cmd = ''; for (let i = 0; i + 1 < b.length; i += 2) cmd += String.fromCharCode(b.charCodeAt(i) | (b.charCodeAt(i + 1) << 8)); } catch (e) { return io.err('Cannot process the command because the value specified with -EncodedCommand is not properly encoded. The value must be Base64 encoded.'); } }
    if (/^f/.test(k)) cmd = '& ' + (/[\\/]/.test(cmd) ? cmd : '.\\' + cmd);
    const prev = T.mode, ps = T.ps; T.mode = 'ps'; T.ps = { loc: ps ? ps.loc : T.cwd, vars: {}, hist: [], policy };
    try { await psLine(T, cmd, io); } finally { T.mode = prev; T.ps = ps; } return;
  }
  T.stack.push(T.mode); psStart(T, false);
};
CMDS.start = (T, a, io, rest) => { const r = rest.replace(/^""\s*/, '').trim(); if (!r) { launchApp('cmd', { cwd: T.cwd }); return; } const p = normPath(splitCmd(r).exe, T.cwd); if (getNode(p)) launchExe(p, splitCmd(r).args, { user: T.user, elevated: T.elevated, noPrompt: T.elevated }); else runCommand(r, { elevated: T.elevated }); };
CMDS.timeout = async (T, a, io) => { let n = +(swv(a, 't') || a[0] || 5); io.print(`\nWaiting for ${n} seconds, press CTRL+C to quit ...`); while (n > 0) { if (!(await io.sleep(1000))) { io.print('^C'); return; } n--; } io.print(''); };
CMDS.pause = (T, a, io) => io.print('Press any key to continue . . . ');
CMDS.gpupdate = async (T, a, io) => { io.print('Updating policy...\n'); if (!(await io.sleep(1500))) { io.print('^C'); return; } io.print('Computer Policy update has completed successfully.\nUser Policy update has completed successfully.\n'); };
CMDS.set = (T, a, io, rest) => {
  const vars = envVars(T.user, T.env);
  const m = rest.match(/^([^=]+)=(.*)$/);
  if (m) { T.env[m[1]] = m[2]; if (m[2] === '') delete T.env[m[1]]; return; }
  const keys = Object.keys(vars).sort((x, y) => lc(x).localeCompare(lc(y)));
  const list = keys.filter(k => !rest || lc(k).startsWith(lc(rest)));
  if (!list.length) io.print(`Environment variable ${rest} not defined`);
  for (const k of list) io.print(`${k}=${vars[k]}`);
};
CMDS.whoami = (T, a, io) => {
  const u = T.user, tok = T.tok();
  const me = lc(`${ST.hostname}\\${u}`);
  const userTbl = () => io.print('\nUSER INFORMATION\n----------------\n\n' + tbl([['User Name'], ['SID']], [[me, userSid(u)]]));
  const groups = () => {
    const rows = [['Everyone', 'Well-known group', 'S-1-1-0', 'Mandatory group, Enabled by default, Enabled group']];
    for (const g of groupsOf(u)) { const gg = groupByName(g); rows.push([`BUILTIN\\${g}`, 'Alias', groupSid(gg), g === 'Administrators' && !tok.elevated ? 'Group used for deny only' : g === 'Administrators' ? 'Mandatory group, Enabled by default, Enabled group, Group owner' : 'Mandatory group, Enabled by default, Enabled group']); }
    rows.push(['NT AUTHORITY\\INTERACTIVE', 'Well-known group', 'S-1-5-4', 'Mandatory group, Enabled by default, Enabled group'], ['CONSOLE LOGON', 'Well-known group', 'S-1-2-1', 'Mandatory group, Enabled by default, Enabled group'], ['NT AUTHORITY\\Authenticated Users', 'Well-known group', 'S-1-5-11', 'Mandatory group, Enabled by default, Enabled group'], ['NT AUTHORITY\\This Organization', 'Well-known group', 'S-1-5-15', 'Mandatory group, Enabled by default, Enabled group'], ['NT AUTHORITY\\Local account', 'Well-known group', 'S-1-5-113', 'Mandatory group, Enabled by default, Enabled group']);
    if (isAdmin(u)) rows.push(['NT AUTHORITY\\Local account and member of Administrators group', 'Well-known group', 'S-1-5-114', tok.elevated ? 'Mandatory group, Enabled by default, Enabled group' : 'Group used for deny only']);
    rows.push(['LOCAL', 'Well-known group', 'S-1-2-0', 'Mandatory group, Enabled by default, Enabled group'], ['NT AUTHORITY\\NTLM Authentication', 'Well-known group', 'S-1-5-64-10', 'Mandatory group, Enabled by default, Enabled group']);
    rows.push([tok.elevated ? 'Mandatory Label\\High Mandatory Level' : 'Mandatory Label\\Medium Mandatory Level', 'Label', tok.elevated ? 'S-1-16-12288' : 'S-1-16-8192', '']);
    io.print('\nGROUP INFORMATION\n-----------------\n\n' + tbl([['Group Name'], ['Type'], ['SID'], ['Attributes']], rows));
  };
  const privs = () => {
    const base = [['SeShutdownPrivilege', 'Shut down the system', 'Disabled'], ['SeChangeNotifyPrivilege', 'Bypass traverse checking', 'Enabled'], ['SeUndockPrivilege', 'Remove computer from docking station', 'Disabled'], ['SeIncreaseWorkingSetPrivilege', 'Increase a process working set', 'Disabled'], ['SeTimeZonePrivilege', 'Change the time zone', 'Disabled']];
    const admin = [['SeIncreaseQuotaPrivilege', 'Adjust memory quotas for a process', 'Disabled'], ['SeSecurityPrivilege', 'Manage auditing and security log', 'Disabled'], ['SeTakeOwnershipPrivilege', 'Take ownership of files or other objects', 'Disabled'], ['SeLoadDriverPrivilege', 'Load and unload device drivers', 'Disabled'], ['SeSystemtimePrivilege', 'Change the system time', 'Disabled'], ['SeBackupPrivilege', 'Back up files and directories', 'Disabled'], ['SeRestorePrivilege', 'Restore files and directories', 'Disabled'], ['SeDebugPrivilege', 'Debug programs', 'Disabled'], ['SeSystemEnvironmentPrivilege', 'Modify firmware environment values', 'Disabled'], ['SeRemoteShutdownPrivilege', 'Force shutdown from a remote system', 'Disabled'], ['SeImpersonatePrivilege', 'Impersonate a client after authentication', 'Enabled'], ['SeCreateGlobalPrivilege', 'Create global objects', 'Enabled'], ['SeCreateSymbolicLinkPrivilege', 'Create symbolic links', 'Disabled']];
    io.print('\nPRIVILEGES INFORMATION\n----------------------\n\n' + tbl([['Privilege Name'], ['Description'], ['State']], tok.elevated ? admin.concat(base) : base));
  };
  if (sw(a, 'user')) return userTbl();
  if (sw(a, 'groups')) return groups();
  if (sw(a, 'priv')) return privs();
  if (sw(a, 'all')) { userTbl(); groups(); privs(); return; }
  if (sw(a, 'upn') || sw(a, 'fqdn')) return io.print('ERROR: Unable to get User Principal Name (UPN) as the current logged-on user is not a domain user.');
  if (a.length) return io.print(`ERROR: Invalid argument/option - '${a[0]}'.\nType "WHOAMI /?" for usage.`);
  io.print(me);
};
// table helper: cols [[label, 'r'?]], rows [[...]]
function tbl(cols, rows, opt = {}) {
  const w = cols.map((c, i) => Math.max(c[0].length, ...rows.map(r => String(r[i] == null ? '' : r[i]).length)));
  const cell = (v, i) => { v = String(v == null ? '' : v); return cols[i][1] === 'r' ? v.padStart(w[i]) : v.padEnd(w[i]); };
  const sep = opt.ps ? cols.map((c, i) => '-'.repeat(c[0].length).padEnd(w[i])) : w.map(x => '='.repeat(x));
  const lines = [cols.map((c, i) => cols[i][1] === 'r' ? c[0].padStart(w[i]) : c[0].padEnd(w[i])).join(' '), sep.join(' ')];
  for (const r of rows) lines.push(r.map(cell).join(' ').replace(/\s+$/, ''));
  return lines.join('\n') + '\n';
}

// ---------- networking commands ----------
CMDS.ipconfig = async (T, a, io) => {
  let n = netIf();
  const L = (k, v) => { let s = /DNS Suffix$|Dns Suffix$/.test(k) && !/List/.test(k) ? k + '  .' : k + (k.length % 2 ? ' .' : '.'); while (s.length < 33) s += ' .'; return `   ${s} : ${v}`; };
  const head = '\nWindows IP Configuration\n';
  if (sw(a, '?')) return io.print('\nUSAGE:\n    ipconfig [/allcompartments] [/? | /all |\n                                 /renew [adapter] | /release [adapter] |\n                                 /renew6 [adapter] | /release6 [adapter] |\n                                 /flushdns | /displaydns | /registerdns |\n                                 /showclassid adapter |\n                                 /setclassid adapter [classid] ]\n\nwhere\n    adapter             Connection name\n\n   Options:\n       /?               Display this help message\n       /all             Display full configuration information.\n       /release         Release the IPv4 address for the specified adapter.\n       /renew           Renew the IPv4 address for the specified adapter.\n       /flushdns        Purges the DNS Resolver cache.\n       /registerdns     Refreshes all DHCP leases and re-registers DNS names\n       /displaydns      Display the contents of the DNS Resolver Cache.\n');
  if (sw(a, 'flushdns')) { RT.dnsCache = []; return io.print(head + '\nSuccessfully flushed the DNS Resolver Cache.'); }
  if (sw(a, 'displaydns')) {
    io.print(head);
    const entries = hostsEntries().map(e => ({ name: e.name, ip: e.ip, ttl: 86400 })).concat((RT.dnsCache || []).filter(e => e.src === 'dns' && e.exp > Date.now()).map(e => ({ name: e.name, ip: e.ip, ttl: Math.round((e.exp - Date.now()) / 1000) })));
    if (!entries.length) return io.print('Could not display the DNS Resolver Cache.');
    for (const e of entries) io.print(`    ${e.name}\n    ----------------------------------------\n    Record Name . . . . . : ${e.name}\n    Record Type . . . . . : ${isIp(e.ip) ? 1 : 28}\n    Time To Live  . . . . : ${e.ttl}\n    Data Length . . . . . : ${isIp(e.ip) ? 4 : 16}\n    Section . . . . . . . : Answer\n    ${isIp(e.ip) ? 'A (Host) Record . . . ' : 'AAAA Record . . . . . '}: ${e.ip}\n\n`);
    return;
  }
  if (sw(a, 'release') || sw(a, 'renew')) {
    if (!T.elevated) return io.print(NEED_ELEV);
    if (!n.up) return io.print(head + '\nNo operation can be performed on Ethernet while it has its media disconnected.');
    if (!ST.net.dhcp) return io.print(head + '\nThe operation failed as no adapter is in the state permissible for\nthis operation.');
    if (sw(a, 'release')) dhcpRelease();
    else {
      if (!(await io.sleep(1800))) { io.print('^C'); return; }
      if (!dhcpRenew()) return io.print(head + '\nAn error occurred while renewing interface Ethernet : unable to contact your DHCP server. Request has timed out.');
    }
    n = netIf();
  }
  const all = sw(a, 'all');
  io.print(head);
  if (all) io.print([L('Host Name', ST.hostname), L('Primary Dns Suffix', ''), L('Node Type', 'Hybrid'), L('IP Routing Enabled', 'No'), L('WINS Proxy Enabled', 'No'), L('DNS Suffix Search List', 'lan')].join('\n'));
  if (!nicUp()) return;
  io.print('\nEthernet adapter Ethernet:\n');
  const lines = [];
  lines.push(L('Connection-specific DNS Suffix', ST.net.dhcp && n.hasIp ? 'lan' : ''));
  if (all) lines.push(L('Description', HW.nic), L('Physical Address', HW.mac), L('DHCP Enabled', ST.net.dhcp ? 'Yes' : 'No'), L('Autoconfiguration Enabled', 'Yes'));
  lines.push(L('Link-local IPv6 Address', HW.ll6 + (all ? '(Preferred) ' : '')));
  if (n.hasIp) {
    lines.push(L('IPv4 Address', n.ip + (all ? '(Preferred) ' : '')), L('Subnet Mask', n.mask));
    if (all && ST.net.dhcp) lines.push(L('Lease Obtained', fmtDT(ST.net.lease, 'longdt')), L('Lease Expires', fmtDT(ST.net.lease + 86400000, 'longdt')));
    lines.push(L('Default Gateway', n.gw));
    if (all && ST.net.dhcp) lines.push(L('DHCP Server', ROUTER));
  } else lines.push(L('Default Gateway', ''));
  if (all) { lines.push(L('DHCPv6 IAID', '104616578'), L('DHCPv6 Client DUID', '00-01-00-01-2E-9A-41-0C-3C-52-82-4F-1A-7E'), L('DNS Servers', (n.dns[0] || 'fec0:0:0:ffff::1%1')) + n.dns.slice(1).map(d => '\n' + ' '.repeat(39) + d).join(''), L('NetBIOS over Tcpip', 'Enabled')); }
  io.print(lines.join('\n'));
};
async function pingCmd(T, a, io) {
  const target = a.find((x, i) => !/^[-/]/.test(x) && !/^[-/](n|l|w|i)$/i.test(a[i - 1] || ''));
  if (!target) return io.print('\nUsage: ping [-t] [-a] [-n count] [-l size] [-w timeout] [-4] [-6] target_name\n\nOptions:\n    -t             Ping the specified host until stopped.\n                   To stop - type Control-C.\n    -a             Resolve addresses to hostnames.\n    -n count       Number of echo requests to send.\n    -l size        Send buffer size.\n    -4             Force using IPv4.\n');
  const count = sw(a, 't') ? Infinity : +(swv(a, 'n') || 4), size = +(swv(a, 'l') || 32);
  let r = resolveName(target);
  if (sw(a, '4') && r.v6 && lc(target) === 'localhost') r = { ip: '127.0.0.1' };
  if (sw(a, '4') && r.v6 && lc(target) === lc(ST.hostname)) r = netIf().hasIp ? { ip: netIf().ip } : { ip: '127.0.0.1' };
  if (r.err) return io.print(`Ping request could not find host ${target}. Please check the name and try again.`);
  const ip = r.ip;
  const named = !isIp(target) || sw(a, 'a');
  const nm = sw(a, 'a') && isIp(target) ? (ptrName(ip) || target) : target;
  io.print(`\nPinging ${named ? `${nm} [${ip}${r.scope || ''}]` : ip} with ${size} bytes of data:`);
  let sent = 0, recv = 0; const times = [];
  for (let i = 0; i < count; i++) {
    if (i && !(await io.sleep(1000))) break;
    sent++;
    const srcIp = netIf().ip || '127.0.0.1';
    if (!r.v6 && netIf().up && (ip.startsWith('127.') || netIf().hasIp)) {
      pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp, dstIp: ip, ttl: 128, len: 42 + size, info: `Echo (ping) request  id=0x0001, seq=${sent}/${sent * 256}, ttl=128`, payload: `ICMP Echo Request (Type 8, Code 0) seq=${sent} len=${size}` });
    }
    const rr = r.v6 ? { ok: true, rtt: 0 } : reach(ip);
    if (rr.ok) {
      const t = rr.rtt === 0 ? 0 : Math.max(1, rr.rtt + randInt(-2, 4));
      times.push(t); recv++;
      if (!r.v6) pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp: ip, dstIp: srcIp, ttl: rr.ttl, len: 42 + size, info: `Echo (ping) reply    id=0x0001, seq=${sent}/${sent * 256}, ttl=${rr.ttl}`, payload: `ICMP Echo Reply (Type 0, Code 0) seq=${sent} ttl=${rr.ttl}` });
      io.print(r.v6 ? `Reply from ${ip}${r.scope || ''}: time<1ms` : `Reply from ${ip}: bytes=${size} time${t === 0 ? '<1' : '='}${t || ''}ms TTL=${rr.ttl}`);
    } else if (rr.err === 'general') io.print('PING: transmit failed. General failure. ');
    else if (rr.err === 'unreach') {
      if (!r.v6) pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp: rr.from, dstIp: srcIp, ttl: 128, len: 70, info: `Destination unreachable (Host unreachable)`, payload: `ICMP Type 3 Code 1: Host unreachable for ${ip}` });
      io.print(`Reply from ${rr.from}: Destination host unreachable.`); recv++;
    }
    else { if (!(await io.sleep(1500))) break; io.print('Request timed out.'); }
    if (T.cancel) break;
  }
  if (T.cancel) io.print('Control-C\n^C');
  const lost = sent - recv;
  io.print(`\nPing statistics for ${ip}${r.scope || ''}:\n    Packets: Sent = ${sent}, Received = ${recv}, Lost = ${lost} (${sent ? Math.round(lost / sent * 100) : 0}% loss),`);
  if (times.length) io.print(`Approximate round trip times in milli-seconds:\n    Minimum = ${Math.min(...times)}ms, Maximum = ${Math.max(...times)}ms, Average = ${Math.round(times.reduce((x, y) => x + y, 0) / times.length)}ms`);
}
CMDS.ping = pingCmd;
CMDS.tracert = async (T, a, io) => {
  const target = a.filter((x, i) => !/^[-/]/.test(x) && !/^[-/](h|w)$/i.test(a[i - 1] || ''))[0];
  if (!target) return io.print('\nUsage: tracert [-d] [-h maximum_hops] target_name\n');
  const r = resolveName(target);
  if (r.err) return io.print(`Unable to resolve target system name ${target}.`);
  const ip = r.v6 ? '127.0.0.1' : r.ip, max = +(swv(a, 'h') || 30), noNames = sw(a, 'd');
  io.print(`\nTracing route to ${isIp(target) ? ip : `${target} [${ip}]`}\nover a maximum of ${max} hops:\n`);
  const n = netIf();
  if (!n.hasIp && !ip.startsWith('127.')) { io.print('Unable to contact IP driver. General failure.'); return; }
  if (ip.startsWith('127.') || ip === n.ip) { io.print(`  1    <1 ms    <1 ms    <1 ms  ${ST.hostname} [${ip}]\n\nTrace complete.`); return; }
  if (!gwWorks(n) && !sameNet(ip, n.ip, n.mask)) { io.print(`  1  ${n.ip} reports: Destination host unreachable.\n\nTrace complete.`); return; }
  const hops = traceHops(ip).slice(0, max);
  let k = 0;
  for (const hp of hops) {
    k++;
    pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp: n.ip, dstIp: ip, ttl: k, len: 74, info: `Echo (ping) request  id=0x0001, seq=${k}, ttl=${k} (tracert)`, payload: `ICMP Traceroute Probe hop=${k} TTL=${k} -> ${ip}` });
    if (!(await io.sleep(hp.timeout ? 1400 : 450))) { io.print('^C'); return; }
    const ms = x => { const v = Math.max(1, x + randInt(-2, 3)); return (x <= 1 ? '<1 ms' : v + ' ms').padStart(6); };
    if (hp.timeout) io.print(`${String(k).padStart(3)}     *        *        *     Request timed out.`);
    else {
      if (hp.ip === ip) {
        pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp: hp.ip, dstIp: n.ip, ttl: 64, len: 74, info: `Echo (ping) reply    id=0x0001, seq=${k} (tracert)`, payload: `ICMP Echo Reply (Type 0, Code 0) from destination ${hp.ip}` });
      } else {
        pktCapture({ proto: 'ICMP', l4Proto: 'ICMP', srcIp: hp.ip, dstIp: n.ip, ttl: 255, len: 70, info: `Time-to-live exceeded (Time to live exceeded in transit) hop=${k}`, payload: `ICMP Type 11 Code 0: TTL expired in transit at ${hp.ip}${hp.name ? ' (' + hp.name + ')' : ''}` });
      }
      io.print(`${String(k).padStart(3)}  ${ms(hp.rtt)}  ${ms(hp.rtt)}  ${ms(hp.rtt)}  ${!noNames && hp.name ? `${hp.name} [${hp.ip}]` : hp.ip}`);
    }
  }
  io.print('\nTrace complete.');
};
function dnsServerLabel() {
  const n = netIf(); const s = n.dns[0];
  return s ? { name: DNS_SERVERS[s] || 'UnKnown', ip: s } : { name: 'UnKnown', ip: '::1' };
}
function nslookupQuery(name, io) {
  const s = dnsServerLabel();
  const r = resolveName(name, { noHosts: true });
  if (r.err === 'timeout') return io.print(`DNS request timed out.\n    timeout was 2 seconds.\nServer:  UnKnown\nAddress:  ${s.ip}\n\nDNS request timed out.\n    timeout was 2 seconds.\n*** Request to UnKnown timed-out`);
  io.print(`Server:  ${s.name}\nAddress:  ${s.ip}\n`);
  if (r.err) return io.print(`*** ${s.name} can't find ${name}: Non-existent domain`);
  if (isIp(name)) { const p = ptrName(name); return io.print(p ? `Name:    ${p}\nAddress:  ${name}\n` : `*** ${s.name} can't find ${name}: Non-existent domain`); }
  const local = /\.lan$/.test(lc(name)) || !lc(name).includes('.');
  io.print(`${local ? '' : 'Non-authoritative answer:\n'}Name:    ${lc(name).includes('.') ? lc(name) : lc(name) + '.lan'}\nAddress:  ${r.ip}\n`);
}
CMDS.nslookup = (T, a, io) => {
  if (!a.length) { T.mode = 'nslookup'; const s = dnsServerLabel(); io.print(`Default Server:  ${s.name}\nAddress:  ${s.ip}\n`); return; }
  nslookupQuery(a[0], io);
};
function nslookupInteractive(T, line) {
  const l = line.trim();
  if (!l) return;
  if (lc(l) === 'exit') { T.mode = 'cmd'; return; }
  const io = makeIo(T, false);
  if (lc(l).startsWith('server ')) { io.print('Default Server:  [' + l.slice(7) + ']\nAddress:  ' + l.slice(7) + '\n'); return; }
  if (lc(l).startsWith('set ')) return;
  nslookupQuery(l, io);
}
const PORTN = { 443: 'https', 80: 'http', 135: 'epmap', 445: 'microsoft-ds', 139: 'netbios-ssn', 137: 'netbios-ns', 138: 'netbios-dgm', 3389: 'ms-wbt-server', 53: 'domain', 500: 'isakmp', 1900: 'ssdp', 5353: 'mdns', 5355: 'llmnr' };
CMDS.netstat = (T, a, io) => {
  const flags = a.join('').replace(/[-/]/g, '').toLowerCase();
  if (flags.includes('r')) return CMDS.route(T, ['print'], io);
  if (flags.includes('b') && !T.elevated) return io.print(NEED_ELEV);
  const all = flags.includes('a'), num = flags.includes('n'), pid = flags.includes('o'), exe = flags.includes('b');
  const fmtAddr = (s, local) => {
    if (num) return s;
    const i = s.lastIndexOf(':'); const host = s.slice(0, i), port = s.slice(i + 1);
    const pn = PORTN[port] || port;
    if (host === '0.0.0.0' || host === '*') return host === '*' ? '*:*' : `${host}:${pn}`;
    if (local) return `${ST.hostname}:${pn}`;
    const p = ptrName(host);
    return `${p ? p.split('.')[0] : host}:${pn}`;
  };
  io.print('\nActive Connections\n');
  io.print('  Proto  Local Address          Foreign Address        State' + (pid ? '           PID' : ''));
  for (const c of connections()) {
    if (!all && (c.state === 'LISTENING' || c.proto === 'UDP')) continue;
    io.print(`  ${c.proto.padEnd(7)}${fmtAddr(c.la, true).padEnd(23)}${(c.proto === 'UDP' ? '*:*' : fmtAddr(c.ra, false)).padEnd(23)}${c.state.padEnd(16)}${pid ? String(c.pid).padStart(5) : ''}`);
    if (exe) io.print(c.svc ? `  ${c.svc}\n [${c.name}]` : ` [${c.name}]`);
  }
};
CMDS.arp = (T, a, io) => {
  if (!sw(a, 'a') && !sw(a, 'g')) return io.print('\nDisplays and modifies the IP-to-Physical address translation tables used by\naddress resolution protocol (ARP).\n\nARP -a [inet_addr] [-N if_addr] [-v]\n');
  const n = netIf();
  if (!n.hasIp) return io.print('No ARP Entries Found.');
  io.print(`\nInterface: ${n.ip} --- 0xc\n  Internet Address      Physical Address      Type`);
  const rows = Object.entries(RT.arp || {}).map(([ip, mac]) => [ip, mac, 'dynamic']).concat([['192.168.1.255', 'ff-ff-ff-ff-ff-ff', 'static'], ['224.0.0.22', '01-00-5e-00-00-16', 'static'], ['224.0.0.251', '01-00-5e-00-00-fb', 'static'], ['224.0.0.252', '01-00-5e-00-00-fc', 'static'], ['239.255.255.250', '01-00-5e-7f-ff-fa', 'static'], ['255.255.255.255', 'ff-ff-ff-ff-ff-ff', 'static']]);
  for (const r of rows) io.print(`  ${r[0].padEnd(22)}${r[1].padEnd(22)}${r[2]}`);
};
CMDS.route = (T, a, io) => {
  if (lc(a[0] || '') !== 'print') return io.print(lc(a[0] || '') === 'add' || lc(a[0] || '') === 'delete' ? (T.elevated ? ' OK!' : 'The requested operation requires elevation.') : '\nManipulates network routing tables.\n\nROUTE [-f] [-p] [-4|-6] command [destination]\n\ncommand      One of these:\n             PRINT     Prints  a route\n             ADD       Adds    a route\n             DELETE    Deletes a route\n');
  const n = netIf();
  io.print(`===========================================================================\nInterface List\n 12...${HW.mac.toLowerCase().replace(/-/g, ' ')} ......${HW.nic}\n  1...........................Software Loopback Interface 1\n===========================================================================\n\nIPv4 Route Table\n===========================================================================\nActive Routes:\nNetwork Destination        Netmask          Gateway       Interface  Metric`);
  if (n.hasIp) {
    if (n.gw) io.print(`          0.0.0.0          0.0.0.0      ${n.gw.padStart(11)}  ${n.ip.padStart(13)}     25`);
    const net = n.ip.split('.').slice(0, 3).join('.') + '.0';
    io.print(`${net.padStart(17)}  ${n.mask.padStart(15)}         On-link  ${n.ip.padStart(13)}    281\n${n.ip.padStart(17)}  255.255.255.255         On-link  ${n.ip.padStart(13)}    281`);
  }
  io.print('        127.0.0.0        255.0.0.0         On-link         127.0.0.1    331\n        127.0.0.1  255.255.255.255         On-link         127.0.0.1    331\n        224.0.0.0        240.0.0.0         On-link         127.0.0.1    331\n===========================================================================\nPersistent Routes:\n  None\n');
};
CMDS.getmac = (T, a, io) => io.print('\nPhysical Address    Transport Name\n=================== ==========================================================\n' + (nicUp() ? `${HW.mac}   \\Device\\Tcpip_${NIC_GUID}` : `${HW.mac}   Disconnected`));

// ---------- processes ----------
CMDS.tasklist = (T, a, io) => {
  const tok = T.tok();
  let list = [{ pid: 0, name: 'System Idle Process', sess: 0, mem: 8, user: 'NT AUTHORITY\\SYSTEM', svcs: [] }].concat(RT.procs.slice().sort((x, y) => x.pid - y.pid).map(p => Object.assign({}, p, { mem: p.mem })));
  const fi = swv(a, 'fi');
  if (fi) {
    const m = fi.match(/^(\w+)\s+(eq|ne)\s+(.+)$/i);
    if (!m) return io.print('ERROR: The search filter cannot be recognized.');
    const [, k, op, v] = m; const want = lc(v.replace(/"/g, ''));
    const get = p => lc({ imagename: p.name, pid: p.pid, username: p.user, status: 'running', session: p.sess, services: (p.svcs || []).join(',') }[lc(k)] || '');
    list = list.filter(p => { const x = get(p); const hit = want.includes('*') ? new RegExp('^' + want.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(x) : x === want; return lc(op) === 'eq' ? hit : !hit; });
    if (!list.length) return io.print('INFO: No tasks are running which match the specified criteria.');
  }
  const im = swv(a, 'im');
  if (sw(a, 'svc')) return io.print('\n' + tbl([['Image Name'], ['PID', 'r'], ['Services']], list.map(p => [p.name.slice(0, 25), p.pid, (p.svcs || []).join(', ') || 'N/A'])));
  const uname = p => { const u = p.user === 'SYSTEM' ? 'NT AUTHORITY\\SYSTEM' : /SERVICE$/.test(p.user) ? 'NT AUTHORITY\\' + p.user : /^(DWM|UMFD)-/.test(p.user) ? 'Font Driver Host\\' + p.user : `${ST.hostname}\\${p.user}`; return tok.elevated || p.user === T.user ? u : 'N/A'; };
  if (sw(a, 'v')) return io.print('\n' + tbl([['Image Name'], ['PID', 'r'], ['Session Name'], ['Session#', 'r'], ['Mem Usage', 'r'], ['Status'], ['User Name'], ['CPU Time', 'r'], ['Window Title']], list.map(p => [p.name.slice(0, 25), p.pid, sessName(p), p.sess, fmtNum(p.mem) + ' K', p.pid === 0 ? 'Unknown' : 'Running', p.pid === 0 ? 'NT AUTHORITY\\SYSTEM' : uname(p), fmtUptime(Date.now() - (p.start || RT.bootTime)).replace(/^0:/, '').slice(-8), (p.wins && p.wins.length ? (WM.wins.find(w => w.id === p.wins[0]) || {}).title : 'N/A') || 'N/A'])));
  io.print('\n' + tbl([['Image Name'], ['PID', 'r'], ['Session Name'], ['Session#', 'r'], ['Mem Usage', 'r']], list.map(p => [p.name.slice(0, 25), p.pid, sessName(p), p.sess, fmtNum(p.mem) + ' K'])));
};
async function killWithChecks(p, force, tok, out) {
  if (p.pid === 0 || p.pid === 4) return out(`ERROR: The process with PID ${p.pid} could not be terminated.\nReason: This is critical system process. Taskkill cannot end this process.`);
  const owner = p.user === tok.user;
  if (!owner && !tok.elevated) return out(`ERROR: The process with PID ${p.pid} could not be terminated.\nReason: Access is denied.`);
  if (CRITICAL.includes(lc(p.name))) { if (!force) return out(`ERROR: The process with PID ${p.pid} could not be terminated.\nReason: This process can only be terminated forcefully (with /F option).`); out(`SUCCESS: The process "${p.name}" with PID ${p.pid} has been terminated.`); setTimeout(() => bsod('CRITICAL_PROCESS_DIED'), 600); return; }
  if (!force && !(p.wins && p.wins.length) && p.kind !== 'app') return out(`ERROR: The process with PID ${p.pid} could not be terminated.\nReason: This process can only be terminated forcefully (with /F option).`);
  killProc(p.pid, 'kill');
  out(force ? `SUCCESS: The process "${p.name}" with PID ${p.pid} has been terminated.` : `SUCCESS: Sent termination signal to the process "${p.name}" with PID ${p.pid}.`);
}
CMDS.taskkill = async (T, a, io) => {
  const pid = swv(a, 'pid'), im = swv(a, 'im'), force = sw(a, 'f');
  if (!pid && !im) return io.print('ERROR: Invalid syntax. Neither /FI nor /PID nor /IM were specified.\nType "TASKKILL /?" for usage.');
  const list = pid ? [procByPid(+pid)].filter(Boolean) : RT.procs.filter(p => lc(p.name) === lc(im) || lc(p.name) === lc(im) + '.exe' || (im.includes('*') && new RegExp('^' + im.replace(/\*/g, '.*') + '$', 'i').test(p.name)));
  if (!list.length) return io.print(`ERROR: The process "${pid || im}" not found.`);
  for (const p of list) await killWithChecks(p, force, T.tok(), s => io.print(s));
};

// ---------- files ----------
function wildRe(p) { return new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'); }
CMDS.dir = (T, a, io) => {
  const opts = a.filter(x => x.startsWith('/')).map(lc);
  const target = a.find(x => !x.startsWith('/')) || '.';
  let path = normPath(target, T.cwd), pat = null;
  if (/[*?]/.test(baseName(path))) { pat = wildRe(baseName(path)); path = parentPath(path); }
  const w = walk(path);
  if (!w) return io.print(` Volume in drive ${splitPath(path).drive} has no label.\n\n File Not Found`);
  if (!w.node.d) { pat = wildRe(w.node.n); path = parentPath(path); }
  const d = driveOf(splitPath(path).drive);
  let list;
  try { list = fsList(path, T.tok(), true); } catch (e) { return io.print(e.code === 'EACCES' ? 'Access is denied.' : 'File Not Found'); }
  const showHidden = opts.some(o => o.startsWith('/a')), onlyHidden = opts.includes('/ah'), onlyDirs = opts.includes('/ad');
  list = list.filter(n => (showHidden || !/h/.test(n.a || '')) && (!onlyHidden || /h/.test(n.a || '')) && (!onlyDirs || n.d) && (!pat || pat.test(n.n)));
  if (opts.includes('/b')) { for (const n of list) io.print(n.n); return; }
  io.print(` Volume in drive ${d.letter || splitPath(path).drive} ${d.kind === 'usb' || !d.letter ? 'is ' + d.label.split(' (')[0] : 'has no label.'}\n Volume Serial Number is ${d.serial}\n\n Directory of ${path.length === 3 ? path : path}\n`);
  let files = 0, dirs = 0, bytes = 0;
  const pn = w.node;
  if (path.length > 3 && !pat) { io.print(`${fmtDT(pn.mt, 'dir')}    <DIR>          .`); io.print(`${fmtDT(pn.mt, 'dir')}    <DIR>          ..`); dirs += 2; }
  for (const n of list) {
    if (n.d) { dirs++; io.print(`${fmtDT(n.mt, 'dir')}    <DIR>          ${n.n}`); }
    else {
      files++; const s = fileSize(n); bytes += s; io.print(`${fmtDT(n.mt, 'dir')} ${fmtNum(s).padStart(17)} ${n.n}`);
      // DIR /R also lists alternate data streams (Zone.Identifier = Mark of the Web)
      if (opts.includes('/r') && n.ads) for (const sn in n.ads) io.print(`${' '.repeat(fmtDT(n.mt, 'dir').length)} ${fmtNum(streamSize(n.ads[sn])).padStart(17)} ${n.n}:${sn}:$DATA`);
    }
  }
  if (!files && !dirs) return io.print('File Not Found');
  io.print(`${String(files).padStart(16)} File(s) ${fmtNum(bytes).padStart(14)} bytes\n${String(dirs).padStart(16)} Dir(s) ${fmtNum(d.total - driveUsed(d)).padStart(15)} bytes free`);
};
CMDS.cd = CMDS.chdir = (T, a, io, rest) => {
  rest = rest.replace(/^\/d\s+/i, '').trim().replace(/^"(.*)"$/, '$1');
  if (!rest) return io.print(T.cwd);
  const p = normPath(rest, T.cwd);
  const w = walk(p);
  if (!w || !w.node.d) return io.print(w ? 'The directory name is invalid.' : 'The system cannot find the path specified.');
  if (!canAccess(p, T.tok(), A.R)) return io.print('Access is denied.');
  T.cwd = p;
};
CMDS.md = CMDS.mkdir = (T, a, io) => { for (const x of a) { try { fsMkdir(normPath(x, T.cwd), T.tok()); } catch (e) { io.print(e.code === 'EEXIST' ? `A subdirectory or file ${x} already exists.` : e.message); } } };
CMDS.rd = CMDS.rmdir = (T, a, io) => { const t = a.find(x => !x.startsWith('/')); if (!t) return io.print('The syntax of the command is incorrect.'); try { fsDelete(normPath(t, T.cwd), T.tok(), { dirOnlyEmpty: !sw(a, 's') }); } catch (e) { io.print(e.message); } };
CMDS.del = CMDS.erase = (T, a, io) => {
  const t = a.find(x => !x.startsWith('/')); if (!t) return io.print('The syntax of the command is incorrect.');
  let p = normPath(t, T.cwd);
  const targets = [];
  if (/[*?]/.test(baseName(p))) { const re = wildRe(baseName(p)); const d = getNode(parentPath(p)); if (d) for (const n of Object.values(d.c)) if (!n.d && re.test(n.n)) targets.push(joinPath(parentPath(p), n.n)); }
  else { const n = getNode(p); if (n && n.d) { for (const k of Object.values(n.c)) if (!k.d) targets.push(joinPath(p, k.n)); } else targets.push(p); }
  if (!targets.length || !getNode(targets[0])) return io.print(`Could Not Find ${p}`);
  for (const x of targets) { try { fsDelete(x, T.tok()); } catch (e) { io.print(`${x}\n${e.code === 'EACCES' ? 'Access is denied.' : e.message}`); } }
};
CMDS.type = (T, a, io) => {
  if (!a.length) return io.print('The syntax of the command is incorrect.');
  for (const x of a) {
    const p = normPath(x, T.cwd), n = getNode(p);
    if (!n) { io.print('The system cannot find the file specified.'); continue; }
    if (n.d) { io.print('Access is denied.'); continue; }
    try { const t = fsRead(p, T.tok()); io.print(t != null ? t.replace(/\r?\n$/, '') : binText(n)); } catch (e) { io.print(e.message); }
  }
};
CMDS.copy = (T, a, io) => { const f = a.filter(x => !x.startsWith('/')); if (f.length < 1) return io.print('The syntax of the command is incorrect.'); copyMove(T, f[0], f[1] || '.', false, io); };
CMDS.move = (T, a, io) => { const f = a.filter(x => !x.startsWith('/')); if (f.length < 2) return io.print('The syntax of the command is incorrect.'); copyMove(T, f[0], f[1], true, io); };
function copyMove(T, s, d, move, io) {
  const src = normPath(s, T.cwd); let dst = normPath(d, T.cwd);
  if (!getNode(src)) return io.print('The system cannot find the file specified.');
  try {
    const dn = getNode(dst);
    if (dn && dn.d) fsCopy(src, dst, T.tok(), move);
    else { const nm = baseName(dst); const dir = parentPath(dst); const out = fsCopy(src, dir, T.tok(), move); if (out && lc(baseName(out)) !== lc(nm)) fsRename(out, nm, T.tok()); }
    io.print(move ? '        1 file(s) moved.' : '        1 file(s) copied.');
  } catch (e) { io.print(e.message + (move ? '' : '\n        0 file(s) copied.')); }
}
CMDS.ren = CMDS.rename = (T, a, io) => { if (a.length < 2) return io.print('The syntax of the command is incorrect.'); try { fsRename(normPath(a[0], T.cwd), a[1], T.tok()); } catch (e) { io.print(e.code === 'ENOENT' ? 'The system cannot find the file specified.' : e.code === 'EEXIST' ? 'A duplicate file name exists, or the file\ncannot be found.' : e.message); } };
CMDS.attrib = (T, a, io) => {
  const ops = a.filter(x => /^[+-][rhsa]$/i.test(x)); const t = a.find(x => !/^[+-]/.test(x) && !x.startsWith('/')) || '*';
  const p = normPath(t, T.cwd);
  const show = n => { const at = n.a || ''; io.print(`${/a/.test(at) || !n.d ? 'A' : ' '}    ${/s/.test(at) ? 'S' : ' '}${/h/.test(at) ? 'H' : ' '}${/r/.test(at) ? 'R' : ' '}         ${joinPath(parentPath(p).length === 3 && /\*/.test(t) ? parentPath(p) : parentPath(p), n.n)}`); };
  if (/\*/.test(t)) { const d = getNode(parentPath(p)) || getNode(T.cwd); for (const n of Object.values(d.c)) if (!n.d) show(n); return; }
  const n = getNode(p); if (!n) return io.print(`File not found - ${p}`);
  if (!ops.length) return show(n);
  try { need(p, T.tok(), A.W); } catch (e) { return io.print(`Access denied - ${p}`); }
  let at = n.a || '';
  for (const o of ops) { const ch = lc(o[1]); at = at.replace(ch, ''); if (o[0] === '+') at += ch; }
  n.a = at; fsChanged();
};
CMDS.tree = (T, a, io) => {
  const p = normPath(a.find(x => !x.startsWith('/')) || '.', T.cwd);
  const w = walk(p); if (!w) return io.print('Invalid path - ' + p);
  const d = driveOf(splitPath(p).drive);
  io.print(`Folder PATH listing${d.kind === 'usb' ? ' for volume ' + d.label : ''}\nVolume serial number is ${d.serial}\n${p.toUpperCase()}`);
  let lines = 0;
  const rec = (n, pre, depth) => {
    const kids = sortedKids(n, false).filter(k => k.d);
    kids.forEach((k, i) => { if (lines++ > 300) return; const last = i === kids.length - 1; io.print(pre + (last ? '└───' : '├───') + k.n); if (depth < 4) rec(k, pre + (last ? '    ' : '│   '), depth + 1); });
  };
  rec(w.node, '', 0);
};
CMDS.icacls = (T, a, io) => {
  const t = a[0]; if (!t) return io.print('ICACLS name [/grant[:r] Sid:perm[...]] [/deny Sid:perm [...]] [/remove[:g|:d]] Sid[...]]');
  const p = normPath(t, T.cwd); const w = walk(p);
  if (!w) return io.print(`${t}: The system cannot find the file specified.\nSuccessfully processed 0 files; Failed processing 1 files`);
  if (w.drive.fs === 'FAT32') return io.print(`${p}: The volume does not support this kind of access control.\nSuccessfully processed 0 files; Failed processing 1 files`);
  if (!canAccess(p, T.tok(), A.R)) return io.print(`${p}: Access is denied.\nSuccessfully processed 0 files; Failed processing 1 files`);
  const { acl, inherited } = effAcl(w.chain);
  const nm = x => ['SYSTEM'].includes(x) ? 'NT AUTHORITY\\SYSTEM' : x === 'Authenticated Users' ? 'NT AUTHORITY\\Authenticated Users' : x === 'TrustedInstaller' ? 'NT SERVICE\\TrustedInstaller' : x === 'Everyone' ? 'Everyone' : groupByName(x) ? 'BUILTIN\\' + x : `${ST.hostname}\\${x}`;
  const pm = m => m === A.F ? 'F' : m === A.M ? 'M' : m === A.RX ? 'RX' : m === A.R ? 'R' : m === A.W ? 'W' : '(special)';
  acl.forEach((e, i) => io.print(`${i ? ' '.repeat(p.length) : p} ${nm(e.p)}:${inherited ? '(I)' : ''}${w.node.d ? '(OI)(CI)' : ''}(${pm(e.a)})`));
  io.print('\nSuccessfully processed 1 files; Failed processing 0 files');
};
// filters used after |
CMDS.findstr = (T, a, io, rest, input) => filterCmd(T, a, io, input, true);
CMDS.find = (T, a, io, rest, input) => filterCmd(T, a, io, input, false);
function filterCmd(T, a, io, input, isFindstr) {
  const ci = sw(a, 'i'), inv = sw(a, 'v'), num = sw(a, 'n'), cnt = sw(a, 'c');
  const words = a.filter(x => !/^\/./.test(x));
  // FINDSTR /C:"text" can be given several times (OR), quotes are not part of the text
  const cOpts = a.filter(x => /^\/c:/i.test(x)).map(x => x.slice(3).replace(/^"(.*)"$/, '$1'));
  const cOpt = cOpts.length ? cOpts[0] : null;
  let pat = cOpt !== null && isFindstr ? cOpt : words[0]; const file = cOpt !== null && isFindstr ? words[0] : words[1];
  if (pat === undefined) return io.print('FINDSTR: Bad command line');
  let lines = input;
  if (file) { try { lines = (fsRead(normPath(file, T.cwd), T.tok()) || '').split(/\r?\n/); } catch (e) { return io.print(`FINDSTR: Cannot open ${file}`); } }
  if (!lines) return;
  const terms = isFindstr && cOpt === null ? pat.split(' ').filter(Boolean) : isFindstr ? cOpts : [pat];
  const hit = l => terms.some(t => ci ? lc(l).includes(lc(t)) : l.includes(t));
  const out = lines.map((l, i) => [l, i + 1]).filter(([l]) => hit(l) !== inv);
  if (cnt) return io.print(String(out.length));
  for (const [l, i] of out) io.print(num ? `${i}:${l}` : l);
}
CMDS.more = (T, a, io, rest, input) => { if (input) io.print(input.join('\n')); else if (a[0]) CMDS.type(T, a, io); };
CMDS.sort = (T, a, io, rest, input) => { if (input) io.print(input.filter(x => x !== '').sort((x, y) => x.localeCompare(y)).join('\n') ); };
CMDS.clip = () => {};

// ---------- accounts: NET ----------
const SYSERR5 = 'System error 5 has occurred.\n\nAccess is denied.\n';
const OKNET = 'The command completed successfully.\n';
CMDS.net = CMDS.net1 = async (T, a, io) => {
  const sub = lc(a[0] || '');
  const tok = T.tok();
  const cols = (names) => { const lines = []; for (let i = 0; i < names.length; i += 3) lines.push(names.slice(i, i + 3).map(n => n.padEnd(25)).join('').trimEnd()); return lines.join('\n'); };
  const err = e => io.print(e.message === 'Access is denied.' ? SYSERR5 : `${e.message.startsWith('The') || e.message.startsWith('There') ? 'System error 1 has occurred.\n\n' : ''}${e.message}\n\nMore help is available by typing NET HELPMSG 2245.`);
  if (sub === 'user' || sub === 'users') {
    const rest = a.slice(1);
    const flags = rest.filter(x => x.startsWith('/')).map(lc);
    const pos = rest.filter(x => !x.startsWith('/'));
    if (!pos.length) { io.print(`\nUser accounts for \\\\${ST.hostname}\n\n-------------------------------------------------------------------------------\n${cols(ST.users.map(u => u.name).sort())}\n${OKNET}`); return; }
    const name = pos[0];
    try {
      if (flags.includes('/add')) { createUser({ name, pw: pos[1] || '', full: (flags.find(f => f.startsWith('/fullname:')) || '').slice(10) }, tok); return io.print(OKNET); }
      if (flags.includes('/delete') || flags.includes('/del')) { deleteUser(name, tok); return io.print(OKNET); }
      const act = flags.find(f => f.startsWith('/active:'));
      if (act) { updateUser(name, { disabled: act.endsWith('no') }, tok); return io.print(OKNET); }
      if (pos[1] !== undefined) { if (pos[1] === '*') return io.print('Type a password for the user: (not supported in Windows Lab - type the password after the user name)'); setPassword(name, pos[1], tok); return io.print(OKNET); }
    } catch (e) { return err(e); }
    const u = userByName(name);
    if (!u) return io.print('The user name could not be found.\n\nMore help is available by typing NET HELPMSG 2221.\n');
    const L = (k, v) => k.padEnd(29) + (v === undefined ? '' : v);
    const gs = groupsOf(u.name).map(g => '*' + g.padEnd(21));
    io.print([L('User name', u.name), L('Full Name', u.full), L('Comment', u.desc), L('User\'s comment'), L('Country/region code', '000 (System Default)'), L('Account active', u.disabled ? 'No' : lockInfo(u) ? 'Locked' : 'Yes'), L('Account expires', 'Never'), '', L('Password last set', u.pwSet ? fmtDT(u.pwSet) : fmtDT(u.created)), L('Password expires', u.neverExpires || u.rid < 1000 ? 'Never' : fmtDT((u.pwSet || u.created) + ST.cfg.pw.maxAge * 86400000)), L('Password changeable', fmtDT(u.pwSet || u.created)), L('Password required', u.pw ? 'Yes' : 'No'), L('User may change password', u.cantChange ? 'No' : 'Yes'), '', L('Workstations allowed', 'All'), L('Logon script'), L('User profile'), L('Home directory'), L('Last logon', u.lastLogon ? fmtDT(u.lastLogon) : 'Never'), '', L('Logon hours allowed', 'All'), '', L('Local Group Memberships', gs.slice(0, 2).join('')) + (gs.length > 2 ? '\n' + ' '.repeat(29) + gs.slice(2).join('') : ''), L('Global Group memberships', '*None'), OKNET].join('\n'));
    return;
  }
  if (sub === 'localgroup') {
    const g = a[1]; const flags = a.slice(2).filter(x => x.startsWith('/')).map(lc); const members = a.slice(2).filter(x => !x.startsWith('/'));
    if (!g) { io.print(`\nAliases for \\\\${ST.hostname}\n\n-------------------------------------------------------------------------------\n${ST.groups.map(x => '*' + x.name).join('\n')}\n${OKNET}`); return; }
    const grp = groupByName(g);
    if (!grp) return io.print('The specified local group does not exist.\n\nMore help is available by typing NET HELPMSG 2220.\n');
    try {
      if (flags.includes('/add')) { for (const m of members) addMember(grp.name, m, tok); return io.print(OKNET); }
      if (flags.includes('/delete') || flags.includes('/del')) { for (const m of members) removeMember(grp.name, m, tok); return io.print(OKNET); }
    } catch (e) { return err(e); }
    io.print(`Alias name     ${grp.name}\nComment        ${grp.desc}\n\nMembers\n\n-------------------------------------------------------------------------------\n${grp.members.concat(grp.name === 'Users' ? ['NT AUTHORITY\\Authenticated Users', 'NT AUTHORITY\\INTERACTIVE'] : []).join('\n')}\n${OKNET}`);
    return;
  }
  if (sub === 'accounts') {
    const p = ST.cfg.pw, l = ST.cfg.lockout;
    const mods = a.slice(1).filter(x => x.startsWith('/'));
    if (mods.length) {
      if (!tok.elevated) return io.print(SYSERR5);
      for (const m of mods.map(lc)) {
        const [k, v] = m.slice(1).split(':');
        const n = v === 'never' || v === 'unlimited' ? 0 : +v;
        if (k === 'minpwlen') setAccountPolicy('pw', 'minLen', clamp(n, 0, 14)); else if (k === 'maxpwage') setAccountPolicy('pw', 'maxAge', n); else if (k === 'minpwage') setAccountPolicy('pw', 'minAge', n); else if (k === 'uniquepw') setAccountPolicy('pw', 'history', n);
        else if (k === 'lockoutthreshold') setAccountPolicy('lockout', 'threshold', clamp(n, 0, 999)); else if (k === 'lockoutduration') setAccountPolicy('lockout', 'duration', n); else if (k === 'lockoutwindow') setAccountPolicy('lockout', 'reset', n);
        else return io.print(`The option /${k} is unknown.\n\nThe syntax of this command is:\n\nNET ACCOUNTS [/FORCELOGOFF:{minutes | NO}] [/MINPWLEN:length] [/MAXPWAGE:{days | UNLIMITED}] [/MINPWAGE:days] [/UNIQUEPW:number] [/LOCKOUTTHRESHOLD:n] [/LOCKOUTDURATION:min] [/LOCKOUTWINDOW:min]`);
      }
      return io.print(OKNET);
    }
    const L = (k, v) => (k + ':').padEnd(54) + v;
    io.print([L('Force user logoff how long after time expires?', 'Never'), L('Minimum password age (days)', p.minAge), L('Maximum password age (days)', p.maxAge || 'Unlimited'), L('Minimum password length', p.minLen), L('Length of password history maintained', p.history || 'None'), L('Lockout threshold', l.threshold || 'Never'), L('Lockout duration (minutes)', l.duration), L('Lockout observation window (minutes)', l.reset), L('Computer role', 'WORKSTATION'), OKNET].join('\n'));
    return;
  }
  if (sub === 'start' || sub === 'stop') {
    const name = a.slice(1).join(' ');
    if (!name && sub === 'start') { io.print('These Windows services are started:\n\n' + SVCS.filter(s => RT.svc[s.name] === 'Running').map(s => '   ' + s.disp).sort().join('\n') + '\n\n' + OKNET); return; }
    try {
      const s = sub === 'start' ? svcStart(name, tok) : svcStop(name, tok);
      io.print(`The ${s.disp} service is ${sub === 'start' ? 'starting' : 'stopping'}.`); await io.sleep(700); io.print(`The ${s.disp} service was ${sub === 'start' ? 'started' : 'stopped'} successfully.\n`);
    } catch (e) { io.print(e.code === 5 ? SYSERR5 : e.code === 1056 ? 'The requested service has already been started.\n\nMore help is available by typing NET HELPMSG 2182.\n' : e.code === 1062 ? `The ${name} service is not started.\n\nMore help is available by typing NET HELPMSG 3521.\n` : e.code === 1060 ? 'The service name is invalid.\n\nMore help is available by typing NET HELPMSG 2185.\n' : `System error ${e.code} has occurred.\n\n${e.message}\n`); }
    return;
  }
  if (sub === 'share') {
    if (!tok.elevated) return io.print(SYSERR5);
    io.print('\nShare name   Resource                        Remark\n\n-------------------------------------------------------------------------------\nC$           C:\\                             Default share\nIPC$                                         Remote IPC\nADMIN$       C:\\Windows                       Remote Admin\n' + OKNET);
    return;
  }
  if (sub === 'session') { if (!tok.elevated) return io.print(SYSERR5); return io.print('There are no entries in the list.\n'); }
  if (sub === 'helpmsg') return io.print('\n' + ({ 2221: 'The user name could not be found.', 2245: 'The password does not meet the password policy requirements. Check the minimum password length, password complexity and password history requirements.', 5: 'Access is denied.' }[a[1]] || 'Windows cannot find the message text.') + '\n');
  io.print('The syntax of this command is:\n\nNET\n    [ ACCOUNTS | COMPUTER | CONFIG | CONTINUE | FILE | GROUP | HELP |\n      HELPMSG | LOCALGROUP | PAUSE | SESSION | SHARE | START |\n      STATISTICS | STOP | TIME | USE | USER | VIEW ]\n');
};

// ---------- system ----------
CMDS.systeminfo = async (T, a, io) => {
  io.print('Loading Operating System Information ...'); if (!(await io.sleep(900))) { io.print('^C'); return; }
  const L = (k, v) => (k + ':').padEnd(27) + v;
  const pf = ST.cfg.pfActive, pfMB = pf.mode === 'none' ? 0 : pf.mode === 'custom' ? pf.init : 2432;
  const avail = Math.round(HW.ramMB - procMemKB() / 1024 - 4200);
  const hot = ST.upd.installed.filter(u => /^KB\d+$/.test(u.kb));
  io.print('\n' + [L('Host Name', ST.hostname), L('OS Name', OS.name), L('OS Version', `10.0.${OS.build} N/A Build ${OS.build}`), L('OS Manufacturer', 'Microsoft Corporation'), L('OS Configuration', 'Standalone Workstation'), L('OS Build Type', 'Multiprocessor Free'), L('Registered Owner', MASTER), L('Registered Organization', 'N/A'), L('Product ID', '00330-80000-00000-AA412'),
    L('Original Install Date', fmtDT(ST.installedAt).replace(' ', ', ')), L('System Boot Time', fmtDT(RT.bootTime).replace(' ', ', ')), L('System Manufacturer', HW.maker), L('System Model', HW.model), L('System Type', 'x64-based PC'), L('Processor(s)', '1 Processor(s) Installed.') + '\n' + ' '.repeat(27) + `[01]: Intel64 Family 6 Model 151 Stepping 5 GenuineIntel ~2496 Mhz`,
    L('BIOS Version', HW.bios), L('Windows Directory', 'C:\\Windows'), L('System Directory', 'C:\\Windows\\system32'), L('Boot Device', '\\Device\\HarddiskVolume1'), L('System Locale', 'en-us;English (United States)'), L('Input Locale', 'en-us;English (United States)'), L('Time Zone', tzById(ST.tz).disp),
    L('Total Physical Memory', fmtNum(HW.ramMB) + ' MB'), L('Available Physical Memory', fmtNum(avail) + ' MB'), L('Virtual Memory: Max Size', fmtNum(HW.ramMB + pfMB) + ' MB'), L('Virtual Memory: Available', fmtNum(avail + pfMB - 600) + ' MB'), L('Virtual Memory: In Use', fmtNum(HW.ramMB - avail + 600) + ' MB'), L('Page File Location(s)', pf.mode === 'none' ? 'N/A' : 'C:\\pagefile.sys'),
    L('Domain', 'WORKGROUP'), L('Logon Server', '\\\\' + ST.hostname), L('Hotfix(s)', `${hot.length} Hotfix(s) Installed.`) + hot.map((u, i) => '\n' + ' '.repeat(27) + `[${pad(i + 1)}]: ${u.kb}`).join(''),
    L('Network Card(s)', '1 NIC(s) Installed.') + '\n' + ' '.repeat(27) + `[01]: ${HW.nic}\n` + ' '.repeat(33) + 'Connection Name: Ethernet\n' + ' '.repeat(33) + `DHCP Enabled:    ${ST.net.dhcp ? 'Yes' : 'No'}` + (netIf().hasIp ? '\n' + ' '.repeat(33) + 'IP address(es)\n' + ' '.repeat(33) + `[01]: ${netIf().ip}\n` + ' '.repeat(33) + `[02]: ${HW.ll6.replace(/%.*/, '')}` : ''),
    L('Hyper-V Requirements', 'A hypervisor has been detected. Features required for Hyper-V will not be displayed.')].join('\n'));
};
CMDS.shutdown = (T, a, io) => {
  if (sw(a, 'a')) { if (RT.pendingShutdown) { clearTimeout(RT.pendingShutdown); RT.pendingShutdown = null; toast({ app: 'Windows', icon: 'power', title: 'Logoff is cancelled', text: 'The scheduled shutdown has been cancelled.' }); } else io.print('Unable to abort the system shutdown because no shutdown was in progress.(1116)'); return; }
  if (sw(a, 'l')) { signOut(); return; }
  const kind = sw(a, 'r') ? 'restart' : sw(a, 's') ? 'shutdown' : null;
  if (!kind) return io.print('Usage: shutdown [/i | /l | /s | /r | /a | /p | /h | /e | /o] [/t xxx] [/c "comment"]\n\n    /l         Log off.\n    /s         Shutdown the computer.\n    /r         Full shutdown and restart the computer.\n    /a         Abort a system shutdown.\n    /t xxx     Set the time-out period before shutdown to xxx seconds.\n');
  const t = +(swv(a, 't') || (sw(a, 'f') ? 0 : 30));
  toast({ app: 'Windows', icon: 'power', title: 'You\'re about to be signed out', text: `Windows will ${kind === 'restart' ? 'restart' : 'shut down'} in ${t >= 60 ? Math.round(t / 60) + ' minutes' : t + ' seconds'}.` });
  RT.pendingShutdown = setTimeout(() => { RT.pendingShutdown = null; powerAction(kind, 'C:\\Windows\\system32\\shutdown.exe'); }, Math.max(1, t) * 1000);
};

// ---------- scheduled tasks: SCHTASKS ----------
CMDS.schtasks = (T, a, io) => {
  const tok = T.tok();
  const has = n => sw(a, n);
  const tn = swv(a, 'tn');
  const find = n => { const x = lc(n || '').replace(/^\\/, ''); return ST.tasks.find(t => lc(taskFull(t)).replace(/^\\/, '') === x || lc(t.name) === x); };
  if (has('create')) {
    const tr = swv(a, 'tr'), sc = lc(swv(a, 'sc') || ''), st = swv(a, 'st'), ru = swv(a, 'ru'), rl = lc(swv(a, 'rl') || '');
    if (!tn || !tr || !sc) return io.print('ERROR: Invalid syntax. Mandatory option \'/sc\' is missing.\nType "SCHTASKS /CREATE /?" for usage.');
    const now = localParts(Date.now());
    let at = Date.now() + 60000;
    if (st) { const [hh, mm] = st.split(':').map(Number); at = localToTs(now.y, now.mo, now.d, hh, mm || 0); if (sc === 'once' && at < Date.now()) io.print('WARNING: Task may not run because /ST is earlier than current time.'); }
    const trig = { once: { type: 'once', at }, daily: { type: 'daily', at, every: 1 }, weekly: { type: 'weekly', at, every: 1, days: [WD.indexOf(localParts(at).wd)] }, onlogon: { type: 'logon' }, onstart: { type: 'boot' }, minute: { type: 'daily', at, every: 1 } }[sc];
    if (!trig) return io.print(`ERROR: Invalid value for /SC option.`);
    const user = ru ? (lc(ru) === 'system' ? 'SYSTEM' : (userByName(ru) || {}).name) : T.user;
    if (!user) return io.print('ERROR: No mapping between account names and security IDs was done.');
    const ex = find(tn);
    if (ex) { if (!has('f')) return io.print(`WARNING: The task name "${tn}" already exists. Use /F to overwrite.`); try { deleteTask(ex, tok); } catch (e) { return io.print('ERROR: Access is denied.'); } }
    const c = splitCmd(tr);
    try { createTask({ name: tn.replace(/^\\/, ''), user, highest: rl === 'highest', onlyLoggedOn: user !== 'SYSTEM', sys: user === 'SYSTEM' ? false : undefined, triggers: [trig], actions: [{ exe: c.exe, args: c.args }] }, tok); }
    catch (e) { return io.print('ERROR: ' + e.message); }
    return io.print(`SUCCESS: The scheduled task "${tn}" has successfully been created.`);
  }
  if (has('delete')) {
    const t = find(tn); if (!t) return io.print('ERROR: The system cannot find the file specified.');
    try { deleteTask(t, tok); } catch (e) { return io.print('ERROR: Access is denied.'); }
    return io.print(`SUCCESS: The scheduled task "${t.name}" was successfully deleted.`);
  }
  if (has('run')) { const t = find(tn); if (!t) return io.print('ERROR: The system cannot find the file specified.'); runTask(t, 'user', T.user); return io.print(`SUCCESS: Attempted to run the scheduled task "${t.name}".`); }
  if (has('end')) { const t = find(tn); if (!t) return io.print('ERROR: The system cannot find the file specified.'); endTask(t); return io.print(`SUCCESS: The scheduled task "${t.name}" has been terminated successfully.`); }
  if (has('change')) {
    const t = find(tn); if (!t) return io.print('ERROR: The system cannot find the file specified.');
    try { if (has('disable')) setTaskEnabled(t, false, tok); if (has('enable')) setTaskEnabled(t, true, tok); } catch (e) { return io.print('ERROR: Access is denied.'); }
    return io.print(`SUCCESS: The parameters of scheduled task "${t.name}" have been changed.`);
  }
  if (has('?')) return io.print('SCHTASKS /parameter [arguments]\n\nParameter List:\n    /Create         Creates a new scheduled task.\n    /Delete         Deletes the scheduled task(s).\n    /Query          Displays all scheduled tasks.\n    /Change         Changes the properties of scheduled task.\n    /Run            Runs the scheduled task on demand.\n    /End            Stops the currently running scheduled task.\n\nExample: schtasks /create /tn "Open Notepad" /tr notepad.exe /sc once /st 14:30');
  let list = ST.tasks.slice();
  if (tn) { const t = find(tn); if (!t) return io.print('ERROR: The system cannot find the file specified.'); list = [t]; }
  const fo = lc(swv(a, 'fo') || 'table'), v = has('v');
  const next = t => { const n = taskNext(t); return n ? fmtDT(n) : 'N/A'; };
  if (fo === 'list' || v) {
    for (const t of list) {
      const L = (k, x) => (k + ':').padEnd(38) + x;
      io.print([L('HostName', ST.hostname), L('TaskName', taskFull(t)), L('Next Run Time', next(t)), L('Status', taskStatus(t)), v ? L('Logon Mode', t.onlyLoggedOn ? 'Interactive only' : 'Interactive/Background') : null, v ? L('Last Run Time', t.lastRun ? fmtDT(t.lastRun) : '11/30/1999 12:00:00 AM') : null, v ? L('Last Result', t.lastResult >>> 0) : null, v ? L('Author', t.author || 'N/A') : null, v ? L('Task To Run', t.actions.map(x => x.exe + (x.args ? ' ' + x.args : '')).join(', ')) : null, v ? L('Comment', t.desc || 'N/A') : null, v ? L('Run As User', t.user) : null, v ? L('Schedule Type', t.triggers.map(trigKind).join(', ') || 'On demand only') : null, ''].filter(x => x !== null).join('\n'));
    }
    return;
  }
  const folders = uniq(list.map(t => t.path));
  for (const f of folders) {
    io.print(`\nFolder: ${f}`);
    io.print(tbl([['TaskName'.padEnd(40)], ['Next Run Time'.padEnd(22)], ['Status'.padEnd(15)]], list.filter(t => t.path === f).map(t => [t.name.length > 40 ? t.name.slice(0, 37) + '...' : t.name, next(t), taskStatus(t)])).replace(/\n$/, ''));
  }
};

// ---------- registry: REG ----------
CMDS.reg = (T, a, io) => {
  const sub = lc(a[0] || ''), key = a[1];
  const OK = 'The operation completed successfully.';
  if (!['query', 'add', 'delete'].includes(sub)) return io.print('\nREG Operation [Parameter List]\n\n  Operation  [ QUERY   | ADD    | DELETE  | COPY    |\n               SAVE    | LOAD   | UNLOAD  | RESTORE |\n               COMPARE | EXPORT | IMPORT  | FLAGS ]\n\nExamples:\n  REG QUERY HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\n  REG ADD HKCU\\Software\\Test /v Name /t REG_SZ /d "value" /f\n');
  if (!key) return io.print('ERROR: Invalid syntax.\nType "REG ' + sub.toUpperCase() + ' /?" for usage.');
  const vname = swv(a, 'v'), ve = sw(a, 've');
  const tok = T.tok();
  if (sub === 'query') {
    const k = regKey(key);
    if (!k) return io.print('ERROR: The system was unable to find the specified registry key or value.');
    const base = regCanonical(key);
    const show = (kk, path) => {
      const vals = regValues(kk).filter(v => vname === null && !ve || (ve ? v.n === '' : lc(v.n) === lc(vname)));
      if (vals.length || vname === null) io.print('\n' + path);
      for (const v of vals) io.print(`    ${v.n || '(Default)'}    ${v.t}    ${v.t === 'REG_DWORD' ? '0x' + hex(dw(+v.d)) : v.t === 'REG_BINARY' ? (Array.isArray(v.d) ? v.d.map(x => hex(x, 2).toUpperCase()).join('') : v.d) : v.t === 'REG_MULTI_SZ' ? (Array.isArray(v.d) ? v.d.join('\\0') : v.d) : v.d}`);
      return vals.length;
    };
    if (sw(a, 's')) { let n = 0; const rec = (kk, path, depth) => { n += show(kk, path); if (depth > 6) return; for (const c of regChildren(kk)) rec(regChild(kk, c.n), path + '\\' + c.n, depth + 1); }; rec(k, base, 0); io.print(`\nEnd of search: ${n} match(es) found.`); return; }
    const cnt = show(k, base);
    if (vname !== null && !cnt) return io.print('ERROR: The system was unable to find the specified registry key or value.');
    if (vname === null) { io.print(''); for (const c of regChildren(k)) io.print(base + '\\' + c.n); }
    return;
  }
  try {
    if (sub === 'add') {
      if (!regKey(key)) regCreateKey(key, tok);
      if (vname !== null || ve) {
        const t = (swv(a, 't') || 'REG_SZ').toUpperCase(); let d = swv(a, 'd') || '';
        const exists = regValues(regKey(key)).some(v => lc(v.n) === lc(vname || ''));
        if (exists && !sw(a, 'f')) io.print(`Value ${vname} exists, overwriting (Yes assumed with /f).`);
        const data = t === 'REG_DWORD' || t === 'REG_QWORD' ? (d.startsWith('0x') ? parseInt(d, 16) : +d || 0) : t === 'REG_BINARY' ? (d.match(/../g) || []).map(x => parseInt(x, 16)) : t === 'REG_MULTI_SZ' ? d.split('\\0') : d;
        regSetValue(key, ve ? '' : vname, t, data, tok);
      }
      return io.print(OK);
    }
    if (sub === 'delete') {
      if (!regKey(key)) return io.print('ERROR: The system was unable to find the specified registry key or value.');
      if (vname !== null) regDeleteValue(key, vname, tok); else regDeleteKey(key, tok);
      return io.print(OK);
    }
  } catch (e) { io.print('ERROR: ' + e.message); }
};
// ---------- services: SC ----------
CMDS.sc = async (T, a, io) => {
  const sub = lc(a[0] || ''), name = a[1];
  const tok = T.tok();
  const st = s => RT.svc[s.name] === 'Running' ? '4  RUNNING' : '1  STOPPED';
  const q = s => io.print(`\nSERVICE_NAME: ${s.name}\nDISPLAY_NAME: ${s.disp}\n        TYPE               : ${s.host.startsWith('@') ? '10  WIN32_OWN_PROCESS' : '30  WIN32'}\n        STATE              : ${st(s)}\n                                ${RT.svc[s.name] === 'Running' ? (NO_STOP.includes(s.name) ? '(NOT_STOPPABLE, NOT_PAUSABLE, IGNORES_SHUTDOWN)' : '(STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN)') : '(NOT_STOPPABLE, NOT_PAUSABLE, IGNORES_SHUTDOWN)'}\n        WIN32_EXIT_CODE    : 0  (0x0)\n        SERVICE_EXIT_CODE  : 0  (0x0)\n        CHECKPOINT         : 0x0\n        WAIT_HINT          : 0x0`);
  const err = e => io.print(`[SC] ${e.code === 1060 ? 'OpenService' : sub === 'start' ? 'StartService' : 'ControlService'} FAILED ${e.code}:\n\n${e.message}\n`);
  if (sub === 'query' || sub === 'queryex') {
    if (name) { const s = svcDef(name); if (!s) return io.print('[SC] EnumQueryServicesStatus:OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.\n'); return q(s); }
    for (const s of SVCS.filter(s => RT.svc[s.name] === 'Running')) q(s);
    return;
  }
  if (sub === 'qc') {
    const s = svcDef(name); if (!s) return io.print('[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.\n');
    const img = regGet('HKLM\\SYSTEM\\CurrentControlSet\\Services\\' + s.name, 'ImagePath');
    return io.print(`[SC] QueryServiceConfig SUCCESS\n\nSERVICE_NAME: ${s.name}\n        TYPE               : ${s.host.startsWith('@') ? '10  WIN32_OWN_PROCESS' : '20  WIN32_SHARE_PROCESS'}\n        START_TYPE         : ${({ A: '2   AUTO_START', D: '2   AUTO_START  (DELAYED)', M: '3   DEMAND_START', T: '3   DEMAND_START', X: '4   DISABLED' })[ST.svc[s.name]]}\n        ERROR_CONTROL      : 1   NORMAL\n        BINARY_PATH_NAME   : ${expandEnv(img || '', T.user)}\n        LOAD_ORDER_GROUP   :\n        TAG                : 0\n        DISPLAY_NAME       : ${s.disp}\n        DEPENDENCIES       : RPCSS\n        SERVICE_START_NAME : ${s.acct === 'Local System' ? 'LocalSystem' : 'NT AUTHORITY\\' + s.acct.replace(' ', '')}`);
  }
  if (sub === 'start' || sub === 'stop') {
    try { const s = sub === 'start' ? svcStart(name || '', tok) : svcStop(name || '', tok); io.print(`\nSERVICE_NAME: ${s.name}\n        TYPE               : 20  WIN32_SHARE_PROCESS\n        STATE              : ${sub === 'start' ? '2  START_PENDING' : '3  STOP_PENDING'}\n                                (NOT_STOPPABLE, NOT_PAUSABLE, IGNORES_SHUTDOWN)\n        WIN32_EXIT_CODE    : 0  (0x0)`); }
    catch (e) { err(e); }
    return;
  }
  if (sub === 'config') {
    const s = svcDef(name || ''); if (!s) return io.print('[SC] OpenService FAILED 1060:\n\nThe specified service does not exist as an installed service.\n');
    if (!tok.elevated) return io.print('[SC] OpenService FAILED 5:\n\nAccess is denied.\n');
    const i = a.findIndex(x => lc(x) === 'start=');
    const v = i >= 0 ? lc(a[i + 1] || '') : lc((a.find(x => /^start=/i.test(x)) || '').slice(6));
    const code = { auto: 'A', 'delayed-auto': 'D', demand: 'M', disabled: 'X' }[v];
    if (!code) return io.print('[SC] ChangeServiceConfig FAILED 87:\n\nThe parameter is incorrect.\n');
    setSvcStart(s.name, code); return io.print('[SC] ChangeServiceConfig SUCCESS');
  }
  io.print('DESCRIPTION:\n        SC is a command line program used for communicating with the\n        Service Control Manager and services.\nUSAGE:\n        sc <server> [command] [service name] <option1> <option2>...\n\n        query, queryex, qc, start, stop, config (start= auto|demand|disabled)');
};
// ---------- event logs: WEVTUTIL ----------
CMDS.wevtutil = (T, a, io) => {
  const sub = lc(a[0] || ''), log = a[1];
  const tok = T.tok();
  const L = log && logMeta(log);
  if (sub === 'el' || sub === 'enum-logs') { io.print([...new Set(LOGS.map(l => l.name).concat(['HardwareEvents', 'Internet Explorer', 'Key Management Service']))].sort().join('\n')); return; }
  if (!['qe', 'query-events', 'gli', 'get-loginfo', 'cl', 'clear-log', 'gl', 'get-log'].includes(sub)) return io.print('Windows Events Command Line Utility.\n\nUsage:\n\nwevtutil COMMAND [ARGUMENT [ARGUMENT] ...] [/OPTION:VALUE [/OPTION:VALUE] ...]\n\nCommon commands:\n\nel | enum-logs          List log names.\ngli | get-loginfo       Get log status information.\nqe | query-events       Query events from a log.\ncl | clear-log          Clear a log.\n\nExample: wevtutil qe Security /c:5 /rd:true /f:text');
  if (!L) return io.print('Failed to read configuration for log ' + (log || '') + '. The specified channel could not be found.');
  if (L.name === 'Security' && sub !== 'cl' && sub !== 'clear-log' && !canReadSecurityLog(T.user, tok.elevated)) return io.print('Failed to query log Security. Access is denied.');
  if (sub === 'cl' || sub === 'clear-log') { if (!tok.elevated) return io.print('Failed to clear log ' + L.name + '. Access is denied.'); clearLog(L.name, T.user); return; }
  if (sub === 'gli' || sub === 'get-loginfo' || sub === 'gl' || sub === 'get-log') {
    const ev = ST.logs[L.name] || [];
    return io.print(`creationTime: ${new Date(ST.installedAt).toISOString()}\nlastAccessTime: ${new Date().toISOString()}\nlastWriteTime: ${new Date(ev.length ? ev[ev.length - 1].t : Date.now()).toISOString()}\nfileSize: ${logSizeBytes(L.name)}\nattributes: 32\nnumberOfLogRecords: ${ev.length}\noldestRecordNumber: ${ev.length ? ev[0].r : 0}`);
  }
  let ev = (ST.logs[L.name] || []).slice();
  const qq = swv(a, 'q');
  if (qq) { const ids = (qq.match(/EventID\s*=\s*(\d+)/gi) || []).map(x => +x.replace(/\D/g, '')); if (ids.length) ev = ev.filter(e => ids.includes(e.id)); }
  if (lc(swv(a, 'rd') || '') === 'true') ev.reverse();
  const c = +(swv(a, 'c') || 0); if (c) ev = ev.slice(0, c);
  const text = lc(swv(a, 'f') || 'xml') === 'text';
  ev.forEach((e, i) => {
    if (!text) { io.print(evtXml(e, L.name).replace(/\n\s*/g, '')); return; }
    io.print(`Event[${i}]:\n  Log Name: ${L.name}\n  Source: ${e.src}\n  Date: ${new Date(e.t).toISOString().replace('Z', '0000Z')}\n  Event ID: ${e.id}\n  Task: ${evtTask(e)}\n  Level: ${evtLevel(e)}\n  Opcode: ${evtOpcode(e)}\n  Keyword: ${evtKeywords(e)}\n  User: ${e.u || 'N/A'}\n  User Name: ${evtUser(e)}\n  Computer: ${ST.hostname}\n  Description: \n${evtMessage(e)}\n`);
  });
};

// ---------- sessions: QUERY USER / QUERY SESSION / TSDISCON ----------
function sessName(p) { return !p.sess ? 'Services' : RT.session && RT.session.remote ? RT.session.remote.name : 'Console'; }
function quserText() {
  const s = RT.session;
  const rows = [];
  if (s) {
    const idle = Math.floor((Date.now() - (RT.lastInput || Date.now())) / 60000);
    rows.push([(s.disc ? ' ' : '>') + s.user, s.disc ? '' : s.remote ? lc(s.remote.name) : 'console', '1', s.disc ? 'Disc' : 'Active', s.disc ? String(Math.max(1, idle)) : (idle ? String(idle) : 'none'), fmtDT(s.start, 'date') + ' ' + fmtDT(s.start, 'time')]);
  }
  if (!rows.length) return 'No User exists for *';
  const w = [22, 19, 3, 8, 10];
  const line = r => r[0].padEnd(w[0]) + ' ' + r[1].padEnd(18) + r[2].padStart(w[2]) + '  ' + r[3].padEnd(w[3]) + r[4].padStart(w[4] - 1) + '  ' + r[5];
  return ' USERNAME              SESSIONNAME        ID  STATE   IDLE TIME  LOGON TIME\n' + rows.map(line).join('\n');
}
function qwinstaText() {
  const s = RT.session;
  const row = (cur, sn, un, id, st) => (cur ? '>' : ' ') + sn.padEnd(18) + un.padEnd(20) + String(id).padStart(5) + '  ' + st;
  const out = [' SESSIONNAME       USERNAME                 ID  STATE   TYPE        DEVICE', row(false, 'services', '', 0, 'Disc')];
  if (s && s.remote) { out.push(row(false, 'console', '', 2, 'Conn')); out.push(row(true, lc(s.remote.name), s.user, 1, 'Active')); }
  else if (s && s.disc) { out.push(row(false, '', s.user, 1, 'Disc')); out.push(row(false, 'console', '', 2, 'Conn')); }
  else out.push(row(!!s, 'console', s ? s.user : '', 1, s ? 'Active' : 'Conn'));
  if (ST.cfg.rdp && RT.svc.TermService === 'Running') out.push(row(false, 'rdp-tcp', '', 65536, 'Listen'));
  return out.join('\n');
}
CMDS.quser = (T, a, io) => io.print(quserText());
CMDS.qwinsta = (T, a, io) => io.print(qwinstaText());
CMDS.query = (T, a, io) => {
  const sub = lc(a[0] || '');
  if (sub === 'user') return CMDS.quser(T, a.slice(1), io);
  if (sub === 'session') return CMDS.qwinsta(T, a.slice(1), io);
  io.print('Invalid parameter(s)\nQUERY { PROCESS | SESSION | TERMSERVER | USER }\n\n  QUERY SESSION      Display information about sessions.\n  QUERY USER         Display information about users on the system.');
};
CMDS.tsdiscon = (T, a, io) => {
  const s = RT.session;
  if (!s) return;
  if (s.remote) { setTimeout(() => rdpDisconnect('Disconnected from ' + ST.hostname + '.'), 300); return; }
  evSessionStation(4779, s, null); lsmEvent(24, s.user, null);
  s.disc = true;
  setTimeout(() => lockWorkstation(), 300);
};

// ---------- CERTUTIL -hashfile ----------
CMDS.certutil = (T, a, io) => {
  const i = a.findIndex(x => /^[-/]hashfile$/i.test(x));
  if (i < 0) return io.print('Usage:\n  CertUtil [Options] -hashfile InFile [HashAlgorithm]\n  Generate and display cryptographic hash over a file\n\n  Hash algorithms: MD5 SHA1 SHA256 (Windows Lab)\n\nCertUtil: -? command completed successfully.');
  const file = a[i + 1];
  if (!file) return io.print('CertUtil: -hashfile command FAILED: 0x80070057 (WIN32: 87 ERROR_INVALID_PARAMETER)\nCertUtil: The parameter is incorrect.');
  const alg = (a[i + 2] || 'SHA1').toUpperCase();
  if (!HASHERS[alg]) return io.print(`CertUtil: -hashfile command FAILED: 0x80090008 (-2146893816 NTE_BAD_ALGID)\nCertUtil: Invalid algorithm specified.`);
  const p = normPath(file.replace(/^"|"$/g, ''), T.cwd), n = getNode(p);
  if (!n) return io.print('CertUtil: -hashfile command FAILED: 0x80070002 (WIN32: 2 ERROR_FILE_NOT_FOUND)\nCertUtil: The system cannot find the file specified.');
  if (n.d) return io.print('CertUtil: -hashfile command FAILED: 0x80070005 (WIN32: 5 ERROR_ACCESS_DENIED)\nCertUtil: Access is denied.');
  try { io.print(`${alg} hash of ${canonical(p)}:\n${lc(hashFile(p, T.tok(), alg))}\nCertUtil: -hashfile command completed successfully.`); }
  catch (e) { io.print(e.code === 'EBUSY' ? 'CertUtil: -hashfile command FAILED: 0x80070020 (WIN32: 32 ERROR_SHARING_VIOLATION)\nCertUtil: The process cannot access the file because it is being used by another process.' : 'CertUtil: -hashfile command FAILED: 0x80070005 (WIN32: 5 ERROR_ACCESS_DENIED)\nCertUtil: Access is denied.'); }
};

// ---------- WHERE: which file a command name runs (current folder, then PATH, using PATHEXT) ----------
CMDS.where = (T, a, io) => {
  const pats = a.filter(x => !/^\/./.test(x)).map(x => x.replace(/"/g, ''));
  if (!pats.length || a.includes('/?')) return io.print('WHERE [/R dir] [/Q] [/F] [/T] pattern...\n\nDescription:\n    Displays the location of files that match the search pattern.\n    By default, the search is done along the current directory and in\n    the paths specified by the PATH environment variable.\n\nExamples:\n    WHERE ipconfig\n    WHERE *.msc\n    WHERE notepad.exe');
  const env = envVars(T.user, T.env);
  const dirs = [T.cwd].concat(String(env.Path || '').split(';').filter(Boolean).map(d => normPath(d.replace(/\\$/, '') || 'C:\\', 'C:\\')));
  const exts = ['.com', '.exe', '.bat', '.cmd', '.vbs', '.js', '.msc'];
  const found = [], seen = new Set();
  for (const p of pats) {
    const hasExt = /\.[^.\\*?]+$/.test(p);
    const res = hasExt ? [wildRe(p)] : [wildRe(p)].concat(exts.map(e => wildRe(p + e)));
    for (const d of dirs) {
      const node = getNode(d);
      if (!node || !node.d || seen.has(lc(canonical(d)))) continue;
      seen.add(lc(canonical(d)));
      for (const k in node.c) { const c = node.c[k]; if (!c.d && res.some(r => r.test(c.n))) found.push(joinPath(canonical(d), c.n)); }
    }
    seen.clear();
  }
  if (!found.length) return io.print('INFO: Could not find files for the given pattern(s).');
  io.print(uniq(found).join('\n'));
};
