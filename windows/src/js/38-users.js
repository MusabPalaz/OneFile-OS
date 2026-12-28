// ---------- Local Users and Groups (lusrmgr.msc) ----------
function openLusrmgr(c) {
  const win = openWin({ title: 'lusrmgr - [Local Users and Groups (Local)]', icon: 'users', app: 'lusrmgr', proc: c.pid, w: 860, h: 520 });
  const tok = () => makeToken(c.user, c.elevated);
  const st = { node: 'users' };
  const F = mmcFrame(win, { refresh: () => show(st.node), help: 'Local Users and Groups: create accounts, reset passwords, disable or unlock accounts and choose group membership.\nEvery change is written to the Security log (4720, 4722, 4724, 4725, 4726, 4732, 4733, 4738, 4767...).' });
  const tv = treeView({ roots: [{ key: 'root', label: 'Local Users and Groups (Local)', icon: 'users', kids: [{ key: 'users', label: 'Users', icon: 'folder', leaf: true }, { key: 'groups', label: 'Groups', icon: 'folder', leaf: true }] }], open: ['root'], sel: 'users', onSelect: n => show(n.key) });
  F.tree.appendChild(tv.el);
  let lv;
  function show(key) {
    st.node = key; clear(F.center);
    if (key === 'root') { F.center.appendChild(h('div', { class: 'intro' }, h('p', null, 'Users and Groups'))); F.setActions([]); return; }
    if (key === 'users') {
      lv = listView({ keyOf: u => u.name, sortKey: 'name', columns: [{ key: 'name', label: 'Name', w: 200 }, { key: 'full', label: 'Full Name', w: 180 }, { key: 'desc', label: 'Description', w: 420 }],
        iconOf: () => 'userico', rowClass: u => u.disabled ? 'dimrow' : '', nameClass: () => '',
        onSelect: s => actions(s[0]), onOpen: u => userProps(u.name, win, tok),
        onContext: (u, e) => contextMenu(e.clientX, e.clientY, userMenu(u)), onBgContext: e => contextMenu(e.clientX, e.clientY, [{ label: 'New User...', action: () => newUserDlg(win, tok) }, { label: 'Refresh', action: () => show('users') }]),
        onDelete: s => s[0] && delUser(s[0]), onRename: u => renameDlg(u) });
      lv.setRows(ST.users.slice());
    } else {
      lv = listView({ keyOf: g => g.name, sortKey: 'name', columns: [{ key: 'name', label: 'Name', w: 230 }, { key: 'desc', label: 'Description', w: 560 }], iconOf: () => 'group',
        onSelect: s => actions(null, s[0]), onOpen: g => groupProps(g.name, win, tok), onContext: (g, e) => contextMenu(e.clientX, e.clientY, [{ label: 'Add to Group...', bold: true, action: () => groupProps(g.name, win, tok) }, { sep: 1 }, { label: 'Properties', icon: 'props', action: () => groupProps(g.name, win, tok) }]) });
      lv.setRows(ST.groups.slice());
    }
    F.center.appendChild(lv.el);
    actions();
  }
  function userMenu(u) {
    return [{ label: 'Set Password...', action: () => setPwDlg(u.name, win, tok) }, { sep: 1 }, { label: 'Delete', icon: 'del', action: () => delUser(u) }, { label: 'Rename', icon: 'rename', action: () => renameDlg(u) }, { sep: 1 }, { label: 'Properties', icon: 'props', bold: true, action: () => userProps(u.name, win, tok) }];
  }
  function actions(u, g) {
    F.setActions([
      { head: st.node === 'users' ? 'Users' : 'Groups', items: st.node === 'users' ? [{ label: 'New User...', icon: 'userico', action: () => newUserDlg(win, tok) }, { label: 'Refresh', icon: 'refresh', action: () => show('users') }] : [{ label: 'New Group...', icon: 'group', action: () => infoBox('Creating new groups is not part of Windows Lab. Use the built-in groups (Administrators, Users, Remote Desktop Users ...).', win, 'Local Users and Groups') }, { label: 'Refresh', icon: 'refresh', action: () => show('groups') }] },
      u ? { head: u.name, items: userMenu(u).filter(x => !x.sep).map(x => ({ label: x.label, icon: x.icon, action: x.action })) } : null,
      g ? { head: g.name, items: [{ label: 'Add to Group...', action: () => groupProps(g.name, win, tok) }, { label: 'Properties', icon: 'props', action: () => groupProps(g.name, win, tok) }] } : null,
    ]);
  }
  async function delUser(u) {
    const ok = await confirmBox(`Each user account has a unique identifier in addition to their user name. Deleting a user account deletes this identifier and it cannot be restored, even if you create an account with an identical name in the future.\n\nAre you sure you want to delete the user ${u.name}?`, win, 'Local Users and Groups');
    if (!ok) return;
    try { deleteUser(u.name, tok()); } catch (e) { errBox(`The following error occurred while attempting to delete the user ${u.name}:\n\n${e.message}`, win, 'Local Users and Groups'); }
  }
  async function renameDlg(u) {
    const n = await promptBox({ title: 'Rename', label: 'New user name:', value: u.name, parent: win });
    if (!n || n === u.name) return;
    try { renameUser(u.name, n, tok()); } catch (e) { errBox(e.message, win, 'Local Users and Groups'); }
  }
  win.on('users', () => show(st.node));
  show('users');
  return win;
}
function newUserDlg(parent, tok) {
  dialogWin({ title: 'New User', parent, w: 420, h: 470, build(win, done) {
    const f = { name: h('input'), full: h('input'), desc: h('input'), pw: h('input', { type: 'password' }), pw2: h('input', { type: 'password' }) };
    const ck = { must: h('input', { type: 'checkbox', checked: true }), cant: h('input', { type: 'checkbox' }), never: h('input', { type: 'checkbox' }), dis: h('input', { type: 'checkbox' }) };
    const create = () => {
      if (f.pw.value !== f.pw2.value) return errBox('The passwords you typed do not match. Type the new password in both text boxes.', win, 'Local Users and Groups');
      if (ck.must.checked && ck.cant.checked) return errBox('You selected both User must change password at next logon and User cannot change password for user ' + f.name.value + '. Only one of these options can be selected at a time.', win, 'Local Users and Groups');
      try {
        createUser({ name: f.name.value, full: f.full.value, desc: f.desc.value, pw: f.pw.value, mustChange: ck.must.checked, cantChange: ck.cant.checked, neverExpires: ck.never.checked, disabled: ck.dis.checked }, tok());
        Object.values(f).forEach(x => { x.value = ''; }); f.name.focus();
      } catch (e) { errBox(`The following error occurred while attempting to create the user ${f.name.value} on computer ${ST.hostname}:\n\n${e.message}`, win, 'Local Users and Groups'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' },
      h('div', { class: 'form' }, 'User name:', f.name, 'Full name:', f.full, 'Description:', f.desc), h('div', { class: 'sep' }),
      h('div', { class: 'form' }, 'Password:', f.pw, 'Confirm password:', f.pw2),
      h('div', { class: 'col' }, h('label', { class: 'ck' }, ck.must, 'User must change password at next logon'), h('label', { class: 'ck' }, ck.cant, 'User cannot change password'), h('label', { class: 'ck' }, ck.never, 'Password never expires'), h('label', { class: 'ck' }, ck.dis, 'Account is disabled')),
      h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: create }, 'Create'), h('button', { class: 'btn', onclick: () => done(null) }, 'Close'))));
    setTimeout(() => f.name.focus(), 40);
  } });
}
async function setPwDlg(name, parent, tok) {
  const u = userByName(name);
  if (u && u.fixed) return errBox('The password of Master is fixed (1234) in Windows Lab and can\'t be changed.', parent, 'Set Password');
  const go = await msgBox({ title: 'Set Password for ' + name, parent, icon: 'warn', text: 'Resetting this password might cause irreversible loss of information for this user account. For security reasons, Windows protects certain information by making it impossible to access if the user\'s password is reset.\n\nYou should use this command only if a user has forgotten his or her password and does not have a password reset disk.', buttons: ['Proceed', 'Cancel'] });
  if (go !== 'Proceed') return;
  dialogWin({ title: 'Set Password for ' + name, parent, w: 420, h: 220, build(win, done) {
    const a = h('input', { type: 'password' }), b = h('input', { type: 'password' });
    const ok = () => {
      if (a.value !== b.value) return errBox('The passwords you typed do not match.', win, 'Local Users and Groups');
      try { setPassword(name, a.value, tok()); done(true); infoBox('The password has been set.', parent, 'Local Users and Groups'); } catch (e) { errBox(e.message, win, 'Local Users and Groups'); }
    };
    win.body.appendChild(h('div', { class: 'dlg' }, h('div', { class: 'form' }, 'New password:', a, 'Confirm password:', b), h('div', { style: { flex: 1 } }), h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: ok }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
    setTimeout(() => a.focus(), 40);
  } });
}
function userProps(name, parent, tok) {
  const u = userByName(name);
  if (!u) return;
  dialogWin({ title: name + ' Properties', parent, w: 420, h: 480, build(win, done) {
    const full = h('input', { value: u.full, style: { width: '100%' } }), desc = h('input', { value: u.desc, style: { width: '100%' } });
    const ck = { must: h('input', { type: 'checkbox', checked: !!u.mustChange }), cant: h('input', { type: 'checkbox', checked: !!u.cantChange }), never: h('input', { type: 'checkbox', checked: !!u.neverExpires }), dis: h('input', { type: 'checkbox', checked: !!u.disabled }), lock: h('input', { type: 'checkbox', checked: !!lockInfo(u), disabled: !lockInfo(u) }) };
    const groups = groupsOf(u.name);
    const memberList = h('div', { class: 'acl', style: { maxHeight: '200px', minHeight: '160px' } });
    let sel = null;
    const drawM = () => { clear(memberList); for (const g of groupsOf(u.name)) memberList.appendChild(h('div', { class: 'ae' + (sel === g ? ' sel' : ''), onclick: () => { sel = g; drawM(); } }, icon('group'), g)); };
    const t = tabs([
      { label: 'General', render: pg => { pg.append(h('div', { class: 'phead' }, icon('userico'), h('b', null, u.name)), h('div', { class: 'form' }, 'Full name:', full, 'Description:', desc), h('div', { class: 'sep' }), h('div', { class: 'col' }, h('label', { class: 'ck' }, ck.must, 'User must change password at next logon'), h('label', { class: 'ck' }, ck.cant, 'User cannot change password'), h('label', { class: 'ck' }, ck.never, 'Password never expires'), h('label', { class: 'ck' }, ck.dis, 'Account is disabled'), h('label', { class: 'ck' + (lockInfo(u) ? '' : ' dis') }, ck.lock, 'Account is locked out'))); } },
      { label: 'Member Of', render: pg => { drawM(); pg.append(h('div', null, 'Member of:'), memberList, h('div', { class: 'btns', style: { justifyContent: 'flex-start', marginTop: '8px' } },
        h('button', { class: 'btn', onclick: async () => { const g = await pickGroup(win); if (!g) return; try { addMember(g, u.name, tok()); drawM(); } catch (e) { errBox(e.message, win, 'Local Users and Groups'); } } }, 'Add...'),
        h('button', { class: 'btn', onclick: () => { if (!sel) return; try { removeMember(sel, u.name, tok()); sel = null; drawM(); } catch (e) { errBox(e.message, win, 'Local Users and Groups'); } } }, 'Remove')),
        h('p', { class: 'small muted' }, 'Changes to a user\'s group membership are not effective until the next time the user logs on.')); } },
      { label: 'Profile', render: pg => pg.append(h('div', { class: 'form' }, 'Profile path:', h('input', { disabled: true }), 'Logon script:', h('input', { disabled: true }), 'Local path:', h('input', { disabled: true, value: u.profile ? 'C:\\Users\\' + u.name : '' })), h('p', { class: 'small muted' }, `SID: ${userSid(u.name)}`)) },
    ]);
    const apply = () => { try { updateUser(u.name, { full: full.value, desc: desc.value, mustChange: ck.must.checked, cantChange: ck.cant.checked, neverExpires: ck.never.checked, disabled: ck.dis.checked, unlock: lockInfo(u) && !ck.lock.checked }, tok()); return true; } catch (e) { errBox(e.message, win, 'Local Users and Groups'); return false; } };
    win.body.appendChild(h('div', { class: 'props' }, t.el, h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => { if (apply()) done(true); } }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn', onclick: apply }, 'Apply'))));
  } });
}
function pickGroup(parent) {
  return dialogWin({ title: 'Select Groups', parent, w: 380, h: 380, build(win, done) {
    let sel = null;
    const list = h('div', { class: 'acl', style: { maxHeight: '240px', minHeight: '240px' } });
    for (const g of ST.groups) { const r = h('div', { class: 'ae', onclick: () => { sel = g.name; $$('.ae', list).forEach(x => x.classList.toggle('sel', x === r)); }, ondblclick: () => done(g.name) }, icon('group'), g.name); list.appendChild(r); }
    win.body.appendChild(h('div', { class: 'dlg' }, 'Select a group:', list, h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => done(sel) }, 'OK'), h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'))));
  } });
}
function groupProps(name, parent, tok) {
  const g = groupByName(name);
  dialogWin({ title: name + ' Properties', parent, w: 420, h: 460, build(win, done) {
    let sel = null;
    const list = h('div', { class: 'acl', style: { maxHeight: '220px', minHeight: '200px' } });
    const draw = () => { clear(list); for (const m of g.members) list.appendChild(h('div', { class: 'ae' + (sel === m ? ' sel' : ''), onclick: () => { sel = m; draw(); } }, icon('userico'), m)); if (g.name === 'Users') for (const m of ['NT AUTHORITY\\Authenticated Users', 'NT AUTHORITY\\INTERACTIVE']) list.appendChild(h('div', { class: 'ae' }, icon('group'), m)); };
    draw();
    const add = async () => {
      const n = await promptBox({ title: 'Select Users', label: 'Enter the object names to select (examples: Guest; Master):', parent: win });
      if (!n) return;
      for (const x of n.split(';').map(s => s.trim()).filter(Boolean)) { try { addMember(g.name, x, tok()); } catch (e) { errBox(e.message.includes('no such') ? `An object named "${x}" cannot be found. Check the selected object types and location for accuracy and ensure that you typed the object name correctly, or remove this object from the selection.` : e.message, win, 'Name Not Found'); } }
      draw();
    };
    win.body.appendChild(h('div', { class: 'props' }, h('div', { class: 'dlg' }, h('div', { class: 'phead' }, icon('group'), h('b', null, g.name)), h('div', { class: 'form' }, 'Description:', h('input', { value: g.desc, disabled: true })), h('div', null, 'Members:'), list,
      h('div', { class: 'btns', style: { justifyContent: 'flex-start' } }, h('button', { class: 'btn', onclick: add }, 'Add...'), h('button', { class: 'btn', onclick: () => { if (!sel) return; try { removeMember(g.name, sel, tok()); sel = null; draw(); } catch (e) { errBox(e.message, win, 'Local Users and Groups'); } } }, 'Remove'))),
      h('div', { class: 'dlgfoot' }, h('button', { class: 'btn primary', onclick: () => done(true) }, 'OK'))));
  } });
}
