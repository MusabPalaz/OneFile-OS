// ---------- small helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

// h('div', {class:'x', onclick:fn, style:{...}}, child, [children], 'text')
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly') el[k] = !!v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids, /\b(kv|perm-grid)\b/.test(el.className));
  return el;
}
function add(el, kids, wrap) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k, wrap);
    else if (k instanceof Node) el.appendChild(k);
    else el.appendChild(wrap ? h('span', null, String(k)) : document.createTextNode(String(k)));
  }
  return el;
}
const nativeAppend = Element.prototype.append;
Element.prototype.append = function (...a) { return nativeAppend.apply(this, a.flat(Infinity).filter(x => x != null && x !== false)); };
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad = (n, w = 2, c = '0') => String(n).padStart(w, c);
const fmtNum = n => Math.round(n).toLocaleString('en-US');
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const hex = (n, w = 0) => (n >>> 0).toString(16).padStart(w, '0');
const clone = o => JSON.parse(JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lc = s => String(s).toLowerCase();
const uniq = a => Array.from(new Set(a));
const DAY = 86400000;
function guid() {
  const r = () => hex(randInt(0, 0xffff), 4);
  return `${r()}${r()}-${r()}-${r()}-${r()}-${r()}${r()}${r()}`.toLowerCase();
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function fmtSize(b) {
  if (b == null) return '';
  if (b < 1024) return b + ' bytes';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; let v = b;
  do { v /= 1024; i++; } while (v >= 1024 && i < u.length - 1);
  return (v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).toString().replace(/\.0+$/, '') + ' ' + u[i];
}
function fmtSizeH(b) {
  if (b < 1024) return String(b);
  const u = ['K', 'M', 'G', 'T']; let i = -1; let v = b;
  do { v /= 1024; i++; } while (v >= 1024 && i < u.length - 1);
  return (v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')) + u[i];
}
const fmtKB = b => fmtNum(Math.max(1, Math.ceil(b / 1024))) + ' KB';

// event bus: topics 'logs', 'procs', 'fs', 'users', 'net', 'svc', 'cron', 'usb', 'cfg', 'pkgs', 'av', 'audit', 'ssh'
const bus = {
  m: {},
  on(t, f) { (this.m[t] = this.m[t] || []).push(f); return () => this.off(t, f); },
  off(t, f) { this.m[t] = (this.m[t] || []).filter(x => x !== f); },
  emit(t, d) { for (const f of (this.m[t] || []).slice()) { try { f(d); } catch (e) { console.error(e); } } }
};

// ---------- IANA timezones ----------
const TZS = [
  { id: 'UTC', disp: 'UTC (Coordinated Universal Time)', iana: 'UTC' },
  { id: 'Europe/London', disp: 'Europe/London (GMT/BST)', iana: 'Europe/London' },
  { id: 'Europe/Berlin', disp: 'Europe/Berlin (CET/CEST)', iana: 'Europe/Berlin' },
  { id: 'Europe/Paris', disp: 'Europe/Paris (CET/CEST)', iana: 'Europe/Paris' },
  { id: 'Europe/Athens', disp: 'Europe/Athens (EET/EEST)', iana: 'Europe/Athens' },
  { id: 'Europe/Istanbul', disp: 'Europe/Istanbul (TRT +03)', iana: 'Europe/Istanbul' },
  { id: 'Europe/Moscow', disp: 'Europe/Moscow (MSK +03)', iana: 'Europe/Moscow' },
  { id: 'Asia/Baku', disp: 'Asia/Baku (+04)', iana: 'Asia/Baku' },
  { id: 'Asia/Dubai', disp: 'Asia/Dubai (GST +04)', iana: 'Asia/Dubai' },
  { id: 'Asia/Kolkata', disp: 'Asia/Kolkata (IST +05:30)', iana: 'Asia/Kolkata' },
  { id: 'Asia/Tokyo', disp: 'Asia/Tokyo (JST +09)', iana: 'Asia/Tokyo' },
  { id: 'America/New_York', disp: 'America/New_York (EST/EDT)', iana: 'America/New_York' },
  { id: 'America/Chicago', disp: 'America/Chicago (CST/CDT)', iana: 'America/Chicago' },
  { id: 'America/Los_Angeles', disp: 'America/Los_Angeles (PST/PDT)', iana: 'America/Los_Angeles' },
];
const TZ_ALIAS = { 'Asia/Istanbul': 'Europe/Istanbul', 'Etc/UTC': 'UTC', 'Etc/GMT': 'UTC', 'Asia/Calcutta': 'Asia/Kolkata' };
function tzById(id) { return TZS.find(t => t.id === id) || { id: id || 'UTC', disp: id || 'UTC', iana: id || 'UTC' }; }
function tzOffsetMin(iana, ts) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: iana, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ts));
    const g = t => +p.find(x => x.type === t).value;
    const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
    return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / 60000);
  } catch (e) { return 0; }
}
function detectTz() {
  let iana = 'UTC';
  try { iana = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) {}
  if (TZ_ALIAS[iana]) return TZ_ALIAS[iana];
  if (TZS.some(t => t.iana === iana)) return iana;
  const off = -new Date().getTimezoneOffset();
  const near = TZS.find(t => tzOffsetMin(t.iana, Date.now()) === off);
  return near ? near.id : 'UTC';
}
