// ---------- Mozilla Firefox: window to the student's own internet for research ----------
const FF_HOME = 'about:home';
const FF_SEARCH = 'about:search?q=';
const FF_BLOCKED = ['google.com', 'duckduckgo.com', 'youtube.com', 'github.com', 'stackoverflow.com', 'reddit.com', 'x.com', 'twitter.com', 'facebook.com', 'chatgpt.com', 'openai.com', 'claude.ai', 'man7.org', 'ubuntu.com'];
const FF_LINKS = [
  ['SS64 - Bash commands', 'https://ss64.com/bash/', 'terminal'],
  ['Linux man pages ↗', 'https://man7.org/linux/man-pages/dir_section_1.html', 'editor', true],
  ['Wikipedia', 'https://en.wikipedia.org/', 'firefox'],
  ['Ubuntu Docs ↗', 'https://help.ubuntu.com/', 'ubuntu', true],
  ['Google ↗', 'https://www.google.com/', 'search', true],
];

const ffHost = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const ffBlocked = u => { const h = ffHost(u); return FF_BLOCKED.some(b => h === b || h.endsWith('.' + b)); };
const ffIsSearch = u => u.startsWith(FF_SEARCH);
const ffQuery = u => decodeURIComponent(u.slice(FF_SEARCH.length));

function ffQuickLinks(q) {
  const out = [], words = q.split(/[^A-Za-z0-9_-]+/).filter(Boolean).map(lc);
  for (const w of words) {
    if (CMDS[w]) out.push([`${w} — SS64 Bash reference`, `https://ss64.com/bash/${w}.html`, 'terminal', 'Command syntax, options and examples', false]);
  }
  if (/auth\.log|sshd|ssh|sudo|pam/i.test(q)) out.push(['OpenSSH / auth.log — Wikipedia', 'https://en.wikipedia.org/wiki/Secure_Shell', 'ssh', 'SSH authentication, ports and logs', false]);
  if (/ufw|firewall|iptables/i.test(q)) out.push(['Uncomplicated Firewall — Wikipedia', 'https://en.wikipedia.org/wiki/Uncomplicated_Firewall', 'firewall', 'UFW rules and netfilter packet logging', false]);
  return out.slice(0, 5);
}

async function ffWikiSearch(q) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), 9000);
  try {
    const r = await fetch('https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=7&format=json&origin=*&srsearch=' + encodeURIComponent(q), { signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const j = await r.json();
    return ((j.query && j.query.search) || []).map(x => ({ title: x.title, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(x.title.replace(/ /g, '_')), text: new DOMParser().parseFromString(x.snippet || '', 'text/html').body.textContent }));
  } finally { clearTimeout(timer); }
}

function ffUrl(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^about:/i.test(s)) return FF_HOME;
  if (/^https?:\/\//i.test(s)) return s;
  if (!/\s/.test(s) && /^[\w-]+(\.[\w-]+)+/.test(s)) return 'https://' + s;
  return FF_SEARCH + encodeURIComponent(s);
}
function ffOutside(u) {
  const real = u === FF_HOME ? 'https://www.google.com/' : ffIsSearch(u) ? 'https://www.google.com/search?q=' + encodeURIComponent(ffQuery(u)) : u;
  try { window.open(real, '_blank', 'noopener,noreferrer'); } catch (e) {}
}

function openFirefox(c) {
  const win = openWin({ title: 'Mozilla Firefox', icon: 'firefox', app: 'firefox', proc: c.pid, w: 980, h: 640, minW: 480, minH: 340 });
  const st = { hist: [], i: -1 };
  const addr = h('input', { class: 'ff-addr', placeholder: 'Search Linux commands, logs, or enter URL', spellcheck: 'false' });
  const back = h('button', { class: 'ff-btn', onclick: () => go(st.i - 1) }, icon('back'));
  const fwd = h('button', { class: 'ff-btn', onclick: () => go(st.i + 1) }, icon('fwd'));
  const rel = h('button', { class: 'ff-btn', onclick: () => go(st.i) }, icon('refresh'));
  const hom = h('button', { class: 'ff-btn', onclick: () => nav(FF_HOME) }, icon('home'));
  const ext = h('button', { class: 'ff-ext', onclick: () => ffOutside(st.hist[st.i] || FF_HOME) }, 'Open in your browser ↗');
  const view = h('div', { class: 'ff-view' });
  const note = h('div', { class: 'ff-note' }, icon('info'), h('span', null, 'Linux Lab: Firefox uses your own computer\'s connection for research. Sites that disallow iframes open in your browser.'), h('button', { onclick: () => note.remove() }, '✕'));
  win.body.appendChild(h('div', { class: 'ff' }, h('div', { class: 'ff-bar' }, back, fwd, rel, hom, addr, ext), note, view));

  addr.addEventListener('keydown', e => { if (e.key === 'Enter') { const u = ffUrl(addr.value); if (u) nav(u); } });
  const upd = () => { back.disabled = st.i <= 0; fwd.disabled = st.i >= st.hist.length - 1; };
  const nav = u => { st.hist = st.hist.slice(0, st.i + 1); st.hist.push(u); st.i = st.hist.length - 1; show(u); upd(); };
  const go = i => { if (i >= 0 && i < st.hist.length) { st.i = i; show(st.hist[i]); upd(); } };

  function show(u) {
    clear(view);
    if (u === FF_HOME) {
      addr.value = ''; win.setTitle('Mozilla Firefox');
      const s = h('input', { placeholder: 'Search Bash commands, systemd, auth.log, or Linux concepts...' });
      s.addEventListener('keydown', e => { if (e.key === 'Enter') { const nu = ffUrl(s.value); if (nu) nav(nu); } });
      view.appendChild(h('div', { class: 'ff-home' },
        h('div', { class: 'ff-logo' }, icon('firefox'), 'Firefox'),
        h('div', { class: 'ff-sbox' }, icon('search'), s),
        h('div', { class: 'ff-links' }, FF_LINKS.map(([nm, url, ic, out]) => h('div', { class: 'ff-lnk', onclick: () => out ? ffOutside(url) : nav(url) }, icon(ic), h('span', null, nm))))));
      return;
    }
    if (ffIsSearch(u)) {
      const q = ffQuery(u); addr.value = q; win.setTitle(q + ' — Search — Mozilla Firefox');
      const box = h('div', { class: 'ff-search' });
      const quick = ffQuickLinks(q);
      const wiki = h('div', null, 'Searching Wikipedia...');
      box.append(
        h('div', { class: 'row', style: { marginBottom: '14px' } }, h('b', null, `Results for "${q}"`), h('div', { class: 'grow' }), h('button', { class: 'btn sm', onclick: () => ffOutside(u) }, 'Search Google ↗')),
        quick.map(([t, url, ic, txt, out]) => h('div', { class: 'ff-res' }, h('div', { class: 'rhost' }, icon(ic), ffHost(url)), h('a', { onclick: () => out ? ffOutside(url) : nav(url) }, t), h('div', { class: 'rtext' }, txt))),
        h('h4', null, 'Wikipedia'),
        wiki);
      view.appendChild(box);
      ffWikiSearch(q).then(list => {
        clear(wiki);
        if (!list.length) wiki.textContent = 'No Wikipedia articles matched.';
        for (const r of list) wiki.appendChild(h('div', { class: 'ff-res' }, h('div', { class: 'rhost' }, 'en.wikipedia.org'), h('a', { onclick: () => nav(r.url) }, r.title), h('div', { class: 'rtext' }, r.text)));
      }).catch(() => { wiki.textContent = 'Offline or Wikipedia unreachable. Use "Search Google ↗" above.'; });
      return;
    }
    addr.value = u; win.setTitle(ffHost(u) + ' — Mozilla Firefox');
    if (ffBlocked(u)) {
      view.appendChild(h('div', { class: 'ff-block' }, icon('firefox'), h('h3', null, `${ffHost(u)} cannot be framed`), h('p', { class: 'muted' }, 'This site prevents embedding inside another page.'), h('button', { class: 'btn primary', onclick: () => ffOutside(u) }, 'Open in your browser ↗')));
      return;
    }
    view.appendChild(h('iframe', { src: u, sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer' }));
  }

  nav(c.args ? ffUrl(c.args) : FF_HOME);
  return win;
}

document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('.win .tbar, .win .rs')) document.body.classList.add('wm-drag'); }, true);
document.addEventListener('pointerup', () => document.body.classList.remove('wm-drag'), true);
