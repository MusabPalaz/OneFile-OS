// ---------- Microsoft Edge: a window to the internet of the student's own computer ----------
// WINLAB-PC has no internet of its own. Edge shows real web pages in a frame (like watching TV),
// so students can look up processes, commands and event IDs without leaving the lab.
const EDGE_HOME = 'edge://newtab';
// sites that refuse to be shown inside another page: open them in the student's own browser instead
const FRAME_BLOCKED = ['microsoft.com', 'duckduckgo.com', 'file.net', 'youtube.com', 'github.com', 'stackoverflow.com', 'reddit.com', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'linkedin.com', 'chatgpt.com', 'openai.com', 'claude.ai', 'virustotal.com'];
const EDGE_LINKS = [
  ['Router Admin (192.168.1.1)', 'http://192.168.1.1', 'router'],
  ['Local IIS (localhost)', 'http://localhost', 'iis'],
  ['NAS Portal (192.168.1.30)', 'http://192.168.1.30', 'storage'],
  ['Printer (192.168.1.20)', 'http://192.168.1.20', 'settings'],
  ['SS64 - CMD commands', 'https://ss64.com/nt/', 'cmd'],
  ['SS64 - PowerShell', 'https://ss64.com/ps/', 'ps'],
  ['Windows Event IDs', 'https://www.ultimatewindowssecurity.com/securitylog/encyclopedia/default.aspx', 'eventvwr'],
  ['Wikipedia', 'https://en.wikipedia.org/', 'explorer'],
  ['Bing ↗', 'https://www.bing.com/', 'search', true],
  ['Microsoft Learn ↗', 'https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/windows-commands', 'edge', true],
  ['OneFileOS GitHub ↗', 'https://github.com/MusabPalaz/OneFile-OS', 'globe', true],
];
// Searches don't show Bing/Google inside the frame: their pages need cookies and scripts that browsers
// often block inside another page (it stays white). Edge builds its own results page instead:
// Wikipedia's search service (open to any page) + direct links to SS64 and the Event ID encyclopedia.
const EDGE_SEARCH = 'edge://search?q=';
const isEdgeSearch = u => u.startsWith(EDGE_SEARCH);
const edgeQuery = u => decodeURIComponent(u.slice(EDGE_SEARCH.length));
const bingUrl = q => 'https://www.bing.com/search?q=' + encodeURIComponent(q);
const googleUrl = q => 'https://www.google.com/search?q=' + encodeURIComponent(q);
const CMD_INTERNAL = ['dir', 'cd', 'copy', 'move', 'del', 'ren', 'md', 'rd', 'type', 'echo', 'set', 'start', 'cls', 'ver', 'title', 'date', 'time', 'exit', 'pause', 'mklink', 'pushd', 'popd', 'for', 'if', 'call', 'goto', 'xcopy', 'robocopy', 'wmic', 'cipher', 'bcdedit', 'sfc', 'chkdsk', 'msiexec', 'runas', 'cacls', 'takeown', 'fc', 'comp', 'expand', 'format', 'label', 'vol', 'subst', 'path', 'mode', 'chcp', 'color', 'prompt', 'doskey', 'assoc', 'ftype', 'openfiles', 'driverquery', 'msinfo32', 'mstsc', 'regedit', 'net', 'nbtstat', 'pathping', 'w32tm', 'cscript', 'wscript', 'rundll32', 'regsvr32', 'bitsadmin', 'vssadmin', 'wbadmin', 'manage-bde', 'dism', 'powercfg'];
// direct links that answer the query (command reference, event ID, process)
function edgeQuickLinks(q) {
  const out = [], typed = q.split(/[^A-Za-z0-9.\-]+/).filter(Boolean), words = typed.map(lc);
  const ev = (q.match(/\b([1-9]\d{3})\b/) || [])[1];
  if (ev && (/event|olay|id\b/i.test(q) || /^[4-8]\d{3}$/.test(ev))) out.push([`Windows Security Log Event ID ${ev}`, `https://www.ultimatewindowssecurity.com/securitylog/encyclopedia/event.aspx?eventid=${ev}`, 'eventvwr', 'Event ID encyclopedia: what the event means, its fields and examples']);
  for (const [wi, w] of words.entries()) {
    const base = w.replace(/\.(exe|com)$/, '');
    if (/^[a-z]+-[a-z]+$/.test(w) && PSC[w]) out.push([`${typed[wi].replace(/(^|-)([a-z])/g, (m, d, c) => d + c.toUpperCase())} (PowerShell)`, `https://ss64.com/ps/${w}.html`, 'ps', 'SS64 PowerShell reference: syntax, parameters and examples']);
    else if (CMD_FILE_KEYS.has(base) || CMD_INTERNAL.includes(base) || CMDS[base]) out.push([`${base.toUpperCase()} command`, `https://ss64.com/nt/${base}.html`, 'cmd', 'SS64 command reference: syntax, switches and examples']);
    if (/\.exe$/.test(w) && !CMD_FILE_KEYS.has(base)) out.push([`${w} - process information ↗`, `https://www.file.net/process/${w}.html`, 'taskmgr', 'file.net: which program the process belongs to, where it should live and whether copies elsewhere are suspicious', true]);
  }
  if (/\bcommands?\b|komut/i.test(q)) out.push(['Windows CMD commands A-Z', 'https://ss64.com/nt/', 'cmd', 'SS64: every Command Prompt command with syntax'], ['PowerShell cmdlets A-Z', 'https://ss64.com/ps/', 'ps', 'SS64: PowerShell cmdlets with syntax']);
  const seen = new Set();
  return out.filter(x => !seen.has(x[1]) && seen.add(x[1])).slice(0, 6);
}
async function wikiSearch(q) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 9000);
  try {
    const r = await fetch('https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=8&format=json&origin=*&srsearch=' + encodeURIComponent(q), { signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const j = await r.json();
    return ((j.query && j.query.search) || []).map(x => ({ title: x.title, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(x.title.replace(/ /g, '_')), text: new DOMParser().parseFromString(x.snippet || '', 'text/html').body.textContent }));
  } finally { clearTimeout(timer); }
}
const edgeHost = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const edgeBlocked = u => { const host = edgeHost(u); return FRAME_BLOCKED.some(b => host === b || host.endsWith('.' + b)); };
// what was typed in the address bar -> a URL (words become a Bing search, Edge's default)
function edgeUrl(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^edge:\/\//i.test(s)) return EDGE_HOME;
  if (/^[a-z]:[\\/]/i.test(s)) return 'file:///' + s.replace(/\\/g, '/');   // a file of this PC
  if (/^file:\/\//i.test(s)) return s;
  if (/^https?:\/\//i.test(s)) return s;
  const hostCandidate = s.split(/[/:?]/)[0];
  if (!/\s/.test(s) && typeof isIntranetHost === 'function' && isIntranetHost(hostCandidate)) return 'http://' + s;
  if (!/\s/.test(s) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s) && !/\.(exe|dll|sys|bat|ps1)$/i.test(s)) return 'https://' + s;
  return EDGE_SEARCH + encodeURIComponent(s);
}
function edgeOutside(u) {
  const real = u === EDGE_HOME ? 'https://www.bing.com/' : isEdgeSearch(u) ? bingUrl(edgeQuery(u)) : u;
  try { window.open(real, '_blank', 'noopener,noreferrer'); } catch (e) {}
}
function openEdge(c) {
  const win = openWin({ title: 'New tab - Microsoft Edge', icon: 'edge', app: 'edge', proc: c.pid, w: 1020, h: 680, minW: 520, minH: 360 });
  const st = { hist: [], i: -1 };
  const addr = h('input', { class: 'eaddr', placeholder: 'Search or enter web address', spellcheck: 'false', autocomplete: 'off' });
  const back = h('button', { class: 'eb', title: 'Back', onclick: () => go(st.i - 1) }, icon('back'));
  const fwd = h('button', { class: 'eb', title: 'Forward', onclick: () => go(st.i + 1) }, icon('fwd'));
  const reload = h('button', { class: 'eb', title: 'Refresh', onclick: () => go(st.i) }, icon('refresh'));
  const home = h('button', { class: 'eb', title: 'Home', onclick: () => nav(EDGE_HOME) }, icon('home'));
  const ext = h('button', { class: 'eext', title: 'Open this page in the browser on your own computer', onclick: () => edgeOutside(st.hist[st.i] || EDGE_HOME) }, 'Open in your browser ↗');
  const view = h('div', { class: 'eview' });
  const note = h('div', { class: 'enote' }, icon('info'),
    h('span', null, 'Windows Lab: this Edge is a window to the internet of your own computer, like watching TV. WINLAB-PC itself has no internet. If a page stays blank or says it refused to connect, that site can\'t be shown inside the lab: use "Open in your browser".'),
    h('button', { title: 'Hide', onclick: () => note.remove() }, '✕'));
  win.body.appendChild(h('div', { class: 'edge' }, h('div', { class: 'ebar' }, back, fwd, reload, home, addr, ext), note, view));
  addr.addEventListener('keydown', e => { if (e.key === 'Enter') { const u = edgeUrl(addr.value); if (u) nav(u); } });
  addr.addEventListener('focus', () => addr.select());

  function upd() { back.disabled = st.i <= 0; fwd.disabled = st.i >= st.hist.length - 1; }
  function nav(u) { st.hist = st.hist.slice(0, st.i + 1); st.hist.push(u); st.i = st.hist.length - 1; show(u); upd(); }
  function go(i) { if (i < 0 || i >= st.hist.length) return; st.i = i; show(st.hist[i]); upd(); }
  function show(u) {
    clear(view);
    if (u === EDGE_HOME) { addr.value = ''; win.setTitle('New tab - Microsoft Edge'); view.appendChild(homePage()); setTimeout(() => { const s = $('.ehome input', view); if (s) s.focus(); }, 50); return; }
    if (isEdgeSearch(u)) { const sq = edgeQuery(u); addr.value = sq; win.setTitle(sq + ' - Search - Microsoft Edge'); view.appendChild(searchPage(sq)); return; }
    addr.value = u;
    if (typeof isIntranetHost === 'function' && isIntranetHost(edgeHost(u) || (parseHttpUrl(u) || {}).host)) {
      const r = renderIntranetEdgeView(u, () => go(st.i));
      win.setTitle(r.title + ' - Microsoft Edge');
      view.appendChild(r.el);
      return;
    }
    if (/^file:/i.test(u)) { filePage(u); return; }
    const q = /bing\.com\/search\?q=([^&]*)/.exec(u);
    win.setTitle((q ? decodeURIComponent(q[1].replace(/\+/g, ' ')) + ' - Search' : edgeHost(u)) + ' - Microsoft Edge');
    if (edgeBlocked(u)) {
      view.appendChild(h('div', { class: 'eblock' }, icon('edge'), h('h2', null, `${edgeHost(u)} can't be shown inside the lab`),
        h('p', null, 'This website does not allow other pages to show it in a frame. Open it in the browser on your own computer instead.'),
        h('button', { class: 'btn primary', onclick: () => edgeOutside(u) }, 'Open in your browser ↗')));
      return;
    }
    // sandbox: the page can't navigate the lab itself away; links that open new windows go to the real browser
    view.appendChild(h('iframe', { src: u, sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', title: 'web page' }));
  }
  // files of this PC: pictures, web pages (without scripts), text and folders
  function filePage(u) {
    const p = decodeURIComponent(u.replace(/^file:\/+/i, '')).replace(/\//g, '\\').replace(/^([a-z]:)$/i, '$1\\'), n = getNode(p), e = extOf(p);
    win.setTitle((baseName(p) || p) + ' - Microsoft Edge');
    if (!n || !canAccess(p, makeToken(c.user, c.elevated), A.R)) { view.appendChild(h('div', { class: 'eblock' }, icon('edge'), h('h2', null, n ? 'Your file couldn\u2019t be accessed' : 'Your file couldn\u2019t be found'), h('p', null, n ? 'You do not have permission to open this file.' : 'It may have been moved, edited, or deleted.'), h('p', { class: 'small muted' }, n ? 'ERR_ACCESS_DENIED' : 'ERR_FILE_NOT_FOUND'))); return; }
    if (n.d) { view.appendChild(h('div', { class: 'efile' }, h('h2', null, `Index of ${canonical(p)}`), Object.values(n.c).sort((a, b) => !!b.d - !!a.d || a.n.localeCompare(b.n)).map(x => h('div', null, h('a', { onclick: () => nav('file:///' + joinPath(p, x.n).replace(/\\/g, '/')) }, x.n + (x.d ? '/' : '')))))); return; }
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(e)) { view.appendChild(h('div', { class: 'eimg' }, h('img', { src: n.imgData || photosSampleAsset(p, n).url, alt: n.n }))); return; }
    if (['html', 'htm'].includes(e)) { view.appendChild(h('iframe', { srcdoc: n.text || '', sandbox: '', title: n.n })); return; }
    if (n.text != null) { view.appendChild(h('pre', { class: 'efile' }, n.text)); return; }
    view.appendChild(h('div', { class: 'eblock' }, icon('edge'), h('h2', null, n.n), h('p', null, 'Edge can\u2019t show this type of file.')));
  }
  function homePage() {
    const s = h('input', { placeholder: 'Search the web (for example: what is svchost.exe)', spellcheck: 'false' });
    s.addEventListener('keydown', e => { if (e.key === 'Enter') { const u = edgeUrl(s.value); if (u) nav(u); } });
    return h('div', { class: 'ehome' },
      h('div', { class: 'logo' }, icon('edge'), 'Microsoft Edge'),
      h('div', { class: 'sbox' }, icon('search'), s),
      h('div', { class: 'links' }, EDGE_LINKS.map(([name, url, ic, outside]) => h('div', { class: 'lnk', title: url, onclick: () => outside ? edgeOutside(url) : nav(url) }, h('div', { class: 'ic' }, icon(ic)), h('span', null, name)))),
      h('p', { class: 'tip' }, 'Ideas: search a process name you saw in Task Manager (svchost.exe, lsass.exe), a command (netstat) or an event ID (event 4625).'));
  }
  // results page: quick answers + Wikipedia results; Bing/Google open in the real browser
  function searchPage(q) {
    const s = h('input', { value: q, spellcheck: 'false' });
    s.addEventListener('keydown', e => { if (e.key === 'Enter') { const u = edgeUrl(s.value); if (u) nav(u); } });
    const item = (title, url, text, ic, outside) => h('div', { class: 'res' + (outside ? ' out' : '') },
      h('div', { class: 'rhost' }, ic ? icon(ic) : null, h('span', null, edgeHost(url) + (outside ? '  ↗ opens in your browser' : ''))),
      h('a', { onclick: () => outside || edgeBlocked(url) ? edgeOutside(url) : nav(url) }, title),
      text ? h('div', { class: 'rtext' }, text) : null);
    const wiki = h('div', { class: 'rlist' }, h('div', { class: 'rbusy' }, h('div', { class: 'spin' }), 'Searching...'));
    const quick = edgeQuickLinks(q);
    const page = h('div', { class: 'esearch' },
      h('div', { class: 'stop' }, h('div', { class: 'sbox' }, icon('search'), s),
        h('div', { class: 'engines' }, h('span', null, 'Search the whole web:'),
          h('button', { onclick: () => edgeOutside(bingUrl(q)) }, 'Bing ↗'), h('button', { onclick: () => edgeOutside(googleUrl(q)) }, 'Google ↗'))),
      quick.length ? h('div', { class: 'rsec' }, h('h3', null, 'Quick answers'), quick.map(([t, u, ic, text, out]) => item(t, u, text, ic, out))) : null,
      h('div', { class: 'rsec' }, h('h3', null, 'Results from Wikipedia'), wiki));
    wikiSearch(q).then(list => {
      clear(wiki);
      if (!list.length) wiki.appendChild(h('div', { class: 'rnone' }, `No Wikipedia articles match "${q}". Try fewer words, or Bing / Google above.`));
      for (const r of list) wiki.appendChild(item(r.title, r.url, r.text, 'explorer'));
    }).catch(() => {
      clear(wiki).appendChild(h('div', { class: 'rnone' }, 'Wikipedia could not be reached. Is your own computer online? You can still use Bing / Google above.'));
    });
    return page;
  }
  const first = edgeUrl(String(c.args || '').replace(/"/g, ''));
  nav(first || EDGE_HOME);
  return win;
}
APPS.edge.open = c => openEdge(c);
// frames swallow mouse events: while a window is dragged or resized they must not catch the pointer
document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('.win .tbar, .win .rs')) document.body.classList.add('wm-drag'); }, true);
document.addEventListener('pointerup', () => document.body.classList.remove('wm-drag'), true);
// clicking inside a web page brings its Edge window to the front
window.addEventListener('blur', () => setTimeout(() => {
  const f = document.activeElement;
  if (f && f.tagName === 'IFRAME') { const w = WM.wins.find(x => x.el.contains(f)); if (w && WM.active !== w) focusWin(w); }
}, 0));
