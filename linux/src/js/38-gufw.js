// ---------- Firewall Configuration (GUFW) ----------
function openGufw(c) {
  const win = openWin({ title: 'Firewall Configuration (GUFW)', icon: 'firewall', app: 'firewall', proc: c.pid, w: 680, h: 460, minW: 480, minH: 320 });
  const head = h('div', { class: 'gufw-head' });
  const lv = listView({
    keyOf: r => r.idx,
    columns: [
      { key: 'num', label: '#', w: 45, align: 'r' },
      { key: 'port', label: 'Port / Service', w: 170 },
      { key: 'action', label: 'Action', w: 110 },
      { key: 'from', label: 'From', w: 170 },
    ],
    empty: 'No explicit rules defined. Incoming traffic follows the Default Incoming Policy.',
  });
  const foot = h('div', { class: 'gufw-foot' });
  win.body.appendChild(h('div', { class: 'gufw' }, head, lv.el, foot));

  function draw() {
    const u = ST.cfg.ufw;
    clear(head).append(
      h('div', { class: 'row' }, h('b', null, 'Status:'), toggleBtn(u.enabled, async v => {
        await withRoot(tok => { u.enabled = v; RT.svc.ufw = v ? 'active' : 'inactive'; syncUfwFile(); saveState(); bus.emit('cfg'); }, win, 'Toggle UFW Firewall');
        draw();
      })),
      h('div', { class: 'row' }, h('span', null, 'Incoming:'), selectEl([['deny', 'Deny'], ['allow', 'Allow']], u.defaultIn, async v => {
        await withRoot(() => { u.defaultIn = v; saveState(); bus.emit('cfg'); }, win, 'Change UFW incoming policy');
        draw();
      })),
      h('div', { class: 'row' }, h('span', null, 'Outgoing:'), selectEl([['allow', 'Allow'], ['deny', 'Deny']], u.defaultOut, async v => {
        await withRoot(() => { u.defaultOut = v; saveState(); bus.emit('cfg'); }, win, 'Change UFW outgoing policy');
        draw();
      })),
      h('div', { class: 'row' }, h('span', null, 'Logging:'), selectEl([['off', 'Off'], ['low', 'Low'], ['medium', 'Medium']], u.logging, async v => {
        await withRoot(() => { u.logging = v; syncUfwFile(); saveState(); }, win, 'Change UFW logging level');
        draw();
      })));

    lv.setRows(u.rules.map((r, i) => ({ idx: i, num: i + 1, port: `${r.port}/${r.proto} (${r.label})`, action: r.action, from: r.from || 'Anywhere' })));

    clear(foot).append(
      h('button', { class: 'btn primary', onclick: () => addRuleDialog() }, '+ Add Rule'),
      h('button', { class: 'btn', onclick: async () => {
        const s = lv.selected()[0];
        if (!s) return errBox('Select a rule to remove.', win, 'GUFW');
        await withRoot(tok => ufwDelete(s.idx, tok), win, 'Delete UFW rule');
        draw();
      } }, 'Remove Rule'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn', onclick: () => launchApp('logs', { args: 'ufw' }) }, 'View /var/log/ufw.log'));
  }

  function addRuleDialog() {
    dialogWin({ title: 'Add Firewall Rule', parent: win, w: 380, h: 240,
      build(dw, done) {
        const preset = selectEl([['ssh', 'SSH (22/tcp)'], ['http', 'HTTP (80/tcp)'], ['https', 'HTTPS (443/tcp)'], ['samba', 'Samba SMB (445/tcp)'], ['custom', 'Custom port...']], 'ssh');
        const customInp = h('input', { placeholder: 'e.g. 8080/tcp', disabled: true });
        const actSel = selectEl([['allow', 'Allow'], ['deny', 'Deny']], 'allow');
        preset.addEventListener('change', () => { customInp.disabled = preset.value !== 'custom'; });
        dw.body.appendChild(h('div', { class: 'dlg' },
          h('div', { class: 'perm-grid' }, 'Preset:', preset, 'Custom Port:', customInp, 'Policy:', actSel),
          h('div', { class: 'btns' },
            h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
            h('button', { class: 'btn primary', onclick: async () => {
              const spec = preset.value === 'custom' ? customInp.value.trim() : preset.value;
              if (!spec) return;
              await withRoot(tok => actSel.value === 'allow' ? ufwAllow(spec, tok) : ufwDeny(spec, tok), dw, `Add UFW ${actSel.value} rule`);
              done(true);
            } }, 'Add'))));
      } }).then(() => draw());
  }

  win.on('cfg', draw);
  draw();
  return win;
}
