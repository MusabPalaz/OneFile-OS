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
  add(el, kids, /\b(kv|pgrid|evkv|form)\b/.test(el.className));
  return el;
}
// in grid containers every text needs its own cell (adjacent text nodes would merge)
function add(el, kids, wrap) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k, wrap);
    else if (k instanceof Node) el.appendChild(k);
    else el.appendChild(wrap ? h('span', null, String(k)) : document.createTextNode(String(k)));
  }
  return el;
}
// el.append(...) that skips null/false and flattens arrays (used for conditional UI parts)
const nativeAppend = Element.prototype.append;
Element.prototype.append = function (...a) { return nativeAppend.apply(this, a.flat(Infinity).filter(x => x != null && x !== false)); };
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad = (n, w = 2, c = '0') => String(n).padStart(w, c);
const fmtNum = n => Math.round(n).toLocaleString('en-US');
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const hex = (n, w = 0) => n.toString(16).padStart(w, '0');
const clone = o => JSON.parse(JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lc = s => String(s).toLowerCase();
const uniq = a => Array.from(new Set(a));
function guid() {
  const r = () => hex(randInt(0, 0xffff), 4);
  return `${r()}${r()}-${r()}-${r()}-${r()}-${r()}${r()}${r()}`.toUpperCase();
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
// sizes like Explorer: "12 KB", "1.24 MB"
function fmtSize(b) {
  if (b == null) return '';
  if (b < 1024) return b + ' bytes';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; let v = b;
  do { v /= 1024; i++; } while (v >= 1024 && i < u.length - 1);
  return (v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).toString().replace(/\.0+$/, '') + ' ' + u[i];
}
const fmtKB = b => fmtNum(Math.max(1, Math.ceil(b / 1024))) + ' KB';
function fmtBytesLong(b) { return `${fmtSize(b)} (${fmtNum(b)} bytes)`; }

// event bus: topics like 'events', 'procs', 'fs', 'reg', 'users', 'net', 'svc', 'tasks', 'devices', 'cfg'
const bus = {
  m: {},
  on(t, f) { (this.m[t] = this.m[t] || []).push(f); return () => this.off(t, f); },
  off(t, f) { this.m[t] = (this.m[t] || []).filter(x => x !== f); },
  emit(t, d) { for (const f of (this.m[t] || []).slice()) { try { f(d); } catch (e) { console.error(e); } } }
};

// ---------- time zones (Windows names -> IANA) ----------
const TZS = [
  { id: 'Dateline Standard Time', disp: '(UTC-12:00) International Date Line West', iana: 'Etc/GMT+12' },
  { id: 'Hawaiian Standard Time', disp: '(UTC-10:00) Hawaii', iana: 'Pacific/Honolulu' },
  { id: 'Pacific Standard Time', disp: '(UTC-08:00) Pacific Time (US & Canada)', iana: 'America/Los_Angeles', dlt: 'Pacific Daylight Time' },
  { id: 'Mountain Standard Time', disp: '(UTC-07:00) Mountain Time (US & Canada)', iana: 'America/Denver', dlt: 'Mountain Daylight Time' },
  { id: 'Central Standard Time', disp: '(UTC-06:00) Central Time (US & Canada)', iana: 'America/Chicago', dlt: 'Central Daylight Time' },
  { id: 'Eastern Standard Time', disp: '(UTC-05:00) Eastern Time (US & Canada)', iana: 'America/New_York', dlt: 'Eastern Daylight Time' },
  { id: 'E. South America Standard Time', disp: '(UTC-03:00) Brasilia', iana: 'America/Sao_Paulo' },
  { id: 'UTC', disp: '(UTC) Coordinated Universal Time', iana: 'UTC' },
  { id: 'GMT Standard Time', disp: '(UTC+00:00) Dublin, Edinburgh, Lisbon, London', iana: 'Europe/London', dlt: 'GMT Daylight Time' },
  { id: 'W. Europe Standard Time', disp: '(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna', iana: 'Europe/Berlin', dlt: 'W. Europe Daylight Time' },
  { id: 'Romance Standard Time', disp: '(UTC+01:00) Brussels, Copenhagen, Madrid, Paris', iana: 'Europe/Paris', dlt: 'Romance Daylight Time' },
  { id: 'Central European Standard Time', disp: '(UTC+01:00) Sarajevo, Skopje, Warsaw, Zagreb', iana: 'Europe/Warsaw', dlt: 'Central European Daylight Time' },
  { id: 'GTB Standard Time', disp: '(UTC+02:00) Athens, Bucharest', iana: 'Europe/Athens', dlt: 'GTB Daylight Time' },
  { id: 'FLE Standard Time', disp: '(UTC+02:00) Helsinki, Kyiv, Riga, Sofia, Tallinn, Vilnius', iana: 'Europe/Kiev', dlt: 'FLE Daylight Time' },
  { id: 'Turkey Standard Time', disp: '(UTC+03:00) Istanbul', iana: 'Europe/Istanbul' },
  { id: 'Russian Standard Time', disp: '(UTC+03:00) Moscow, St. Petersburg', iana: 'Europe/Moscow' },
  { id: 'Arabian Standard Time', disp: '(UTC+04:00) Abu Dhabi, Muscat', iana: 'Asia/Dubai' },
  { id: 'Azerbaijan Standard Time', disp: '(UTC+04:00) Baku', iana: 'Asia/Baku' },
  { id: 'India Standard Time', disp: '(UTC+05:30) Chennai, Kolkata, Mumbai, New Delhi', iana: 'Asia/Kolkata' },
  { id: 'China Standard Time', disp: '(UTC+08:00) Beijing, Chongqing, Hong Kong, Urumqi', iana: 'Asia/Shanghai' },
  { id: 'Tokyo Standard Time', disp: '(UTC+09:00) Osaka, Sapporo, Tokyo', iana: 'Asia/Tokyo' },
  { id: 'AUS Eastern Standard Time', disp: '(UTC+10:00) Canberra, Melbourne, Sydney', iana: 'Australia/Sydney', dlt: 'AUS Eastern Daylight Time' },
];
const TZ_ALIAS = {
  'Europe/Amsterdam': 'W. Europe Standard Time', 'Europe/Vienna': 'W. Europe Standard Time', 'Europe/Zurich': 'W. Europe Standard Time', 'Europe/Rome': 'W. Europe Standard Time', 'Europe/Stockholm': 'W. Europe Standard Time', 'Europe/Oslo': 'W. Europe Standard Time', 'Europe/Luxembourg': 'W. Europe Standard Time',
  'Europe/Brussels': 'Romance Standard Time', 'Europe/Madrid': 'Romance Standard Time', 'Europe/Copenhagen': 'Romance Standard Time',
  'Europe/Prague': 'Central European Standard Time', 'Europe/Budapest': 'Central European Standard Time', 'Europe/Belgrade': 'Central European Standard Time', 'Europe/Zagreb': 'Central European Standard Time',
  'Europe/Bucharest': 'GTB Standard Time', 'Europe/Helsinki': 'FLE Standard Time', 'Europe/Kyiv': 'FLE Standard Time', 'Europe/Sofia': 'FLE Standard Time', 'Europe/Riga': 'FLE Standard Time',
  'Asia/Istanbul': 'Turkey Standard Time', 'Europe/Dublin': 'GMT Standard Time', 'Europe/Lisbon': 'GMT Standard Time', 'Etc/UTC': 'UTC', 'Asia/Calcutta': 'India Standard Time', 'Asia/Hong_Kong': 'China Standard Time', 'America/Toronto': 'Eastern Standard Time', 'America/Phoenix': 'Mountain Standard Time'
};
function tzById(id) { return TZS.find(t => t.id === id) || TZS.find(t => t.id === 'UTC'); }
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
  const direct = TZS.find(t => t.iana === iana);
  if (direct) return direct.id;
  const off = -new Date().getTimezoneOffset();
  const near = TZS.find(t => tzOffsetMin(t.iana, Date.now()) === off);
  return near ? near.id : 'UTC';
}
