// ---------- Photos: Lightweight Image Viewer & Binary JPEG/PNG EXIF Inspector ----------

const PHOTOS_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'];

function photosDataUrlToBytes(dataUrl) {
  const s = String(dataUrl || '');
  const idx = s.indexOf(',');
  if (idx < 0) return null;
  const hdr = s.slice(0, idx);
  const body = s.slice(idx + 1);
  try {
    if (/;base64/i.test(hdr)) {
      let bin;
      if (typeof atob === 'function') bin = atob(body);
      else if (typeof Buffer !== 'undefined') bin = Buffer.from(body, 'base64').toString('binary');
      else return null;
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
      return out;
    }
    const dec = decodeURIComponent(body);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(dec) : null;
  } catch (e) {
    return null;
  }
}

// Parse JPEG SOF dimensions + TIFF EXIF (IFD0 + ExifIFD + GPS pointer)
function photosParseJpeg(bytes) {
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const out = { format: 'JPEG', width: 0, height: 0, precision: 0, components: 0, exif: {} };

  const u16 = (off, le) => {
    if (off < 0 || off + 1 >= bytes.length) return 0;
    return le ? (bytes[off] | (bytes[off + 1] << 8)) : ((bytes[off] << 8) | bytes[off + 1]);
  };
  const u32 = (off, le) => {
    if (off < 0 || off + 3 >= bytes.length) return 0;
    return le
      ? ((bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0)
      : (((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0);
  };
  const ascii = (off, len) => {
    let s = '';
    const end = Math.min(bytes.length, off + len);
    for (let i = off; i < end; i++) {
      if (bytes[i] === 0) break;
      s += String.fromCharCode(bytes[i]);
    }
    return s.trim();
  };

  function parseTiff(tStart, tEnd) {
    if (tStart + 8 > tEnd) return;
    const ord = String.fromCharCode(bytes[tStart], bytes[tStart + 1]);
    if (ord !== 'II' && ord !== 'MM') return;
    const le = ord === 'II';
    if (u16(tStart + 2, le) !== 42) return;
    const ifd0Rel = u32(tStart + 4, le);

    const TYPE_SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    const ORIENT = { 1: 'Normal (Top-left)', 3: 'Rotated 180°', 6: 'Rotated 90° CW', 8: 'Rotated 270° CW' };

    function readIfd(relOff) {
      const base = tStart + relOff;
      if (base < tStart || base + 2 > tEnd) return [];
      const count = u16(base, le);
      const recs = [];
      for (let i = 0; i < count; i++) {
        const e = base + 2 + i * 12;
        if (e + 12 > tEnd) break;
        const tag = u16(e, le);
        const type = u16(e + 2, le);
        const cnt = u32(e + 4, le);
        const sz = (TYPE_SZ[type] || 1) * cnt;
        const valOff = sz <= 4 ? (e + 8) : (tStart + u32(e + 8, le));
        recs.push({ tag, type, cnt, sz, valOff });
      }
      return recs;
    }

    const readNum = (rec) => {
      if (rec.valOff < tStart || rec.valOff >= tEnd) return null;
      if (rec.type === 3) return u16(rec.valOff, le);
      if (rec.type === 4 || rec.type === 9) return u32(rec.valOff, le);
      if (rec.type === 5 || rec.type === 10) {
        if (rec.valOff + 8 > tEnd) return null;
        const num = u32(rec.valOff, le), den = u32(rec.valOff + 4, le);
        return den ? { num, den, val: num / den } : { num, den: 1, val: num };
      }
      return null;
    };

    const ifd0 = readIfd(ifd0Rel);
    let exifRel = 0;
    for (const r of ifd0) {
      if (r.tag === 0x010f && r.type === 2) out.exif.Make = ascii(r.valOff, r.cnt);
      else if (r.tag === 0x0110 && r.type === 2) out.exif.Model = ascii(r.valOff, r.cnt);
      else if (r.tag === 0x0112) { const v = readNum(r); if (v != null) out.exif.Orientation = ORIENT[v] || String(v); }
      else if (r.tag === 0x0131 && r.type === 2) out.exif.Software = ascii(r.valOff, r.cnt);
      else if (r.tag === 0x0132 && r.type === 2) out.exif.DateTime = ascii(r.valOff, r.cnt);
      else if (r.tag === 0x8769) exifRel = readNum(r) || 0;
      else if (r.tag === 0x8825 && readNum(r)) out.exif.GPS = 'Present (GPS IFD)';
    }

    if (exifRel) {
      for (const r of readIfd(exifRel)) {
        if (r.tag === 0x9003 && r.type === 2) out.exif.DateTimeOriginal = ascii(r.valOff, r.cnt);
        else if (r.tag === 0x829a) {
          const rat = readNum(r);
          if (rat && typeof rat === 'object') {
            out.exif.ExposureTime = rat.val >= 1 ? `${rat.val.toFixed(1)} s` : `1/${Math.max(1, Math.round(rat.den / Math.max(1, rat.num)))} s`;
          }
        } else if (r.tag === 0x829d) {
          const rat = readNum(r);
          if (rat && typeof rat === 'object') out.exif.FNumber = `f/${Number(rat.val.toFixed(1))}`;
        } else if (r.tag === 0x8827) {
          const v = readNum(r);
          if (v != null) out.exif.ISOSpeedRatings = String(v);
        } else if (r.tag === 0x920a) {
          const rat = readNum(r);
          if (rat && typeof rat === 'object') out.exif.FocalLength = `${Number(rat.val.toFixed(1))} mm`;
        }
      }
    }
  }

  let pos = 2;
  while (pos + 3 < bytes.length) {
    if (bytes[pos] !== 0xff) { pos++; continue; }
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) break;
    const marker = bytes[pos++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (pos + 1 >= bytes.length) break;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.length) break;
    const dataOff = pos + 2;

    if (marker === 0xe1 && segLen >= 14) {
      if (ascii(dataOff, 6) === 'Exif' && bytes[dataOff + 4] === 0 && bytes[dataOff + 5] === 0) {
        parseTiff(dataOff + 6, pos + segLen);
      }
    } else if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && segLen >= 8 && !out.width) {
      out.precision = bytes[dataOff];
      out.height = (bytes[dataOff + 1] << 8) | bytes[dataOff + 2];
      out.width = (bytes[dataOff + 3] << 8) | bytes[dataOff + 4];
      out.components = bytes[dataOff + 5];
    }
    pos += segLen;
  }
  return out;
}

function photosParsePng(bytes) {
  if (!bytes || bytes.length < 26) return null;
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null;
  const u32 = o => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const colNames = { 0: 'Grayscale', 2: 'RGB Truecolor', 3: 'Indexed Palette', 4: 'Grayscale + Alpha', 6: 'RGBA Truecolor' };
  return {
    format: 'PNG',
    width: u32(16),
    height: u32(20),
    precision: bytes[24],
    components: colNames[bytes[25]] || String(bytes[25]),
    exif: {},
  };
}

function photosInspectDataUrl(dataUrl, fileName) {
  const bytes = photosDataUrlToBytes(dataUrl);
  if (bytes) {
    const j = photosParseJpeg(bytes);
    if (j) return j;
    const p = photosParsePng(bytes);
    if (p) return p;
  }
  const e = extOf(fileName || '').toUpperCase();
  return { format: e || 'IMAGE', width: 0, height: 0, exif: {} };
}

function photosSampleAsset(path, node) {
  const nm = lc(baseName(path || (node && node.n) || 'image.jpg'));
  let svg, meta;
  if (nm === 'img0.jpg') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0a2a5e"/><stop offset="50%" stop-color="#1557b0"/><stop offset="100%" stop-color="#2ea3ff"/></linearGradient></defs><rect width="1280" height="720" fill="url(#bg)"/><path d="M560 520 C420 420 440 240 620 210 C510 310 530 430 670 490 Z" fill="#70c8ff" opacity="0.85"/><path d="M640 500 C540 360 610 170 810 185 C690 270 675 390 770 480 Z" fill="#3a9df2" opacity="0.9"/><path d="M720 495 C670 365 770 235 915 265 C815 320 790 415 845 485 Z" fill="#1769d4" opacity="0.88"/><text x="36" y="688" fill="rgba(255,255,255,0.65)" font-family="Segoe UI,sans-serif" font-size="22">Windows Wallpaper — img0.jpg (Placeholder)</text></svg>`;
    meta = { format: 'JPEG (Sample Preview)', width: 1280, height: 720, precision: 8, components: 3, exif: { Make: 'Microsoft', Model: 'Windows Bloom Render', DateTimeOriginal: '2024:09:14 10:00:00', Software: 'Windows Asset Pipeline' } };
  } else if (nm === 'img19.jpg') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="d" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#111827"/><stop offset="55%" stop-color="#1e3a5f"/><stop offset="100%" stop-color="#3b2667"/></linearGradient></defs><rect width="1280" height="720" fill="url(#d)"/><circle cx="660" cy="340" r="190" fill="rgba(96,205,255,0.22)"/><path d="M490 480 C430 330 560 190 740 220 C620 280 610 400 715 470 Z" fill="#2563eb" opacity="0.85"/><text x="36" y="688" fill="rgba(255,255,255,0.65)" font-family="Segoe UI,sans-serif" font-size="22">Windows Dark Wallpaper — img19.jpg (Placeholder)</text></svg>`;
    meta = { format: 'JPEG (Sample Preview)', width: 1280, height: 720, precision: 8, components: 3, exif: { Make: 'Microsoft', Model: 'Windows Dark Bloom', DateTimeOriginal: '2024:09:14 10:05:00', Software: 'Windows Asset Pipeline' } };
  } else if (nm === 'holiday.jpg' || nm === 'photo-001.jpg') {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c6bed"/><stop offset="65%" stop-color="#8ec5fc"/><stop offset="100%" stop-color="#fceabb"/></linearGradient></defs><rect width="1200" height="540" fill="url(#sky)"/><circle cx="910" cy="210" r="78" fill="#ffe27a"/><path d="M0 520 L260 320 L510 510 L760 285 L1040 495 L1200 390 L1200 540 L0 540 Z" fill="#2e5266"/><rect y="535" width="1200" height="265" fill="#1b7ca8"/><path d="M0 600 Q300 570 600 600 T1200 600" stroke="rgba(255,255,255,0.35)" stroke-width="4" fill="none"/><text x="36" y="762" fill="rgba(255,255,255,0.8)" font-family="Segoe UI,sans-serif" font-size="22">${esc(node ? node.n : nm)} — Simulated Lab JPEG</text></svg>`;
    meta = { format: 'JPEG (Sample Preview)', width: 1200, height: 800, precision: 8, components: 3, exif: { Make: 'Nikon', Model: 'Z6 II', DateTimeOriginal: '2024:07:18 17:42:10', ExposureTime: '1/500 s', FNumber: 'f/8', ISOSpeedRatings: '200', FocalLength: '35 mm' } };
  } else {
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="640" viewBox="0 0 960 640"><rect width="960" height="640" fill="#1e2430"/><rect x="48" y="48" width="864" height="544" rx="14" fill="#293244" stroke="#46546e" stroke-width="3"/><text x="480" y="305" text-anchor="middle" fill="#e2e8f0" font-family="Segoe UI,sans-serif" font-size="30" font-weight="600">${esc(node ? node.n : nm)}</text><text x="480" y="350" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI,sans-serif" font-size="18">No embedded raster data — import a real image from your PC</text></svg>`;
    meta = { format: (extOf(nm) || 'IMG').toUpperCase() + ' (Placeholder)', width: 960, height: 640, exif: {} };
  }
  return { url: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg), meta };
}

function openPhotos(c) {
  const win = openWin({
    title: 'Photos',
    icon: 'img',
    app: 'photos',
    proc: c && c.pid,
    w: 920, h: 610, minW: 540, minH: 380,
  });

  const st = {
    path: null,
    node: null,
    url: '',
    meta: null,
    zoom: 1,
    fitMode: true,
    rot: 0,
    showInfo: true,
    siblings: [],
  };

  const bOpen = h('button', { class: 'btn sm', title: 'Open image from Windows Lab' }, 'Open...');
  const bImport = h('button', { class: 'btn sm primary', title: 'Import a real JPEG/PNG from your PC' }, 'Import from PC');
  const bPrev = h('button', { class: 'btn sm', title: 'Previous image in folder' }, '‹');
  const bNext = h('button', { class: 'btn sm', title: 'Next image in folder' }, '›');
  const bZoomOut = h('button', { class: 'btn sm', title: 'Zoom out (-)' }, '−');
  const zoomLbl = h('span', { class: 'ph-zoom-lbl' }, 'Fit');
  const bZoomIn = h('button', { class: 'btn sm', title: 'Zoom in (+)' }, '+');
  const bFit = h('button', { class: 'btn sm', title: 'Fit to window (0)' }, 'Fit');
  const bRotL = h('button', { class: 'btn sm', title: 'Rotate left' }, '↺');
  const bRotR = h('button', { class: 'btn sm', title: 'Rotate right (R)' }, '↻');
  const bInfo = h('button', { class: 'btn sm on', title: 'Toggle EXIF / File info (I)' }, 'EXIF / Info');
  const bSave = h('button', { class: 'btn sm', title: 'Save copy to Windows Lab' }, 'Save As...');

  const bar = h('div', { class: 'ph-bar' },
    bOpen, bImport, h('span', { class: 'ph-sep' }),
    bPrev, bNext, h('span', { class: 'ph-sep' }),
    bZoomOut, zoomLbl, bZoomIn, bFit, h('span', { class: 'ph-sep' }),
    bRotL, bRotR, h('span', { class: 'ph-sep' }),
    bInfo, bSave);

  const stage = h('div', { class: 'ph-stage' });
  const infoPane = h('div', { class: 'ph-info' });
  const main = h('div', { class: 'ph-main' }, stage, infoPane);
  const statusEl = h('div', { class: 'ph-status' });
  const fileInp = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  const appEl = h('div', { class: 'ph-app', tabindex: 0 }, bar, main, statusEl, fileInp);
  win.body.appendChild(appEl);

  let imgEl = null;

  function applyTransform() {
    if (imgEl) {
      if (st.fitMode) {
        imgEl.style.maxWidth = st.rot % 180 ? '72%' : '96%';
        imgEl.style.maxHeight = st.rot % 180 ? '72%' : '96%';
        imgEl.style.transform = st.rot ? `rotate(${st.rot}deg)` : 'none';
        zoomLbl.textContent = 'Fit';
      } else {
        imgEl.style.maxWidth = 'none';
        imgEl.style.maxHeight = 'none';
        imgEl.style.transform = `scale(${st.zoom}) rotate(${st.rot}deg)`;
        zoomLbl.textContent = `${Math.round(st.zoom * 100)}%`;
      }
    }
    bFit.classList.toggle('on', st.fitMode);
    bInfo.classList.toggle('on', st.showInfo);
    infoPane.classList.toggle('hidden', !st.showInfo);
  }

  function renderInfo() {
    clear(infoPane);
    if (!st.node) {
      infoPane.appendChild(h('div', { class: 'small muted' }, 'Open a JPEG, PNG, or other image to inspect dimensions and EXIF tags.'));
      return;
    }
    const m = st.meta || {};
    const ex = m.exif || {};
    const addSec = (title, pairs) => {
      const clean = pairs.filter(([, v]) => v !== undefined && v !== null && v !== '');
      if (!clean.length) return;
      infoPane.appendChild(h('div', { class: 'ph-sec-title' }, title));
      const kv = h('div', { class: 'ph-kv selectable' });
      for (const [k, v] of clean) {
        kv.appendChild(h('span', { class: 'ph-k' }, k));
        kv.appendChild(h('span', { class: 'ph-v' }, String(v)));
      }
      infoPane.appendChild(kv);
    };

    const sz = st.node.s || (st.node.imgData ? Math.round(st.node.imgData.length * 0.75) : 0);
    addSec('File', [
      ['Name', st.node.n],
      ['Location', st.path || '-'],
      ['Size', fmtBytesLong(sz)],
      ['Modified', st.node.mt ? fmtDT(st.node.mt) : '-'],
    ]);
    addSec('Image', [
      ['Format', m.format || extOf(st.node.n).toUpperCase()],
      ['Dimensions', m.width && m.height ? `${m.width} × ${m.height} px` : 'Unknown'],
      ['Bit Depth', m.precision ? `${m.precision}-bit` : ''],
      ['Color / Channels', m.components ? String(m.components) : ''],
    ]);
    const exPairs = [
      ['Camera Make', ex.Make],
      ['Camera Model', ex.Model],
      ['Date Taken', ex.DateTimeOriginal || ex.DateTime],
      ['Exposure Time', ex.ExposureTime],
      ['Aperture', ex.FNumber],
      ['ISO Speed', ex.ISOSpeedRatings],
      ['Focal Length', ex.FocalLength],
      ['Orientation', ex.Orientation],
      ['Software', ex.Software],
      ['GPS Metadata', ex.GPS],
    ];
    addSec('EXIF Metadata', exPairs);
    if (!exPairs.some(([, v]) => v)) {
      infoPane.appendChild(h('div', { class: 'small muted', style: { marginTop: '6px' } }, 'No EXIF tags embedded in this file.'));
    }

    const dumpLines = [
      `File: ${st.node.n} (${fmtSize(sz)})`,
      `Format: ${m.format || '-'} | Dimensions: ${m.width && m.height ? `${m.width}x${m.height}` : '-'}`,
      ...exPairs.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    ];
    infoPane.appendChild(h('div', { style: { marginTop: '10px' } },
      h('button', { class: 'btn sm', onclick: () => copyText(dumpLines.join('\n')) }, 'Copy Metadata')));
  }

  function renderStage() {
    clear(stage);
    imgEl = null;
    if (!st.node) {
      const picDir = walk(userDir('Pictures'));
      const quickBtns = [];
      if (picDir && picDir.node && picDir.node.d) {
        for (const k in picDir.node.c) {
          const fn = picDir.node.c[k];
          if (!fn.d && PHOTOS_EXTS.includes(extOf(fn.n))) {
            quickBtns.push(h('button', { class: 'btn sm', onclick: () => loadPath(joinPath(userDir('Pictures'), fn.n)) }, fn.n));
          }
        }
      }
      stage.appendChild(h('div', { class: 'ph-empty' },
        icon('img'),
        h('h3', null, 'Windows Photos'),
        h('p', { class: 'muted' }, 'Open an image from Windows Lab, drag & drop a JPEG/PNG here, or click Import from PC to inspect it with EXIF metadata.'),
        quickBtns.length ? h('div', { class: 'row', style: { flexWrap: 'wrap', justifyContent: 'center' } }, quickBtns) : null));
    } else {
      imgEl = h('img', { class: 'ph-img', src: st.url, alt: st.node.n, draggable: 'false' });
      imgEl.addEventListener('load', () => {
        if ((!st.meta || !st.meta.width) && imgEl && imgEl.naturalWidth) {
          st.meta = Object.assign({}, st.meta || {}, { width: imgEl.naturalWidth, height: imgEl.naturalHeight });
          renderInfo();
          updateStatus();
        }
      });
      stage.appendChild(imgEl);
    }
    applyTransform();
    renderInfo();
    updateStatus();
  }

  function updateStatus() {
    const idx = st.path ? st.siblings.findIndex(p => lc(p) === lc(st.path)) : -1;
    bPrev.disabled = idx <= 0;
    bNext.disabled = idx < 0 || idx >= st.siblings.length - 1;
    bSave.disabled = !st.node;
    if (!st.node) {
      win.setTitle('Photos');
      statusEl.textContent = 'Ready — Supports JPEG (EXIF), PNG, GIF, WEBP, BMP, SVG';
      return;
    }
    win.setTitle(`${st.node.n} - Photos`);
    const m = st.meta || {};
    const dims = m.width && m.height ? `${m.width} × ${m.height}` : 'Dimensions pending';
    const pos = idx >= 0 ? `Image ${idx + 1} of ${st.siblings.length} · ` : '';
    statusEl.textContent = `${pos}${dims} · ${m.format || extOf(st.node.n).toUpperCase()} · ${fmtBytesLong(st.node.s || 0)}`;
  }

  function refreshSiblings(filePath) {
    st.siblings = [];
    const par = parentPath(filePath);
    const pw = walk(par);
    if (pw && pw.node && pw.node.d) {
      for (const k in pw.node.c) {
        const ch = pw.node.c[k];
        if (!ch.d && PHOTOS_EXTS.includes(extOf(ch.n))) st.siblings.push(joinPath(par, ch.n));
      }
      st.siblings.sort((a, b) => a.localeCompare(b));
    }
  }

  function loadPath(rawPath) {
    const p = normPath(String(rawPath || '').replace(/"/g, '').trim());
    const n = getNode(p);
    if (!n || n.d) return errBox(`Cannot open "${rawPath}". The image file was not found.`, win, 'Photos');
    st.path = canonical(p);
    st.node = n;
    st.zoom = 1;
    st.fitMode = true;
    st.rot = 0;
    if (n.imgData) {
      st.url = n.imgData;
      st.meta = n.imgMeta || photosInspectDataUrl(n.imgData, n.n);
    } else {
      const samp = photosSampleAsset(st.path, n);
      st.url = samp.url;
      st.meta = samp.meta;
    }
    refreshSiblings(st.path);
    renderStage();
  }

  function importHostFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl.startsWith('data:image/')) {
        errBox('Selected file is not a supported image.', win, 'Photos');
        return;
      }
      const meta = photosInspectDataUrl(dataUrl, file.name);
      const picDir = ensureDirs(userDir('Pictures'));
      let name = file.name.replace(/[\\/:*?"<>|]/g, '_') || 'imported.jpg';
      if (picDir.c[lc(name)]) {
        const dot = name.lastIndexOf('.');
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '.jpg';
        name = `${base}-${Date.now() % 10000}${ext}`;
      }
      const now = Date.now();
      picDir.c[lc(name)] = F(name, file.size || Math.round(dataUrl.length * 0.75), {
        ct: now, mt: now, imgData: dataUrl, imgMeta: meta,
      });
      fsChanged();
      loadPath(joinPath(userDir('Pictures'), name));
    };
    reader.readAsDataURL(file);
  }

  const zoomBy = factor => {
    st.fitMode = false;
    st.zoom = clamp(Number((st.zoom * factor).toFixed(2)), 0.25, 5);
    applyTransform();
  };

  bOpen.addEventListener('click', async () => {
    const p = await fileDialog({ mode: 'open', parent: win, title: 'Open Image', path: userDir('Pictures') });
    if (p) loadPath(p);
  });
  bImport.addEventListener('click', () => { fileInp.value = ''; fileInp.click(); });
  fileInp.addEventListener('change', () => { if (fileInp.files && fileInp.files[0]) importHostFile(fileInp.files[0]); });
  bPrev.addEventListener('click', () => {
    const i = st.siblings.findIndex(p => lc(p) === lc(st.path || ''));
    if (i > 0) loadPath(st.siblings[i - 1]);
  });
  bNext.addEventListener('click', () => {
    const i = st.siblings.findIndex(p => lc(p) === lc(st.path || ''));
    if (i >= 0 && i < st.siblings.length - 1) loadPath(st.siblings[i + 1]);
  });
  bZoomOut.addEventListener('click', () => zoomBy(0.8));
  bZoomIn.addEventListener('click', () => zoomBy(1.25));
  bFit.addEventListener('click', () => { st.fitMode = true; st.zoom = 1; applyTransform(); });
  bRotL.addEventListener('click', () => { st.rot = (st.rot + 270) % 360; applyTransform(); });
  bRotR.addEventListener('click', () => { st.rot = (st.rot + 90) % 360; applyTransform(); });
  bInfo.addEventListener('click', () => { st.showInfo = !st.showInfo; applyTransform(); });
  bSave.addEventListener('click', async () => {
    if (!st.node) return;
    const p = await fileDialog({ mode: 'save', parent: win, title: 'Save Image Copy', name: st.node.n, path: userDir('Pictures') });
    if (!p) return;
    try {
      const dir = getNode(parentPath(p));
      need(parentPath(p), curToken(), A.W);
      const bn = baseName(p);
      dir.c[lc(bn)] = Object.assign(clone(st.node), { n: bn, ct: Date.now(), mt: Date.now() });
      fsChanged();
      toast({ app: 'Photos', icon: 'img', title: 'Saved', text: `Saved copy to ${p}` });
    } catch (e) {
      errBox(e.message, win, 'Photos');
    }
  });

  stage.addEventListener('wheel', e => {
    if (!st.node) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.15 : 0.87);
  });
  stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('ph-drop-over'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('ph-drop-over'));
  stage.addEventListener('drop', e => {
    e.preventDefault();
    stage.classList.remove('ph-drop-over');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) importHostFile(e.dataTransfer.files[0]);
  });

  const onKey = e => {
    if (!appEl.contains(document.activeElement) && document.activeElement !== appEl) return;
    if (e.key === 'ArrowLeft' && !bPrev.disabled) bPrev.click();
    else if (e.key === 'ArrowRight' && !bNext.disabled) bNext.click();
    else if (e.key === '+' || e.key === '=') zoomBy(1.25);
    else if (e.key === '-') zoomBy(0.8);
    else if (e.key === '0') { st.fitMode = true; st.zoom = 1; applyTransform(); }
    else if (lc(e.key) === 'r') { st.rot = (st.rot + 90) % 360; applyTransform(); }
    else if (lc(e.key) === 'i') { st.showInfo = !st.showInfo; applyTransform(); }
  };
  appEl.addEventListener('keydown', onKey);

  if (c && c.args) loadPath(c.args);
  else renderStage();

  return win;
}
