// ---------- Windows PowerShell 5.1 (a practical subset) ----------
function psStart(T, fresh) {
  if (!fresh) T.ps = null;
  T.mode = 'ps';
  T.ps = { loc: T.cwd, vars: {}, hist: [], host: guid().toLowerCase() };
  if (!fresh) { const p = spawnProc({ name: 'powershell.exe', path: S32 + 'WindowsPowerShell\\v1.0\\powershell.exe', user: T.user, elevated: T.elevated, kind: 'bg', mem: 62000, ppid: (procByPid(T.win.proc) || {}).pid }, false); T.ps.proc = p.pid; }
  T.setTitle((T.elevated ? 'Administrator: ' : '') + 'Windows PowerShell');
  T.print('Windows PowerShell\nCopyright (C) Microsoft Corporation. All rights reserved.\n\nInstall the latest PowerShell for new features and improvements! https://aka.ms/PSWindows\n');
  ['Registry', 'Alias', 'Environment', 'FileSystem', 'Function', 'Variable'].forEach((prov, j) => sysEvent('Windows PowerShell', 'PowerShell', 600, 4, { prov, seq: j + 1 }));
  sysEvent('Windows PowerShell', 'PowerShell', 400, 4, { host: T.ps.host, rs: guid().toLowerCase() });
}
function psExitEvents(T) { if (T.ps) sysEvent('Windows PowerShell', 'PowerShell', 403, 4, { host: T.ps.host }); }
function psLocText(T) { return T.ps ? T.ps.loc : T.cwd; }
const isRegPath = p => /^(HKLM|HKCU|HKU|HKCR|HKCC|Registry::|HKEY_)/i.test(p);
function psResolve(T, p) {
  p = String(p || '.').replace(/^["']|["']$/g, '');
  // $env:USERPROFILE\Desktop -> C:\Users\Master\Desktop
  p = p.replace(/\$env:(\w+)/gi, (m, n) => { const v = envGet(envVars(T.user, T.env), n); return v === undefined ? m : v; });
  // the usual way to read PowerShell history: Get-Content (Get-PSReadLineOption).HistorySavePath
  if (/^\(Get-PSReadLineOption\)\.HistorySavePath$/i.test(p)) return psHistoryPath(T.user);
  if (/^env:\\?$/i.test(p)) return 'Env:';
  if (isRegPath(p)) return p.replace(/^Registry::/i, '').replace(/^(HK\w+):?\\?/i, (m, r) => r.toUpperCase() + ':\\').replace(/\\$/, '');
  const base = T.ps.loc;
  if (isRegPath(base) && !/^[a-z]:/i.test(p)) {
    const parts = base.split('\\').filter(Boolean);
    for (const x of p.split('\\').filter(Boolean)) { if (x === '..') { if (parts.length > 1) parts.pop(); } else if (x !== '.') parts.push(x); }
    return parts.join('\\').replace(/^(HK\w+:)$/, '$1\\');
  }
  return normPath(expandEnv(p.replace(/^~/, 'C:\\Users\\' + T.user), T.user), isRegPath(base) ? 'C:\\Users\\' + T.user : base);
}
const regFromPs = p => p.replace(/^(HK\w+):\\?/i, '$1\\');
// ---------- parsing ----------
function psTokens(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    let j = i, depth = 0, q = null;
    while (j < s.length) {
      const ch = s[j];
      if (q) { if (ch === q) q = null; j++; continue; }
      if (ch === '"' || ch === "'") { q = ch; j++; continue; }
      if ('({['.includes(ch) || (ch === '@' && '({'.includes(s[j + 1]))) { depth++; j += ch === '@' ? 2 : 1; continue; }
      if (')}]'.includes(ch)) { depth--; j++; continue; }
      if (/\s/.test(ch) && depth <= 0) break;
      j++;
    }
    out.push(s.slice(i, j)); i = j;
  }
  return out;
}
const SWITCHES = ['force', 'recurse', 'descending', 'autosize', 'nopassword', 'asplaintext', 'oldest', 'list', 'listlog', 'wrap', 'passthru', 'unique', 'simplematch', 'casesensitive', 'all', 'detailed', 'full', 'examples', 'noprofile', 'informationlevel'];
function psArgs(tokens) {
  const named = {}, pos = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const m = t.match(/^-([A-Za-z][\w]*)(?::(.*))?$/);
    if (m) {
      const k = lc(m[1]);
      if (m[2] !== undefined) named[k] = m[2];
      else if (SWITCHES.includes(k) || i + 1 >= tokens.length || /^-[A-Za-z]/.test(tokens[i + 1])) named[k] = true;
      else named[k] = tokens[++i];
    } else pos.push(t);
  }
  return { named, pos, get(...names) { for (const n of names) { if (named[lc(n)] !== undefined) return named[lc(n)]; } for (const n of names) { const k = Object.keys(named).find(x => x.length >= 3 && lc(n).startsWith(x)); if (k) return named[k]; } return undefined; } };
}
function psVal(v, T) {
  if (v === undefined || v === true) return v;
  v = String(v).trim();
  if (/^\$true$/i.test(v)) return true;
  if (/^\$false$/i.test(v)) return false;
  if (/^\$null$/i.test(v)) return null;
  if (/^\$env:/i.test(v)) return envGet(envVars(T.user, T.env), v.slice(5)) || '';
  if (/^\(.*\)$/.test(v)) return psVal(v.slice(1, -1), T);
  if (/^'.*'$/.test(v)) return v.slice(1, -1);
  if (/^".*"$/.test(v)) return v.slice(1, -1).replace(/\$env:(\w+)/gi, (m, n) => envGet(envVars(T.user, T.env), n) || '');
  if (/^-?\d+(\.\d+)?$/.test(v)) return +v;
  if (/^0x[0-9a-f]+$/i.test(v)) return parseInt(v, 16);
  return v;
}
const psList = (v, T) => v === undefined ? [] : Array.isArray(v) ? v : splitTop(String(v).replace(/^@\((.*)\)$/, '$1'), ',').map(x => psVal(x, T)).filter(x => x !== '');
function psHash(s, T) {
  const m = String(s).match(/^@\{([\s\S]*)\}$/);
  if (!m) return null;
  const out = {};
  for (const part of splitTop(m[1], ';')) { const kv = part.match(/^\s*([\w]+)\s*=\s*([\s\S]+?)\s*$/); if (kv) out[lc(kv[1])] = /,/.test(kv[2]) || /^@\(/.test(kv[2]) ? psList(kv[2], T) : psVal(kv[2], T); }
  return out;
}
function getp(o, name) {
  if (o == null) return undefined;
  if (typeof o !== 'object') return lc(name) === 'length' ? String(o).length : undefined;
  const k = Object.keys(o).find(x => lc(x) === lc(name));
  return k !== undefined ? o[k] : undefined;
}
const PSO = (type, props, table, list) => Object.defineProperties(props, { __t: { value: type }, __cols: { value: table }, __list: { value: list || null } });
const propsOf = o => Object.keys(o).filter(k => !k.startsWith('__'));
// ---------- condition used by Where-Object ----------
function psCond(expr, T) {
  expr = expr.trim().replace(/^\{\s*/, '').replace(/\s*\}$/, '').trim();
  const parts = expr.split(/\s+(-and|-or)\s+/i);
  let f = psTerm(parts[0].trim(), T);
  for (let i = 1; i < parts.length; i += 2) { const op = lc(parts[i]), g = psTerm(parts[i + 1].trim(), T), prev = f; f = op === '-and' ? x => prev(x) && g(x) : x => prev(x) || g(x); }
  return f;
}
function psTerm(t, T) {
  const neg = /^-not\s+|^!/i.test(t); t = t.replace(/^-not\s+|^!/i, '');
  const m = t.match(/^\(?\$_\.?([\w.]*)\)?\s*(?:(-\w+)\s+(.+))?$/i) || t.match(/^([\w.]+)\s+(-\w+)\s+(.+)$/i);
  if (!m) return () => false;
  const prop = m[1], op = lc(m[2] || ''), raw = m[3];
  const v = raw !== undefined ? psVal(raw, T) : undefined;
  const vl = Array.isArray(v) ? v : psList(raw, T);
  const get = x => prop ? prop.split('.').reduce((o, k) => getp(o, k), x) : x;
  const cmp = (a, b) => typeof b === 'number' && !isNaN(+a) ? +a - b : lc(String(a)).localeCompare(lc(String(b)));
  const f = x => {
    const a = get(x);
    switch (op) {
      case '': return !!a;
      case '-eq': return Array.isArray(vl) && vl.length > 1 ? vl.some(y => cmp(a, y) === 0) : a != null && cmp(a, v) === 0;
      case '-ne': return a == null || cmp(a, v) !== 0;
      case '-gt': return cmp(a, v) > 0; case '-ge': return cmp(a, v) >= 0; case '-lt': return cmp(a, v) < 0; case '-le': return cmp(a, v) <= 0;
      case '-like': return wildRe(String(v)).test(String(a)); case '-notlike': return !wildRe(String(v)).test(String(a));
      case '-match': return new RegExp(String(v), 'i').test(String(a)); case '-notmatch': return !new RegExp(String(v), 'i').test(String(a));
      case '-in': return vl.some(y => cmp(a, y) === 0); case '-notin': return !vl.some(y => cmp(a, y) === 0);
      case '-contains': return Array.isArray(a) ? a.some(y => cmp(y, v) === 0) : lc(String(a)).includes(lc(String(v)));
      default: return false;
    }
  };
  return neg ? x => !f(x) : f;
}
// ---------- errors ----------
function psErr(io, cmd, msg, cat, fq) {
  io.err(`${cmd} : ${msg}\nAt line:1 char:1\n+ ${cmd}\n+ ${'~'.repeat(cmd.length)}\n    + CategoryInfo          : ${cat || 'NotSpecified: (:) []'}\n    + FullyQualifiedErrorId : ${fq || 'Error'}\n`);
}
const ALIAS = { dir: 'get-childitem', ls: 'get-childitem', gci: 'get-childitem', cd: 'set-location', sl: 'set-location', chdir: 'set-location', cat: 'get-content', type: 'get-content', gc: 'get-content', cls: 'clear-host', clear: 'clear-host', ps: 'get-process', gps: 'get-process', kill: 'stop-process', spps: 'stop-process', echo: 'write-output', write: 'write-output', rm: 'remove-item', del: 'remove-item', ri: 'remove-item', erase: 'remove-item', rd: 'remove-item', rmdir: 'remove-item', md: 'mkdir', mkdir: 'mkdir', cp: 'copy-item', copy: 'copy-item', mv: 'move-item', move: 'move-item', ren: 'rename-item', pwd: 'get-location', gl: 'get-location', sort: 'sort-object', select: 'select-object', where: 'where-object', '?': 'where-object', '%': 'foreach-object', foreach: 'foreach-object', fl: 'format-list', ft: 'format-table', measure: 'measure-object', group: 'group-object', sls: 'select-string', gsv: 'get-service', man: 'get-help', help: 'get-help', h: 'get-history', history: 'get-history', start: 'start-process', saps: 'start-process', ii: 'invoke-item', gp: 'get-itemproperty', sp: 'set-itemproperty', ni: 'new-item', tnc: 'test-netconnection', gcm: 'get-command', ac: 'add-content', sc: 'set-content', iex: 'invoke-expression', r: 'get-history' };
async function psLine(T, line, ioOut) {
  line = line.trim();
  if (!line || line.startsWith('#')) return;
  T.ps.hist.push(line);
  psScriptBlock(T, line);   // Script Block Logging (4104) / suspicious commands as warnings
  const io = ioOut || makeIo(T, false);
  let redir = null;
  const rm = line.match(/^(.*?)\s*(>>|>)\s*("[^"]+"|'[^']+'|[^\s|>]+)\s*$/);
  if (rm && ((rm[1].match(/["']/g) || []).length % 2 === 0) && !/-(gt|lt|ge|le)\s*$/i.test(rm[1])) { line = rm[1]; redir = { append: rm[2] === '>>', path: rm[3].replace(/["']/g, '') }; }
  const asg = line.match(/^\$(\w+)\s*=\s*(.+)$/);
  if (asg) { T.ps.vars[lc(asg[1])] = await psPipeline(T, asg[2], io); return; }
  const out = await psPipeline(T, line, io);
  if (out === undefined) return;
  const text = psFormat(out, T);
  if (redir) {
    const p = psResolve(T, redir.path);
    try { const old = getNode(p); fsWrite(p, (redir.append && old && old.text ? old.text : '') + text.replace(/\n+$/, '') + '\r\n', T.tok()); } catch (e) { psErr(io, 'out-file', e.message, 'OpenError: (:) [Out-File], UnauthorizedAccessException', 'FileOpenFailure'); }
    return;
  }
  if (text) io.print(text.replace(/\n+$/, '') + (out.length && typeof out[0] === 'object' ? '\n' : ''));
}
async function psPipeline(T, line, io) {
  const stages = splitTop(line, '|').map(s => s.trim()).filter(Boolean);
  let data = null;
  for (let i = 0; i < stages.length; i++) {
    data = await psStage(T, stages[i], data, io, i === stages.length - 1);
    if (data === undefined || T.cancel) return undefined;
  }
  return data;
}
async function psStage(T, stage, input, io, last) {
  // literals and variables
  if (/^(["']).*\1$/.test(stage)) return [psVal(stage, T)];
  if (/^-?\d+(\.\d+)?$/.test(stage)) return [+stage];
  if (/^\$env:(\w+)$/i.test(stage)) { const v = envGet(envVars(T.user, T.env), stage.slice(5)); return v === undefined ? [] : [v]; }
  if (/^\$psversiontable$/i.test(stage)) return [PSO('Hashtable', { PSVersion: '5.1.26100.2161', PSEdition: 'Desktop', BuildVersion: '10.0.26100.2161', CLRVersion: '4.0.30319.42000', WSManStackVersion: '3.0' }, null, ['PSVersion', 'PSEdition', 'BuildVersion', 'CLRVersion', 'WSManStackVersion'])];
  if (/^\$(\w+)$/.test(stage)) { const v = T.ps.vars[lc(stage.slice(1))]; return v === undefined ? [] : v; }
  if (/^\$(\w+)\.(\w+)$/.test(stage)) { const [, n, p] = stage.match(/^\$(\w+)\.(\w+)$/); const v = T.ps.vars[lc(n)] || []; if (lc(p) === 'count') return [v.length]; return v.map(o => getp(o, p)); }
  // (Get-Something).Property  ->  run the command, then take that property of each result
  const sub = stage.match(/^\((.+)\)\.(\w+)$/);
  if (sub) {
    const v = await psPipeline(T, sub[1], makeIo(T, true));
    if (v === undefined) return undefined;
    if (lc(sub[2]) === 'count') return [v.length];
    return v.filter(o => o && typeof o === 'object').map(o => getp(o, sub[2]));
  }
  const toks = psTokens(stage);
  let name = lc(toks[0]);
  name = ALIAS[name] || name;
  const a = psArgs(toks.slice(1));
  const f = PSC[name];
  if (f) {
    try { const r = await f(T, a, input, io, stage); return r === undefined ? [] : r; }
    catch (e) { psErr(io, toks[0], e.message || String(e), e.cat, e.fq); return undefined; }
  }
  // external commands (ipconfig, ping, whoami ...): found as program files like Windows does, then other programs
  const t0 = toks[0].replace(/"/g, '');
  const T2 = Object.assign({}, T, { cwd: isRegPath(T.ps.loc) ? 'C:\\Users\\' + T.user : T.ps.loc });
  const progFile = /[\\:]/.test(t0) ? resolveExeIn(T2, t0) : resolveExe(t0, T.user);   // PowerShell needs .\ for the current folder
  const prog = progFile && CMD_FILES[lc(baseName(progFile))];
  if (prog) {
    const cio = makeIo(T, true);
    await runAsProcess(T, progFile, stage.trim(), () => CMDS[prog](T, argv(stage.slice(toks[0].length)), cio, stage.slice(toks[0].length).trim(), input ? input.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)) : null));
    return cio.lines;
  }
  const ext = lc(toks[0]).replace(/\.exe$/, '');
  if (CMDS[ext] && !CMD_FILE_KEYS.has(ext) && !['dir', 'cd', 'type', 'del', 'copy', 'move', 'set', 'echo', 'cls', 'md', 'rd', 'ren', 'start', 'sort', 'more'].includes(ext)) {
    const cio = makeIo(T, true);
    await CMDS[ext](T, argv(stage.slice(toks[0].length)), cio, stage.slice(toks[0].length).trim(), input ? input.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)) : null);
    return cio.lines;
  }
  const exe = resolveExeIn(Object.assign({}, T, { cwd: isRegPath(T.ps.loc) ? 'C:\\Users\\' + T.user : T.ps.loc }), toks[0].replace(/^\.\\/, ''));
  if (exe && (!/^\.?\\/.test(toks[0]) || true) && (toks[0].includes('\\') || !getNode(joinPath(T.ps.loc, toks[0])) || /\\/.test(toks[0]))) {
    if (!toks[0].includes('\\') && !resolveExe(toks[0], T.user) && getNode(joinPath(T.ps.loc, toks[0]))) {
      psErr(io, toks[0], `The term '${toks[0]}' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.\n\nSuggestion [3,General]: The command ${toks[0]} was not found, but does exist in the current location. Windows PowerShell does not load commands from the current location by default. If you trust this command, instead type: ".\\${toks[0]}".`, `ObjectNotFound: (${toks[0]}:String) [], CommandNotFoundException`, 'CommandNotFoundException');
      return undefined;
    }
    launchExe(exe, toks.slice(1).join(' '), { user: T.user, elevated: T.elevated, noPrompt: T.elevated });
    return [];
  }
  psErr(io, toks[0], `The term '${toks[0]}' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.`, `ObjectNotFound: (${toks[0]}:String) [], CommandNotFoundException`, 'CommandNotFoundException');
  return undefined;
}
// ---------- output formatting ----------
function psStr(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return '{' + v.join(', ') + '}';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  return String(v);
}
function psFormat(out, T) {
  if (!out.length) return '';
  const lines = [];
  let i = 0;
  while (i < out.length) {
    const o = out[i];
    if (o === null || typeof o !== 'object') { lines.push(psStr(o)); i++; continue; }
    // group of objects of the same type
    let j = i; while (j < out.length && out[j] && typeof out[j] === 'object' && out[j].__t === o.__t) j++;
    const group = out.slice(i, j);
    const mode = o.__fmt || (o.__cols ? 'table' : 'list');
    if (o.__t === 'FileSystemInfo') lines.push(fmtDirListing(group));
    else if (mode === 'table') lines.push(fmtTablePs(group, o.__fmtCols || o.__cols));
    else lines.push(fmtListPs(group, o.__fmtCols || o.__list || propsOf(o)));
    i = j;
  }
  return lines.join('\n');
}
function fmtTablePs(rows, cols) {
  const out = [];
  let group = null;
  const w = cols.map(c => Math.max(c.length, ...rows.map(r => Math.min(80, psStr(getp(r, c)).split('\n')[0].length))));
  const total = w.reduce((a, b) => a + b + 1, 0), MAX = 118;
  if (total > MAX) { const last = w.length - 1; w[last] = Math.max(cols[last].length, w[last] - (total - MAX)); }
  const right = cols.map(c => rows.every(r => typeof getp(r, c) === 'number'));
  const fmtRow = vals => vals.map((v, k) => { let s = String(v); if (s.length > w[k]) s = s.slice(0, Math.max(1, w[k] - 3)) + '...'; return right[k] ? s.padStart(w[k]) : s.padEnd(w[k]); }).join(' ').replace(/\s+$/, '');
  const head = () => { out.push(''); out.push(fmtRow(cols)); out.push(fmtRow(cols.map(c => '-'.repeat(c.length)))); };
  if (!rows[0].__group) head();
  for (const r of rows) {
    if (r.__group && r.__group !== group) { group = r.__group; out.push('', '   ' + group, ''); out.push(fmtRow(cols)); out.push(fmtRow(cols.map(c => '-'.repeat(c.length)))); }
    out.push(fmtRow(cols.map(c => psStr(getp(r, c)).split('\n')[0])));
  }
  return out.join('\n');
}
function fmtListPs(rows, cols) {
  const out = [''];
  const w = Math.max(...cols.map(c => c.length));
  for (const r of rows) {
    for (const c of cols) {
      const v = psStr(getp(r, c)).split('\n');
      out.push(`${c.padEnd(w)} : ${v[0]}`);
      for (const x of v.slice(1)) out.push(' '.repeat(w + 3) + x);
    }
    out.push('');
  }
  return out.join('\n');
}
function fmtDirListing(items) {
  const out = []; let dir = null;
  for (const it of items) {
    if (it.__dir !== dir) { dir = it.__dir; out.push('', '', `    Directory: ${dir}`, '', '', 'Mode                 LastWriteTime         Length Name', '----                 -------------         ------ ----'); }
    out.push(`${it.Mode.padEnd(16)}${fmtDT(it.__mt, 'xp').padStart(22)}${(it.Length === '' ? '' : String(it.Length)).padStart(15)} ${it.Name}`);
  }
  return out.join('\n');
}
// ---------- cmdlets ----------
const PSC = {};
const psFail = (msg, cat, fq) => { const e = new Error(msg); e.cat = cat; e.fq = fq; return e; };
PSC['clear-host'] = T => { T.clear(); };
PSC.exit = T => { psExitEvents(T); if (T.stack.length) { T.mode = T.stack.pop(); if (T.ps && T.ps.proc) killProc(T.ps.proc); T.cwd = isRegPath(T.ps.loc) ? T.cwd : T.ps.loc; T.ps = null; T.setTitle((T.elevated ? 'Administrator: ' : '') + 'Command Prompt'); return []; } T.win.close(); return undefined; };
PSC['write-output'] = PSC['write-host'] = (T, a) => [a.pos.map(x => psVal(x, T)).join(' ')];
PSC['get-date'] = () => [fmtDT(Date.now(), 'long') + ' ' + fmtDT(Date.now(), 'times')];
PSC['get-history'] = T => T.ps.hist.map((x, i) => PSO('HistoryInfo', { Id: i + 1, CommandLine: x }, ['Id', 'CommandLine']));
PSC['invoke-expression'] = (T, a, input, io) => psPipeline(T, String(psVal(a.pos.join(' '), T)), io);
PSC['get-command'] = (T, a) => {
  const pat = a.pos[0] ? wildRe(String(psVal(a.pos[0], T))) : null;
  return Object.keys(PSC).filter(n => n.includes('-')).filter(n => !pat || pat.test(n)).sort().map(n => PSO('CmdletInfo', { CommandType: 'Cmdlet', Name: n.replace(/(^|-)([a-z])/g, (m, d, c) => d + c.toUpperCase()), Version: '3.1.0.0', Source: 'Microsoft.PowerShell.Management' }, ['CommandType', 'Name', 'Version', 'Source']));
};
PSC['get-help'] = (T, a) => [`\nNAME\n    ${a.pos[0] || 'Get-Help'}\n\nSYNTAX\n    Run "Get-Command" to see the cmdlets Windows Lab understands.\n\nEXAMPLES\n    Get-Process | Sort-Object CPU -Descending | Select-Object -First 5\n    Get-Service | Where-Object Status -eq Running\n    Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4624} -MaxEvents 5\n    Get-WinEvent -LogName Security -MaxEvents 1 | Format-List *\n    Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\n    Get-LocalUser\n    Get-ChildItem C:\\Users -Force\n`];
PSC['get-location'] = T => [PSO('PathInfo', { Path: T.ps.loc }, ['Path'])];
PSC['set-location'] = (T, a) => {
  const p = psResolve(T, a.get('path', 'literalpath') || a.pos[0] || '~');
  if (isRegPath(p)) { if (!regKey(regFromPs(p))) throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Set-Location], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.SetLocationCommand'); T.ps.loc = regCanonical(regFromPs(p)).replace(/^HKEY_LOCAL_MACHINE/, 'HKLM:').replace(/^HKEY_CURRENT_USER/, 'HKCU:').replace(/^HKEY_USERS/, 'HKU:').replace(/^HKEY_CLASSES_ROOT/, 'HKCR:').replace(/^(HK\w+:)$/, '$1\\'); return; }
  const w = walk(p);
  if (!w || !w.node.d) throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Set-Location], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.SetLocationCommand');
  if (!canAccess(p, T.tok(), A.R)) throw psFail(`Access to the path '${p}' is denied.`, 'PermissionDenied', 'UnauthorizedAccess');
  T.ps.loc = p; T.cwd = p;
};
PSC['get-childitem'] = (T, a) => {
  const target = a.get('path', 'literalpath') || a.pos[0];
  let p = psResolve(T, target || '.');
  const force = !!a.get('force'), rec = !!a.get('recurse');
  let filt = a.get('filter', 'include');
  // wildcards in the path (Get-ChildItem *.exe) filter the parent folder
  if (p !== 'Env:' && !isRegPath(p) && /[*?]/.test(baseName(p))) { if (!filt) filt = baseName(p); p = parentPath(p); }
  if (p === 'Env:') { const v = envVars(T.user, T.env); return Object.keys(v).sort((x, y) => lc(x).localeCompare(lc(y))).map(k => PSO('DictionaryEntry', { Name: k, Value: v[k] }, ['Name', 'Value'])); }
  if (isRegPath(p)) {
    const k = regKey(regFromPs(p));
    if (!k) throw psFail(`Cannot find path '${p}' because it does not exist.`, 'ObjectNotFound', 'PathNotFound');
    return regChildren(k).map(c => { const ck = regChild(k, c.n); const vals = regValues(ck); return PSO('RegistryKey', { Name: c.n, Property: vals.map(v => `${v.n || '(default)'} : ${regStr(v.t, v.d).replace(/ \(\d+\)$/, '')}`).join('\n') }, ['Name', 'Property']); }).map(o => Object.defineProperty(o, '__group', { value: 'Hive: ' + regCanonical(regFromPs(p)).replace(/^HKEY_LOCAL_MACHINE/, 'HKEY_LOCAL_MACHINE') }));
  }
  const out = [];
  const list = (dir, depth) => {
    let kids;
    try { kids = fsList(dir, T.tok(), force); } catch (e) { if (depth === 0) throw psFail(e.code === 'EACCES' ? `Access to the path '${dir}' is denied.` : `Cannot find path '${dir}' because it does not exist.`, e.code === 'EACCES' ? `PermissionDenied: (${dir}:String) [Get-ChildItem], UnauthorizedAccessException` : `ObjectNotFound: (${dir}:String) [Get-ChildItem], ItemNotFoundException`, e.code === 'EACCES' ? 'DirUnauthorizedAccessError' : 'PathNotFound'); return; }
    for (const n of kids) {
      if (!filt || wildRe(String(psVal(filt, T))).test(n.n)) {
        const at = n.a || '';
        const mode = (n.d ? 'd' : '-') + (/a/.test(at) || !n.d ? 'a' : '-') + (/r/.test(at) ? 'r' : '-') + (/h/.test(at) ? 'h' : '-') + (/s/.test(at) ? 's' : '-') + (n.lnk ? 'l' : '-');
        const o = PSO('FileSystemInfo', { Mode: mode, LastWriteTime: fmtDT(n.mt, 'xp'), Length: n.d ? '' : fileSize(n), Name: n.n, FullName: joinPath(dir, n.n), Extension: n.d ? '' : (extOf(n.n) ? '.' + extOf(n.n) : ''), CreationTime: fmtDT(n.ct), Attributes: n.d ? 'Directory' : 'Archive' + (/h/.test(at) ? ', Hidden' : '') }, ['Mode', 'LastWriteTime', 'Length', 'Name']);
        Object.defineProperty(o, '__dir', { value: dir }); Object.defineProperty(o, '__mt', { value: n.mt });
        out.push(o);
      }
      if (rec && n.d && depth < 6) list(joinPath(dir, n.n), depth + 1);
    }
  };
  const n = getNode(p);
  if (n && !n.d) { list(parentPath(p), 0); return out.filter(o => lc(o.Name) === lc(n.n)); }
  list(p, 0);
  return out;
};
PSC['get-content'] = (T, a) => {
  const p = psResolve(T, a.get('path', 'literalpath') || a.pos[0]);
  if (!getNode(p)) throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Get-Content], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.GetContentCommand');
  let t;
  try { t = fsRead(p, T.tok()); } catch (e) { throw psFail(e.code === 'EACCES' ? `Access to the path '${p}' is denied.` : e.message, 'PermissionDenied', 'GetContentReaderUnauthorizedAccessError'); }
  let lines = (t != null ? t : binText(getNode(p))).replace(/\r?\n$/, '').split(/\r?\n/);
  const n = a.get('totalcount', 'head', 'first'), tl = a.get('tail', 'last');
  if (n) lines = lines.slice(0, +n); if (tl) lines = lines.slice(-tl);
  return lines;
};
function psWriteContent(T, a, input, append) {
  const p = psResolve(T, a.get('path') || a.pos[0]);
  let v = a.get('value'); if (v === undefined) v = a.pos.slice(1).join(' ') || (input || []).join('\r\n');
  v = Array.isArray(v) ? v.join('\r\n') : String(psVal(v, T));
  try { const old = getNode(p); fsWrite(p, (append && old && old.text ? old.text.replace(/\r?\n$/, '') + '\r\n' : '') + v + '\r\n', T.tok()); } catch (e) { throw psFail(e.code === 'EACCES' ? `Access to the path '${p}' is denied.` : e.message, 'PermissionDenied', 'UnauthorizedAccess'); }
}
PSC['set-content'] = (T, a, input) => { psWriteContent(T, a, input, false); };
PSC['add-content'] = (T, a, input) => { psWriteContent(T, a, input, true); };
PSC['out-file'] = (T, a, input) => { psWriteContent(T, { get: k => k === 'path' ? (a.get('filepath', 'path') || a.pos[0]) : k === 'value' ? psFormat(input || [], T) : undefined, pos: [] }, input, !!a.get('append')); };
PSC['test-path'] = (T, a) => { const p = psResolve(T, a.get('path') || a.pos[0]); return [isRegPath(p) ? !!regKey(regFromPs(p)) : !!getNode(p)]; };
PSC.mkdir = (T, a) => PSC['new-item'](T, psArgs(['-ItemType', 'Directory', ...a.pos.map(x => x), ...Object.entries(a.named).flatMap(([k, v]) => ['-' + k, v === true ? '' : v]).filter(Boolean)]));
PSC['new-item'] = (T, a) => {
  let p = a.get('path') || a.pos[0]; const nm = a.get('name');
  if (nm) p = (p ? String(psVal(p, T)) : '.') + '\\' + psVal(nm, T);
  p = psResolve(T, p);
  const type = lc(String(a.get('itemtype', 'type') || 'file'));
  if (isRegPath(p)) { try { regCreateKey(regFromPs(p), T.tok()); } catch (e) { throw psFail(`Requested registry access is not allowed.`, 'PermissionDenied', 'System.Security.SecurityException'); } return [PSO('RegistryKey', { Name: baseName(p), Property: '' }, ['Name', 'Property'])]; }
  try { if (type.startsWith('dir')) fsMkdir(p, T.tok()); else fsWrite(p, a.get('value') ? String(psVal(a.get('value'), T)) : '', T.tok()); }
  catch (e) { throw psFail(e.code === 'EEXIST' ? `An item with the specified name ${p} already exists.` : e.code === 'EACCES' ? `Access to the path '${p}' is denied.` : e.message, 'ResourceExists', 'NewItemIOError'); }
  return PSC['get-childitem'](T, psArgs([`"${p}"`]));
};
PSC['remove-item'] = (T, a) => {
  const p = psResolve(T, a.get('path', 'literalpath') || a.pos[0]);
  if (isRegPath(p)) { try { regDeleteKey(regFromPs(p), T.tok()); } catch (e) { throw psFail(e.message, 'PermissionDenied', 'RemoveItemUnauthorizedAccessError'); } return; }
  const n = getNode(p);
  if (!n) throw psFail(`Cannot find path '${p}' because it does not exist.`, 'ObjectNotFound', 'PathNotFound');
  if (n.d && Object.keys(n.c).length && !a.get('recurse')) throw psFail(`The item at ${p} has children and the Recurse parameter was not specified.`, 'NotSpecified', 'RemoveItemRecurse');
  try { fsDelete(p, T.tok()); } catch (e) { throw psFail(e.code === 'EACCES' ? `Cannot remove item ${p}: Access to the path '${p}' is denied.` : e.message, 'PermissionDenied', 'RemoveFileSystemItemUnAuthorizedAccess'); }
};
PSC['copy-item'] = (T, a) => { try { fsCopy(psResolve(T, a.get('path') || a.pos[0]), psResolve(T, a.get('destination') || a.pos[1]), T.tok(), false); } catch (e) { throw psFail(e.message); } };
PSC['move-item'] = (T, a) => { try { fsCopy(psResolve(T, a.get('path') || a.pos[0]), psResolve(T, a.get('destination') || a.pos[1]), T.tok(), true); } catch (e) { throw psFail(e.message); } };
PSC['rename-item'] = (T, a) => { try { fsRename(psResolve(T, a.get('path') || a.pos[0]), String(psVal(a.get('newname') || a.pos[1], T)), T.tok()); } catch (e) { throw psFail(e.message); } };
PSC['invoke-item'] = (T, a) => { openPath(psResolve(T, a.get('path') || a.pos[0])); };
PSC['start-process'] = (T, a) => {
  const f = String(psVal(a.get('filepath') || a.pos[0], T)); const args = a.get('argumentlist') ? String(psVal(a.get('argumentlist'), T)) : '';
  const elev = lc(String(a.get('verb') || '')) === 'runas';
  const p = resolveExeIn(Object.assign({}, T, { cwd: isRegPath(T.ps.loc) ? 'C:\\Users\\' + T.user : T.ps.loc }), f);
  if (p) launchExe(p, args, { user: T.user, elevated: elev || T.elevated, noPrompt: T.elevated }); else if (RUN_NAMES[lc(f).replace(/\.exe$/, '')] || /^ms-settings:/i.test(f)) runCommand(f + (args ? ' ' + args : ''), { elevated: elev });
  else throw psFail('This command cannot be run due to the error: The system cannot find the file specified.', 'InvalidOperation: (:) [Start-Process], InvalidOperationException', 'InvalidOperationException,Microsoft.PowerShell.Commands.StartProcessCommand');
};
PSC['get-acl'] = (T, a) => {
  const p = psResolve(T, a.get('path') || a.pos[0] || '.');
  const w = walk(p); if (!w) throw psFail(`Cannot find path '${p}' because it does not exist.`, 'ObjectNotFound', 'GetAcl_PathNotFound_Exception');
  const { acl } = effAcl(w.chain);
  const nm = x => x === 'SYSTEM' ? 'NT AUTHORITY\\SYSTEM' : x === 'TrustedInstaller' ? 'NT SERVICE\\TrustedInstaller' : groupByName(x) ? 'BUILTIN\\' + x : ['Everyone', 'Authenticated Users'].includes(x) ? (x === 'Everyone' ? 'Everyone' : 'NT AUTHORITY\\' + x) : `${ST.hostname}\\${x}`;
  const right = m => m === A.F ? 'FullControl' : m === A.M ? 'Modify, Synchronize' : m === A.RX ? 'ReadAndExecute, Synchronize' : m === A.R ? 'Read, Synchronize' : 'Write, Synchronize';
  return [PSO('DirectorySecurity', { Path: 'Microsoft.PowerShell.Core\\FileSystem::' + p, Owner: lc(p).startsWith('c:\\windows') ? 'NT SERVICE\\TrustedInstaller' : 'BUILTIN\\Administrators', Group: 'NT AUTHORITY\\SYSTEM', Access: acl.map(e => `${nm(e.p)} Allow  ${right(e.a)}`).join('\n'), Audit: '', Sddl: 'O:BAG:SY' + sddl(acl) }, ['Path', 'Owner', 'Access'], ['Path', 'Owner', 'Group', 'Access', 'Audit', 'Sddl'])];
};
// registry properties
function psRegKeyOrFail(T, p) {
  const rp = psResolve(T, p);
  const k = isRegPath(rp) ? regKey(regFromPs(rp)) : null;
  if (!k) throw psFail(`Cannot find path '${rp}' because it does not exist.`, `ObjectNotFound: (${rp}:String) [Get-ItemProperty], ItemNotFoundException`, 'PathNotFound,Microsoft.PowerShell.Commands.GetItemPropertyCommand');
  return { k, rp, path: regFromPs(rp) };
}
PSC['get-itemproperty'] = (T, a) => {
  const { k, rp } = psRegKeyOrFail(T, a.get('path', 'literalpath') || a.pos[0] || '.');
  const name = a.get('name') || a.pos[1];
  const o = {};
  for (const v of regValues(k)) { if (name && lc(v.n) !== lc(String(psVal(name, T)))) continue; o[v.n || '(default)'] = v.t === 'REG_BINARY' ? (Array.isArray(v.d) ? '{' + v.d.join(', ') + '}' : v.d) : Array.isArray(v.d) ? '{' + v.d.join(', ') + '}' : v.d; }
  if (name && !Object.keys(o).length) throw psFail(`Property ${psVal(name, T)} does not exist at path ${regCanonical(regFromPs(rp))}.`, 'InvalidArgument', 'System.Management.Automation.PSArgumentException');
  const canon = regCanonical(regFromPs(rp));
  Object.assign(o, { PSPath: 'Microsoft.PowerShell.Core\\Registry::' + canon, PSParentPath: 'Microsoft.PowerShell.Core\\Registry::' + canon.split('\\').slice(0, -1).join('\\'), PSChildName: canon.split('\\').pop(), PSDrive: rp.slice(0, rp.indexOf(':')), PSProvider: 'Microsoft.PowerShell.Core\\Registry' });
  return [PSO('PSCustomObject', o, null, Object.keys(o))];
};
PSC['get-itempropertyvalue'] = (T, a) => { const { k } = psRegKeyOrFail(T, a.get('path') || a.pos[0]); const n = String(psVal(a.get('name') || a.pos[1], T)); const v = regValues(k).find(x => lc(x.n) === lc(n)); if (!v) throw psFail(`Property ${n} does not exist.`); return [v.d]; };
const PS_TYPES = { string: SZ, expandstring: EX, dword: DW, qword: QW, binary: BI, multistring: MU };
PSC['set-itemproperty'] = PSC['new-itemproperty'] = (T, a, input, io, stage) => {
  const { k, path } = psRegKeyOrFail(T, a.get('path') || a.pos[0]);
  const name = String(psVal(a.get('name') || a.pos[1], T)); const val = psVal(a.get('value') !== undefined ? a.get('value') : a.pos[2], T);
  const old = regValues(k).find(x => lc(x.n) === lc(name));
  const t = PS_TYPES[lc(String(a.get('propertytype', 'type') || ''))] || (old ? old.t : typeof val === 'number' ? DW : SZ);
  if (/^new-/i.test(stage) && old && !a.get('force')) throw psFail('The property already exists.', `ResourceExists: (${regCanonical(path)}:String) [New-ItemProperty], IOException`, 'System.IO.IOException,Microsoft.PowerShell.Commands.NewItemPropertyCommand');
  try { regSetValue(path, name, t, t === DW || t === QW ? +val : val, T.tok()); } catch (e) { throw psFail(`Requested registry access is not allowed.`, `PermissionDenied: (${regCanonical(path)}:String) [Set-ItemProperty], SecurityException`, 'System.Security.SecurityException,Microsoft.PowerShell.Commands.SetItemPropertyCommand'); }
  if (/^new-/i.test(stage)) return [PSO('PSCustomObject', { [name]: val, PSPath: 'Microsoft.PowerShell.Core\\Registry::' + regCanonical(path) }, null, [name, 'PSPath'])];
};
PSC['remove-itemproperty'] = (T, a) => { const { path } = psRegKeyOrFail(T, a.get('path') || a.pos[0]); try { regDeleteValue(path, String(psVal(a.get('name') || a.pos[1], T)), T.tok()); } catch (e) { throw psFail(e.message); } };
// processes & services
PSC['get-process'] = (T, a) => {
  let list = RT.procs.slice();
  const nm = a.get('name') || a.pos[0], id = a.get('id');
  if (id !== undefined) { list = list.filter(p => p.pid === +id); if (!list.length) throw psFail(`Cannot find a process with the process identifier ${id}.`, `ObjectNotFound: (${id}:Int32) [Get-Process], ProcessCommandException`, 'NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand'); }
  if (nm !== undefined) { const re = wildRe(String(psVal(nm, T)).replace(/\.exe$/i, '')); list = list.filter(p => re.test(p.name.replace(/\.exe$/i, ''))); if (!list.length) throw psFail(`Cannot find a process with the name "${psVal(nm, T)}". Verify the process name and call the cmdlet again.`, `ObjectNotFound: (${psVal(nm, T)}:String) [Get-Process], ProcessCommandException`, 'NoProcessFoundForGivenName,Microsoft.PowerShell.Commands.GetProcessCommand'); }
  const tok = T.tok();
  return list.sort((x, y) => lc(x.name).localeCompare(lc(y.name)) || x.pid - y.pid).map(p => PSO('Process', {
    Handles: (p.pid * 7 % 900) + 120, 'NPM(K)': Math.round(p.mem / 900), 'PM(K)': Math.round(p.mem * 0.8), 'WS(K)': p.mem, 'CPU(s)': +((Date.now() - (p.start || RT.bootTime)) / 1000 * (p.cpu || 0.02) / 100).toFixed(2), Id: p.pid, SI: p.sess, ProcessName: p.name.replace(/\.exe$/i, ''),
    Name: p.name.replace(/\.exe$/i, ''), Path: tok.elevated || p.user === T.user ? p.path : null, Description: p.desc, Company: (getNode(p.path) || {}).pub || '', StartTime: fmtDT(p.start || RT.bootTime), UserName: undefined, MainWindowTitle: p.wins && p.wins.length ? ((WM.wins.find(w => w.id === p.wins[0]) || {}).title || '') : '',
  }, ['Handles', 'NPM(K)', 'PM(K)', 'WS(K)', 'CPU(s)', 'Id', 'SI', 'ProcessName'], ['Id', 'Handles', 'CPU', 'SI', 'Name']));
};
PSC['stop-process'] = async (T, a, input, io) => {
  let list = [];
  if (input) list = input.map(o => procByPid(getp(o, 'Id'))).filter(Boolean);
  else if (a.get('id') !== undefined) list = psList(a.get('id'), T).map(x => procByPid(+x)).filter(Boolean);
  else { const nm = a.get('name') || a.pos[0]; list = RT.procs.filter(p => wildRe(String(psVal(nm, T)).replace(/\.exe$/i, '')).test(p.name.replace(/\.exe$/i, ''))); }
  if (!list.length) throw psFail('Cannot find a process with the given name or identifier.', 'ObjectNotFound', 'NoProcessFoundForGivenName,Microsoft.PowerShell.Commands.StopProcessCommand');
  for (const p of list) await killWithChecks(p, true, T.tok(), s => { if (s.startsWith('ERROR')) psErr(io, 'Stop-Process', `Cannot stop process "${p.name.replace(/\.exe$/i, '')} (${p.pid})" because of the following error: ${/Access/.test(s) ? 'Access is denied' : s.split('Reason: ')[1] || s}`, 'CloseError: (System.Diagnostics.Process:Process) [Stop-Process], ProcessCommandException', 'CouldNotStopProcess,Microsoft.PowerShell.Commands.StopProcessCommand'); });
};
PSC['get-service'] = (T, a) => {
  let list = SVCS.slice();
  const nm = a.get('name') || a.pos[0], dn = a.get('displayname');
  if (nm !== undefined) { const ns = psList(nm, T); list = list.filter(s => ns.some(n => wildRe(String(n)).test(s.name))); if (!list.length) throw psFail(`Cannot find any service with service name '${psVal(nm, T)}'.`, `ObjectNotFound: (${psVal(nm, T)}:String) [Get-Service], ServiceCommandException`, 'NoServiceFoundForGivenName,Microsoft.PowerShell.Commands.GetServiceCommand'); }
  if (dn !== undefined) list = list.filter(s => wildRe(String(psVal(dn, T))).test(s.disp));
  return list.sort((x, y) => lc(x.name).localeCompare(lc(y.name))).map(s => PSO('ServiceController', { Status: RT.svc[s.name] || 'Stopped', Name: s.name, DisplayName: s.disp, StartType: ({ A: 'Automatic', D: 'Automatic', M: 'Manual', T: 'Manual', X: 'Disabled' })[ST.svc[s.name]], ServiceName: s.name, CanStop: RT.svc[s.name] === 'Running' && !NO_STOP.includes(s.name), ServiceType: s.host.startsWith('@') ? 'Win32OwnProcess' : 'Win32ShareProcess' }, ['Status', 'Name', 'DisplayName'], ['Name', 'DisplayName', 'Status', 'StartType', 'CanStop', 'ServiceType']));
};
function psSvc(T, a, input, fn) {
  const names = input ? input.map(o => getp(o, 'Name')) : psList(a.get('name') || a.pos[0], T);
  for (const n of names) { try { fn(String(n)); } catch (e) { throw psFail(e.code === 5 ? `Service '${n}' cannot be ${fn === svcStopT ? 'stopped' : 'started'} due to the following error: Cannot open ${n} service on computer '.'.` : `${e.message}`, 'OpenError: (System.ServiceProcess.ServiceController:ServiceController) [], ServiceCommandException', 'CouldNotStartService'); } }
}
let svcStopT = null;
PSC['start-service'] = (T, a, input) => psSvc(T, a, input, n => svcStart(n, T.tok()));
PSC['stop-service'] = (T, a, input) => { svcStopT = n => svcStop(n, T.tok()); psSvc(T, a, input, svcStopT); };
PSC['restart-service'] = (T, a, input) => psSvc(T, a, input, n => { svcStop(n, T.tok()); svcStart(n, T.tok()); });
// event logs
function evObj(e, log) {
  const msg = evtMessage(e);
  const o = PSO('EventLogRecord', { TimeCreated: fmtDT(e.t), Id: e.id, LevelDisplayName: evtLevel(e), Message: msg, ProviderName: e.src, LogName: log, RecordId: e.r, MachineName: ST.hostname, UserId: e.u || '', TaskDisplayName: evtTask(e), KeywordsDisplayNames: '{' + evtKeywords(e) + '}', ProcessId: e.pid || 4 }, ['TimeCreated', 'Id', 'LevelDisplayName', 'Message'], ['TimeCreated', 'ProviderName', 'Id', 'Message']);
  Object.defineProperty(o, '__group', { value: 'ProviderName: ' + e.src });
  return o;
}
PSC['get-winevent'] = (T, a) => {
  if (a.get('listlog') !== undefined) return LOGS.map(l => PSO('EventLogConfiguration', { LogMode: 'Circular', MaximumSizeInBytes: l.name === 'Security' ? 20971520 : 1052672, RecordCount: (ST.logs[l.name] || []).length, LogName: l.name }, ['LogMode', 'MaximumSizeInBytes', 'RecordCount', 'LogName']));
  const fh = a.get('filterhashtable') !== undefined ? psHash(a.get('filterhashtable'), T) : null;
  const logs = fh ? psList(fh.logname, T) : psList(a.get('logname') || a.pos[0] || '', T);
  if (!logs.length) throw psFail('Parameter set cannot be resolved using the specified named parameters. Try: Get-WinEvent -LogName Security -MaxEvents 5', 'InvalidArgument', 'AmbiguousParameterSet');
  let all = [];
  for (const lg of logs) {
    const L = logMeta(String(lg));
    if (!L) throw psFail(`There is not an event log on the localhost computer that matches "${lg}".`, `ObjectNotFound: (${lg}:String) [Get-WinEvent], Exception`, 'NoMatchingLogsFound,Microsoft.PowerShell.Commands.GetWinEventCommand');
    if (L.name === 'Security' && !canReadSecurityLog(T.user, T.elevated)) throw psFail('Could not retrieve information about the Security log. Error: Attempted to perform an unauthorized operation..', 'NotSpecified: (:) [Get-WinEvent], UnauthorizedAccessException', 'LogInfoUnavailable,Microsoft.PowerShell.Commands.GetWinEventCommand');
    all = all.concat((ST.logs[L.name] || []).map(e => [e, L.name]));
  }
  if (fh) {
    const ids = fh.id !== undefined ? psList(Array.isArray(fh.id) ? fh.id : String(fh.id), T).map(Number) : null;
    if (ids) all = all.filter(([e]) => ids.includes(e.id));
    if (fh.level !== undefined) { const lv = psList(String(fh.level), T).map(Number); all = all.filter(([e]) => lv.includes(e.src === SEC_SRC ? 4 : e.lvl)); }
    if (fh.providername) all = all.filter(([e]) => lc(e.src) === lc(String(fh.providername)));
  }
  all.sort((x, y) => y[0].t - x[0].t || y[0].r - x[0].r);
  if (a.get('oldest')) all.reverse();
  const max = a.get('maxevents'); if (max) all = all.slice(0, +max);
  if (!all.length) throw psFail('No events were found that match the specified selection criteria.', 'ObjectNotFound: (:) [Get-WinEvent], Exception', 'NoMatchingEventsFound,Microsoft.PowerShell.Commands.GetWinEventCommand');
  return all.map(([e, l]) => evObj(e, l));
};
PSC['get-eventlog'] = (T, a) => {
  if (a.get('list')) return LOGS.slice(0, 5).map(l => PSO('EventLog', { 'Max(K)': l.name === 'Security' ? 20480 : 20480, Retain: 0, OverflowAction: 'OverwriteAsNeeded', Entries: (ST.logs[l.name] || []).length, Log: l.name }, ['Max(K)', 'Retain', 'OverflowAction', 'Entries', 'Log']));
  const L = logMeta(String(psVal(a.get('logname') || a.pos[0] || '', T)));
  if (!L || L.app && L.name !== 'Windows PowerShell') throw psFail(`The event log '${a.get('logname') || a.pos[0]}' on computer '.' does not exist.`, 'NotSpecified', 'System.InvalidOperationException');
  if (L.name === 'Security' && !canReadSecurityLog(T.user, T.elevated)) throw psFail('Requested registry access is not allowed.', 'NotSpecified: (:) [Get-EventLog], SecurityException', 'System.Security.SecurityException,Microsoft.PowerShell.Commands.GetEventLogCommand');
  let ev = (ST.logs[L.name] || []).slice().reverse();
  const iid = a.get('instanceid'); if (iid !== undefined) { const ids = psList(iid, T).map(Number); ev = ev.filter(e => ids.includes(e.id)); }
  const et = a.get('entrytype'); if (et) ev = ev.filter(e => lc(evtLevel(e)).startsWith(lc(String(psVal(et, T))).slice(0, 4)) || (e.kw && lc(e.kw).replace(' ', '').includes(lc(String(psVal(et, T))))));
  const n = a.get('newest'); if (n) ev = ev.slice(0, +n);
  return ev.map(e => PSO('EventLogEntry', { Index: e.r, Time: fmtDT(e.t, 'xp').replace(/(\d+)\/(\d+)\/(\d+)/, (m, mo, d, y) => `${MONTHS[mo - 1].slice(0, 3)} ${pad(d)}`), EntryType: e.src === SEC_SRC ? (e.kw === 'Audit Failure' ? 'FailureAudit' : 'SuccessAudit') : evtLevel(e), Source: srcLabel(e.src), InstanceID: e.id, Message: evtMessage(e), TimeGenerated: fmtDT(e.t), UserName: evtUser(e) }, ['Index', 'Time', 'EntryType', 'Source', 'InstanceID', 'Message'], ['Index', 'EntryType', 'InstanceId', 'Message', 'Source', 'TimeGenerated', 'UserName']));
};
PSC['clear-eventlog'] = (T, a) => { const L = logMeta(String(psVal(a.get('logname') || a.pos[0] || '', T))); if (!L) throw psFail('The event log does not exist.'); if (!T.elevated) throw psFail('Requested registry access is not allowed.', 'PermissionDenied', 'System.Security.SecurityException'); clearLog(L.name, T.user); };
// users & groups
const luObj = u => PSO('LocalUser', { Name: u.name, Enabled: !u.disabled, Description: u.desc, FullName: u.full, SID: userSid(u.name), LastLogon: u.lastLogon ? fmtDT(u.lastLogon) : '', PasswordLastSet: u.pwSet ? fmtDT(u.pwSet) : '', PasswordRequired: !!u.pw, UserMayChangePassword: !u.cantChange, PrincipalSource: 'Local', ObjectClass: 'User', AccountExpires: '' }, ['Name', 'Enabled', 'Description'], ['AccountExpires', 'Description', 'Enabled', 'FullName', 'LastLogon', 'Name', 'ObjectClass', 'PasswordLastSet', 'PasswordRequired', 'PrincipalSource', 'SID', 'UserMayChangePassword']);
PSC['get-localuser'] = (T, a) => {
  const nm = a.get('name') || a.pos[0];
  let list = ST.users.slice().sort((x, y) => x.name.localeCompare(y.name));
  if (nm) { list = list.filter(u => wildRe(String(psVal(nm, T))).test(u.name)); if (!list.length) throw psFail(`User ${psVal(nm, T)} was not found.`, `ObjectNotFound: (${psVal(nm, T)}:String) [Get-LocalUser], UserNotFoundException`, 'UserNotFound,Microsoft.PowerShell.Commands.GetLocalUserCommand'); }
  return list.map(luObj);
};
PSC['get-localgroup'] = (T, a) => { const nm = a.get('name') || a.pos[0]; return ST.groups.filter(g => !nm || wildRe(String(psVal(nm, T))).test(g.name)).map(g => PSO('LocalGroup', { Name: g.name, Description: g.desc, SID: groupSid(g) }, ['Name', 'Description'])); };
PSC['get-localgroupmember'] = (T, a) => {
  const g = groupByName(String(psVal(a.get('group', 'name') || a.pos[0], T)));
  if (!g) throw psFail(`Group ${a.get('group') || a.pos[0]} was not found.`, 'ObjectNotFound', 'GroupNotFound,Microsoft.PowerShell.Commands.GetLocalGroupMemberCommand');
  return g.members.map(m => PSO('LocalPrincipal', { ObjectClass: 'User', Name: `${ST.hostname}\\${m}`, PrincipalSource: 'Local', SID: userSid(m) }, ['ObjectClass', 'Name', 'PrincipalSource'])).concat(g.name === 'Users' ? [PSO('LocalPrincipal', { ObjectClass: 'Group', Name: 'NT AUTHORITY\\Authenticated Users', PrincipalSource: 'Unknown', SID: 'S-1-5-11' }, ['ObjectClass', 'Name', 'PrincipalSource']), PSO('LocalPrincipal', { ObjectClass: 'Group', Name: 'NT AUTHORITY\\INTERACTIVE', PrincipalSource: 'Unknown', SID: 'S-1-5-4' }, ['ObjectClass', 'Name', 'PrincipalSource'])] : []);
};
const acctErr = e => psFail(e.message === 'Access is denied.' ? 'Access denied.' : e.message, e.message === 'Access is denied.' ? 'PermissionDenied: (:) [], AccessDeniedException' : 'InvalidOperation', e.message === 'Access is denied.' ? 'AccessDenied' : 'InvalidPassword');
PSC['new-localuser'] = (T, a, input, io, stage) => {
  const name = String(psVal(a.get('name') || a.pos[0], T));
  const m = stage.match(/ConvertTo-SecureString\s+(?:-String\s+)?(["'])(.*?)\1/i);
  if (!m && !a.get('nopassword')) throw psFail('Supply -Password (ConvertTo-SecureString "P@ssw0rd" -AsPlainText -Force) or -NoPassword.', 'InvalidArgument', 'MissingPassword');
  try { const u = createUser({ name, pw: m ? m[2] : '', full: a.get('fullname') ? String(psVal(a.get('fullname'), T)) : '', desc: a.get('description') ? String(psVal(a.get('description'), T)) : '' }, T.tok()); return [luObj(u)]; } catch (e) { throw acctErr(e); }
};
PSC['remove-localuser'] = (T, a) => { try { deleteUser(String(psVal(a.get('name') || a.pos[0], T)), T.tok()); } catch (e) { throw acctErr(e); } };
PSC['enable-localuser'] = (T, a) => { try { updateUser(String(psVal(a.get('name') || a.pos[0], T)), { disabled: false }, T.tok()); } catch (e) { throw acctErr(e); } };
PSC['disable-localuser'] = (T, a) => { try { updateUser(String(psVal(a.get('name') || a.pos[0], T)), { disabled: true }, T.tok()); } catch (e) { throw acctErr(e); } };
PSC['add-localgroupmember'] = (T, a) => { try { for (const m of psList(a.get('member'), T)) addMember(String(psVal(a.get('group', 'name') || a.pos[0], T)), String(m), T.tok()); } catch (e) { throw acctErr(e); } };
PSC['remove-localgroupmember'] = (T, a) => { try { for (const m of psList(a.get('member'), T)) removeMember(String(psVal(a.get('group', 'name') || a.pos[0], T)), String(m), T.tok()); } catch (e) { throw acctErr(e); } };
// scheduled tasks
const stObj = t => PSO('ScheduledTask', { TaskPath: t.path === '\\' ? '\\' : t.path + '\\', TaskName: t.name, State: taskStatus(t), Author: t.author, Description: t.desc, URI: taskFull(t), Actions: t.actions.map(x => x.exe + (x.args ? ' ' + x.args : '')).join('; '), Triggers: t.triggers.map(trigKind).join(', '), Principal: t.user }, ['TaskPath', 'TaskName', 'State']);
const findTasks = (T, a) => { const n = a.get('taskname') || a.pos[0]; const p = a.get('taskpath'); return ST.tasks.filter(t => (!n || wildRe(String(psVal(n, T))).test(t.name)) && (!p || lc(stObj(t).TaskPath) === lc(String(psVal(p, T))))); };
PSC['get-scheduledtask'] = (T, a) => { const l = findTasks(T, a); if (!l.length) throw psFail(`No MSFT_ScheduledTask objects found with property 'TaskName' equal to '${a.get('taskname') || a.pos[0]}'.`, 'ObjectNotFound', 'CmdletizationQuery_NotFound_TaskName,Get-ScheduledTask'); return l.map(stObj); };
PSC['get-scheduledtaskinfo'] = (T, a, input) => (input ? input.map(o => ST.tasks.find(t => t.name === getp(o, 'TaskName'))) : findTasks(T, a)).filter(Boolean).map(t => PSO('ScheduledTaskInfo', { LastRunTime: t.lastRun ? fmtDT(t.lastRun) : '', LastTaskResult: t.lastResult >>> 0, NextRunTime: taskNext(t) ? fmtDT(taskNext(t)) : '', NumberOfMissedRuns: 0, TaskName: t.name, TaskPath: stObj(t).TaskPath, PSComputerName: '' }, null, ['LastRunTime', 'LastTaskResult', 'NextRunTime', 'NumberOfMissedRuns', 'TaskName', 'TaskPath', 'PSComputerName']));
PSC['start-scheduledtask'] = (T, a, input) => { for (const t of (input ? input.map(o => ST.tasks.find(x => x.name === getp(o, 'TaskName'))) : findTasks(T, a)).filter(Boolean)) runTask(t, 'user', T.user); };
PSC['disable-scheduledtask'] = (T, a, input) => { try { return (input ? input.map(o => ST.tasks.find(x => x.name === getp(o, 'TaskName'))) : findTasks(T, a)).filter(Boolean).map(t => { setTaskEnabled(t, false, T.tok()); return stObj(t); }); } catch (e) { throw psFail('Access is denied.', 'PermissionDenied', 'HRESULT 0x80070005'); } };
PSC['enable-scheduledtask'] = (T, a, input) => { try { return (input ? input.map(o => ST.tasks.find(x => x.name === getp(o, 'TaskName'))) : findTasks(T, a)).filter(Boolean).map(t => { setTaskEnabled(t, true, T.tok()); return stObj(t); }); } catch (e) { throw psFail('Access is denied.', 'PermissionDenied', 'HRESULT 0x80070005'); } };
PSC['unregister-scheduledtask'] = (T, a, input) => { try { for (const t of (input ? input.map(o => ST.tasks.find(x => x.name === getp(o, 'TaskName'))) : findTasks(T, a)).filter(Boolean)) deleteTask(t, T.tok()); } catch (e) { throw psFail('Access is denied.', 'PermissionDenied', 'HRESULT 0x80070005'); } };
// network
PSC['get-netadapter'] = () => [PSO('NetAdapter', { Name: 'Ethernet', InterfaceDescription: HW.nic, ifIndex: 12, Status: !nicUp() ? 'Disabled' : 'Up', MacAddress: HW.mac, LinkSpeed: nicUp() ? '1 Gbps' : '0 bps' }, ['Name', 'InterfaceDescription', 'ifIndex', 'Status', 'MacAddress', 'LinkSpeed'])];
PSC['get-netipaddress'] = (T, a) => {
  const n = netIf(); const out = [];
  if (!nicUp()) return out;
  const fam = lc(String(a.get('addressfamily') || ''));
  if (fam !== 'ipv4') out.push(PSO('NetIPAddress', { IPAddress: HW.ll6, InterfaceIndex: 12, InterfaceAlias: 'Ethernet', AddressFamily: 'IPv6', Type: 'Unicast', PrefixLength: 64, PrefixOrigin: 'WellKnown', SuffixOrigin: 'Link', AddressState: 'Preferred' }, null, ['IPAddress', 'InterfaceIndex', 'InterfaceAlias', 'AddressFamily', 'Type', 'PrefixLength', 'PrefixOrigin', 'SuffixOrigin', 'AddressState']));
  if (n.hasIp && fam !== 'ipv6') out.push(PSO('NetIPAddress', { IPAddress: n.ip, InterfaceIndex: 12, InterfaceAlias: 'Ethernet', AddressFamily: 'IPv4', Type: 'Unicast', PrefixLength: maskBits(n.mask), PrefixOrigin: ST.net.dhcp ? 'Dhcp' : 'Manual', SuffixOrigin: ST.net.dhcp ? 'Dhcp' : 'Manual', AddressState: 'Preferred' }, null, ['IPAddress', 'InterfaceIndex', 'InterfaceAlias', 'AddressFamily', 'Type', 'PrefixLength', 'PrefixOrigin', 'SuffixOrigin', 'AddressState']));
  out.push(PSO('NetIPAddress', { IPAddress: '127.0.0.1', InterfaceIndex: 1, InterfaceAlias: 'Loopback Pseudo-Interface 1', AddressFamily: 'IPv4', Type: 'Unicast', PrefixLength: 8, PrefixOrigin: 'WellKnown', SuffixOrigin: 'WellKnown', AddressState: 'Preferred' }, null, ['IPAddress', 'InterfaceIndex', 'InterfaceAlias', 'AddressFamily', 'Type', 'PrefixLength', 'PrefixOrigin', 'SuffixOrigin', 'AddressState']));
  return out;
};
PSC['get-netipconfiguration'] = () => { const n = netIf(); return [PSO('NetIPConfiguration', { InterfaceAlias: 'Ethernet', InterfaceIndex: 12, InterfaceDescription: HW.nic, 'NetProfile.Name': n.hasIp ? 'Network' : 'Unidentified network', IPv4Address: n.ip || '', IPv6DefaultGateway: '', IPv4DefaultGateway: n.gw || '', DNSServer: n.dns.join('\n') }, null, ['InterfaceAlias', 'InterfaceIndex', 'InterfaceDescription', 'NetProfile.Name', 'IPv4Address', 'IPv6DefaultGateway', 'IPv4DefaultGateway', 'DNSServer'])]; };
PSC['get-dnsclientcache'] = () => hostsEntries().map(e => ({ name: e.name, ip: e.ip, ttl: 86400 })).concat((RT.dnsCache || []).filter(e => e.src === 'dns' && e.exp > Date.now()).map(e => ({ name: e.name, ip: e.ip, ttl: Math.round((e.exp - Date.now()) / 1000) }))).map(e => PSO('DnsClientCache', { Entry: e.name, RecordName: e.name, Record: isIp(e.ip) ? 'A' : 'AAAA', Status: 'Success', Section: 'Answer', TimeToLive: e.ttl, 'Data Length': isIp(e.ip) ? 4 : 16, Data: e.ip }, ['Entry', 'RecordName', 'Record', 'Status', 'Section', 'TimeToLive', 'Data Length', 'Data']));
PSC['clear-dnsclientcache'] = () => { RT.dnsCache = []; };
PSC['get-nettcpconnection'] = (T, a) => {
  const st = a.get('state');
  return connections().filter(c => c.proto === 'TCP').map(c => { const [la, lp] = [c.la.slice(0, c.la.lastIndexOf(':')), +c.la.slice(c.la.lastIndexOf(':') + 1)]; const [ra, rp] = [c.ra.slice(0, c.ra.lastIndexOf(':')), +c.ra.slice(c.ra.lastIndexOf(':') + 1)]; return PSO('NetTCPConnection', { LocalAddress: la, LocalPort: lp, RemoteAddress: ra, RemotePort: rp, State: { LISTENING: 'Listen', ESTABLISHED: 'Established', TIME_WAIT: 'TimeWait' }[c.state] || c.state, AppliedSetting: c.state === 'ESTABLISHED' ? 'Internet' : '', OwningProcess: c.pid }, ['LocalAddress', 'LocalPort', 'RemoteAddress', 'RemotePort', 'State', 'AppliedSetting', 'OwningProcess']); }).filter(o => !st || lc(o.State) === lc(String(psVal(st, T))));
};
PSC['resolve-dnsname'] = (T, a) => {
  const n = String(psVal(a.get('name') || a.pos[0], T));
  const r = resolveName(n);
  if (r.err) throw psFail(`${n} : ${r.err === 'timeout' ? 'This operation returned because the timeout period expired' : 'DNS name does not exist'}`, `ResourceUnavailable: (${n}:String) [Resolve-DnsName], Win32Exception`, `${r.err === 'timeout' ? 'ERROR_TIMEOUT' : 'DNS_ERROR_RCODE_NAME_ERROR'},Microsoft.DnsClient.Commands.ResolveDnsName`);
  return [PSO('DnsRecord', { Name: lc(n), Type: r.v6 ? 'AAAA' : 'A', TTL: r.via === 'hosts' ? 86400 : 300, Section: 'Answer', IPAddress: r.ip }, ['Name', 'Type', 'TTL', 'Section', 'IPAddress'])];
};
PSC['test-connection'] = async (T, a, input, io) => {
  const target = String(psVal(a.get('computername', 'targetname') || a.pos[0], T)); const count = +(a.get('count') || 4);
  const r = resolveName(target);
  if (r.err) throw psFail(`Testing connection to computer '${target}' failed: No such host is known`, `ResourceUnavailable: (${target}:String) [Test-Connection], PingException`, 'TestConnectionException,Microsoft.PowerShell.Commands.TestConnectionCommand');
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i && !(await io.sleep(1000))) { io.print('^C'); break; }
    const rr = r.v6 ? { ok: true, rtt: 0 } : reach(r.ip);
    if (!rr.ok) throw psFail(`Testing connection to computer '${target}' failed: ${rr.err === 'general' ? 'Error due to lack of resources' : 'Error due to lack of resources'}`, `ResourceUnavailable: (${target}:String) [Test-Connection], PingException`, 'TestConnectionException,Microsoft.PowerShell.Commands.TestConnectionCommand');
    out.push(PSO('PingStatus', { Source: ST.hostname, Destination: target, IPV4Address: r.v6 ? '' : r.ip, IPV6Address: r.v6 ? r.ip : '', Bytes: 32, 'Time(ms)': Math.max(0, rr.rtt + randInt(-1, 3)) }, ['Source', 'Destination', 'IPV4Address', 'IPV6Address', 'Bytes', 'Time(ms)']));
  }
  return out;
};
PSC['test-netconnection'] = async (T, a, input, io) => {
  const target = String(psVal(a.get('computername') || a.pos[0] || 'internetbeacon.msedge.net', T)); const port = a.get('port') ? +a.get('port') : null;
  const r = resolveName(target === 'internetbeacon.msedge.net' ? 'bing.com' : target);
  if (!(await io.sleep(1200))) { io.print('^C'); return; }
  if (r.err) { io.print(`WARNING: Name resolution of ${target} failed`); return [PSO('TestNetConnectionResult', { ComputerName: target, RemoteAddress: '', PingSucceeded: false }, null, ['ComputerName', 'RemoteAddress', 'PingSucceeded'])]; }
  const rr = r.v6 ? { ok: true, rtt: 0 } : reach(r.ip);
  const n = netIf();
  const o = { ComputerName: target, RemoteAddress: r.ip, InterfaceAlias: 'Ethernet', SourceAddress: n.ip || '' };
  if (port) {
    const local = r.v6 || r.ip === n.ip || r.ip.startsWith('127.');
    const open = local ? connections().some(c => c.state === 'LISTENING' && +c.la.split(':').pop() === port) : (HOSTINFO[r.ip] && [80, 443].includes(port) && netStatus() === 'ok');
    if (!open) io.print(`WARNING: TCP connect to (${r.ip} : ${port}) failed`);
    Object.assign(o, { RemotePort: port, TcpTestSucceeded: !!open });
  } else { if (!rr.ok) io.print(`WARNING: Ping to ${r.ip} failed with status: TimedOut`); Object.assign(o, { PingSucceeded: !!rr.ok, PingReplyDetails: rr.ok ? `(RTT) : ${rr.rtt} ms` : '' }); }
  return [PSO('TestNetConnectionResult', o, null, Object.keys(o))];
};
// system
PSC['get-computerinfo'] = () => [PSO('ComputerInfo', { WindowsProductName: 'Windows 10 Pro', WindowsVersion: '2009', WindowsBuildLabEx: `${OS.build}.1.amd64fre.ge_release.240331-1435`, OsName: OS.name, OsVersion: `10.0.${OS.build}`, OsBuildNumber: OS.build, OsArchitecture: '64-bit', CsName: ST.hostname, CsManufacturer: HW.maker, CsModel: HW.model, CsDomain: 'WORKGROUP', CsUserName: `${ST.hostname}\\${RT.session.user}`, CsNumberOfLogicalProcessors: HW.logical, CsTotalPhysicalMemory: HW.ramMB * 1048576, TimeZone: tzById(ST.tz).disp, OsLastBootUpTime: fmtDT(RT.bootTime), OsUptime: fmtUptime(Date.now() - RT.bootTime) }, null, null)];
PSC['get-hotfix'] = () => ST.upd.installed.filter(u => /^KB\d+$/.test(u.kb)).map(u => PSO('HotFix', { Source: ST.hostname, Description: 'Security Update', HotFixID: u.kb, InstalledBy: 'NT AUTHORITY\\SYSTEM', InstalledOn: fmtDT(u.t, 'date') }, ['Source', 'Description', 'HotFixID', 'InstalledBy', 'InstalledOn']));
PSC['get-localuser'].alias = true;
// pipeline helpers
PSC['where-object'] = (T, a, input, io, stage) => { const cond = stage.replace(/^\S+\s*/, ''); const f = psCond(cond, T); return (input || []).filter(x => { try { return f(x); } catch (e) { return false; } }); };
PSC['foreach-object'] = (T, a, input, io, stage) => {
  const body = stage.replace(/^\S+\s*/, '').trim().replace(/^\{|\}$/g, '').trim();
  const m = body.match(/^\$_\.?([\w.]*)$/);
  if (m) return (input || []).map(x => m[1] ? m[1].split('.').reduce((o, k) => getp(o, k), x) : x);
  return (input || []).map(() => psVal(body, T));
};
PSC['select-object'] = (T, a, input) => {
  let rows = (input || []).slice();
  const first = a.get('first'), lastN = a.get('last'), skip = a.get('skip'), exp = a.get('expandproperty'), uniqF = a.get('unique');
  if (skip) rows = rows.slice(+skip);
  if (first !== undefined) rows = rows.slice(0, +first);
  if (lastN !== undefined) rows = rows.slice(-lastN);
  if (exp) return rows.map(r => getp(r, String(psVal(exp, T)))).flatMap(v => typeof v === 'string' && v.includes('\n') && false ? v.split('\n') : [v]);
  let props = a.get('property'); if (props === undefined && a.pos.length) props = a.pos.join(' ');
  if (props === undefined) return uniqF ? uniq(rows) : rows;
  const list = psList(props, T).map(String);
  const all = list.includes('*');
  return rows.map(r => { if (typeof r !== 'object') return r; const keys = all ? propsOf(r) : list; const o = {}; for (const k of keys) { const real = propsOf(r).find(x => lc(x) === lc(k)) || k; o[real] = getp(r, k); } return PSO(r.__t + '#sel', o, keys.length <= 4 && !all ? keys.map(k => propsOf(o).find(x => lc(x) === lc(k)) || k) : null, keys.map(k => propsOf(o).find(x => lc(x) === lc(k)) || k)); });
};
PSC['sort-object'] = (T, a, input) => {
  const prop = a.get('property') || a.pos[0]; const desc = !!a.get('descending');
  const key = r => prop ? getp(r, String(psVal(prop, T))) : r;
  const rows = (input || []).slice().sort((x, y) => { const p = key(x), q = key(y); const c = typeof p === 'number' && typeof q === 'number' ? p - q : String(p).localeCompare(String(q), 'en', { numeric: true, sensitivity: 'base' }); return desc ? -c : c; });
  return a.get('unique') ? rows.filter((r, i) => i === 0 || key(r) !== key(rows[i - 1])) : rows;
};
PSC['measure-object'] = (T, a, input) => {
  const prop = a.get('property') || a.pos[0];
  const vals = prop ? (input || []).map(r => +getp(r, String(psVal(prop, T)))).filter(v => !isNaN(v)) : [];
  const o = { Count: (input || []).length, Average: '', Sum: '', Maximum: '', Minimum: '', Property: prop ? String(psVal(prop, T)) : '' };
  if (prop && vals.length) Object.assign(o, { Average: vals.reduce((x, y) => x + y, 0) / vals.length, Sum: vals.reduce((x, y) => x + y, 0), Maximum: Math.max(...vals), Minimum: Math.min(...vals) });
  return [PSO('GenericMeasureInfo', o, null, ['Count', 'Average', 'Sum', 'Maximum', 'Minimum', 'Property'])];
};
PSC['group-object'] = (T, a, input) => {
  const prop = String(psVal(a.get('property') || a.pos[0], T)); const m = new Map();
  for (const r of input || []) { const k = psStr(getp(r, prop)); m.set(k, (m.get(k) || []).concat([r])); }
  return [...m.entries()].sort((x, y) => y[1].length - x[1].length).map(([k, g]) => PSO('GroupInfo', { Count: g.length, Name: k, Group: '{' + g.slice(0, 3).map(x => psStr(getp(x, 'Name') || getp(x, 'Id') || '')).join(', ') + (g.length > 3 ? '...' : '') + '}' }, ['Count', 'Name', 'Group']));
};
function psFmt(mode) {
  return (T, a, input) => {
    let props = a.get('property'); if (props === undefined && a.pos.length) props = a.pos.join(' ');
    const list = props !== undefined ? psList(props, T).map(String) : null;
    return (input || []).map(r => {
      if (typeof r !== 'object' || r === null) return r;
      const keys = list ? (list.includes('*') ? propsOf(r) : list.map(k => propsOf(r).find(x => lc(x) === lc(k)) || k)) : null;
      const o = Object.assign({}, r);
      PSO(r.__t, o, r.__cols, r.__list);
      Object.defineProperty(o, '__fmt', { value: mode }); Object.defineProperty(o, '__fmtCols', { value: keys || (mode === 'list' ? (r.__list || propsOf(r)) : (r.__cols || propsOf(r).slice(0, 5))) });
      if (r.__group && mode === 'table') Object.defineProperty(o, '__group', { value: r.__group });
      return o;
    });
  };
}
PSC['format-list'] = psFmt('list');
PSC['format-table'] = psFmt('table');
PSC['out-string'] = (T, a, input) => input;
PSC['out-host'] = (T, a, input) => input;
PSC['select-string'] = (T, a, input) => {
  const pat = String(psVal(a.get('pattern') || a.pos[0], T));
  const re = a.get('simplematch') ? null : new RegExp(pat, a.get('casesensitive') ? '' : 'i');
  const path = a.get('path') || (a.pos[1]);
  let lines = input ? input.flatMap(x => typeof x === 'object' ? psFormat([x], T).split('\n') : String(x).split('\n')) : [];
  if (path) { const p = psResolve(T, path); try { lines = (fsRead(p, T.tok()) || '').split(/\r?\n/).map((l, i) => `${baseName(p)}:${i + 1}:${l}`); } catch (e) { throw psFail(e.message); } }
  return lines.filter(l => re ? re.test(l) : lc(l).includes(lc(pat)));
};

// ---------- Get-FileHash ----------
PSC['get-filehash'] = (T, a, input) => {
  const alg = String(a.get('algorithm') ? psVal(a.get('algorithm'), T) : 'SHA256').toUpperCase();
  if (!HASHERS[alg]) {
    if (['SHA384', 'SHA512', 'MACTRIPLEDES', 'RIPEMD160'].includes(alg)) throw psFail(`Windows Lab supports -Algorithm SHA256 (default), SHA1 and MD5.`, 'NotImplemented', 'Get-FileHash');
    throw psFail(`Cannot validate argument on parameter 'Algorithm'. The argument "${alg}" does not belong to the set "SHA1,SHA256,SHA384,SHA512,MACTripleDES,MD5,RIPEMD160" specified by the ValidateSet attribute. Supply an argument that is in the set and then try the command again.`, 'InvalidData: (:) [Get-FileHash], ParameterBindingValidationException', 'ParameterArgumentValidationError,Get-FileHash');
  }
  const raw = a.get('path', 'literalpath') || a.pos[0];
  let paths = [];
  if (raw != null) {
    const p = psResolve(T, psVal(raw, T));
    if (/[*?]/.test(baseName(p))) {
      const dir = getNode(parentPath(p)), re = wildRe(baseName(p));
      if (dir && dir.d) paths = Object.values(dir.c).filter(n => !n.d && re.test(n.n)).map(n => joinPath(parentPath(p), n.n));
    } else paths = [p];
  } else if (input) paths = input.map(x => x && typeof x === 'object' ? (x.FullName || x.Path) : psResolve(T, String(x))).filter(Boolean);
  const out = [];
  for (const p of paths) {
    const n = getNode(p);
    if (!n) throw psFail(`Cannot find path '${p}' because it does not exist.`, `ObjectNotFound: (${p}:String) [Get-FileHash], ItemNotFoundException`, 'FileNotFound,Get-FileHash');
    if (n.d) continue;   // folders have no hash
    let hash;
    try { hash = hashFile(p, T.tok(), alg); }
    catch (e) { throw psFail(e.code === 'EBUSY' ? `The process cannot access the file '${p}' because it is being used by another process.` : `Access to the path '${p}' is denied.`, 'ReadError: (' + p + ':String) [Get-FileHash], IOException', 'FileReadError,Get-FileHash'); }
    out.push(PSO('FileHash', { Algorithm: alg, Hash: hash, Path: canonical(p) }, ['Algorithm', 'Hash', 'Path']));
  }
  return out;
};
