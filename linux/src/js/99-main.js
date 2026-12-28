// ---------- start the machine ----------
function startLab() {
  ST = loadState();
  if (!ST) {
    ST = createMachine();
    genHistory();
    saveNow();
  }
  migrateState();
  shellInit();
  powerOn();
}

function repairFsSizes(node) {
  if (!node) return;
  if (node.t === 'd' && node.c) {
    for (const k in node.c) repairFsSizes(node.c[k]);
  } else if (node.t === 'f' && typeof node.s === 'string') {
    if (node.text == null) node.text = node.s;
    node.s = new Blob([node.text]).size;
  }
}

function migrateState() {
  repairFsSizes(ST.fs);
  ST.mounts = ST.mounts || [];
  ST.journal = ST.journal || [];
  ST.wtmp = ST.wtmp || [];
  ST.btmp = ST.btmp || [];
  const ub = getNode('/usr/bin');
  if (ub && ub.t === 'd') {
    for (const [n, s, d, m] of BIN_LIST) if (!ub.c[n]) ub.c[n] = B(n, s, d, m ? { mode: m } : {});
  }
  const us = getNode('/usr/sbin');
  if (us && us.t === 'd') {
    for (const [n, s, d] of SBIN_LIST) if (!us.c[n]) us.c[n] = B(n, s, d);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startLab); else startLab();

// Handle for debugging and automated verification
window.__lab = {
  get ST() { return ST; },
  set ST(v) { ST = v; },
  RT, WM, SH, CMDS,
  createMachine, genHistory, bootCore, logonCore, spawnProc, renderDesktopIcons,
  launchApp, createBashContext, runBashLine,
  usbPlug, usbUnplug, lockWorkstation, signOut, powerAction,
  ufwCheck, clamScanPath, fsRead, fsWrite, fsChmod, makeToken, hashFile,
};
