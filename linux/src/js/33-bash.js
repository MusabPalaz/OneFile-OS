// ---------- Bash interpreter: parser, expansion, pipelines, redirection, control flow ----------
class BashIncomplete extends Error {}
class BashSyntax extends Error {}
class BashFlow { constructor(kind, n = 0) { this.kind = kind; this.n = n; } } // break | continue | return | exit

const BASH_STOP = new Set(['then', 'elif', 'else', 'fi', 'do', 'done', 'esac', '}']);
const BASH_META = /[\s|&;()<>]/;

// Index just after the bracket that closes the one at s[i] (quotes and nesting are respected).
function bashMatch(s, i, open, close) {
  let depth = 0;
  for (; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { i++; continue; }
    if (ch === "'") { const j = s.indexOf("'", i + 1); if (j < 0) throw new BashIncomplete("'"); i = j; continue; }
    if (ch === '"') { i = bashDqEnd(s, i) - 1; continue; }
    if (ch === open) depth++;
    else if (ch === close && --depth === 0) return i + 1;
  }
  throw new BashIncomplete(close);
}
// Index just after the closing double quote of the string that starts at s[i].
function bashDqEnd(s, i) {
  for (i++; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '"') return i + 1;
    if (ch === '$' && (s[i + 1] === '(' || s[i + 1] === '{')) i = bashMatch(s, i + 1, s[i + 1], s[i + 1] === '(' ? ')' : '}') - 1;
    else if (ch === '`') { const j = s.indexOf('`', i + 1); if (j < 0) throw new BashIncomplete('`'); i = j; }
  }
  throw new BashIncomplete('"');
}

class BashParser {
  constructor(src) { this.s = src; this.i = 0; this.docs = []; }
  ws() {
    for (;;) {
      const ch = this.s[this.i];
      if (ch === ' ' || ch === '\t' || ch === '\r') this.i++;
      else if (ch === '\\' && this.s[this.i + 1] === '\n') this.i += 2;
      else if (ch === '\\' && this.i + 1 === this.s.length) throw new BashIncomplete('\\');
      else if (ch === '#') { while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++; } else return;
    }
  }
  newline() { // consumes one newline and the here-documents that wait for it
    this.i++;
    for (const d of this.docs.splice(0)) {
      const body = [];
      for (;;) {
        if (this.i >= this.s.length) throw new BashIncomplete('<<');
        let e = this.s.indexOf('\n', this.i); if (e < 0) e = this.s.length;
        let line = this.s.slice(this.i, e); this.i = Math.min(e + 1, this.s.length);
        if (d.strip) line = line.replace(/^\t+/, '');
        if (line === d.delim) break;
        body.push(line);
      }
      d.body = body;
    }
  }
  nls() { for (;;) { this.ws(); if (this.s[this.i] === '\n') this.newline(); else return; } }
  word() { // raw text of the next word, quotes kept
    const st = this.i;
    if (/^[<>]\($/.test(this.s.substr(st, 2))) { this.i = bashMatch(this.s, st + 1, '(', ')'); return this.s.slice(st, this.i); }
    while (this.i < this.s.length) {
      const ch = this.s[this.i];
      if (ch === '\\') { if (this.i + 1 >= this.s.length) throw new BashIncomplete('\\'); this.i += 2; continue; }
      if (ch === "'") { const j = this.s.indexOf("'", this.i + 1); if (j < 0) throw new BashIncomplete("'"); this.i = j + 1; continue; }
      if (ch === '"') { this.i = bashDqEnd(this.s, this.i); continue; }
      if (ch === '`') { const j = this.s.indexOf('`', this.i + 1); if (j < 0) throw new BashIncomplete('`'); this.i = j + 1; continue; }
      if (ch === '$' && (this.s[this.i + 1] === '(' || this.s[this.i + 1] === '{')) { this.i = bashMatch(this.s, this.i + 1, this.s[this.i + 1], this.s[this.i + 1] === '(' ? ')' : '}'); continue; }
      if (ch === '(' && /^[A-Za-z_]\w*\+?=$/.test(this.s.slice(st, this.i))) { this.i = bashMatch(this.s, this.i, '(', ')'); continue; }
      if (BASH_META.test(ch)) break;
      this.i++;
    }
    return this.s.slice(st, this.i);
  }
  peek() { this.ws(); const p = this.i; const w = this.word(); this.i = p; return w; }
  expect(w) {
    this.nls();
    if (this.i >= this.s.length) throw new BashIncomplete(w);
    const got = this.word();
    if (got !== w) throw new BashSyntax(got || this.s[this.i]);
  }
  fail() { if (this.i >= this.s.length) throw new BashIncomplete('EOF'); const m = this.s.slice(this.i).match(/^(\|\||&&|;;|\n|.)/); throw new BashSyntax(m[1] === '\n' ? 'newline' : m[1]); }

  list(inside) { // inside: called from a compound command, so a stop word ends the list
    const items = [];
    for (;;) {
      this.nls();
      const ch = this.s[this.i];
      if (ch === undefined) { if (inside) throw new BashIncomplete('EOF'); break; }
      if (ch === ')') { if (inside) break; throw new BashSyntax(')'); }
      if (this.s.startsWith(';;', this.i)) { if (inside) break; throw new BashSyntax(';;'); }
      if (BASH_STOP.has(this.peek())) { if (inside) break; throw new BashSyntax(this.peek()); }
      const st = this.i, node = this.andor();
      const it = { node, bg: false, src: this.s.slice(st, this.i).trim() };
      this.ws();
      if (this.s.startsWith(';;', this.i)) { items.push(it); break; }
      if (this.s[this.i] === ';') this.i++;
      else if (this.s[this.i] === '&') { it.bg = true; this.i++; }
      else if (this.s[this.i] === '\n') this.newline();
      else if (this.s[this.i] !== undefined && this.s[this.i] !== ')') this.fail();
      items.push(it);
    }
    return { t: 'list', items };
  }
  andor() {
    const first = this.pipe(), rest = [];
    for (;;) {
      this.ws();
      const op = this.s.startsWith('&&', this.i) ? '&&' : this.s.startsWith('||', this.i) ? '||' : null;
      if (!op) return rest.length ? { t: 'andor', first, rest } : first;
      this.i += 2; this.nls();
      rest.push({ op, node: this.pipe() });
    }
  }
  pipe() {
    let neg = false, timed = false;
    for (;;) { const w = this.peek(); if (w === '!') { this.word(); neg = !neg; } else if (w === 'time') { this.word(); timed = true; } else break; }
    const st = this.i, cmds = [this.command()], both = [];
    for (;;) {
      this.ws();
      if (this.s[this.i] !== '|' || this.s[this.i + 1] === '|') break;
      this.i++; const b = this.s[this.i] === '&'; if (b) this.i++;
      both.push(b); this.nls(); cmds.push(this.command());
    }
    return { t: 'pipe', neg, timed, cmds, both, src: this.s.slice(st, this.i) };
  }
  redirs(out) {
    for (;;) { this.ws(); if (!this.redir(out)) return out; }
  }
  redir(out) {
    if (/^[<>]\($/.test(this.s.substr(this.i, 2))) return false; // <( ) is a word
    const m = this.s.slice(this.i, this.i + 12).match(/^(\d*)(<<<|<<-|<<|<&|>&|&>>|&>|>>|>\||>|<)/);
    if (!m || (m[1] && m[2][0] === '&')) return false;
    this.i += m[0].length; this.ws();
    const w = this.word(); if (!w) this.fail();
    const r = { fd: m[1] === '' ? null : +m[1], op: m[2], w };
    if (r.op === '<<' || r.op === '<<-') {
      r.strip = r.op === '<<-'; r.quoted = /['"\\]/.test(w); r.delim = w.replace(/['"\\]/g, ''); r.body = [];
      this.docs.push(r);
    }
    out.push(r); return true;
  }
  body(end) { const l = this.list(true); this.expect(end); return l; }
  command() {
    this.ws();
    const s = this.s, at = this.i;
    if (s.startsWith('((', at)) {
      const e = bashMatch(s, at, '(', ')');
      if (s[e - 2] === ')') { this.i = e; return { t: 'arith', expr: s.slice(at + 2, e - 2), redirs: this.redirs([]) }; }
    }
    if (s[at] === '(') { this.i++; const b = this.list(true); this.ws(); if (s[this.i] !== ')') this.fail(); this.i++; return { t: 'sub', body: b, redirs: this.redirs([]) }; }
    const w = this.peek();
    const wrap = n => { n.redirs = this.redirs([]); return n; };
    if (w === 'if') {
      this.word(); const clauses = []; let els = null;
      const cond = this.list(true); this.expect('then'); clauses.push({ cond, body: this.list(true) });
      for (;;) {
        this.nls(); const k = this.word();
        if (k === 'elif') { const c = this.list(true); this.expect('then'); clauses.push({ cond: c, body: this.list(true) }); }
        else if (k === 'else') els = this.list(true);
        else if (k === 'fi') return wrap({ t: 'if', clauses, els });
        else throw new BashSyntax(k || s[this.i]);
      }
    }
    if (w === 'while' || w === 'until') { this.word(); const cond = this.list(true); this.expect('do'); return wrap({ t: 'while', until: w === 'until', cond, body: this.body('done') }); }
    if (w === 'for') {
      this.word(); this.ws();
      if (s.startsWith('((', this.i)) {
        const e = bashMatch(s, this.i, '(', ')'), p = s.slice(this.i + 2, e - 2).split(';'); this.i = e; this.ws(); if (s[this.i] === ';') this.i++;
        this.expect('do'); return wrap({ t: 'cfor', init: p[0] || '', cond: p[1] || '', step: p[2] || '', body: this.body('done') });
      }
      const name = this.word(); if (!/^[A-Za-z_]\w*$/.test(name)) this.fail();
      let words = null; this.nls();
      if (this.peek() === 'in') { this.word(); words = []; for (;;) { this.ws(); const x = this.word(); if (!x) break; words.push(x); } }
      this.ws(); if (s[this.i] === ';') this.i++;
      this.expect('do'); return wrap({ t: 'for', name, words, body: this.body('done') });
    }
    if (w === 'case') {
      this.word(); this.ws(); const word = this.word(); this.expect('in'); const items = [];
      for (;;) {
        this.nls(); if (this.i >= s.length) throw new BashIncomplete('esac');
        if (this.peek() === 'esac') { this.word(); return wrap({ t: 'case', word, items }); }
        if (s[this.i] === '(') this.i++;
        const pats = [];
        for (;;) { this.ws(); const p = this.word(); if (!p) this.fail(); pats.push(p); this.ws(); if (s[this.i] === '|') { this.i++; continue; } break; }
        if (s[this.i] !== ')') this.fail(); this.i++;
        const body = this.list(true); items.push({ pats, body }); this.nls();
        if (s.startsWith(';;', this.i)) this.i += 2; else if (this.peek() !== 'esac') this.fail();
      }
    }
    if (w === '{') { this.word(); return wrap({ t: 'group', body: this.body('}') }); }
    if (w === '[[') {
      this.word(); const words = [];
      for (;;) {
        this.nls(); if (this.i >= s.length) throw new BashIncomplete(']]');
        const op = s.slice(this.i).match(/^(&&|\|\||[()<>])/);
        if (op && words[words.length - 1] !== '=~') { words.push({ op: op[1] }); this.i += op[1].length; continue; }
        let x;
        if (words[words.length - 1] === '=~') { const st = this.i; let d = 0; while (this.i < s.length && (d > 0 || !/\s/.test(s[this.i]))) { if (s[this.i] === '(') d++; if (s[this.i] === ')') d--; this.i++; } x = s.slice(st, this.i); }
        else x = this.word();
        if (!x) this.fail(); if (x === ']]') break; words.push(x);
      }
      return wrap({ t: 'dbl', words });
    }
    if (w === 'function') { this.word(); this.ws(); const name = this.word(); this.ws(); if (s.startsWith('()', this.i)) this.i += 2; this.nls(); return { t: 'func', name, body: this.command() }; }
    // simple command
    const c = { t: 'cmd', assigns: [], words: [], redirs: [] };
    for (;;) {
      this.ws();
      if (this.redir(c.redirs)) continue;
      const x = this.word();
      if (!x) break;
      if (!c.words.length && /^[A-Za-z_]\w*(\[[^\]]+\])?\+?=/.test(x)) { c.assigns.push(x); continue; }
      c.words.push(x);
      if (c.words.length === 1 && /^[A-Za-z_][\w-]*$/.test(x)) {
        const m = s.slice(this.i).match(/^[ \t]*\([ \t]*\)/);
        if (m) { this.i += m[0].length; this.nls(); return { t: 'func', name: x, body: this.command() }; }
      }
    }
    if (!c.words.length && !c.assigns.length && !c.redirs.length) this.fail();
    return c;
  }
}
function parseBash(src) { const p = new BashParser(src); const l = p.list(false); if (p.docs.length) throw new BashIncomplete('<<'); return l; }
// true when the text is a valid beginning that needs more lines (open quote, loop without "done", ...)
function bashNeedsMore(src) { try { parseBash(src); return false; } catch (e) { return e instanceof BashIncomplete; } }

// ---------- shell state ----------
function shellState(T) {
  if (!T.fn) { T.fn = {}; T.arr = {}; T.priv = new Set(); T.pos = T.pos || []; T.arg0 = T.arg0 || 'bash'; T.sho = {}; T.jobs = []; T.shells = []; T.npFiles = []; T.t0 = Date.now(); T.mask = 0o022; }
  return T;
}
function subShell(T) { // copy of the shell: changes inside do not reach the parent
  const S = Object.create(T);
  Object.assign(S, { env: { ...T.env }, arr: Object.fromEntries(Object.entries(T.arr).map(([k, v]) => [k, v.slice()])), fn: { ...T.fn }, aliases: { ...T.aliases }, priv: new Set(T.priv), pos: T.pos.slice(), sho: { ...T.sho }, cwd: T.cwd, prevCwd: T.prevCwd, user: T.user, root: T.root, lastExit: T.lastExit, shells: [], sub: true });
  S.tok = () => makeToken(S.user, S.root);
  for (const k of ['sudoUntil', 'cancel', 'closed']) Object.defineProperty(S, k, { get: () => T[k], set: v => { T[k] = v; }, configurable: true });
  return S;
}
function bashGet(T, k) {
  switch (k) {
    case '?': return String(T.lastExit);
    case '$': return String(T.pid || 2100);
    case '#': return String(T.pos.length);
    case '!': return String(T.lastBg || '');
    case '0': return T.arg0;
    case '-': return 'himBHs';
    case 'PWD': return T.cwd;
    case 'OLDPWD': return T.prevCwd;
    case 'RANDOM': return String(randInt(0, 32767));
    case 'SECONDS': return String(Math.floor((Date.now() - T.t0) / 1000));
    case 'HOSTNAME': return ST.hostname;
    case 'UID': case 'EUID': return String(T.tok().uid);
    case 'BASH_VERSION': return '5.2.21(1)-release';
    case '*': case '@': return T.pos.join(' ');
  }
  if (/^\d+$/.test(k)) return T.pos[+k - 1];
  if (T.arr[k]) return T.arr[k][0];
  return T.env[k];
}
function bashSet(T, k, v) {
  if (T.ro && T.ro.has(k)) throw new Error(`bash: ${k}: readonly variable`);
  if (T.arr[k]) { T.arr[k][0] = v; return; }
  if (!(k in T.env)) T.priv.add(k);
  T.env[k] = v;
}

// ---------- expansion ----------
const globEsc = s => s.replace(/[\\*?[\]]/g, '\\$&');
function globRe(p, flags = '') {
  let r = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '\\' && i + 1 < p.length) r += p[++i].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    else if (ch === '*') r += '[^]*';
    else if (ch === '?') r += '[^]';
    else if (ch === '[') {
      const e = p.indexOf(']', i + 2);
      if (e < 0) r += '\\[';
      else { r += '[' + p.slice(i + 1, e).replace(/^!/, '^').replace(/\\/g, '\\\\').replace(/\[:(\w+):\]?/g, (_, c) => ({ digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s' })[c] || '') + ']'; i = e; }
    } else r += ch.replace(/[.+^${}()|\]\\/]/g, '\\$&');
  }
  return new RegExp('^' + r + '$', flags);
}
const hasGlob = p => /(^|[^\\])(\\\\)*[*?[]/.test(p);
function bashGlob(T, pat) {
  const abs = pat.startsWith('/'), parts = pat.split('/').filter((x, i) => x || i === pat.split('/').length - 1);
  let cur = [abs ? '/' : ''];
  parts.forEach((part, i) => {
    const next = [], last = i === parts.length - 1;
    if (part === '') { cur = cur.map(b => b.endsWith('/') ? b : b + '/'); return; }
    for (const b of cur) {
      const pre = b && !b.endsWith('/') ? b + '/' : b;
      if (!hasGlob(part)) { const nm = part.replace(/\\(.)/g, '$1'); if (getNode(normPath(pre + nm, T.cwd, T.user), false)) next.push(pre + nm); continue; }
      const re = globRe(part);
      try {
        for (const n of fsList(normPath(pre || '.', T.cwd, T.user), T.tok(), part.startsWith('.'))) if (re.test(n.n) && (last || n.t !== 'f')) next.push(pre + n.n);
      } catch (e) {}
    }
    cur = next;
  });
  return cur.filter(Boolean);
}
function braceExpand(w) {
  for (let i = 0; i < w.length; i++) {
    const ch = w[i];
    if (ch === '\\') { i++; continue; }
    if (ch === "'") { i = w.indexOf("'", i + 1); if (i < 0) return [w]; continue; }
    if (ch === '"') { try { i = bashDqEnd(w, i) - 1; } catch (e) { return [w]; } continue; }
    if (ch === '$' && (w[i + 1] === '{' || w[i + 1] === '(')) { try { i = bashMatch(w, i + 1, w[i + 1], w[i + 1] === '(' ? ')' : '}') - 1; } catch (e) { return [w]; } continue; }
    if (ch !== '{') continue;
    let e; try { e = bashMatch(w, i, '{', '}'); } catch (x) { return [w]; }
    const inner = w.slice(i + 1, e - 1), pre = w.slice(0, i), post = w.slice(e);
    const seq = inner.match(/^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/);
    let alts = null;
    if (seq) {
      const num = /\d/.test(seq[1]); const a = num ? +seq[1] : seq[1].charCodeAt(0), b = num ? +seq[2] : seq[2].charCodeAt(0), st = Math.max(1, Math.abs(+(seq[3] || 1)));
      const wd = num && /^-?0\d/.test(seq[1]) ? seq[1].length : 0; alts = [];
      for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? st : -st) { alts.push(num ? String(k).padStart(wd, '0') : String.fromCharCode(k)); if (alts.length > 5000) break; }
    } else {
      let d = 0, cur = ''; const l = [];
      for (let k = 0; k < inner.length; k++) { const c = inner[k]; if (c === '\\') { cur += c + (inner[++k] || ''); continue; } if (c === '{') d++; if (c === '}') d--; if (c === ',' && !d) { l.push(cur); cur = ''; } else cur += c; }
      if (l.length) alts = [...l, cur];
    }
    if (!alts) continue;
    return alts.flatMap(a => braceExpand(a)).flatMap(a => braceExpand(post).map(p => pre + a + p));
  }
  return [w];
}
async function bashCapture(T, src) {
  const S = subShell(shellState(T)), buf = bufSink();
  try { await runList(S, parseBash(src), mkIo(S, buf, termSink(T, 'err')), null); }
  catch (e) { if (e instanceof BashFlow) { if (e.kind === 'exit') S.lastExit = e.n; } else throw e; }
  T.lastExit = S.lastExit;
  return buf.lines.join('\n').replace(/\n+$/, '');
}
async function paramExpand(T, body) { // text between ${ and }
  let m;
  if ((m = body.match(/^#([A-Za-z_]\w*)\[[@*]\]$/))) return String((T.arr[m[1]] || (T.env[m[1]] != null ? [1] : [])).length);
  if ((m = body.match(/^#(\w+|[@*])$/))) return m[1] === '@' || m[1] === '*' ? String(T.pos.length) : String((bashGet(T, m[1]) || '').length);
  if ((m = body.match(/^!([A-Za-z_]\w*)$/))) return bashGet(T, bashGet(T, m[1]) || '') || '';
  m = body.match(/^([A-Za-z_]\w*|\d+|[?$#!@*-])(?:\[([^\]]+)\])?([^]*)$/);
  if (!m) throw new Error(`bash: \${${body}}: bad substitution`);
  const [, name, idx, op] = m;
  let v = idx === undefined ? bashGet(T, name) : (T.arr[name] || [])[await bashArith(T, idx)];
  if (!op) { if (v == null && T.sho.u) throw new Error(`bash: ${name}: unbound variable`); return v == null ? '' : v; }
  const str = w => bashStr(T, w), pat = async w => { let p = ''; for (const x of await bashParts(T, w)) p += x.q ? globEsc(x.s) : x.s; return p; };
  if ((m = op.match(/^(:?)([-=+?])([^]*)$/))) {
    const unset = v == null || (m[1] && v === '');
    if (m[2] === '-') return unset ? str(m[3]) : v;
    if (m[2] === '+') return unset ? '' : str(m[3]);
    if (m[2] === '=') { if (unset) { v = await str(m[3]); bashSet(T, name, v); } return v; }
    if (unset) { T.lastExit = 1; throw new Error(`bash: ${name}: ${await str(m[3]) || 'parameter null or not set'}`); }
    return v;
  }
  v = v == null ? '' : v;
  if ((m = op.match(/^(##?|%%?)([^]*)$/))) {
    const p = await pat(m[2]), re = globRe(p), n = v.length, long = m[1].length === 2, front = m[1][0] === '#';
    for (let k = 0; k <= n; k++) { const len = long ? n - k : k; const part = front ? v.slice(0, len) : v.slice(n - len); if (re.test(part)) return front ? v.slice(len) : v.slice(0, n - len); }
    return v;
  }
  if ((m = op.match(/^\/([/#%]?)((?:\\.|[^/])*)(?:\/([^]*))?$/))) {
    const src = globRe(await pat(m[2])).source.slice(1, -1), rep = await str(m[3] || '');
    return v.replace(new RegExp((m[1] === '#' ? '^' : '') + '(?:' + src.replace(/\[\^\]\*/g, '[^]*') + ')' + (m[1] === '%' ? '$' : ''), m[1] === '/' ? 'g' : ''), () => rep);
  }
  if ((m = op.match(/^:([^:]+)(?::([^]+))?$/))) { let o = await bashArith(T, m[1]); if (o < 0) o = Math.max(0, v.length + o); const l = m[2] === undefined ? undefined : await bashArith(T, m[2]); return l === undefined ? v.slice(o) : l < 0 ? v.slice(o, l) : v.slice(o, o + l); }
  if (op === '^^') return v.toUpperCase();
  if (op === ',,') return v.toLowerCase();
  if (op === '^') return v.charAt(0).toUpperCase() + v.slice(1);
  if (op === ',') return v.charAt(0).toLowerCase() + v.slice(1);
  throw new Error(`bash: \${${body}}: bad substitution`);
}
const ANSI_C = { n: '\n', t: '\t', r: '\r', a: '', b: '\b', e: '\x1b', '\\': '\\', "'": "'", '"': '"', 0: '' };
// Splits a raw word into parts: { s, q: quoted, exp: result of an unquoted expansion, list: "$@" elements }
async function bashParts(T, raw, dq) {
  const out = []; let lit = '';
  const flush = () => { if (lit) { out.push({ s: lit, q: !!dq }); lit = ''; } };
  const val = (s, list) => { flush(); out.push({ s, q: !!dq, exp: !dq, list }); };
  for (let i = 0; i < raw.length;) {
    const ch = raw[i];
    if (ch === '\\') {
      const n = raw[i + 1];
      if (dq && !'$`"\\\n'.includes(n)) { lit += '\\'; i++; continue; }
      if (n !== '\n' && n !== undefined) { flush(); out.push({ s: n, q: true }); } i += 2; continue;
    }
    if (!dq && ch === "'") { flush(); const j = raw.indexOf("'", i + 1); out.push({ s: raw.slice(i + 1, j), q: true }); i = j + 1; continue; }
    if (!dq && ch === '"') {
      flush(); const e = bashDqEnd(raw, i), inner = await bashParts(T, raw.slice(i + 1, e - 1), true);
      if (!inner.length) out.push({ s: '', q: true }); else out.push(...inner);
      i = e; continue;
    }
    if (ch === '`') { const j = raw.indexOf('`', i + 1); val(await bashCapture(T, raw.slice(i + 1, j).replace(/\\([$`\\])/g, '$1'))); i = j + 1; continue; }
    if (ch === '$') {
      const rest = raw.slice(i + 1); let m;
      if (!dq && rest[0] === "'") { flush(); let j = 1, s = ''; while (j < rest.length && rest[j] !== "'") { if (rest[j] === '\\') { const x = rest.slice(j).match(/^\\x([0-9a-fA-F]{1,2})/); if (x) { s += String.fromCharCode(parseInt(x[1], 16)); j += x[0].length; } else { s += ANSI_C[rest[j + 1]] ?? rest[j + 1]; j += 2; } } else s += rest[j++]; } out.push({ s, q: true }); i += j + 2; continue; }
      if (rest.startsWith('((')) { const e = bashMatch(raw, i + 1, '(', ')'); if (raw[e - 2] === ')') { val(String(await bashArith(T, raw.slice(i + 3, e - 2)))); i = e; continue; } }
      if (rest[0] === '(') { const e = bashMatch(raw, i + 1, '(', ')'); val(await bashCapture(T, raw.slice(i + 2, e - 1))); i = e; continue; }
      if (rest[0] === '{') {
        const e = bashMatch(raw, i + 1, '{', '}'), b = raw.slice(i + 2, e - 1);
        const l = b === '@' || b === '*' ? T.pos : (m = b.match(/^(!?)([A-Za-z_]\w*)\[[@*]\]$/)) ? (m[1] ? Object.keys(T.arr[m[2]] || {}) : T.arr[m[2]] || (T.env[m[2]] != null ? [T.env[m[2]]] : [])) : null;
        if (l) val(l.join(' '), l.map(String)); else val(await paramExpand(T, b));
        i = e; continue;
      }
      if ((m = rest.match(/^([A-Za-z_]\w*|\d|[?$#!@*-])/))) { if (m[1] === '@') val(T.pos.join(' '), T.pos.slice()); else val(await paramExpand(T, m[1])); i += 1 + m[1].length; continue; }
    }
    lit += ch; i++;
  }
  flush();
  return out;
}
async function bashStr(T, raw) { // no word splitting, no file names
  let r = raw; if (/^~($|\/|[A-Za-z])/.test(r)) r = expandTilde(r.split('/')[0], T.user) + (r.includes('/') ? r.slice(r.indexOf('/')) : '');
  return (await bashParts(T, r)).map(p => p.s).join('');
}
async function bashWord(T, raw) {
  const res = [];
  if (raw.startsWith('<(')) { // process substitution: the output is offered as a file
    const p = `/tmp/sh-np.${randInt(100000, 999999)}`, txt = await bashCapture(T, raw.slice(2, -1));
    fsWrite(p, txt === '' ? '' : txt + '\n', T.tok(), { mode: 0o600 }); (T.npFiles = T.npFiles || []).push(p); return [p];
  }
  for (let w of braceExpand(raw)) {
    if (/^~($|\/|[A-Za-z])/.test(w)) w = expandTilde(w.split('/')[0], T.user) + (w.includes('/') ? w.slice(w.indexOf('/')) : '');
    const fields = []; let cur = null;
    const add = (s, p) => { cur = cur || { s: '', p: '' }; cur.s += s; cur.p += p; };
    const end = () => { if (cur) fields.push(cur); cur = null; };
    for (const p of await bashParts(T, w)) {
      if (p.list) { p.list.forEach((x, i) => { if (i) end(); if (p.q || x) add(x, globEsc(x)); }); continue; }
      if (p.q) add(p.s, globEsc(p.s));
      else if (!p.exp) add(p.s, p.s);
      else {
        const bits = p.s.split(/[ \t\n]+/);
        bits.forEach((b, i) => { if (i) end(); if (b) add(b, b); });
      }
    }
    end();
    for (const f of fields) {
      if (hasGlob(f.p)) { const g = bashGlob(T, f.p); if (g.length) { res.push(...g); continue; } }
      res.push(f.s);
    }
  }
  return res;
}

// ---------- arithmetic: $(( )) and (( )) ----------
async function bashArith(T, src) {
  const text = (await bashParts(T, src, true)).map(p => p.s).join('');
  const tk = text.match(/0[xX][0-9a-fA-F]+|\d+#\w+|\d+|[A-Za-z_]\w*|<<=|>>=|\*\*|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||[-+*/%&|^]=|[-+*/%<>=!~&|^?:(),[\]]/g) || [];
  let i = 0;
  const bad = () => { throw new Error(`bash: ${text.trim()}: syntax error: operand expected`); };
  const num = v => { if (v == null || v === '') return 0; if (/^-?\d+$/.test(v)) return /^-?0\d/.test(v) ? parseInt(v, 8) : +v; if (/^0x/i.test(v)) return parseInt(v, 16); if (/^[A-Za-z_]\w*$/.test(v)) return num(bashGet(T, v)); return 0; };
  const get = r => r.idx === undefined ? num(bashGet(T, r.name)) : num((T.arr[r.name] || [])[r.idx]);
  const put = (r, v) => { if (r.idx === undefined) bashSet(T, r.name, String(v)); else (T.arr[r.name] = T.arr[r.name] || [])[r.idx] = String(v); return v; };
  const div = (a, b, m) => { if (!b) throw new Error(`bash: ${text.trim()}: division by 0 (error token is "${b}")`); return m ? a % b : Math.trunc(a / b); };
  const OPS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%'], ['**']];
  const ap = (o, a, b) => { switch (o) { case '||': return +(!!a || !!b); case '&&': return +(!!a && !!b); case '|': return a | b; case '^': return a ^ b; case '&': return a & b; case '==': return +(a === b); case '!=': return +(a !== b); case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b); case '<<': return a << b; case '>>': return a >> b; case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return div(a, b); case '%': return div(a, b, 1); case '**': return a ** b; } };
  const prim = () => {
    const t = tk[i++];
    if (t === undefined) bad();
    if (t === '(') { const v = expr(); if (tk[i++] !== ')') bad(); return v; }
    if (t === '-') return -prim(); if (t === '+') return prim(); if (t === '!') return +!prim(); if (t === '~') return ~prim();
    if (t === '++' || t === '--') { const r = ref(tk[i++]); return put(r, get(r) + (t === '++' ? 1 : -1)); }
    if (/^\d+#/.test(t)) return parseInt(t.split('#')[1], +t.split('#')[0]);
    if (/^\d/.test(t)) return num(t);
    if (!/^[A-Za-z_]/.test(t)) bad();
    const r = ref(t);
    if (tk[i] === '++' || tk[i] === '--') { const v = get(r); put(r, v + (tk[i++] === '++' ? 1 : -1)); return v; }
    if (tk[i] === '=') { i++; return put(r, tern()); }
    if (/^([-+*/%&|^]|<<|>>)=$/.test(tk[i] || '')) { const o = tk[i++].slice(0, -1); return put(r, ap(o, get(r), tern())); }
    return get(r);
  };
  const ref = t => { if (!t || !/^[A-Za-z_]/.test(t)) bad(); const r = { name: t }; if (tk[i] === '[') { i++; r.idx = expr(); if (tk[i++] !== ']') bad(); } return r; };
  const bin = l => { if (l === OPS.length) return prim(); let a = bin(l + 1); while (OPS[l].includes(tk[i])) { const o = tk[i++]; a = ap(o, a, bin(o === '**' ? l : l + 1)); } return a; };
  const tern = () => { const c = bin(0); if (tk[i] !== '?') return c; i++; const a = tern(); if (tk[i++] !== ':') bad(); const b = tern(); return c ? a : b; };
  const expr = () => { let v = tern(); while (tk[i] === ',') { i++; v = tern(); } return v; };
  if (!tk.length) return 0;
  const v = expr(); if (i < tk.length) bad();
  return v;
}

// ---------- test, [ ] and [[ ]] ----------
function bashTest(T, a, dbl) {
  let i = 0;
  const node = p => getNode(normPath(p, T.cwd, T.user));
  const un = (o, x) => {
    if (o === '-z') return x === ''; if (o === '-n') return x !== '';
    if (o === '-v') return bashGet(T, x) != null;
    if (o === '-t') return true;
    if (o === '-L' || o === '-h') { const n = getNode(normPath(x, T.cwd, T.user), false); return !!n && n.t === 'l'; }
    const n = x === '' ? null : node(x); if (!n) return false;
    switch (o) { case '-e': case '-a': return true; case '-f': return n.t === 'f'; case '-d': return n.t === 'd'; case '-s': return n.t === 'd' || fileSize(n) > 0; case '-r': return canAccess(n, T.tok(), 4); case '-w': return canAccess(n, T.tok(), 2); case '-x': return canAccess(n, T.tok(), 1); case '-u': return !!(n.mode & 0o4000); case '-g': return !!(n.mode & 0o2000); case '-k': return !!(n.mode & 0o1000); case '-O': return n.uid === T.tok().uid; case '-b': return n.dev === 'blk'; case '-c': return n.dev === 'chr'; }
    return false;
  };
  const int = x => { if (!/^\s*[-+]?\d+\s*$/.test(x)) { if (dbl) return 0; throw new Error(`bash: [: ${x}: integer expression expected`); } return +x; };
  const BIN = { '=': 1, '==': 1, '!=': 1, '<': 1, '>': 1, '=~': 1, '-eq': 1, '-ne': 1, '-lt': 1, '-le': 1, '-gt': 1, '-ge': 1, '-nt': 1, '-ot': 1, '-ef': 1 };
  const bi = (x, o, y) => {
    const yp = y.p !== undefined ? y.p : globEsc(y), ys = y.s !== undefined ? y.s : y;
    switch (o) {
      case '=': case '==': return dbl ? globRe(yp).test(x) : x === ys; case '!=': return dbl ? !globRe(yp).test(x) : x !== ys;
      case '<': return x < ys; case '>': return x > ys;
      case '=~': { const m = x.match(new RegExp(ys)); if (m) T.arr.BASH_REMATCH = Array.from(m, z => z || ''); return !!m; }
      case '-eq': return int(x) === int(ys); case '-ne': return int(x) !== int(ys); case '-lt': return int(x) < int(ys); case '-le': return int(x) <= int(ys); case '-gt': return int(x) > int(ys); case '-ge': return int(x) >= int(ys);
      case '-nt': return ((node(x) || {}).mt || 0) > ((node(ys) || {}).mt || 0); case '-ot': return ((node(x) || {}).mt || 0) < ((node(ys) || {}).mt || 0); case '-ef': return node(x) === node(ys);
    }
  };
  const S = x => x === undefined ? undefined : x.s !== undefined ? x.s : x.op !== undefined ? x.op : x;
  const isOp = (x, o) => x !== undefined && (dbl ? x.op === o : x === o);
  const prim = () => {
    if (a[i] === undefined) return false;
    if (S(a[i]) === '!' && a[i + 1] !== undefined) { i++; return !prim(); }
    if (isOp(a[i], '(')) { i++; const v = or(); if (!isOp(a[i], ')')) throw new Error("bash: test: `)' expected"); i++; return v; }
    if (a[i + 1] !== undefined && BIN[S(a[i + 1])] && a[i + 2] !== undefined) { const v = bi(S(a[i]), S(a[i + 1]), a[i + 2]); i += 3; return v; }
    if (/^-[a-zA-Z]$/.test(S(a[i])) && a[i + 1] !== undefined && !isOp(a[i + 1], dbl ? '&&' : '-a') && !isOp(a[i + 1], dbl ? '||' : '-o')) { const v = un(S(a[i]), S(a[i + 1])); i += 2; return v; }
    return S(a[i++]) !== '';
  };
  const and = () => { let v = prim(); while (isOp(a[i], dbl ? '&&' : '-a')) { i++; const w = prim(); v = v && w; } return v; };
  const or = () => { let v = and(); while (isOp(a[i], dbl ? '||' : '-o')) { i++; const w = and(); v = v || w; } return v; };
  const v = or();
  if (i < a.length) throw new Error(`bash: ${dbl ? '[[' : '['}: too many arguments`);
  return v;
}

// ---------- input / output ----------
function termSink(T, cls) { return { term: true, write(s, nonl) { T.print(s, cls, nonl); } }; }
function bufSink() {
  return { lines: [], open: false, write(s, nonl) { const p = String(s).split('\n'); if (this.open) this.lines[this.lines.length - 1] += p.shift(); this.lines.push(...p); this.open = !!nonl; } };
}
const nullSink = { write() {} };
function mkIo(T, out, errs) {
  return {
    out, errs, tty: !!out.term, lines: out.lines || [],
    print: (s, nonl) => out.write(s == null ? '' : s, nonl),
    err: (s, nonl) => errs.write(s, nonl),
    sleep: ms => new Promise(res => {
      if (T.cancel || T.closed) return res(false);
      const wakers = (T._wakers = T._wakers || []);
      const done = ok => { clearTimeout(tid); const k = wakers.indexOf(wake); if (k >= 0) wakers.splice(k, 1); res(ok); };
      const wake = () => done(false);
      const tid = setTimeout(() => done(!T.cancel && !T.closed), ms);
      wakers.push(wake);
    }),
    get cancelled() { return T.cancel || T.closed; },
  };
}
const makeBashIo = (T, capture) => mkIo(T, capture ? bufSink() : termSink(T), capture ? bufSink() : termSink(T, 'err'));

function fileSink(T, name, append) {
  if (name === '/dev/null') return nullSink;
  const path = normPath(name, T.cwd, T.user), w = walk(path);
  if (w) {
    if (w.node.t === 'd') throw new Error(`bash: ${name}: Is a directory`);
    if (!canAccess(w.node, T.tok(), 2)) throw new Error(`bash: ${name}: Permission denied`);
  } else {
    const p = walk(parentPath(path));
    if (!p) throw new Error(`bash: ${name}: No such file or directory`);
    if (p.virt || !canAccess(p.node, T.tok(), 3)) throw new Error(`bash: ${name}: Permission denied`);
  }
  if (w && !append && !w.node.ro && !w.virt) { w.node.text = ''; w.node.s = 0; }
  const b = bufSink();
  b.commit = () => {
    const txt = b.lines.length ? b.lines.join('\n') + (b.open ? '' : '\n') : '';
    b.lines.length = 0; b.open = false;
    const fresh = !getNode(path);
    try { if (append) { if (txt || fresh) fsAppend(path, txt, T.tok()); } else fsWrite(path, txt, T.tok()); append = true; }
    catch (e) { throw new Error(`bash: ${e.message}`); }
    if (fresh) { const n = getNode(path); if (n) n.mode = 0o666 & ~(T.mask ?? 0o022); }
  };
  return b;
}
async function withRedirs(T, redirs, io, stdin, fn) {
  if (!redirs || !redirs.length) return fn(io, stdin);
  let out = io.out, errs = io.errs; const files = [];
  try {
    for (const r of redirs) {
      if (r.body) { const txt = r.quoted ? r.body.join('\n') : (await bashParts(T, r.body.join('\n').replace(/"/g, '\\"'), true)).map(p => p.s).join(''); stdin = r.body.length ? txt.split('\n') : []; continue; }
      const t = (await bashWord(T, r.w));
      if (t.length !== 1) { if (r.op === '<<<') { stdin = (await bashStr(T, r.w)).split('\n'); continue; } throw new Error(`bash: ${r.w}: ambiguous redirect`); }
      const f = t[0];
      if (r.op === '<<<') { stdin = f.split('\n'); continue; }
      if (r.op === '<') {
        try { const txt = fsRead(normPath(f, T.cwd, T.user), T.tok()); stdin = txt === '' ? [] : txt.replace(/\n$/, '').split('\n'); }
        catch (e) { throw new Error(`bash: ${f}: ${e.message.split(': ').pop()}`); }
        continue;
      }
      if (r.op === '>&' && /^[12]$/.test(f)) { const src = f === '1' ? out : errs; if ((r.fd ?? 1) === 2) errs = src; else out = src; continue; }
      const sink = fileSink(T, f, r.op.endsWith('>>')); if (sink.commit) files.push(sink);
      if (r.op.startsWith('&') || r.op === '>&') { out = sink; errs = sink; } else if ((r.fd ?? 1) === 2) errs = sink; else out = sink;
    }
  } catch (e) { if (e instanceof BashFlow) throw e; io.err(e.message); T.lastExit = 1; return; }
  try { await fn(mkIo(T, out, errs), stdin); }
  finally { for (const f of files) try { f.commit(); } catch (e) { io.err(e.message); T.lastExit = 1; } }
}

// ---------- execution ----------
async function runList(T, list, io, stdin) {
  for (const it of list.items) {
    if (T.cancel || T.closed) return;
    if (it.bg) { startJob(T, it, io); continue; }
    await runNode(T, it.node, io, stdin);
    if (T.sho.e && T.lastExit !== 0 && !T.noErr && it.node.t !== 'andor' && !(it.node.t === 'pipe' && it.node.neg)) throw new BashFlow('exit', T.lastExit);
  }
}
async function cond(T, list, io, stdin) { const o = T.noErr; T.noErr = true; try { await runList(T, list, io, stdin); } finally { T.noErr = o; } return T.lastExit === 0; }
async function loopBody(T, body, io, stdin) { // returns true to leave the loop
  try { await runList(T, body, io, stdin); }
  catch (e) { if (!(e instanceof BashFlow) || (e.kind !== 'break' && e.kind !== 'continue')) throw e; if (e.n > 1) throw new BashFlow(e.kind, e.n - 1); return e.kind === 'break'; }
  return false;
}
let loopTicks = 0;
const breathe = async T => { if (++loopTicks % 200 === 0) await new Promise(r => setTimeout(r, 0)); return !(T.cancel || T.closed); };

async function runNode(T, n, io, stdin) {
  switch (n.t) {
    case 'list': return runList(T, n, io, stdin);
    case 'andor': {
      const o = T.noErr; T.noErr = true;
      try {
        await runNode(T, n.first, io, stdin);
        for (const r of n.rest) { if (T.cancel || T.closed) return; if ((r.op === '&&') === (T.lastExit === 0)) await runNode(T, r.node, io, stdin); }
      } finally { T.noErr = o; }
      return;
    }
    case 'pipe': {
      const t0 = performance.now();
      if (n.cmds.length === 1) await runCommand(T, n.cmds[0], io, stdin);
      else await runStages(T, n, 0, io, stdin);
      if (n.neg) T.lastExit = T.lastExit === 0 ? 1 : 0;
      if (n.timed) { const s = (performance.now() - t0) / 1000; io.err(`\nreal\t${Math.floor(s / 60)}m${(s % 60).toFixed(3)}s\nuser\t0m0.00${randInt(1, 9)}s\nsys\t0m0.00${randInt(1, 9)}s`); }
      return;
    }
    default: return runCommand(T, n, io, stdin);
  }
}
const LIVE_CMD = /^(sudo\s+)?(tail\s+.*-\w*[fF]|ping\s+(?!.*-c)|journalctl\s+.*-\w*f|tcpdump\s+(?!.*-c)|dmesg\s+.*-\w*w)/;
async function runStages(T, n, from, io, stdin) {
  let inp = stdin, rc = 0, bad = 0;
  for (let i = from; i < n.cmds.length; i++) {
    const last = i === n.cmds.length - 1, S = subShell(T), c = n.cmds[i];
    let sink = io.out, chain = Promise.resolve();
    if (!last) {
      sink = bufSink();
      if (c.t === 'cmd' && LIVE_CMD.test(c.words.join(' ') + ' ')) sink = { lines: [], write(s) { const l = String(s).split('\n'); chain = chain.then(() => runStages(T, n, i + 1, io, l)).catch(() => {}); }, live: true };
    }
    try { await runCommand(S, c, mkIo(S, sink, !last && n.both[i] ? sink : io.errs), inp); }
    catch (e) { if (!(e instanceof BashFlow) || e.kind !== 'exit') throw e; S.lastExit = e.n; }
    rc = S.lastExit; if (rc) bad = rc;
    if (sink.live) { await chain; T.lastExit = rc; return; }
    if (T.cancel || T.closed) { T.lastExit = 130; return; }
    inp = last ? null : sink.lines;
  }
  T.lastExit = T.sho.pipefail ? bad : rc;
}
function startJob(T, it, io) {
  const S = subShell(T), J = { id: (T.jobs.length ? T.jobs[T.jobs.length - 1].id : 0) + 1, src: it.src, state: 'Running', pid: newPid() };
  let cancel = false; S._wakers = [];
  Object.defineProperty(S, 'cancel', { get: () => cancel, set: v => { cancel = v; }, configurable: true });
  S.job = J;
  J.stop = () => { cancel = true; J.state = 'Terminated'; for (const w of S._wakers.splice(0)) w(); };
  J.done = runNode(S, it.node, mkIo(S, io.out, io.errs), []).catch(() => {}).then(() => { if (J.state === 'Running') J.state = S.lastExit ? `Exit ${S.lastExit}` : 'Done'; });
  T.jobs.push(J); T.lastBg = J.pid; T.lastExit = 0;
  if (!T.sub && !T.script) io.print(`[${J.id}] ${J.pid}`);
}
async function runCommand(T, c, io, stdin) {
  if (T.cancel || T.closed) return;
  switch (c.t) {
    case 'cmd': return runSimple(T, c, io, stdin);
    case 'func': T.fn[c.name] = c.body; T.lastExit = 0; return;
    case 'pipe': case 'andor': case 'list': return runNode(T, c, io, stdin);
  }
  return withRedirs(T, c.redirs, io, stdin, async (o, inp) => {
    switch (c.t) {
      case 'group': return runList(T, c.body, o, inp);
      case 'sub': { const S = subShell(T); try { await runList(S, c.body, mkIo(S, o.out, o.errs), inp); } catch (e) { if (!(e instanceof BashFlow) || e.kind !== 'exit') throw e; S.lastExit = e.n; } T.lastExit = S.lastExit; return; }
      case 'arith': try { T.lastExit = (await bashArith(T, c.expr)) ? 0 : 1; } catch (e) { o.err(e.message); T.lastExit = 1; } return;
      case 'dbl': {
        const a = [];
        for (const w of c.words) {
          if (w.op) { a.push(w); continue; }
          let s = '', p = ''; for (const x of await bashParts(T, w)) { s += x.s; p += x.q ? globEsc(x.s) : x.s; }
          a.push({ s, p });
        }
        try { T.lastExit = bashTest(T, a, true) ? 0 : 1; } catch (e) { o.err(e.message); T.lastExit = 2; }
        return;
      }
      case 'if':
        for (const k of c.clauses) if (await cond(T, k.cond, o, inp)) { T.lastExit = 0; return runList(T, k.body, o, inp); }
        T.lastExit = 0; if (c.els) return runList(T, c.els, o, inp); return;
      case 'while': {
        let rc = 0;
        while (await breathe(T) && (await cond(T, c.cond, o, inp)) !== c.until) { T.lastExit = 0; if (await loopBody(T, c.body, o, inp)) { rc = 0; break; } rc = T.lastExit; }
        T.lastExit = rc; return;
      }
      case 'for': {
        const l = []; if (c.words) for (const w of c.words) l.push(...await bashWord(T, w)); else l.push(...T.pos);
        T.lastExit = 0;
        for (const v of l) { if (!(await breathe(T))) return; bashSet(T, c.name, v); if (await loopBody(T, c.body, o, inp)) break; }
        return;
      }
      case 'cfor': {
        await bashArith(T, c.init); T.lastExit = 0;
        while (await breathe(T) && (c.cond.trim() === '' || await bashArith(T, c.cond))) { if (await loopBody(T, c.body, o, inp)) break; await bashArith(T, c.step); }
        return;
      }
      case 'case': {
        const v = await bashStr(T, c.word); T.lastExit = 0;
        for (const k of c.items) for (const w of k.pats) { let p = ''; for (const x of await bashParts(T, w)) p += x.q ? globEsc(x.s) : x.s; if (globRe(p).test(v)) return runList(T, k.body, o, inp); }
        return;
      }
    }
  });
}
async function assign(T, raw) {
  const m = raw.match(/^([A-Za-z_]\w*)(?:\[([^\]]+)\])?(\+?)=([^]*)$/), [, k, idx, plus, val] = m;
  if (idx === undefined && val[0] === '(' && val.endsWith(')')) {
    const p = new BashParser(val.slice(1, -1)), l = plus ? (T.arr[k] || []).slice() : [];
    for (;;) { p.nls(); const w = p.word(); if (!w) break; l.push(...await bashWord(T, w)); }
    T.arr[k] = l; delete T.env[k]; return;
  }
  const v = await bashStr(T, val);
  if (idx !== undefined) { const i = await bashArith(T, idx); T.arr[k] = T.arr[k] || []; T.arr[k][i] = (plus ? T.arr[k][i] || '' : '') + v; return; }
  bashSet(T, k, plus ? (bashGet(T, k) || '') + v : v);
}
async function runSimple(T, c, io, stdin) {
  let words = c.words; const seen = new Set();
  while (words.length && !T.script && Object.hasOwn(T.aliases, words[0]) && !seen.has(words[0])) {
    seen.add(words[0]);
    const p = new BashParser(T.aliases[words[0]]), al = []; for (;;) { p.ws(); const w = p.word(); if (!w) break; al.push(w); }
    if (p.i < p.s.length) { // alias with operators: run it as text
      const l = parseBash(T.aliases[words[0]] + ' ' + words.slice(1).join(' ')); T.script = true; try { await runList(T, l, io, stdin); } finally { T.script = false; } return;
    }
    words = al.concat(words.slice(1));
  }
  const argv = [];
  try { for (const w of words) argv.push(...await bashWord(T, w)); }
  catch (e) { if (e instanceof BashFlow) throw e; io.err(e.message); T.lastExit = 1; if (T.sho.u || T.script) throw new BashFlow('exit', 1); return; }
  if (T.sho.x) io.err('+ ' + [...c.assigns, ...argv.map(x => /^[\w@%+=:,./-]+$/.test(x) ? x : `'${x}'`)].join(' '));
  if (!argv.length) {
    T.lastExit = 0;
    try { for (const a of c.assigns) await assign(T, a); } catch (e) { if (e instanceof BashFlow) throw e; io.err(e.message); T.lastExit = 1; }
    if (c.redirs.length) await withRedirs(T, c.redirs, io, stdin, () => {});
    return;
  }
  const keep = [];
  for (const a of c.assigns) { // VAR=x command: the value is only for this command
    const k = a.split(/\+?=|\[/)[0]; keep.push([k, T.env[k], T.priv.has(k)]);
    await assign(T, a); T.priv.delete(k);
  }
  try { await withRedirs(T, c.redirs, io, stdin, (o, inp) => runArgv(T, argv, o, inp)); }
  finally { for (const [k, v, p] of keep.reverse()) { if (v === undefined) delete T.env[k]; else T.env[k] = v; if (p) T.priv.add(k); } }
}

const BASH_BUILTINS = {};
// Package that brings a command, when it is not installed
const pkgOf = cmd => PKG_CATALOG.find(p => !ST.pkgs[p.name] && p.bin && (baseName(p.bin) === cmd || (p.name === 'net-tools' && ['ifconfig', 'route', 'arp'].includes(cmd))));
async function runArgv(T, argv, io, stdin) {
  shellState(T);
  const cmd = argv[0], args = argv.slice(1);
  const run = async f => { const rc = await f(T, args, io, stdin); T.lastExit = rc === undefined ? 0 : rc; };
  if (T.fn[cmd]) {
    const keep = { pos: T.pos, loc: T.loc }; T.pos = args; T.loc = {}; T.depth = (T.depth || 0) + 1;
    if (T.depth > 200) { T.depth = 0; io.err(`bash: ${cmd}: maximum function nesting level exceeded (200)`); T.lastExit = 1; return; }
    try { await runCommand(T, T.fn[cmd], io, stdin); }
    catch (e) { if (!(e instanceof BashFlow) || e.kind !== 'return') throw e; T.lastExit = e.n; }
    finally { for (const [k, v] of Object.entries(T.loc)) { if (v === undefined) delete T.env[k]; else T.env[k] = v; } T.pos = keep.pos; T.loc = keep.loc; T.depth--; }
    return;
  }
  if (BASH_BUILTINS[cmd]) return run(BASH_BUILTINS[cmd]);
  if (Object.hasOwn(CMDS, cmd) && !cmd.includes('/')) {
    const bin = ['/usr/bin/' + cmd, '/usr/sbin/' + cmd].find(p => getNode(p));
    if (!pkgOf(cmd)) {
      if (bin && typeof auditLogExec === 'function') auditLogExec({ pid: newPid(), ppid: T.pid || 1, user: T.user, name: cmd, path: bin, cmd: [bin, ...args].join(' ') });
      if (args.length === 1 && args[0] === '--help') { const d = [...BIN_LIST, ...SBIN_LIST].find(x => x[0] === cmd); io.print(`Usage: ${cmd} [OPTION]...\n${d ? d[2] : ''}\nSee also: man ${cmd}`); T.lastExit = 0; return; }
      return run(CMDS[cmd]);
    }
  }
  if (cmd.includes('/')) {
    const abs = normPath(cmd, T.cwd, T.user), n = getNode(abs);
    if (!n) { io.err(`bash: ${cmd}: No such file or directory`); T.lastExit = 127; return; }
    if (n.t === 'd') { io.err(`bash: ${cmd}: Is a directory`); T.lastExit = 126; return; }
    if (!canAccess(n, T.tok(), 1) || !(n.mode & 0o111)) { io.err(`bash: ${cmd}: Permission denied`); T.lastExit = 126; return; }
    if (n.bin && CMDS[baseName(abs)]) return run(CMDS[baseName(abs)]);
    if (n.text != null) return runScript(T, abs, cmd, args, io, stdin);
    io.err(`bash: ${cmd}: cannot execute binary file: Exec format error`); T.lastExit = 126; return;
  }
  const own = (T.env.PATH || '').split(':').map(d => d + '/' + cmd).find(p => { const n = getNode(p); return n && n.t === 'f' && !n.bin && (n.mode & 0o111); });
  if (own) return runScript(T, own, own, args, io, stdin);
  const pkg = pkgOf(cmd);
  io.err(pkg ? `Command '${cmd}' not found, but can be installed with:\nsudo apt install ${pkg.name}` : `${cmd}: command not found`);
  T.lastExit = 127;
}
async function runScript(T, abs, arg0, args, io, stdin) {
  let src;
  try { src = fsRead(abs, T.tok()); } catch (e) { io.err(`bash: ${arg0}: Permission denied`); T.lastExit = 126; return; }
  if (/^#!.*python/.test(src)) { T.lastExit = await runPython(T, src, io, args) || 0; return; }
  const p = spawnProc({ name: baseName(abs), path: abs, cmd: `/bin/bash ${abs}${args.length ? ' ' + args.join(' ') : ''}`, user: T.user, ppid: T.pid || 1, tty: T.tty, kind: 'bg' });
  p.onKill = () => { T.cancel = true; for (const w of (T._wakers || []).splice(0)) w(); };
  const S = subShell(T); Object.assign(S, { pos: args, arg0, script: true, aliases: {}, sho: {}, jobs: [], pid: p.pid });
  try { await bashSource(S, src, mkIo(S, io.out, io.errs), stdin, arg0); } finally { p.onKill = null; killProc(p.pid, 15); }
  T.lastExit = S.lastExit;
}
// Runs text in T. Problems of the text itself are reported like bash does it.
async function bashSource(T, src, io, stdin, name) {
  let l;
  try { l = parseBash(src.replace(/\r\n/g, '\n').replace(/\n*$/, '\n')); }
  catch (e) { io.err(e instanceof BashIncomplete ? `${name}: syntax error: unexpected end of file` : e instanceof BashSyntax ? `${name}: syntax error near unexpected token \`${e.message}'` : e.message); T.lastExit = 2; return; }
  try { await runList(T, l, io, stdin); }
  catch (e) { if (e instanceof BashFlow) { if (e.kind === 'exit') { T.lastExit = e.n; if (!T.script && !T.sub) throw e; } else if (e.kind === 'return') T.lastExit = e.n; } else { io.err(e.message); T.lastExit = 1; } }
}
// Kept for callers that run one simple command given as text (systemd units, tests).
async function execSimpleCmd(T, raw, io, stdin) { const l = parseBash(raw); if (l.items.length) await runNode(shellState(T), l.items[0].node, io, stdin); }

async function runBashLine(T, rawLine, opts = {}) {
  shellState(T);
  let line = String(rawLine || '').trim();
  if (!line) return;
  // history: !!  !n  !-n  !text
  if (!opts.noHist && /(^|\s)!(!|-?\d+|[A-Za-z])/.test(line) && !/'[^']*![^']*'/.test(line)) {
    let miss = null;
    const nl = line.replace(/(^|\s)!(!|-?\d+|[A-Za-z][\w./-]*)/g, (all, sp, k) => {
      const hit = k === '!' ? T.hist[T.hist.length - 1] : /^-/.test(k) ? T.hist[T.hist.length + +k] : /^\d/.test(k) ? T.hist[+k - 1] : T.hist.slice().reverse().find(x => x.startsWith(k));
      if (hit === undefined) { miss = '!' + k; return all; } return sp + hit;
    });
    if (miss) { T.print(`bash: ${miss}: event not found`, 'err'); T.lastExit = 1; return; }
    if (nl !== line) { line = nl; T.print(line); }
  }
  if (!opts.noHist && !String(rawLine).startsWith(' ')) {
    if (T.hist[T.hist.length - 1] !== line) T.hist.push(line);
    T.hi = T.hist.length;
    try { const u = userByName(T.user); if (u && getNode(u.home)) fsWrite(u.home + '/.bash_history', T.hist.slice(-500).join('\n') + '\n', T.tok()); } catch (e) {}
  }
  let l;
  try { l = parseBash(line); }
  catch (e) {
    T.print(e instanceof BashIncomplete ? 'bash: syntax error: unexpected end of file' : e instanceof BashSyntax ? `bash: syntax error near unexpected token \`${e.message}'` : String(e.message || e), 'err');
    T.lastExit = 2; return;
  }
  try { await runList(T, l, mkIo(T, termSink(T), termSink(T, 'err')), null); }
  catch (e) {
    if (!(e instanceof BashFlow)) { T.print(String(e.message || e), 'err'); T.lastExit = 1; }
    else if (e.kind === 'exit') {
      T.lastExit = e.n;
      const p = T.shells.pop();
      if (p) { Object.assign(T, p); T.print('exit'); } else { T.closed = true; T.exit(); }
    } else if (e.kind === 'return') T.print("bash: return: can only `return' from a function or sourced script", 'err');
  }
  for (const p of (T.npFiles || []).splice(0)) try { fsRm(p, makeToken('root', true)); } catch (e) {}
  for (const j of T.jobs.filter(x => x.state !== 'Running')) T.print(`[${j.id}]+  ${j.state.padEnd(23)} ${j.src}`);
  T.jobs = T.jobs.filter(x => x.state === 'Running');
}
function pushShell(T) { T.shells.push({ user: T.user, root: T.root, cwd: T.cwd, env: { ...T.env }, sudoUntil: T.sudoUntil }); }

// ---------- shell builtins ----------
const B_ = BASH_BUILTINS;
B_[':'] = () => 0;
B_['['] = (T, a, io) => { if (a[a.length - 1] !== ']') { io.err("bash: [: missing `]'"); return 2; } return B_.test(T, a.slice(0, -1), io); };
B_.test = (T, a, io) => { try { return bashTest(T, a) ? 0 : 1; } catch (e) { io.err(e.message); return 2; } };
B_.exit = (T, a) => { throw new BashFlow('exit', a[0] === undefined ? T.lastExit : (+a[0] || 0) & 255); };
B_.logout = B_.exit;
B_.return = (T, a) => { throw new BashFlow('return', a[0] === undefined ? T.lastExit : +a[0] || 0); };
B_.break = (T, a) => { throw new BashFlow('break', +(a[0] || 1)); };
B_.continue = (T, a) => { throw new BashFlow('continue', +(a[0] || 1)); };
B_.shift = (T, a) => { T.pos.splice(0, +(a[0] || 1)); };
B_.eval = async (T, a, io, stdin) => { await bashSource(T, a.join(' '), io, stdin, 'bash: eval'); return T.lastExit; };
B_.source = async (T, a, io, stdin) => {
  if (!a[0]) { io.err('bash: source: filename argument required'); return 2; }
  let src; try { src = fsRead(normPath(a[0], T.cwd, T.user), T.tok()); } catch (e) { io.err(`bash: ${a[0]}: ${e.message.split(': ').pop()}`); return 1; }
  const keep = T.pos, sc = T.sub; if (a.length > 1) T.pos = a.slice(1);
  try { await bashSource(T, src, io, stdin, `bash: ${a[0]}`); } finally { T.pos = keep; T.sub = sc; }
  return T.lastExit;
};
B_['.'] = B_.source;
B_.set = (T, a, io) => {
  if (!a.length) { for (const k of Object.keys(T.env).sort()) io.print(`${k}=${/^[\w./:@-]*$/.test(T.env[k]) ? T.env[k] : `'${T.env[k]}'`}`); return; }
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--') { T.pos = a.slice(i + 1); return; }
    const on = a[i][0] === '-';
    if (/^[-+]o$/.test(a[i])) { T.sho[{ errexit: 'e', nounset: 'u', xtrace: 'x' }[a[i + 1]] || a[i + 1]] = on; i++; continue; }
    if (/^[-+]\w+$/.test(a[i])) { for (const f of a[i].slice(1)) if (f === 'o') { T.sho[{ errexit: 'e', nounset: 'u', xtrace: 'x' }[a[i + 1]] || a[i + 1]] = on; i++; break; } else T.sho[f] = on; continue; }
    T.pos = a.slice(i); return;
  }
};
const declVars = fn => async (T, a, io) => {
  for (const x of a) {
    if (/^[-+]/.test(x)) continue;
    const i = x.indexOf('='), k = i < 0 ? x.replace(/\+$/, '') : x.slice(0, i);
    if (!/^[A-Za-z_]\w*$/.test(k)) { io.err(`bash: export: \`${x}': not a valid identifier`); return 1; }
    fn(T, k, i < 0 ? undefined : x.slice(i + 1));
  }
};
B_.export = async (T, a, io) => { if (!a.length || a[0] === '-p') { for (const k of Object.keys(T.env).sort()) if (!T.priv.has(k)) io.print(`declare -x ${k}="${T.env[k]}"`); return 0; } return declVars((S, k, v) => { if (v !== undefined) S.env[k] = v; S.priv.delete(k); })(T, a, io); };
B_.local = declVars((T, k, v) => { if (T.loc && !(k in T.loc)) T.loc[k] = T.env[k]; T.env[k] = v === undefined ? '' : v; });
B_.declare = async (T, a, io) => { if (a.includes('-a') || a.includes('-A')) { for (const x of a) if (!x.startsWith('-')) T.arr[x.split('=')[0]] = T.arr[x.split('=')[0]] || []; return 0; } return declVars((S, k, v) => { if (v !== undefined) bashSet(S, k, v); if (a.includes('-x')) S.priv.delete(k); })(T, a, io); };
B_.typeset = B_.declare;
B_.readonly = declVars((T, k, v) => { if (v !== undefined) bashSet(T, k, v); (T.ro = T.ro || new Set()).add(k); });
B_.unset = (T, a) => { for (const k of a) { if (k === '-f' || k === '-v') continue; delete T.env[k]; delete T.arr[k]; delete T.fn[k]; T.priv.delete(k); } };
B_.let = async (T, a, io) => { let v = 0; try { for (const x of a) v = await bashArith(T, x); } catch (e) { io.err(e.message); return 1; } return v ? 0 : 1; };
B_.trap = () => 0; B_.ulimit = (T, a, io) => { io.print(a[0] === '-n' ? '1024' : 'unlimited'); }; B_.hash = () => 0; B_.shopt = () => 0; B_.bind = () => 0;
B_.umask = (T, a, io) => { if (!a.length) io.print((T.mask ?? 0o022).toString(8).padStart(4, '0')); else if (/^[0-7]{1,4}$/.test(a[0])) T.mask = parseInt(a[0], 8); else { io.err(`bash: umask: ${a[0]}: octal number out of range`); return 1; } };
B_.read = async (T, a, io, stdin) => {
  const { flags, opts, pos } = parseFlags(a, ['p', 't', 'n', 'd', 'a']);
  let line;
  if (stdin) { if (!stdin.length) { for (const k of pos) bashSet(T, k, ''); return 1; } line = stdin.shift(); }
  else if (T.askLine) { line = await T.askLine(opts.p || '', flags.has('s')); if (line == null) return 1; } else return 1;
  if (!flags.has('r')) line = line.replace(/\\(.)/g, '$1');
  if (opts.a) { T.arr[opts.a] = line.trim().split(/\s+/).filter(Boolean); return 0; }
  const names = pos.length ? pos : ['REPLY'], ifs = T.env.IFS;
  if (names.length === 1) { bashSet(T, names[0], ifs === '' ? line : ifs && ifs.trim() ? line : line.trim()); return 0; }
  let rest = ifs && ifs.trim() ? line : line.trim(); const sep = ifs && ifs.trim() ? new RegExp('[' + ifs.replace(/[\]\\^-]/g, '\\$&') + ']') : /\s+/;
  names.forEach((k, i) => { if (i === names.length - 1) { bashSet(T, k, rest); return; } const m = rest.match(sep); if (!m) { bashSet(T, k, rest); rest = ''; } else { bashSet(T, k, rest.slice(0, m.index)); rest = rest.slice(m.index + m[0].length); } });
  return 0;
};
B_.mapfile = (T, a, io, stdin) => { const n = a.filter(x => !x.startsWith('-'))[0] || 'MAPFILE'; T.arr[n] = (stdin || []).slice(); };
B_.readarray = B_.mapfile;
B_.jobs = (T, a, io) => { T.jobs.forEach((j, i) => io.print(`[${j.id}]${i === T.jobs.length - 1 ? '+' : '-'}  ${j.state.padEnd(23)} ${j.src} &`)); };
B_.wait = async T => { await Promise.all(T.jobs.map(j => j.done)); };
B_.fg = async (T, a, io) => {
  const j = a[0] ? T.jobs.find(x => x.id === +a[0].replace('%', '')) : T.jobs[T.jobs.length - 1];
  if (!j) { io.err('bash: fg: current: no such job'); return 1; }
  io.print(j.src); const w = T._wakers = T._wakers || [], stop = () => j.stop(); w.push(stop); await j.done; const k = w.indexOf(stop); if (k >= 0) w.splice(k, 1);
};
B_.bg = (T, a, io) => { const j = T.jobs[T.jobs.length - 1]; if (!j) { io.err('bash: bg: current: no such job'); return 1; } io.print(`[${j.id}]+ ${j.src} &`); };
B_.kill = (T, a, io) => {
  if (a[0] === '-l') { io.print(' 1) SIGHUP   2) SIGINT   3) SIGQUIT  9) SIGKILL 15) SIGTERM 18) SIGCONT 19) SIGSTOP'); return 0; }
  const rest = [];
  for (const x of a) { const j = T.jobs.find(k => x === '%' + k.id || x === String(k.pid)); if (j) j.stop(); else rest.push(x); }
  return rest.some(x => !x.startsWith('-')) ? CMDS.kill(T, rest, io) : 0;
};
B_.exec = async (T, a, io, stdin) => { if (!a.length) return 0; await runArgv(T, a, io, stdin); throw new BashFlow('exit', T.lastExit); };
B_.command = async (T, a, io, stdin) => { if (a[0] === '-v') { if (T.aliases[a[1]]) { io.print(`alias ${a[1]}='${T.aliases[a[1]]}'`); return 0; } if (T.fn[a[1]] || B_[a[1]]) { io.print(a[1]); return 0; } return CMDS.which(T, [a[1]], io); } const f = T.fn; T.fn = {}; try { await runArgv(T, a, io, stdin); } finally { T.fn = f; } return T.lastExit; };
B_.builtin = B_.command;
B_.type = (T, a, io) => {
  let rc = 0;
  for (const c of a.filter(x => !x.startsWith('-'))) {
    if (T.aliases[c]) io.print(`${c} is aliased to \`${T.aliases[c]}'`);
    else if (T.fn[c]) io.print(`${c} is a function`);
    else if (BASH_STOP.has(c) || ['if', 'for', 'while', 'case', 'function'].includes(c)) io.print(`${c} is a shell keyword`);
    else if (B_[c] || ['cd', 'pwd', 'echo', 'printf', 'alias', 'history', 'true', 'false'].includes(c)) io.print(`${c} is a shell builtin`);
    else { const p = ['/usr/sbin/' + c, '/usr/bin/' + c].find(x => getNode(x)); if (p) io.print(`${c} is ${p}`); else { io.err(`bash: type: ${c}: not found`); rc = 1; } }
  }
  return rc;
};

// ---------- sudo, su, bash ----------
CMDS.bash = async (T, a, io, stdin) => {
  if (a[0] === '--version') { io.print('GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)'); return 0; }
  const x = []; while (a[0] && /^-[a-z]+$/.test(a[0]) && !a[0].includes('c')) x.push(a.shift());
  if (a[0] && /^-\w*c$/.test(a[0])) {
    const S = subShell(T); Object.assign(S, { pos: a.slice(3), arg0: a[2] || 'bash', script: true, sho: {} });
    await bashSource(S, a[1] || '', mkIo(S, io.out, io.errs), stdin, 'bash: -c'); return S.lastExit;
  }
  if (a[0]) {
    const p = normPath(a[0], T.cwd, T.user), n = getNode(p);
    if (!n) { io.err(`bash: ${a[0]}: No such file or directory`); return 127; }
    if (n.t === 'd') { io.err(`bash: ${a[0]}: Is a directory`); return 126; }
    if (x.includes('-n')) { try { parseBash(fsRead(p, T.tok())); } catch (e) { io.err(`${a[0]}: syntax error ${e instanceof BashIncomplete ? ': unexpected end of file' : `near unexpected token \`${e.message}'`}`); return 2; } return 0; }
    if (x.includes('-x')) { const S = subShell(T); Object.assign(S, { pos: a.slice(1), arg0: a[0], script: true, sho: { x: true } }); await bashSource(S, fsRead(p, T.tok()), mkIo(S, io.out, io.errs), stdin, a[0]); return S.lastExit; }
    await runScript(T, p, a[0], a.slice(1), io, stdin); return T.lastExit;
  }
  if (stdin) { const S = subShell(T); S.script = true; await bashSource(S, stdin.join('\n'), mkIo(S, io.out, io.errs), [], 'bash'); return S.lastExit; }
  if (!T.sub) pushShell(T);
};
CMDS.sh = CMDS.bash;

function becomeUser(T, name) { const u = userByName(name); pushShell(T); T.user = u.name; T.root = u.uid === 0; T.env = { ...T.env, USER: u.name, LOGNAME: u.name, HOME: u.home }; T.sudoUntil = T.root ? Infinity : 0; return u; }
CMDS.sudo = async (T, a, io, stdin) => {
  shellState(T); a = a.slice();
  if (!a.length) { io.err('usage: sudo -h | -K | -k | -V\nusage: sudo -l\nusage: sudo [-i | -s] [-u user] [command [arg ...]]'); return 1; }
  if (a[0] === '-k' || a[0] === '-K') { T.sudoUntil = T.user === 'root' ? Infinity : 0; return 0; }
  if (a[0] === '-V') { io.print('Sudo version 1.9.15p5'); return 0; }
  let as = 'root', list = false, shell = false;
  for (; a[0] && a[0].startsWith('-'); a.shift()) {
    if (a[0] === '-u') { as = a[1]; a.shift(); } else if (a[0] === '-l') list = true; else if (a[0] === '-i' || a[0] === '-s') shell = a[0]; else if (a[0] === '--') { a.shift(); break; }
  }
  if (!userByName(as)) { io.err(`sudo: unknown user ${as}`); return 1; }
  if (!isSudoer(T.user) && !T.root) {
    addAuthLog('sudo', `${T.user} : user NOT in sudoers ; TTY=${T.tty} ; PWD=${T.cwd} ; COMMAND=${a.join(' ')}`, { prio: 4, unit: 'sudo' });
    io.err(`${T.user} is not in the sudoers file.\nThis incident has been reported to the administrator.`);
    return 1;
  }
  if (!T.root && Date.now() > T.sudoUntil && T.askPassword) {
    let ok = false;
    for (let i = 0; i < 3; i++) {
      const pw = await T.askPassword(`[sudo] password for ${T.user}: `);
      if (pw == null) return 1;
      const r = authenticate(T.user, pw, 'sudo', T.rhost || '');
      if (r.ok) { ok = true; T.sudoUntil = Date.now() + 900000; break; }
      if (i < 2) io.err('Sorry, try again.');
    }
    if (!ok) {
      const f = a[0] && ['/usr/bin/' + a[0], '/usr/sbin/' + a[0]].find(p => getNode(p));
      addAuthLog('sudo', `  ${T.user} : 3 incorrect password attempts ; TTY=${T.tty} ; PWD=${T.cwd} ; USER=${as} ; COMMAND=${[f || a[0] || '/bin/bash', ...a.slice(1)].join(' ')}`, { prio: 1, unit: 'sudo' });
      io.err('sudo: 3 incorrect password attempts'); return 1;
    }
  }
  if (list) { io.print(`Matching Defaults entries for ${T.user} on ${ST.hostname}:\n    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin\n\nUser ${T.user} may run the following commands on ${ST.hostname}:\n    (ALL : ALL) ALL`); return 0; }
  const real = a[0] && ['/usr/bin/' + a[0], '/usr/sbin/' + a[0]].find(p => getNode(p));
  const cmdTxt = a.length ? [real || a[0], ...a.slice(1)].join(' ') : '/bin/bash';
  addAuthLog('sudo', `  ${T.user} : TTY=${T.tty} ; PWD=${T.cwd} ; USER=${as} ; COMMAND=${cmdTxt}`, { unit: 'sudo' });
  addAuthLog('sudo', `pam_unix(sudo:session): session opened for user ${as}(uid=${userByName(as).uid}) by ${T.user}(uid=${T.tok().uid})`, { unit: 'sudo' });
  if (!a.length || (!T.sub && a.length === 1 && ['bash', 'sh'].includes(a[0]))) { const u = becomeUser(T, as); if (shell === '-i') T.cwd = u.home; return 0; }
  if (!T.sub && a[0] === 'su') { const keep = T.root; T.root = true; try { return await CMDS.su(T, a.slice(1), io); } finally { if (T.shells.length && !T.shells[T.shells.length - 1].fix) { T.shells[T.shells.length - 1].root = keep; T.shells[T.shells.length - 1].fix = 1; } } }
  const prev = { user: T.user, root: T.root, aliases: T.aliases }, u = userByName(as);
  T.user = u.name; T.root = u.uid === 0; T.aliases = {};
  try { await runArgv(T, a, io, stdin); }
  finally { Object.assign(T, prev); addAuthLog('sudo', `pam_unix(sudo:session): session closed for user ${as}`, { unit: 'sudo' }); }
  return T.lastExit;
};
CMDS.su = async (T, a, io) => {
  shellState(T);
  const login = a.includes('-') || a.includes('-l'), ci = a.indexOf('-c'), cmd = ci >= 0 ? a[ci + 1] : null;
  const target = a.filter((x, i) => !x.startsWith('-') && i !== ci + 1 - (ci < 0 ? -99 : 0))[0] || 'root';
  const u = userByName(target);
  if (!u) { io.err(`su: user ${target} does not exist or the user entry does not contain all the required fields`); return 1; }
  if (!T.root) {
    const pw = T.askPassword ? await T.askPassword('Password: ') : null;
    if (pw == null || !u.pw || pw !== u.pw) { addAuthLog('su', `FAILED SU (to ${target}) ${T.user} on ${T.tty}`, { prio: 4, unit: 'su' }); addLoginRecord(false, target, T.tty, ''); io.err('su: Authentication failure'); return 1; }
  }
  addAuthLog('su', `(to ${target}) ${T.user} on ${T.tty}`, { unit: 'su' });
  if (/nologin|false/.test(u.shell || '')) { io.print('This account is currently not available.'); return 1; }
  becomeUser(T, target); if (login) T.cwd = u.home;
  if (cmd) { await bashSource(Object.assign(T, { script: true }), cmd, io, null, 'bash'); T.script = false; Object.assign(T, T.shells.pop()); return T.lastExit; }
};
