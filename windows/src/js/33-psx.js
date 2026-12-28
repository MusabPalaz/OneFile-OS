// ---------- PowerShell expressions and statements: 2 + 3, "text $x", $a.Count, ;, if, foreach, for, while, .ps1 ----------
class PsLit { constructor(v) { this.v = v; } toString() { return Array.isArray(this.v) ? this.v.map(psNum).join(' ') : psNum(this.v); } }
const psNum = v => typeof v === 'number' ? String(+v.toPrecision(15)) : Array.isArray(v) ? v.map(psNum).join(' ') : psStr(v);
// end index of the bracket that opens at i (quotes are skipped)
function psMatch(s, i) {
  const o = s[i], c = { '(': ')', '{': '}', '[': ']' }[o]; let d = 0, q = null;
  for (let j = i; j < s.length; j++) {
    const ch = s[j];
    if (q) { if (ch === '`' && q === '"') j++; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") q = ch; else if (ch === o) d++; else if (ch === c && !--d) return j;
  }
  throw psFail(`Missing closing '${c}' in statement block or type definition.`, 'ParserError: (:) [], ParentContainsErrorRecordException', 'MissingEndCurlyBrace');
}
const PS_OPS = /^-(eq|ne|gt|ge|lt|le|i?like|notlike|c?like|i?match|notmatch|contains|notcontains|in|notin|replace|creplace|split|join|and|or|xor|not|f|is|band|bor|bxor)\b/i;
function psLex(s) {
  const out = []; let i = 0; const isVal = t => t && ['num', 'str', 'dq', 'var', 'paren', 'arr', 'hash', 'sub', 'dot', 'call', 'idx', 'static'].includes(t.t);
  const syn = () => psFail(`Unexpected token '${s.slice(i, i + 12)}' in expression or statement.`, 'ParserError: (:) [], ParentContainsErrorRecordException', 'UnexpectedToken');
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    const p = out[out.length - 1], adj = isVal(p) && i === p.e, r = s.slice(i); let m, t;
    const br = (k, off) => { const e = psMatch(s, i + off); t = { t: k, src: s.slice(i + off + 1, e), e: e + 1 }; };
    if (adj && (m = r.match(/^\.(\w+)(\()?/))) { if (m[2]) { br('call', m[0].length - 1); t.name = m[1]; } else t = { t: 'dot', name: m[1], e: i + m[0].length }; }
    else if (adj && r[0] === '[') br('idx', 0);
    else if (r[0] === "'") { m = r.match(/^'((?:[^']|'')*)'/); if (!m) throw syn(); t = { t: 'str', v: m[1].replace(/''/g, "'"), e: i + m[0].length }; }
    else if (r[0] === '"') { let j = 1, q = ''; while (j < r.length && r[j] !== '"') { if (r[j] === '`') { q += r[j] + (r[j + 1] || ''); j += 2; } else if (r.startsWith('$(', j)) { const e = psMatch(r, j + 1); q += r.slice(j, e + 1); j = e + 1; } else q += r[j++]; } if (j >= r.length) throw psFail('The string is missing the terminator: ".', 'ParserError: (:) [], ParentContainsErrorRecordException', 'TerminatorExpectedAtEndOfString'); t = { t: 'dq', v: q, e: i + j + 1 }; }
    else if (r.startsWith('$(')) br('sub', 1); else if (r.startsWith('@(')) br('arr', 1); else if (r.startsWith('@{')) { br('hash', 1); t.src = '@{' + t.src + '}'; }
    else if ((m = r.match(/^\$(?:\{([^}]+)\}|((?:env|script|global):\w+|\w+|\?))/i))) t = { t: 'var', name: m[1] || m[2], e: i + m[0].length };
    else if (r[0] === '(') br('paren', 0); else if (r[0] === '{') br('block', 0);
    else if ((m = r.match(/^\[([\w.]+)(\[\])?\](?:::(\w+)(\()?)?/))) { if (m[3]) { if (m[4]) br('static', m[0].length - 1); else t = { t: 'static', e: i + m[0].length }; t.type = m[1]; t.name = m[3]; } else t = { t: 'cast', type: m[1] + (m[2] || ''), e: i + m[0].length }; }
    else if ((m = r.match(/^(0x[\da-f]+|\d+(?:\.\d+)?)(kb|mb|gb|tb)?(?![\w])/i))) t = { t: 'num', v: Number(m[1]) * ({ kb: 1024, mb: 1048576, gb: 1073741824, tb: 1099511627776 }[lc(m[2] || '')] || 1), e: i + m[0].length };
    else if ((m = r.match(PS_OPS))) t = { t: 'op', v: '-' + lc(m[1]), e: i + m[0].length };
    else if ((m = r.match(/^(\.\.|\+\+|--|[-+*\/%,!])/))) t = { t: 'op', v: m[1] === '!' ? '-not' : m[1], e: i + m[0].length };
    else throw syn();
    out.push(t); i = t.e;
  }
  return out;
}
const PS_LEVELS = [['-and', '-or', '-xor'], ['-band', '-bor', '-bxor'], ['-eq', '-ne', '-gt', '-ge', '-lt', '-le', '-like', '-ilike', '-clike', '-notlike', '-match', '-imatch', '-notmatch', '-contains', '-notcontains', '-in', '-notin', '-replace', '-creplace', '-split', '-join', '-is'], ['+', '-'], ['*', '/', '%'], ['-f'], ['..'], [',']];
function psParseExpr(src) {
  const k = psLex(src); let i = 0; const op = l => k[i] && k[i].t === 'op' && l.includes(k[i].v);
  const bin = lv => { if (lv >= PS_LEVELS.length) return un(); let a = bin(lv + 1); while (op(PS_LEVELS[lv])) { const o = k[i++].v; if (o === ',') { const l = [a]; do l.push(bin(lv + 1)); while (op([',']) && ++i); a = { t: 'list', l }; } else a = { t: 'bin', o, a, b: bin(lv + 1) }; } return a; };
  const un = () => { if (op(['-not', '-', '+', '-split', '-join', ','])) { const o = k[i++].v; return { t: 'un', o, a: un() }; } if (k[i] && k[i].t === 'cast') { const c = k[i++].type; return { t: 'cast', c, a: un() }; } return post(); };
  const post = () => { let a = k[i++]; if (!a || a.t === 'op' || ['dot', 'idx', 'call'].includes(a.t)) throw psFail('You must provide a value expression.', 'ParserError: (:) [], ParentContainsErrorRecordException', 'ExpectedValueExpression'); while (k[i] && ['dot', 'idx', 'call'].includes(k[i].t)) a = Object.assign({ a }, k[i++]); return a; };
  const r = bin(0); if (i < k.length) throw psFail(`Unexpected token '${src.slice(k[i - 1].e).trim().slice(0, 20)}' in expression or statement.`, 'ParserError: (:) [], ParentContainsErrorRecordException', 'UnexpectedToken'); return r;
}
const psCache = new Map(), psAst = s => { let a = psCache.get(s); if (!a) { a = psParseExpr(s); if (psCache.size > 400) psCache.clear(); psCache.set(s, a); } return a; };
const psTruthy = v => Array.isArray(v) ? (v.length > 1 || (v.length === 1 && psTruthy(v[0]))) : !!v;
const psOne = l => !l || !l.length ? null : l.length === 1 ? l[0] : l;
const psArr = v => v == null ? [] : Array.isArray(v) ? v : [v];
function psVar(T, n) { const l = lc(n).replace(/^(script|global):/, ''); if (l.startsWith('env:')) return envGet(envVars(T.user, T.env), l.slice(4)) ?? null; if (l === 'true') return true; if (l === 'false') return false; if (l === 'null') return null; if (l === 'pid') return T.ps.proc || 4120; if (l === 'home') return 'C:\\Users\\' + T.user; if (l === 'pwd') return T.ps.loc; if (l === '?') return !T.ps.failed; const v = T.ps.vars[l]; return v === undefined ? null : Array.isArray(v) && !v.__keep ? psOne(v) : v; }
const psKeep = v => { if (Array.isArray(v) && !v.__keep) { v = v.slice(); Object.defineProperty(v, '__keep', { value: true }); } return v; };
const PS_ESC = { n: '\n', t: '\t', r: '\r', 0: '\0', a: '', b: '' };
async function psInterp(T, s, io) {
  let o = ''; for (let i = 0; i < s.length;) {
    if (s[i] === '`') { const c = s[i + 1] || ''; o += PS_ESC[c] ?? c; i += 2; continue; }
    if (s.startsWith('$(', i)) { const e = psMatch(s, i + 1); o += psNum(psOne(await psCollect(T, s.slice(i + 2, e), io)) ?? ''); i = e + 1; continue; }
    const m = s[i] === '$' && s.slice(i).match(/^\$(?:\{([^}]+)\}|((?:env:)?\w+))/i); if (m) { o += psNum(psVar(T, m[1] || m[2]) ?? ''); i += m[0].length; continue; }
    o += s[i++];
  } return o;
}
const psB64 = { enc: b => btoa(Array.from(b, x => String.fromCharCode(x)).join('')), dec: s => Array.from(atob(s), c => c.charCodeAt(0)) };
const psFormatOp = (f, a) => String(f).replace(/\{(\d+)(?:,(-?\d+))?(?::([^}]*))?\}/g, (_, i, w, s) => { let v = a[+i]; const m = s && s.match(/^([NnFfPpXxDd])(\d*)$/); if (m) { const d = m[2] === '' ? 2 : +m[2]; v = /n/i.test(m[1]) ? Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : /f/i.test(m[1]) ? Number(v).toFixed(d) : /p/i.test(m[1]) ? (v * 100).toFixed(d) + ' %' : /x/i.test(m[1]) ? Number(v).toString(16).toUpperCase().padStart(+m[2] || 0, '0') : String(v).padStart(+m[2] || 0, '0'); } v = psNum(v ?? ''); return w ? (w < 0 ? v.padEnd(-w) : v.padStart(+w)) : v; });
function psBin(o, a, b) {
  const n = x => { const v = x === null || x === '' ? 0 : x === true ? 1 : x === false ? 0 : Number(x); if (isNaN(v)) throw psFail(`Cannot convert value "${psNum(x)}" to type "System.Int32". Error: "Input string was not in a correct format."`, 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastFromStringToInteger'); return v; };
  const eq = (x, y) => typeof x === 'number' && y !== null && !isNaN(+y) ? x === +y : x == null || y == null ? x == y : lc(psNum(x)) === lc(psNum(y)), cmp = (x, y) => typeof x === 'number' ? x - n(y) : lc(psNum(x)).localeCompare(lc(psNum(y))), re = (y, f = 'i') => { try { return new RegExp(psNum(y), f); } catch (e) { throw psFail(`parsing "${psNum(y)}" - invalid pattern.`, 'OperationStopped', 'System.ArgumentException'); } };
  const flt = f => Array.isArray(a) ? a.filter(f) : f(a);
  switch (o) {
    case '+': return Array.isArray(a) ? a.concat(psArr(b)) : typeof a === 'string' ? a + psNum(b ?? '') : a == null ? b : n(a) + n(b);
    case '-': return n(a) - n(b); case '*': return typeof a === 'string' ? a.repeat(Math.min(10000, n(b))) : n(a) * n(b); case '%': return n(a) % n(b);
    case '/': if (!n(b)) throw psFail('Attempted to divide by zero.', 'NotSpecified: (:) [], RuntimeException', 'RuntimeException'); return n(a) / n(b);
    case '..': { const x = Math.trunc(n(a)), y = Math.trunc(n(b)); return Array.from({ length: Math.min(50000, Math.abs(y - x) + 1) }, (_, i) => x + (y >= x ? i : -i)); }
    case '-f': return psFormatOp(a, psArr(b)); case '-band': return n(a) & n(b); case '-bor': return n(a) | n(b); case '-bxor': return n(a) ^ n(b); case '-xor': return psTruthy(a) !== psTruthy(b);
    case '-eq': return flt(x => eq(x, b)); case '-ne': return flt(x => !eq(x, b)); case '-gt': return flt(x => cmp(x, b) > 0); case '-ge': return flt(x => cmp(x, b) >= 0); case '-lt': return flt(x => cmp(x, b) < 0); case '-le': return flt(x => cmp(x, b) <= 0);
    case '-like': case '-ilike': case '-clike': return flt(x => wildRe(psNum(b)).test(psNum(x ?? ''))); case '-notlike': return flt(x => !wildRe(psNum(b)).test(psNum(x ?? '')));
    case '-match': case '-imatch': return flt(x => re(b).test(psNum(x ?? ''))); case '-notmatch': return flt(x => !re(b).test(psNum(x ?? '')));
    case '-contains': return psArr(a).some(x => eq(x, b)); case '-notcontains': return !psArr(a).some(x => eq(x, b)); case '-in': return psArr(b).some(x => eq(x, a)); case '-notin': return !psArr(b).some(x => eq(x, a));
    case '-replace': case '-creplace': { const [p, r = ''] = psArr(b), f = x => psNum(x).replace(re(p, o === '-replace' ? 'gi' : 'g'), psNum(r)); return Array.isArray(a) ? a.map(f) : f(a ?? ''); }
    case '-split': return psArr(a).flatMap(x => psNum(x).split(re(psArr(b)[0]))); case '-join': return psArr(a).map(psNum).join(psNum(b)); case '-is': return typeof a === ({ int: 'number', string: 'string', bool: 'boolean' }[lc(String(b))] || 'object');
  }
  throw psFail(`The operator '${o}' is not supported in Windows Lab.`);
}
function psCast(c, v) {
  c = lc(c).replace(/^system\./, ''); if (/\[\]$/.test(c)) return psArr(v).map(x => psCast(c.slice(0, -2), x));
  if (/^(int|int32|int64|long)$/.test(c)) { const n = Number(v); if (isNaN(n)) throw psFail(`Cannot convert value "${psNum(v)}" to type "System.Int32". Error: "Input string was not in a correct format."`, 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastFromStringToInteger'); const f = Math.floor(n), d = n - f; return d === 0.5 ? (f % 2 ? f + 1 : f) : Math.round(n); }
  if (/^(double|decimal|float)$/.test(c)) return Number(v); if (c === 'string') return psNum(v ?? ''); if (c === 'bool') return psTruthy(v); if (c === 'char') return typeof v === 'number' ? String.fromCharCode(v) : String(v)[0]; if (c === 'array') return psArr(v); return v;
}
function psStatic(t, n, a) {
  t = lc(t).replace(/^system\./, ''); n = lc(n);
  if (t === 'math') { if (n === 'pi') return Math.PI; if (n === 'round') return +Number(a[0]).toFixed(+(a[1] || 0)); const f = { max: 'max', min: 'min', abs: 'abs', floor: 'floor', ceiling: 'ceil', pow: 'pow', sqrt: 'sqrt', truncate: 'trunc' }[n]; if (f) return Math[f](...a.map(Number)); }
  if (t === 'datetime' && ['now', 'today', 'utcnow'].includes(n)) return PSC['get-date']()[0]; if (t === 'environment') { const v = { username: () => RT.session ? RT.session.user : MASTER, machinename: () => ST.hostname, newline: () => '\r\n', osversion: () => 'Microsoft Windows NT 10.0.26100.0' }[n]; if (v) return v(); }
  if (t === 'guid' && n === 'newguid') return lc(guid()).replace(/[{}]/g, ''); if (/encoding$/.test(t)) return { __enc: n }; if (t === 'convert') { if (n === 'tobase64string') return psB64.enc(psArr(a[0])); if (n === 'frombase64string') return psB64.dec(String(a[0])); if (n === 'toint32') return parseInt(a[0], a[1] || 10); if (n === 'tostring') return Number(a[0]).toString(a[1] || 10); }
  if (t === 'string') { if (n === 'isnullorempty') return !a[0]; if (n === 'join') return psArr(a[1]).map(psNum).join(a[0]); }
  throw psFail(`Unable to find type or member [${t}]::${n} in Windows Lab.`, 'InvalidOperation', 'TypeNotFound');
}
function psMethod(v, n, a) {
  n = lc(n);
  if (v && v.__enc) { const u = v.__enc === 'unicode'; if (n === 'getbytes') { const b = []; if (u) for (const c of String(a[0])) { const x = c.charCodeAt(0); b.push(x & 255, x >> 8); } else b.push(...new TextEncoder().encode(String(a[0]))); return b; } if (n === 'getstring') { const b = psArr(a[0]); return u ? b.reduce((s, x, i) => i % 2 ? s : s + String.fromCharCode(x | (b[i + 1] << 8)), '') : new TextDecoder().decode(new Uint8Array(b)); } }
  if (n === 'tostring') return psNum(v); if (n === 'gettype') return PSO('Type', { IsPublic: true, IsSerial: true, Name: Array.isArray(v) ? 'Object[]' : typeof v === 'number' ? (Number.isInteger(v) ? 'Int32' : 'Double') : typeof v === 'string' ? 'String' : typeof v === 'boolean' ? 'Boolean' : v && v.__t || 'Object', BaseType: Array.isArray(v) ? 'System.Array' : 'System.Object' }, ['IsPublic', 'IsSerial', 'Name', 'BaseType']);
  if (Array.isArray(v) && n === 'contains') return v.includes(a[0]);
  if (typeof v === 'string') { const s = v, A = a.map(psNum); const F = { toupper: () => s.toUpperCase(), tolower: () => s.toLowerCase(), trim: () => s.trim(), trimstart: () => s.trimStart(), trimend: () => s.trimEnd(), substring: () => s.substr(+a[0], a[1] === undefined ? undefined : +a[1]), replace: () => s.split(A[0]).join(A[1]), split: () => s.split(A[0] || ' '), contains: () => s.includes(A[0]), startswith: () => s.startsWith(A[0]), endswith: () => s.endsWith(A[0]), indexof: () => s.indexOf(A[0]), padleft: () => s.padStart(+a[0], A[1] || ' '), padright: () => s.padEnd(+a[0], A[1] || ' '), tochararray: () => [...s] }; if (F[n]) return F[n]();
    const d = n.match(/^add(days|hours|minutes|seconds)$/); if (d && !isNaN(Date.parse(s))) { const x = Date.parse(s) + a[0] * { days: 864e5, hours: 36e5, minutes: 6e4, seconds: 1e3 }[d[1]], w = new Date(x); return w.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + ' ' + w.toLocaleTimeString('en-US'); } }
  throw psFail(`Method invocation failed because [${typeof v === 'string' ? 'System.String' : v && v.__t || 'System.Object'}] does not contain a method named '${n}'.`, `InvalidOperation: (${n}:String) [], RuntimeException`, 'MethodNotFound');
}
const psMember = (v, n) => { const l = lc(n); if (Array.isArray(v)) return l === 'count' || l === 'length' ? v.length : psOne(v.map(x => getp(x, n)).filter(x => x !== undefined)); if (l === 'count' && (v == null || typeof v !== 'object' || getp(v, n) === undefined)) return v == null ? 0 : 1; const r = getp(v, n); return r === undefined ? null : r; };
const psArgsOf = async (T, src, io) => src.trim() ? psArr2(await psEval(T, psAst(src), io), src) : [];
const psArr2 = (v, src) => psAst(src).t === 'list' ? v : [v];
async function psEval(T, n, io) {
  switch (n.t) {
    case 'num': case 'str': return n.v; case 'dq': return psInterp(T, n.v, io); case 'var': return psVar(T, n.name); case 'block': return `{${n.src}}`;
    case 'paren': case 'sub': return psOne(await psCollect(T, n.src, io)); case 'arr': return psKeep(n.src.trim() ? await psCollect(T, n.src, io) : []);
    case 'hash': { const o = {}; for (const part of splitTop(n.src.slice(2, -1), /[;\n]/)) { const m = part.match(/^\s*["']?([\w ]+?)["']?\s*=\s*([\s\S]+?)\s*$/); if (m) o[m[1]] = psOne(await psCollect(T, m[2], io)); } return PSO('Hashtable', o, null, Object.keys(o)); }
    case 'list': { const o = []; for (const x of n.l) o.push(await psEval(T, x, io)); return o; }
    case 'dot': return psMember(await psEval(T, n.a, io), n.name); case 'call': return psMethod(await psEval(T, n.a, io), n.name, await psArgsOf(T, n.src, io));
    case 'idx': { const v = await psEval(T, n.a, io), i = await psEval(T, psAst(n.src), io); if (v == null) throw psFail('Cannot index into a null array.', 'InvalidOperation: (:) [], RuntimeException', 'NullArray'); if (typeof v === 'object' && !Array.isArray(v) && typeof i === 'string') return getp(v, i) ?? null; const l = typeof v === 'string' ? [...v] : psArr(v), g = k => l[k < 0 ? l.length + k : k] ?? null; return Array.isArray(i) ? i.map(g).filter(x => x !== null) : g(+i); }
    case 'static': return psStatic(n.type, n.name, n.src !== undefined ? await psArgsOf(T, n.src, io) : []); case 'cast': return psCast(n.c, await psEval(T, n.a, io));
    case 'un': { const v = await psEval(T, n.a, io); return n.o === '-not' ? !psTruthy(v) : n.o === '-' ? -v : n.o === '+' ? +v : n.o === '-join' ? psArr(v).map(psNum).join('') : n.o === '-split' ? psNum(v).trim().split(/\s+/) : psArr(v); }
    case 'bin': { const a = await psEval(T, n.a, io); if (n.o === '-and') return psTruthy(a) && psTruthy(await psEval(T, n.b, io)); if (n.o === '-or') return psTruthy(a) || psTruthy(await psEval(T, n.b, io)); return psBin(n.o, a, await psEval(T, n.b, io)); }
  }
  throw psFail('Unexpected expression.');
}
// a pipeline stage that starts like a value is an expression, everything else is a command
const psIsExpr = s => /^(["'$(@[!]|-?\d|-not\b|-join\b|-split\b)/i.test(s) && !/^\$\w+\s*[-+*\/]?=[^=]/.test(s) && !/^["'][^"']*["']\s+[^-+*\/%.,\s]/.test(s) && !/^\d+\w*[a-z]\w*\b/i.test(s.replace(/^\d+(\.\d+)?(kb|mb|gb|tb)\b/i, '1'));
const psStmts = src => { const out = []; let cur = '', q = null, d = 0; for (let i = 0; i < src.length; i++) { const c = src[i]; if (q) { cur += c; if (c === '`' && q === '"') cur += src[++i] || ''; else if (c === q) q = null; continue; } if (c === '"' || c === "'") { q = c; cur += c; continue; } if (c === '#' && !d && (!cur || /\s$/.test(cur))) { while (i < src.length && src[i] !== '\n') i++; i--; continue; } if ('({['.includes(c)) d++; if (')}]'.includes(c)) d--; if (d <= 0 && (c === ';' || c === '\n')) { if (c === '\n' && /[|,]\s*$|`\s*$/.test(cur)) { cur = cur.replace(/`\s*$/, '') + ' '; continue; } out.push(cur); cur = ''; continue; } cur += c === '\r' ? '' : c; } out.push(cur);
  const r = []; for (const s of out.map(x => x.trim()).filter(Boolean)) if (/^(else|elseif)\b/i.test(s) && r.length) r[r.length - 1] += ' ' + s; else r.push(s); return r; };
const psCollect = async (T, src, io) => { const o = [], e = await psRun(T, src, io, v => { for (const x of v) o.push(x); }); if (e === 'err') throw Object.assign(new Error('__quiet'), { quiet: true }); return o; };
// runs statements; emit gets the output values. Result: undefined | 'break' | 'continue' | 'return' | 'err'
async function psRun(T, src, io, emit) {
  for (const s of psStmts(src)) { if (T.cancel) return 'err'; const r = await psStatement(T, s, io, emit); if (r) return r; }
}
async function psStatement(T, s, io, emit) {
  const block = i => { const b = s.indexOf('{', i); if (b < 0) throw psFail('Missing statement block.', 'ParserError: (:) [], ParentContainsErrorRecordException', 'MissingStatementBlock'); const e = psMatch(s, b); return [s.slice(b + 1, e), e + 1]; }, cond = i => { const b = s.indexOf('(', i), e = psMatch(s, b); return [s.slice(b + 1, e), e + 1]; }, test = async c => psTruthy(psOne(await psCollect(T, c, io))); let m, guard = 0;
  if (/^(break|continue|return)\b/i.test(s)) { const w = lc(s.match(/^\w+/)[0]), v = s.slice(w.length).trim(); if (v) emit(await psCollect(T, v, io)); return w; }
  if (/^if\s*\(/i.test(s)) { let i = 0; for (;;) { const [c, a] = cond(i), [b, e] = block(a); if (await test(c)) return psRun(T, b, io, emit); const r = s.slice(e).match(/^\s*(elseif\s*(?=\()|else\s*(?=\{))/i); if (!r) return; if (/^\s*else\s*$/i.test(r[0])) return psRun(T, block(e)[0], io, emit); i = e; } }
  const loop = async b => { const r = await psRun(T, b, io, emit); if (++guard % 50 === 0 && !(await io.sleep(0))) return 'err'; if (guard > 100000) return 'err'; return r === 'continue' ? undefined : r; };
  if ((m = s.match(/^foreach\s*\(\s*\$(\w+)\s+in\s+/i))) { const [c, a] = cond(0), [b] = block(a), l = await psCollect(T, c.replace(/^\s*\$\w+\s+in\s+/i, ''), io); for (const x of l.flat()) { T.ps.vars[lc(m[1])] = psKeep([x]).length && Array.isArray(x) ? psKeep(x) : x === null ? [] : [x]; const r = await loop(b); if (r === 'break') break; if (r) return r; } return; }
  if (/^while\s*\(/i.test(s)) { const [c, a] = cond(0), [b] = block(a); while (await test(c)) { const r = await loop(b); if (r === 'break') break; if (r) return r; } return; }
  if (/^do\s*\{/i.test(s)) { const [b, e] = block(0), [c] = cond(e), un = /^\s*until/i.test(s.slice(e)); do { const r = await loop(b); if (r === 'break') break; if (r) return r; } while ((await test(c)) !== un); return; }
  if (/^for\s*\(/i.test(s)) { const [c, a] = cond(0), [b] = block(a), [x = '', y = '', z = ''] = splitTop(c, ';'); await psRun(T, x, io, () => {}); while (!y.trim() || await test(y)) { const r = await loop(b); if (r === 'break') break; if (r) return r; await psRun(T, z, io, () => {}); } return; }
  if ((m = s.match(/^\$(\w+)(\+\+|--)$/))) { const v = +(psVar(T, m[1]) || 0) + (m[2] === '++' ? 1 : -1); T.ps.vars[lc(m[1])] = [v]; return; }
  if ((m = s.match(/^\$env:(\w+)\s*=\s*([\s\S]+)$/i))) { T.env = Object.assign({}, T.env, { [m[1].toUpperCase()]: psNum(psOne(await psCollect(T, m[2], io)) ?? '') }); return; }
  if ((m = s.match(/^(?:\[[\w.\[\]]+\]\s*)?\$(\w+)\s*([-+*\/]?)=(?!=)\s*([\s\S]+)$/))) { const l = await psCollect(T, m[3], io), k = lc(m[1]); if (m[2]) { const v = psBin(m[2], psVar(T, m[1]), psOne(l)); T.ps.vars[k] = Array.isArray(v) ? psKeep(v) : [v]; } else T.ps.vars[k] = /^\s*@\(/.test(m[3]) || (l.length === 1 && Array.isArray(l[0])) ? psKeep(l.flat()) : l; return; }
  let redir = null; const rm = s.match(/^([\s\S]*?)\s*(>>|>)\s*("[^"]+"|'[^']+'|[^\s|>]+)\s*$/); let line = s;
  if (rm && ((rm[1].match(/["']/g) || []).length % 2 === 0) && !/[-=]\s*$/.test(rm[1])) { line = rm[1]; redir = { append: rm[2] === '>>', path: rm[3].replace(/["']/g, '') }; }
  const out = await psPipeline(T, line, io); T.ps.failed = out === undefined; if (out === undefined) return T.cancel ? 'err' : undefined;
  if (!redir) { emit(out.map(x => typeof x === 'number' && !Number.isInteger(x) && psIsExpr(line) ? psNum(x) : x)); return; }
  const p = psResolve(T, redir.path);
  try { const old = getNode(p); fsWrite(p, (redir.append && old && old.text ? old.text : '') + psFormat(out, T).replace(/\n+$/, '') + '\r\n', T.tok()); } catch (e) { psErr(io, 'out-file', e.message, 'OpenError: (:) [Out-File], UnauthorizedAccessException', 'FileOpenFailure,Microsoft.PowerShell.Commands.OutFileCommand'); }
}
// $x, ($a + $b) and "text $x" as arguments of a command
async function psPreArgs(T, toks, io) {
  const out = [];
  for (const t of toks) {
    const dyn = /^\((?!Get-PSReadLineOption)/i.test(t) || /^\$\(/.test(t) || (/^\$(?!env:|true\b|false\b|null\b|_)\w/i.test(t)) || /^\$_/.test(t) || (/^"/.test(t) && /[$`]/.test(t)) || /^\[[\w.]+\]::/.test(t) || (/^[^'"{@(\-$]/.test(t) && /\$(?!env:)\w/i.test(t));
    if (!dyn) { out.push(t); continue; }
    try { const bare = /^[^"($\[]/.test(t) || /^\$\w+[\\\/:]/.test(t), v = bare ? await psInterp(T, t, io) : await psEval(T, psAst(t), makeQuiet(T)); out.push(new PsLit(v)); } catch (e) { out.push(t); }
  }
  return out;
}
const makeQuiet = T => Object.assign(makeIo(T, true), { err: () => {} });
async function psBlockFor(T, body, x, io) { const old = T.ps.vars._; T.ps.vars._ = Array.isArray(x) ? psKeep(x) : [x]; try { return await psCollect(T, body, io); } finally { T.ps.vars._ = old; } }
const psBody = stage => { const b = stage.indexOf('{'); return b < 0 ? null : stage.slice(b + 1, psMatch(stage, b)).trim(); };
const psSimpleCond = c => c.replace(/^\{\s*|\s*\}$/g, '').split(/\s+-(?:and|or)\s+/i).every(t => /^(?:-not\s+|!)?\(?(?:\$_\.?[\w.]*|[\w.]+)\)?(?:\s+-\w+\s+(?:"[^"$]*"|'[^']*'|[\w.*\\:-]+|\$(?:true|false|null))(?:\s*,\s*(?:"[^"$]*"|'[^']*'|[\w.*-]+))*)?$/i.test(t.trim()));
PSC['where-object'] = (old => async (T, a, input, io, stage) => { const c = stage.replace(/^\S+\s*/, ''), b = psBody(c); if (b == null || psSimpleCond(c)) return old(T, a, input, io, stage); const out = []; for (const x of input || []) if (psTruthy(psOne(await psBlockFor(T, b, x, io)))) out.push(x); return out; })(PSC['where-object']);
PSC['foreach-object'] = async (T, a, input, io, stage) => { const b = psBody(stage), out = []; if (b == null) { const p = psStr(psVal(a.get('membername') || a.pos[0], T)); return (input || []).map(x => getp(x, p)).filter(x => x !== undefined); } for (const x of input || []) { if (T.cancel) break; out.push(...await psBlockFor(T, b, x, io)); } return out; };
PSC['write-output'] = (T, a) => a.pos.flatMap(x => psArr(psVal(x, T))); PSC['write-host'] = (T, a) => [a.pos.map(x => psNum(psVal(x, T))).join(' ')];
PSC['start-sleep'] = async (T, a, i, io) => { const ms = a.get('milliseconds', 'm'); await io.sleep(ms !== undefined ? +psVal(ms, T) : 1000 * +psVal(a.get('seconds', 's') || a.pos[0] || 1, T)); return []; };
// ---------- scripts ----------
const psPolicy = T => T.ps.policy || ST.cfg.psPolicy || 'Restricted';
PSC['get-executionpolicy'] = (T, a) => a.get('list') ? ['MachinePolicy', 'UserPolicy', 'Process', 'CurrentUser', 'LocalMachine'].map(s => PSO('ExecPolicy', { Scope: s, ExecutionPolicy: s === 'Process' ? T.ps.policy || 'Undefined' : s === 'LocalMachine' ? ST.cfg.psPolicy || 'Undefined' : 'Undefined' }, ['Scope', 'ExecutionPolicy'])) : [psPolicy(T)];
PSC['set-executionpolicy'] = (T, a) => { const p = psStr(psVal(a.get('executionpolicy') || a.pos[0], T)), v = ['Restricted', 'AllSigned', 'RemoteSigned', 'Unrestricted', 'Bypass', 'Undefined'].find(x => lc(x) === lc(p)), sc = lc(psStr(psVal(a.get('scope') || 'LocalMachine', T))); if (!v) throw psFail(`Cannot bind parameter 'ExecutionPolicy'. Cannot convert value "${p}" to type "Microsoft.PowerShell.ExecutionPolicy".`, 'InvalidArgument: (:) [Set-ExecutionPolicy], ParameterBindingException', 'CannotConvertArgumentNoMessage'); if (sc === 'process') T.ps.policy = v; else { if (sc === 'localmachine' && !T.elevated) throw psFail("Access to the registry key 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\PowerShell\\1\\ShellIds\\Microsoft.PowerShell' is denied. To change the execution policy for the default (LocalMachine) scope, start Windows PowerShell with the \"Run as administrator\" option.", 'PermissionDenied: (:) [Set-ExecutionPolicy], UnauthorizedAccessException', 'System.UnauthorizedAccessException'); ST.cfg.psPolicy = v === 'Undefined' ? undefined : v; cfgChanged(); } };
async function psScriptFile(T, p, args, io) {
  const n = getNode(p); if (psPolicy(T) === 'Restricted' || psPolicy(T) === 'AllSigned') throw psFail(`File ${canonical(p)} cannot be loaded because running scripts is disabled on this system. For more information, see about_Execution_Policies at https:/go.microsoft.com/fwlink/?LinkID=135170.`, 'SecurityError: (:) [], PSSecurityException', 'UnauthorizedAccess');
  if (!canAccess(p, T.tok(), A.R)) throw psFail(`Access to the path '${p}' is denied.`, 'PermissionDenied', 'UnauthorizedAccess'); psScriptBlock(T, n.text || ''); const old = T.ps.vars; T.ps.vars = Object.assign({}, old, { args: psKeep(args.map(x => x instanceof PsLit ? x.v : psVal(x, T))) }); const out = [];
  try { await psRun(T, String(n.text || ''), io, v => { if (io.capture) out.push(...v); else { const t = psFormat(v, T); if (t) io.print(t.replace(/\n+$/, '') + (v.length && v[0] !== null && typeof v[0] === 'object' ? '\n' : '')); } }); } finally { T.ps.vars = old; } return out;
}
// Remove-Item a.txt, b.txt
for (const n of ['remove-item', 'get-content', 'get-item', 'stop-process', 'stop-service', 'start-service']) if (PSC[n]) PSC[n] = (old => async (T, a, ...r) => { const v = a.pos[0]; if (typeof v !== 'string' || !/,/.test(v) || splitTop(v, ',').length < 2) return old(T, a, ...r); const out = []; for (const x of splitTop(v, ',')) { a.pos[0] = x; out.push(...(await old(T, a, ...r) || [])); } return out; })(PSC[n]);
