// ---------- DISKPART (read-only: LIST / SELECT / DETAIL; commands that change disks are turned off) ----------
const MB = 1048576;
function dpSize(b) {
  if (b >= 10 * 1073741824) return Math.floor(b / 1073741824) + ' GB';
  if (b >= 10 * MB) return Math.floor(b / MB) + ' MB';
  if (b >= 10 * 1024) return Math.floor(b / 1024) + ' KB';
  return b + ' B';
}
// the machine's disks, built from the same numbers Explorer and fsutil use
function dpLayout() {
  const recSize = HW.diskBytes - 2 * MB - 100 * MB - 16 * MB - C_TOTAL;
  const c = driveOf('C');
  const cShrink = (ST && ST.cShrinkBytes) || 0;
  const cSize = C_TOTAL - cShrink;
  const d0parts = [
    { type: 'System', size: 100 * MB, off: MB, vol: { ltr: '', label: '', fs: 'FAT32', info: 'System', free: 70 * MB } },
    { type: 'Reserved', size: 16 * MB, off: 101 * MB, vol: null },
    { type: 'Primary', size: cSize, off: 117 * MB, vol: { ltr: 'C', label: '', fs: 'NTFS', info: 'Boot', free: c.total - driveUsed(c) } },
  ];
  let curOff = 117 * MB + cSize;
  let extraSum = 0;
  for (const v of (ST && ST.extraVols) || []) {
    const used = treeSize(v.root);
    d0parts.push({ type: 'Primary', size: v.size, off: curOff, vol: { ltr: v.letter, label: v.label || 'New Volume', fs: v.fs || 'NTFS', info: '', free: Math.max(0, v.size - used), extraId: v.id } });
    curOff += v.size;
    extraSum += v.size;
  }
  d0parts.push({ type: 'Recovery', size: recSize, off: 117 * MB + C_TOTAL, vol: { ltr: '', label: '', fs: 'NTFS', info: 'Hidden', free: recSize - 430 * MB } });
  const unalloc = Math.max(0, cShrink - extraSum);
  const disks = [{ id: 0, model: HW.disk, size: HW.diskBytes, free: MB + unalloc, gpt: true, bus: 'NVMe', boot: true, guid: '{7C3A1E52-8F4B-4D6A-9E21-3B5C0D8A4F17}', loc: 'PCIROOT(0)#PCI(1D00)#PCI(0000)#NVME(P00T00L00)', parts: d0parts }];
  if (usbReady()) {
    const u = driveOf(ST.usb.letter);
    disks.push({ id: 1, model: `${USB_DEV.vendor} ${USB_DEV.product} USB Device`, size: USB_DEV.size + MB, free: 0, gpt: false, bus: 'USB', removable: true, guid: '1A2B3C4D', loc: 'UNAVAILABLE',
      parts: [{ type: 'Primary', size: USB_DEV.size, off: MB, vol: { ltr: ST.usb.letter, label: USB_DEV.label, fs: 'FAT32', info: '', free: u.total - driveUsed(u), removable: true } }] });
  }
  const vols = [];
  for (const d of disks) d.parts.forEach((p, i) => { p.num = i + 1; p.disk = d; if (p.vol) { p.vol.part = p; p.vol.disk = d; p.vol.size = p.size; vols.push(p.vol); } });
  // like on a real PC the volume with the drive letter C comes first, then System and Recovery
  vols.sort((x, y) => (y.ltr === 'C') - (x.ltr === 'C'));
  vols.forEach((v, i) => { v.num = i; });
  return { disks, vols };
}
const DP_HELP = `
Microsoft DiskPart version 10.0.${OS.build}.1150

ACTIVE      - Mark the selected partition as active.
ASSIGN      - Assign a drive letter or mount point to the selected volume.
CLEAN       - Clear the configuration information, or all information, off the
              disk.
CREATE      - Create a volume, partition or virtual disk.
DELETE      - Delete an object.
DETAIL      - Provide details about an object.
EXIT        - Exit DiskPart.
FORMAT      - Format the volume or partition.
HELP        - Display a list of commands.
LIST        - Display a list of objects.
REM         - Does nothing. This is used to comment scripts.
RESCAN      - Rescan the computer looking for disks and volumes.
SELECT      - Shift the focus to an object.

Windows Lab: LIST, SELECT, DETAIL, RESCAN, HELP and EXIT work here.
Commands that change disks (CLEAN, FORMAT, DELETE, CREATE ...) are turned off.
`;
const DP_WRITE = ['active', 'add', 'assign', 'attach', 'attributes', 'automount', 'break', 'clean', 'compact', 'convert', 'create', 'delete', 'detach', 'expand', 'extend', 'format', 'gpt', 'import', 'inactive', 'merge', 'offline', 'online', 'recover', 'remove', 'repair', 'retain', 'san', 'setid', 'shrink', 'uniqueid'];
function dpBanner() { return `\nMicrosoft DiskPart version 10.0.${OS.build}.1150\n\nCopyright (C) Microsoft Corporation.\nOn computer: ${ST.hostname}\n`; }
function dpDiskTable(disks, sel) {
  const rows = ['  Disk ###  Status         Size     Free     Dyn  Gpt', '  --------  -------------  -------  -------  ---  ---'];
  for (const d of disks) rows.push(`${sel === d.id ? '*' : ' '} ${('Disk ' + d.id).padEnd(8)}  ${'Online'.padEnd(13)}  ${dpSize(d.size).padStart(7)}  ${dpSize(d.free).padStart(7)}  ${'   '}  ${d.gpt ? ' * ' : '   '}`.replace(/\s+$/, ''));
  return rows.join('\n');
}
function dpVolTable(vols, sel) {
  const rows = ['  Volume ###  Ltr  Label        Fs     Type        Size     Status     Info', '  ----------  ---  -----------  -----  ----------  -------  ---------  --------'];
  for (const v of vols) rows.push(`${sel === v.num ? '*' : ' '} ${('Volume ' + v.num).padEnd(10)}  ${v.ltr ? ' ' + v.ltr + ' ' : '   '}  ${v.label.slice(0, 11).padEnd(11)}  ${v.fs.padEnd(5)}  ${(v.removable ? 'Removable' : 'Partition').padEnd(10)}  ${dpSize(v.size).padStart(7)}  ${'Healthy'.padEnd(9)}  ${v.info}`.replace(/\s+$/, ''));
  return rows.join('\n');
}
// one line typed at the DISKPART> prompt
function diskpartLine(T, line) {
  const dp = T.dp = T.dp || { disk: null, vol: null, part: null };
  const a = line.trim().split(/\s+/).filter(Boolean);
  const out = s => T.print('\n' + s + '\n');
  if (!a.length) return;
  const cmd = lc(a[0]), obj = lc(a[1] || ''), arg = a[2];
  const L = dpLayout();
  const disk = L.disks.find(d => d.id === dp.disk), vol = L.vols.find(v => v.num === dp.vol);
  const part = disk && disk.parts.find(p => p.num === dp.part);
  if (cmd === 'rem') return;
  if (cmd === 'exit') {
    T.print('\nLeaving DiskPart...');
    T.dp = null;
    for (const p of procsByName('diskpart.exe').filter(p => p.pid === T.dpPid)) killProc(p.pid);
    if (T.stack.length) { T.mode = T.stack.pop(); T.setTitle(T.dpTitle); T.print(''); }
    else setTimeout(() => T.win.close(), 500);
    return;
  }
  if (cmd === 'help' || cmd === '?') return T.print(DP_HELP);
  if (cmd === 'rescan') return out('Please wait while DiskPart scans your configuration...\n\nDiskPart has finished scanning your configuration.');
  if (DP_WRITE.includes(cmd)) return out(`Windows Lab: ${cmd.toUpperCase()} changes disks, so it is turned off in this lab.\nTry LIST DISK, LIST VOLUME, SELECT VOLUME C and DETAIL VOLUME instead.`);
  if (cmd === 'list') {
    if (obj === 'disk') return out(dpDiskTable(L.disks, dp.disk));
    if (obj === 'volume' || obj === 'vol') return out(dpVolTable(L.vols, dp.vol));
    if (obj === 'partition' || obj === 'part') {
      if (!disk) return out('There is no disk selected to list partitions.\n\nSelect a disk and try again.');
      const rows = ['  Partition ###  Type              Size     Offset', '  -------------  ----------------  -------  -------'];
      for (const p of disk.parts) rows.push(`${dp.part === p.num ? '*' : ' '} ${('Partition ' + p.num).padEnd(13)}  ${p.type.padEnd(16)}  ${dpSize(p.size).padStart(7)}  ${dpSize(p.off).padStart(7)}`);
      return out(rows.join('\n'));
    }
    return out('Microsoft DiskPart version 10.0.' + OS.build + '.1150\n\nDISK        - Display a list of disks. For example, LIST DISK.\nPARTITION   - Display a list of partitions on the selected disk.\n              For example, LIST PARTITION.\nVOLUME      - Display a list of volumes. For example, LIST VOLUME.\nVDISK       - Displays a list of virtual disks.');
  }
  if (cmd === 'select' || cmd === 'sel') {
    if (obj === 'disk') {
      const d = L.disks.find(x => String(x.id) === arg);
      if (!d) { dp.disk = null; dp.part = null; return out('The disk you specified is not valid.\n\nThere is no disk selected.'); }
      dp.disk = d.id; dp.part = null;
      return out(`Disk ${d.id} is now the selected disk.`);
    }
    if (obj === 'volume' || obj === 'vol') {
      const v = L.vols.find(x => String(x.num) === arg || (x.ltr && lc(x.ltr) === lc(String(arg || '').replace(/:\\?$/, ''))));
      if (!v) { dp.vol = null; return out('The volume you specified is not valid.\n\nThere is no volume selected.'); }
      dp.vol = v.num; dp.disk = v.disk.id; dp.part = v.part.num;
      return out(`Volume ${v.num} is the selected volume.`);
    }
    if (obj === 'partition' || obj === 'part') {
      if (!disk) return out('There is no disk selected to set the partition.\n\nSelect a disk and try again.');
      const p = disk.parts.find(x => String(x.num) === arg);
      if (!p) { dp.part = null; return out('The partition you specified is not valid.\n\nThere is no partition selected.'); }
      dp.part = p.num; dp.vol = p.vol ? p.vol.num : null;
      return out(`Partition ${p.num} is now the selected partition.`);
    }
    return out('Microsoft DiskPart version 10.0.' + OS.build + '.1150\n\nDISK        - Shift the focus to a disk. For example, SELECT DISK.\nPARTITION   - Shift the focus to a partition. For example, SELECT PARTITION.\nVOLUME      - Shift the focus to a volume. For example, SELECT VOLUME.\nVDISK       - Shift the focus to a virtual disk. For example, SELECT VDISK.');
  }
  if (cmd === 'detail') {
    if (obj === 'disk') {
      if (!disk) return out('There is no disk selected.\n\nPlease select a disk and try again.');
      const vs = L.vols.filter(v => v.disk === disk);
      return out(`${disk.model}\nDisk ID: ${disk.guid}\nType   : ${disk.bus}\nStatus : Online\nPath   : 0\nTarget : 0\nLUN ID : 0\nLocation Path : ${disk.loc}\nCurrent Read-only State : No\nRead-only  : No\nBoot Disk  : ${disk.boot ? 'Yes' : 'No'}\nPagefile Disk  : ${disk.boot && ST.fs.c['pagefile.sys'] ? 'Yes' : 'No'}\nHibernation File Disk  : No\nCrashdump Disk  : ${disk.boot ? 'Yes' : 'No'}\nClustered Disk  : No\n\n${dpVolTable(vs, dp.vol)}`);
    }
    if (obj === 'volume' || obj === 'vol') {
      if (!vol) return out('There is no volume selected.\n\nPlease select a volume and try again.');
      return out(`${dpDiskTable([vol.disk], vol.disk.id)}\n\nRead-only              : No\nHidden                 : ${vol.info === 'Hidden' ? 'Yes' : 'No'}\nNo Default Drive Letter: ${vol.ltr ? 'No' : 'Yes'}\nShadow Copies          : No\nOffline                : No\nBitLocker Encrypted    : No\nInstallable            : ${vol.ltr === 'C' ? 'Yes' : 'No'}\n\nVolume Capacity        : ${dpSize(vol.size).padStart(7)}\nVolume Free Space      : ${dpSize(Math.max(0, vol.free)).padStart(7)}`);
    }
    if (obj === 'partition' || obj === 'part') {
      if (!part) return out('There is no partition selected.\n\nPlease select a partition and try again.');
      const typeId = { System: 'c12a7328-f81f-11d2-ba4b-00a0c93ec93b', Reserved: 'e3c9e316-0b5c-4db8-817d-f92df00215ae', Primary: 'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7', Recovery: 'de94bba4-06d1-4d40-a16a-bfd50179d6ac' }[part.type];
      return out(`Partition ${part.num}\nType    : ${disk.gpt ? typeId : '0C'}\nHidden  : ${part.type === 'Recovery' ? 'Yes' : 'No'}\nRequired: ${part.type === 'Recovery' || part.type === 'System' ? 'Yes' : 'No'}\nAttrib  : 0X${part.type === 'Recovery' ? '8000000000000001' : '0000000000000000'}\nOffset in Bytes: ${part.off}\n\n${part.vol ? dpVolTable([part.vol], dp.vol) : 'There is no volume associated with this partition.'}`);
    }
    return out('Microsoft DiskPart version 10.0.' + OS.build + '.1150\n\nDISK        - Display the properties of the selected disk.\nPARTITION   - Display the properties of the selected partition.\nVOLUME      - Display the properties of the selected volume.\nVDISK       - Displays the properties of the selected virtual disk.');
  }
  T.print(DP_HELP);
}
// start DiskPart inside an (elevated) console
function diskpartEnter(T, standalone) {
  const p = spawnProc({ name: 'diskpart.exe', path: 'C:\\Windows\\System32\\diskpart.exe', desc: 'Microsoft DiskPart', user: T.user, kind: 'bg', mem: 9100, elevated: true, cmd: 'diskpart', ppid: T.win && T.win.proc }, true);
  if (!standalone) T.stack.push(T.mode);
  T.dpPid = p.pid; T.dpTitle = (T.win && T.win.title) || ''; T.mode = 'diskpart'; T.dp = { disk: null, vol: null, part: null };
  T.setTitle('Administrator: C:\\Windows\\System32\\diskpart.exe');
  T.print(dpBanner());
}
CMDS.diskpart = (T, a, io) => {
  if (!T.elevated) { launchApp('diskpart'); return; }   // DiskPart needs admin rights: UAC, then its own window
  diskpartEnter(T, false);
};
