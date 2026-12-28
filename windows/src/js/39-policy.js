// ---------- Local Security Policy & Local Group Policy ----------
const AUDIT_ROWS = [['accountLogon', 'Audit account logon events'], ['accountMgmt', 'Audit account management'], ['dsAccess', 'Audit directory service access'], ['logon', 'Audit logon events'], ['objectAccess', 'Audit object access'], ['policyChange', 'Audit policy change'], ['privilegeUse', 'Audit privilege use'], ['processTracking', 'Audit process tracking'], ['system', 'Audit system events']];
const auditText = v => v === 'SF' ? 'Success, Failure' : v === 'S' ? 'Success' : v === 'F' ? 'Failure' : 'No auditing';
const UAC_TXT = { 0: 'Elevate without prompting', 2: 'Prompt for consent on the secure desktop', 5: 'Prompt for consent for non-Windows binaries' };
function secPolicyRows(node) {
  const p = ST.cfg.pw, l = ST.cfg.lockout, g = ST.cfg.gp;
  const N = (name, val, edit) => ({ name, val, edit });
  if (node === 'pw') return [
    N('Enforce password history', `${p.history} passwords remembered`, { kind: 'num', min: 0, max: 24, unit: 'passwords remembered', get: () => p.history, set: v => setAccountPolicy('pw', 'history', v), help: 'Determines the number of unique new passwords that have to be associated with a user account before an old password can be reused.' }),
    N('Maximum password age', p.maxAge ? `${p.maxAge} days` : 'Password will not expire', { kind: 'num', min: 0, max: 999, unit: 'days', get: () => p.maxAge, set: v => setAccountPolicy('pw', 'maxAge', v), help: 'The period of time (in days) that a password can be used before the system requires the user to change it. 0 = never expires.' }),
    N('Minimum password age', `${p.minAge} days`, { kind: 'num', min: 0, max: 998, unit: 'days', get: () => p.minAge, set: v => setAccountPolicy('pw', 'minAge', v) }),
    N('Minimum password length', `${p.minLen} characters`, { kind: 'num', min: 0, max: 14, unit: 'characters', get: () => p.minLen, set: v => setAccountPolicy('pw', 'minLen', v), help: 'The least number of characters that a password for a user account may contain. Try 8, then create a user with a short password in lusrmgr.msc.' }),
    N('Password must meet complexity requirements', p.complex ? 'Enabled' : 'Disabled', { kind: 'bool', get: () => p.complex, set: v => setAccountPolicy('pw', 'complex', v), help: 'If enabled, passwords must:\n- not contain the user\'s account name\n- be at least six characters long\n- contain characters from three of: uppercase (A-Z), lowercase (a-z), digits (0-9), symbols (!, $, #, %)' }),
    N('Store passwords using reversible encryption', p.reversible ? 'Enabled' : 'Disabled', { kind: 'bool', get: () => p.reversible, set: v => setAccountPolicy('pw', 'reversible', v) }),
  ];
  if (node === 'lock') return [
    N('Account lockout duration', l.threshold ? (l.duration ? `${l.duration} minutes` : 'Until an administrator unlocks it') : 'Not Applicable', { kind: 'num', min: 0, max: 99999, unit: 'minutes', get: () => l.duration, set: v => setAccountPolicy('lockout', 'duration', v), help: 'How many minutes a locked-out account stays locked. 0 = an administrator has to unlock it (lusrmgr.msc > user > Properties).' }),
    N('Account lockout threshold', `${l.threshold} invalid logon attempts`, { kind: 'num', min: 0, max: 999, unit: 'invalid logon attempts', get: () => l.threshold, set: v => setAccountPolicy('lockout', 'threshold', v), help: 'The number of failed sign-in attempts that causes a user account to be locked out (event 4740). 0 = never locked out.\n\nTry 3, then type a wrong password 3 times on the lock screen.' }),
    N('Allow Administrator account lockout', l.admin ? 'Enabled' : 'Disabled', { kind: 'bool', get: () => l.admin, set: v => setAccountPolicy('lockout', 'admin', v) }),
    N('Reset account lockout counter after', l.threshold ? `${l.reset} minutes` : 'Not Applicable', { kind: 'num', min: 1, max: 99999, unit: 'minutes', get: () => l.reset, set: v => setAccountPolicy('lockout', 'reset', v) }),
  ];
  if (node === 'audit') return AUDIT_ROWS.map(([k, n]) => N(n, auditText(ST.cfg.audit[k]), { kind: 'audit', get: () => ST.cfg.audit[k] || '', set: v => setAuditPolicy(k, v), help: ({ logon: 'Logon events: 4624 (success), 4625 (failure), 4634/4647 (logoff), 4672.', accountMgmt: 'Account management: 4720 user created, 4722 enabled, 4725 disabled, 4726 deleted, 4732 added to group, 4740 locked out.', processTracking: 'Process tracking: 4688 a new process has been created, 4689 a process has exited.\nTurn on Success, then open Notepad and look in the Security log.', objectAccess: 'Object access: 4657 registry value modified (Run/RunOnce keys), 4670 permissions changed, 4698-4702 scheduled tasks.', policyChange: 'Policy change: 4719 audit policy changed, 4739 password/lockout policy changed, 4946-4950 firewall rules.', system: 'System events: 4608 Windows is starting up.' })[k] || '' }));
  if (node === 'rights') return [['Access this computer from the network', 'Everyone, Administrators, Users, Backup Operators'], ['Allow log on locally', 'Guest, Administrators, Users, Backup Operators'], ['Allow log on through Remote Desktop Services', 'Administrators, Remote Desktop Users'], ['Back up files and directories', 'Administrators, Backup Operators'], ['Change the system time', 'LOCAL SERVICE, Administrators'], ['Debug programs', 'Administrators'], ['Deny log on locally', 'Guest'], ['Force shutdown from a remote system', 'Administrators'], ['Shut down the system', 'Administrators, Users, Backup Operators'], ['Take ownership of files or other objects', 'Administrators']].map(([n, v]) => N(n, v, { kind: 'ro' }));
  if (node === 'secopt') {
    const adm = userByName('Administrator') || ST.users.find(u => u.rid === 500), guest = ST.users.find(u => u.rid === 501);
    return [
      N('Accounts: Administrator account status', adm.disabled ? 'Disabled' : 'Enabled', { kind: 'bool', get: () => !adm.disabled, set: (v, tok) => updateUser(adm.name, { disabled: !v }, tok), help: 'Enables or disables the built-in Administrator account (RID 500).' }),
      N('Accounts: Guest account status', guest.disabled ? 'Disabled' : 'Enabled', { kind: 'bool', get: () => !guest.disabled, set: (v, tok) => updateUser(guest.name, { disabled: !v }, tok) }),
      N('Accounts: Limit local account use of blank passwords to console logon only', 'Enabled', { kind: 'ro' }),
      N('Accounts: Rename administrator account', adm.name, { kind: 'text', get: () => adm.name, set: (v, tok) => renameUser(adm.name, v, tok) }),
      N('Accounts: Rename guest account', guest.name, { kind: 'text', get: () => guest.name, set: (v, tok) => renameUser(guest.name, v, tok) }),
      N('Interactive logon: Don\'t display last signed-in', g.hideLastUser ? 'Enabled' : 'Disabled', { kind: 'bool', get: () => g.hideLastUser, set: v => { g.hideLastUser = v; cfgChanged(); }, help: 'If enabled, the sign-in screen does not show the last user; you have to type a user name.' }),
      N('Interactive logon: Machine inactivity limit', g.inactivity ? `${g.inactivity} seconds` : 'Not Defined', { kind: 'num', min: 0, max: 599940, unit: 'seconds', get: () => g.inactivity, set: v => { g.inactivity = v; cfgChanged(); }, help: 'Windows locks the screen after this many seconds without mouse or keyboard input (auto lock screen). Unlocking creates a 4624 event with Logon Type 7.\n0 = disabled.' }),
      N('Interactive logon: Message text for users attempting to log on', g.legalText || '', { kind: 'text', get: () => g.legalText, set: v => { g.legalText = v; cfgChanged(); }, help: 'A legal notice shown before signing in.' }),
      N('Interactive logon: Message title for users attempting to log on', g.legalTitle || '', { kind: 'text', get: () => g.legalTitle, set: v => { g.legalTitle = v; cfgChanged(); } }),
      N('User Account Control: Behavior of the elevation prompt for administrators in Admin Approval Mode', UAC_TXT[g.uacAdmin] || g.uacAdmin, { kind: 'choice', opts: [[0, UAC_TXT[0]], [2, UAC_TXT[2]], [5, UAC_TXT[5]]], get: () => g.uacAdmin, set: v => { g.uacAdmin = +v; cfgChanged(); } }),
      N('User Account Control: Run all administrators in Admin Approval Mode', g.lua ? 'Enabled' : 'Disabled', { kind: 'bool', get: () => g.lua, set: v => { g.lua = v; cfgChanged(); toast({ app: 'User Account Control', icon: 'shieldsm', title: 'Restart required', text: 'You must restart your computer to turn ' + (v ? 'on' : 'off') + ' User Account Control.' }); } }),
    ];
  }
  return [];
}
function editSecPolicy(row, parent, tok, after) {
  const e = row.edit;
  if (!e || e.kind === 'ro') return infoBox('This setting is shown for reference and can\'t be changed in Windows Lab.', parent, row.name);
  dialogWin({ title: row.name + ' Properties', parent, w: 470, h: 380, build(win, done) {
    let get;
    const box = h('div', { class: 'col' });
    if (e.kind === 'num') { const n = h('input', { type: 'number', min: e.min, max: e.max, value: e.get(), style: { width: '110px' } }); box.append(h('div', { class: 'row' }, n, e.unit)); get = () => { const v = Math.round(+n.value); if (isNaN(v) || v < e.min || v > e.max) throw new Error(`The value must be between ${e.min} and ${e.max}.`); return v; }; setTimeout(() => n.focus(), 40); }
    if (e.kind === 'bool') { const nm = 'b' + win.id; const en = h('input', { type: 'radio', name: nm, checked: !!e.get() }), di = h('input', { type: 'radio', name: nm, checked: !e.get() }); box.append(h('label', { class: 'ck' }, en, 'Enabled'), h('label', { class: 'ck' }, di, 'Disabled')); get = () => en.checked; }
    if (e.kind === 'audit') { const s = h('input', { type: 'checkbox', checked: e.get().includes('S') }), f = h('input', { type: 'checkbox', checked: e.get().includes('F') }); box.append(h('div', null, 'Audit these attempts:'), h('label', { class: 'ck' }, s, 'Success'), h('label', { class: 'ck' }, f, 'Failure')); get = () => (s.checked ? 'S' : '') + (f.checked ? 'F' : ''); }
    if (e.kind === 'text') { const t = h('textarea', { class: 'inp', rows: 4, style: { width: '100%' } }, e.get() || ''); box.append(t); get = () => t.value.trim(); }
    if (e.kind === 'choice') { const s = selectEl(e.opts.map(o => [String(o[0]), o[1]]), String(e.get())); box.append(s); get = () => +s.value; }
    const ok = () => { try { e.set(get(), tok()); done(true); after && after(); } catch (er) { errBox(er.message, win, 'Security Policy'); } };
    const t2 = tabs([{ label: 'Local Security Setting', render: pg => pg.append(h('div', { class: 'phead' }, icon('policy'), h('b', null, row.name)), box) }, { label: 'Explain', render: pg => pg.append(h('div', { style: { whiteSpace: 'pre-wrap' } }, h('b', null, row.name), '\n\n' + (e.help || 'This security setting is part of the local security policy.'))) }]);
    win.body.appendChild(h('div', { class: 'props' }, t2.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn', onclick: () => { try { e.set(get(), tok()); after && after(); } catch (er) { errBox(er.message, win); } } }, 'Apply'))));
  } });
}
const SEC_NODES = pre => [
  { key: pre + 'acct', label: 'Account Policies', icon: 'folder', kids: [{ key: pre + 'pw', label: 'Password Policy', icon: 'folder', leaf: true }, { key: pre + 'lock', label: 'Account Lockout Policy', icon: 'folder', leaf: true }] },
  { key: pre + 'local', label: 'Local Policies', icon: 'folder', kids: [{ key: pre + 'audit', label: 'Audit Policy', icon: 'folder', leaf: true }, { key: pre + 'rights', label: 'User Rights Assignment', icon: 'folder', leaf: true }, { key: pre + 'secopt', label: 'Security Options', icon: 'folder', leaf: true }] },
  { key: pre + 'fw', label: 'Windows Defender Firewall with Advanced Security', icon: 'firewall', leaf: true },
];
function secList(center, node, win, tok) {
  const rows = secPolicyRows(node);
  const lv = listView({ keyOf: r => r.name, columns: [{ key: 'name', label: 'Policy', w: 470 }, { key: 'val', label: 'Security Setting', w: 300 }], iconOf: r => r.edit && r.edit.kind === 'ro' ? 'policy' : 'policy', onOpen: r => editSecPolicy(r, win, tok, () => lv.setRows(secPolicyRows(node))), onContext: (r, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Properties', bold: true, action: () => editSecPolicy(r, win, tok, () => lv.setRows(secPolicyRows(node))) }]) });
  lv.setRows(rows);
  center.appendChild(lv.el);
  return lv;
}
function openSecpol(c) {
  const win = openWin({ title: 'Local Security Policy', icon: 'secpol', app: 'secpol', proc: c.pid, w: 980, h: 560 });
  const tok = () => makeToken(c.user, c.elevated);
  let node = 'pw', lv = null;
  const F = mmcFrame(win, { noActions: true, refresh: () => show(node), help: 'Local Security Policy controls passwords, account lockout, auditing (which events go into the Security log) and other security options.' });
  const tv = treeView({ roots: [{ key: 'root', label: 'Security Settings', icon: 'secpol', kids: SEC_NODES('') }], open: ['root', 'acct'], sel: 'pw', onSelect: n => show(n.key) });
  F.tree.appendChild(tv.el);
  function show(k) {
    node = k; clear(F.center); lv = null;
    if (k === 'fw') { F.center.appendChild(h('div', { class: 'intro' }, h('p', null, 'Windows Defender Firewall settings are in Control Panel.'), h('button', { class: 'btn', onclick: () => openFirewall() }, 'Open Windows Defender Firewall'))); return; }
    if (['root', 'acct', 'local'].includes(k)) { F.center.appendChild(h('div', { class: 'intro' }, h('p', null, 'Select a policy folder on the left.'))); return; }
    lv = secList(F.center, k, win, tok);
  }
  win.on('cfg', () => { if (lv) lv.setRows(secPolicyRows(node)); });
  win.on('users', () => { if (lv) lv.setRows(secPolicyRows(node)); });
  show('pw');
  return win;
}
// Administrative Templates (simple)
function gpPolicies() {
  const g = ST.cfg.gp;
  const tri = (key, onSet) => ({ get: () => g[key], set: v => { g[key] = v; cfgChanged(); if (onSet) onSet(v); } });
  return {
    'c:autoplay': [{ name: 'Turn off AutoPlay', help: 'This policy setting allows you to turn off the AutoPlay feature.\n\nAutoPlay begins reading from a drive as soon as you insert media in the drive (for example a USB flash drive). Malware can abuse it, so many companies turn it off.\n\nIf you enable this policy setting, AutoPlay is disabled - no AutoPlay prompt appears when you plug in the USB drive.', ...tri('noAutoplay') }],
    'c:auditpc': [{ name: 'Include command line in process creation events', help: 'This policy setting determines what information is logged in security audit events when a new process has been created.\n\nThis setting only applies when the Audit Process Creation policy is enabled (auditpol /set /subcategory:"Process Creation" /success:enable).\n\nIf you enable this policy setting, the command line information for every process is logged in plain text in the security event log as part of event 4688 "A new process has been created".\n\nIf you disable or do not configure this policy setting, the process\'s command line information will not be included.',
      get: () => { const v = regValues(regKey(CMDLINE_KEY)).find(x => lc(x.n) === 'processcreationincludecmdline_enabled'); return !v ? 'nc' : +v.d === 1 ? 'en' : 'dis'; },
      set: v => { if (v === 'nc') regRemove(CMDLINE_KEY, 'ProcessCreationIncludeCmdLine_Enabled'); else regPut(CMDLINE_KEY, 'ProcessCreationIncludeCmdLine_Enabled', DW, v === 'en' ? 1 : 0); cfgChanged(); } }],
    // stored where Windows keeps it (HKLM\SOFTWARE\Policies\...\ScriptBlockLogging), so reg add works too
    'c:ps': [{ name: 'Turn on PowerShell Script Block Logging', help: 'This policy setting enables logging of all PowerShell script input to the Microsoft-Windows-PowerShell/Operational event log (event 4104).\n\nIf you enable this policy setting, Windows PowerShell logs the processing of commands, script blocks, functions, and scripts.\n\nEven when it is not configured, PowerShell logs script blocks that look suspicious (for example Invoke-Expression or DownloadString) as warnings.\n\nView them in Event Viewer: Applications and Services Logs > Microsoft > Windows > PowerShell > Operational.',
      get: () => { const v = regValues(regKey(SBL_KEY)).find(x => lc(x.n) === 'enablescriptblocklogging'); return !v ? 'nc' : +v.d === 1 ? 'en' : 'dis'; }, set: v => { sblSet(v); cfgChanged(); } }],
    'c:rds': [{ name: 'Allow users to connect remotely by using Remote Desktop Services', help: 'This policy setting allows you to configure remote access to computers by using Remote Desktop Services.\n\nEnabled: users who are members of the Remote Desktop Users group can connect remotely (TCP port 3389 starts listening).\nDisabled: remote connections are blocked.', get: () => g.rdpPol || 'nc', set: v => { g.rdpPol = v; cfgChanged(); if (v === 'en') setRdp(true); if (v === 'dis') setRdp(false); } }],
    'u:cp': [{ name: 'Prohibit access to Control Panel and PC settings', help: 'Disables all Control Panel programs and the PC settings app.\n\nIf you enable this setting, Settings and Control Panel show:\n"This operation has been cancelled due to restrictions in effect on this computer."\n\n(In Windows Lab local policies apply to every user, including Master - remember to set it back!)', ...tri('noControlPanel') }],
    'u:sys': [
      { name: 'Prevent access to the command prompt', help: 'This policy setting prevents users from running the interactive command prompt, Cmd.exe.\n\nNote: Windows PowerShell is NOT blocked by this policy.', ...tri('noCmd') },
      { name: 'Prevent access to registry editing tools', help: 'Disables the Windows registry editor Regedit.exe.\n\nIf you enable this policy setting and a user tries to start Regedit.exe, a message appears explaining that a policy setting prevents the action.', ...tri('noRegedit') },
    ],
  };
}
const gpStateText = s => s === 'en' ? 'Enabled' : s === 'dis' ? 'Disabled' : 'Not configured';
function openGpedit(c) {
  const win = openWin({ title: 'Local Group Policy Editor', icon: 'gpedit', app: 'gpedit', proc: c.pid, w: 1040, h: 600 });
  const tok = () => makeToken(c.user, c.elevated);
  let node = 'cc', lv = null;
  const F = mmcFrame(win, { noActions: true, refresh: () => show(node), help: 'Local Group Policy Editor: computer and user policies for this PC. Changes apply immediately in Windows Lab (on a real PC: gpupdate /force or a restart).' });
  const roots = [{ key: 'root', label: 'Local Computer Policy', icon: 'gpedit', kids: [
    { key: 'cc', label: 'Computer Configuration', icon: 'pc', kids: [
      { key: 'cws', label: 'Windows Settings', icon: 'folder', kids: [{ key: 'css', label: 'Security Settings', icon: 'secpol', kids: SEC_NODES('s:') }] },
      { key: 'cat', label: 'Administrative Templates', icon: 'folder', kids: [{ key: 'csys', label: 'System', icon: 'folder', kids: [{ key: 'c:auditpc', label: 'Audit Process Creation', icon: 'folder', leaf: true }] }, { key: 'cwc', label: 'Windows Components', icon: 'folder', kids: [{ key: 'c:autoplay', label: 'AutoPlay Policies', icon: 'folder', leaf: true }, { key: 'c:ps', label: 'Windows PowerShell', icon: 'folder', leaf: true }, { key: 'crds', label: 'Remote Desktop Services', icon: 'folder', kids: [{ key: 'crdsh', label: 'Remote Desktop Session Host', icon: 'folder', kids: [{ key: 'c:rds', label: 'Connections', icon: 'folder', leaf: true }] }] }] }] },
    ] },
    { key: 'uc', label: 'User Configuration', icon: 'userico', kids: [
      { key: 'uat', label: 'Administrative Templates', icon: 'folder', kids: [{ key: 'u:cp', label: 'Control Panel', icon: 'folder', leaf: true }, { key: 'u:sys', label: 'System', icon: 'folder', leaf: true }] },
    ] },
  ] }];
  const tv = treeView({ roots, open: ['root', 'cc', 'uc', 'cat', 'uat', 'cws'], sel: 'cc', onSelect: n => show(n.key) });
  F.tree.appendChild(tv.el);
  function show(k) {
    node = k; clear(F.center); lv = null;
    if (k.startsWith('s:')) { const sub = k.slice(2); if (['acct', 'local'].includes(sub)) { F.center.appendChild(h('div', { class: 'intro' }, h('p', null, 'Select a folder on the left.'))); return; } if (sub === 'fw') { F.center.appendChild(h('div', { class: 'intro' }, h('button', { class: 'btn', onclick: () => openFirewall() }, 'Open Windows Defender Firewall'))); return; } lv = secList(F.center, sub, win, tok); return; }
    const pol = gpPolicies()[k];
    if (!pol) {
      F.center.appendChild(h('div', { class: 'intro' }, h('h3', null, tv.find(k) ? tv.find(k).label : 'Local Computer Policy'), h('p', null, 'Select an item to view its description. Interesting places:'),
        h('p', null, '• Computer Configuration > Windows Settings > Security Settings > Local Policies > Security Options > Interactive logon: Machine inactivity limit (auto lock screen)'),
        h('p', null, '• Computer Configuration > Administrative Templates > Windows Components > AutoPlay Policies'),
        h('p', null, '• User Configuration > Administrative Templates > System (command prompt, registry editor)')));
      return;
    }
    lv = listView({ keyOf: p => p.name, columns: [{ key: 'name', label: 'Setting', w: 520 }, { key: 'st', label: 'State', w: 140, fmt: p => gpStateText(p.get()) }, { key: 'cm', label: 'Comment', w: 120, fmt: () => 'No' }], iconOf: () => 'policy', onOpen: p => gpDialog(p, win, () => show(k)), onContext: (p, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Edit', bold: true, action: () => gpDialog(p, win, () => show(k)) }]) });
    lv.setRows(pol);
    F.center.appendChild(lv.el);
  }
  win.on('cfg', () => show(node));
  show('cc');
  return win;
}
function gpDialog(p, parent, after) {
  dialogWin({ title: p.name, parent, w: 720, h: 470, build(win, done) {
    const nm = 'gp' + win.id;
    const r = v => { const i = h('input', { type: 'radio', name: nm, checked: (p.get() || 'nc') === v, value: v }); return i; };
    const nc = r('nc'), en = r('en'), di = r('dis');
    const val = () => en.checked ? 'en' : di.checked ? 'dis' : 'nc';
    const apply = () => { p.set(val()); after && after(); };
    win.body.appendChild(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
      h('div', { class: 'row', style: { padding: '12px 14px', gap: '16px' } }, icon('policy'), h('b', null, p.name)),
      h('div', { class: 'gpdlg' }, h('div', { class: 'col' }, h('label', { class: 'ck' }, nc, 'Not Configured'), h('label', { class: 'ck' }, en, 'Enabled'), h('label', { class: 'ck' }, di, 'Disabled'), h('div', { class: 'small muted', style: { marginTop: '12px' } }, 'Supported on: At least Windows Vista')), h('div', { class: 'help' }, h('b', null, 'Help:'), '\n\n' + p.help)),
      h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => { apply(); done(true); } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn', onclick: apply }, 'Apply'))));
  } });
}
