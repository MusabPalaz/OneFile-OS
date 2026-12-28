// ---------- Snipping Tool: Screen / Window / Region Capture & Annotation ----------

function snipRenderFallbackSvgUrl(w, h, rects, titleText) {
  const escT = esc(titleText || 'Windows Lab Screenshot');
  const boxSvg = rects.map(r =>
    `<rect x="${Math.round(r.l)}" y="${Math.round(r.t)}" width="${Math.round(r.w)}" height="${Math.round(r.h)}" rx="6" fill="#ffffff" stroke="#99a3b3"/><rect x="${Math.round(r.l)}" y="${Math.round(r.t)}" width="${Math.round(r.w)}" height="24" rx="4" fill="#f3f3f3"/><text x="${Math.round(r.l + 10)}" y="${Math.round(r.t + 16)}" fill="#1b1b1b" font-family="Segoe UI,sans-serif" font-size="11">${esc(r.title)}</text>`
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0a2a5e"/><stop offset="50%" stop-color="#0b3f8f"/><stop offset="100%" stop-color="#1c64c8"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${boxSvg}<rect y="${Math.max(0, h - 36)}" width="${w}" height="36" fill="rgba(243,243,243,0.9)"/><text x="14" y="${Math.max(18, h - 13)}" fill="#1b1b1b" font-family="Segoe UI,sans-serif" font-size="12">${escT}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function snipCaptureRect(rect, excludeWin) {
  const ds = deskSize();
  const fullW = Math.max(320, Math.round(ds.w));
  const fullH = Math.max(240, Math.round(ds.h + TASKBAR_H));
  const rx = clamp(Math.round(rect ? rect.left : 0), 0, fullW - 10);
  const ry = clamp(Math.round(rect ? rect.top : 0), 0, fullH - 10);
  const rw = clamp(Math.round(rect ? rect.width : fullW), 40, fullW - rx);
  const rh = clamp(Math.round(rect ? rect.height : fullH), 40, fullH - ry);

  const visibleWins = WM.wins
    .filter(w => !w.closed && !w.min && w !== excludeWin)
    .sort((a, b) => (+a.el.style.zIndex || 0) - (+b.el.style.zIndex || 0));

  const winRects = visibleWins.map(w => {
    const lr = localRect(w.el);
    return { win: w, l: lr.left - rx, t: lr.top - ry, w: lr.width || parseFloat(w.el.style.width) || 600, h: lr.height || parseFloat(w.el.style.height) || 400, title: w.title };
  });

  try {
    const cv = document.createElement('canvas');
    cv.width = rw;
    cv.height = rh;
    const ctx = cv.getContext && cv.getContext('2d');
    if (!ctx) throw new Error('no2d');

    // Wallpaper gradient
    const bg = ctx.createLinearGradient(0, 0, rw, rh);
    bg.addColorStop(0, '#0a2a5e');
    bg.addColorStop(0.5, '#0b3f8f');
    bg.addColorStop(1, '#1c64c8');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, rw, rh);

    // Subtle desktop icons if desktop region visible
    for (const icEl of (SH.icons ? Array.from(SH.icons.children || []) : [])) {
      const ir = localRect(icEl);
      const ix = ir.left - rx, iy = ir.top - ry;
      if (ix + ir.width < 0 || iy + ir.height < 0 || ix > rw || iy > rh) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(ix + 18, iy + 8, 36, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = '11px Segoe UI, sans-serif';
      const lbl = (icEl.textContent || '').trim().slice(0, 14);
      if (lbl) ctx.fillText(lbl, ix + 8, iy + 58);
    }

    // Open windows
    for (const wr of winRects) {
      if (wr.l + wr.w < 0 || wr.t + wr.h < 0 || wr.l > rw || wr.t > rh) continue;
      ctx.save();
      ctx.fillStyle = wr.win.el.classList.contains('dark') ? '#202227' : '#ffffff';
      ctx.fillRect(wr.l, wr.t, wr.w, wr.h);
      ctx.strokeStyle = wr.win === WM.active ? '#0067c0' : '#9ca3af';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(wr.l, wr.t, wr.w, wr.h);

      // Titlebar
      ctx.fillStyle = wr.win.el.classList.contains('dark') ? '#202020' : '#f3f4f6';
      ctx.fillRect(wr.l + 1, wr.t + 1, Math.max(0, wr.w - 2), 30);
      ctx.fillStyle = wr.win.el.classList.contains('dark') ? '#f3f3f3' : '#1b1b1b';
      ctx.font = '600 12px Segoe UI, sans-serif';
      ctx.fillText(String(wr.title || '').slice(0, 56), wr.l + 12, wr.t + 20);

      // Snap sample text lines or inner canvas inside body
      ctx.beginPath();
      ctx.rect(wr.l + 1, wr.t + 31, Math.max(0, wr.w - 2), Math.max(0, wr.h - 32));
      ctx.clip();
      const bodyCanvas = wr.win.body.querySelector && wr.win.body.querySelector('canvas');
      if (bodyCanvas) {
        try { ctx.drawImage(bodyCanvas, wr.l + 8, wr.t + 36, Math.max(40, wr.w - 16), Math.max(40, wr.h - 44)); } catch (e) {}
      } else {
        ctx.fillStyle = wr.win.el.classList.contains('dark') ? '#9ca3af' : '#4b5563';
        ctx.font = '12px Consolas, monospace';
        const txt = (wr.win.body.textContent || '').replace(/\s+/g, ' ').trim();
        let lineY = wr.t + 54;
        for (let i = 0; i < txt.length && lineY < wr.t + wr.h - 10; i += 72) {
          ctx.fillText(txt.slice(i, i + 72), wr.l + 14, lineY);
          lineY += 17;
        }
      }
      ctx.restore();
    }

    // Taskbar at bottom if inside rect
    const tbTop = fullH - TASKBAR_H - ry;
    if (tbTop < rh) {
      ctx.fillStyle = 'rgba(243,243,243,0.92)';
      ctx.fillRect(0, tbTop, rw, TASKBAR_H);
      ctx.fillStyle = '#0067c0';
      ctx.fillRect(Math.max(10, rw / 2 - 42), tbTop + 14, 18, 18);
      ctx.fillStyle = '#1b1b1b';
      ctx.font = '12px Segoe UI, sans-serif';
      ctx.fillText(fmtDT(Date.now(), 'time'), Math.max(8, rw - 72), tbTop + 21);
      ctx.fillText(fmtDT(Date.now(), 'date'), Math.max(8, rw - 76), tbTop + 36);
    }

    return { width: rw, height: rh, url: cv.toDataURL('image/png') };
  } catch (e) {
    return { width: rw, height: rh, url: snipRenderFallbackSvgUrl(rw, rh, winRects, 'Windows Lab Capture') };
  }
}

function snipStartRegionOverlay(onSelect, onCancel) {
  const scr = $('#screen');
  if (!scr) { onCancel && onCancel(); return; }
  const s = uiScale();
  const ov = h('div', { class: 'snip-overlay' },
    h('div', { class: 'snip-tip' }, 'Drag to select capture area · Press Esc to cancel'));
  const box = h('div', { class: 'snip-box hidden' });
  const dim = h('div', { class: 'snip-dim hidden' });
  ov.append(box, dim);
  scr.appendChild(ov);

  let sx = 0, sy = 0, drawing = false;
  const finish = () => {
    window.removeEventListener('keydown', onKey, true);
    ov.remove();
  };
  const onKey = e => { if (e.key === 'Escape') { finish(); onCancel && onCancel(); } };
  window.addEventListener('keydown', onKey, true);

  ov.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    drawing = true;
    sx = e.clientX / s; sy = e.clientY / s;
    box.classList.remove('hidden'); dim.classList.remove('hidden');
    Object.assign(box.style, { left: sx + 'px', top: sy + 'px', width: '0px', height: '0px' });
  });
  ov.addEventListener('pointermove', e => {
    if (!drawing) return;
    const cx = e.clientX / s, cy = e.clientY / s;
    const l = Math.min(sx, cx), t = Math.min(sy, cy);
    const w = Math.abs(cx - sx), hh = Math.abs(cy - sy);
    Object.assign(box.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: hh + 'px' });
    dim.textContent = `${Math.round(w)} × ${Math.round(hh)}`;
    dim.style.left = (l + 6) + 'px';
    dim.style.top = Math.max(8, t - 26) + 'px';
  });
  ov.addEventListener('pointerup', e => {
    if (!drawing) return;
    drawing = false;
    const cx = e.clientX / s, cy = e.clientY / s;
    const l = Math.min(sx, cx), t = Math.min(sy, cy);
    const w = Math.abs(cx - sx), hh = Math.abs(cy - sy);
    finish();
    if (w < 20 || hh < 20) { onCancel && onCancel(); return; }
    onSelect({ left: l, top: t, width: w, height: hh });
  });
}

function openSnippingTool(c) {
  const win = openWin({
    title: 'Snipping Tool',
    icon: 'snip',
    app: 'snipping',
    proc: c && c.pid,
    w: 880, h: 590, minW: 540, minH: 380,
  });

  const st = {
    tool: 'pen', // 'pen' | 'hi' | 'rect' | 'arrow' | 'text'
    color: '#e11d48',
    size: 3,
    mode: (c && c.opts && c.opts.mode) || 'screen', // 'region' | 'screen' | 'window'
    baseW: 0,
    baseH: 0,
    baseImg: null,
    baseUrl: '',
    strokes: [],
    lastSavedPath: null,
  };

  const modeSel = selectEl([['region', 'Rectangle'], ['screen', 'Full Screen'], ['window', 'Active Window']], st.mode);
  const bNew = h('button', { class: 'btn sm primary' }, '+ New Snip');
  const toolBtns = {};
  for (const [id, lbl] of [['pen', 'Pen'], ['hi', 'Highlighter'], ['rect', 'Box'], ['arrow', 'Arrow'], ['text', 'Text']]) {
    toolBtns[id] = h('button', {
      class: 'btn sm' + (st.tool === id ? ' on' : ''),
      onclick: () => {
        st.tool = id;
        for (const k in toolBtns) toolBtns[k].classList.toggle('on', k === id);
      },
    }, lbl);
  }
  const colors = ['#e11d48', '#2563eb', '#16a34a', '#eab308', '#ffffff', '#111827'];
  const swEls = colors.map(col => h('button', {
    class: 'snip-sw' + (st.color === col ? ' on' : ''),
    type: 'button',
    style: { background: col },
    title: col,
    onclick: () => {
      st.color = col;
      swEls.forEach((el, idx) => el.classList.toggle('on', colors[idx] === col));
    },
  }));
  const sizeSel = selectEl([['2', 'Thin'], ['4', 'Medium'], ['8', 'Thick'], ['16', 'Marker']], '4');
  st.size = 4;
  sizeSel.addEventListener('change', () => { st.size = +sizeSel.value || 4; });

  const bUndo = h('button', { class: 'btn sm' }, 'Undo');
  const bClear = h('button', { class: 'btn sm' }, 'Clear');
  const bSave = h('button', { class: 'btn sm' }, 'Save to Pictures');
  const bPhotos = h('button', { class: 'btn sm' }, 'Open in Photos');
  const bDl = h('button', { class: 'btn sm' }, 'Download PNG');

  const bar = h('div', { class: 'snip-bar' },
    bNew, modeSel, h('span', { class: 'ph-sep' }),
    ...Object.values(toolBtns), h('span', { class: 'ph-sep' }),
    ...swEls, sizeSel, h('span', { class: 'ph-sep' }),
    bUndo, bClear, h('span', { class: 'ph-sep' }),
    bSave, bPhotos, bDl);

  const cv = h('canvas', { class: 'snip-canvas hidden' });
  const emptyBox = h('div', { class: 'snip-empty' },
    icon('snip'),
    h('h3', null, 'Snipping Tool'),
    h('p', null, 'Choose Rectangle, Full Screen, or Active Window above and click + New Snip (or press Win+Shift+S) to capture & annotate.'));
  const stage = h('div', { class: 'snip-stage' }, emptyBox, cv);
  const statusEl = h('div', { class: 'ph-status' }, 'Ready — Click + New Snip');
  win.body.appendChild(h('div', { class: 'snip-app' }, bar, stage, statusEl));

  let curStroke = null;
  function drawStroke(ctx, s) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = s.tool === 'hi' ? Math.max(10, s.size * 3) : s.size;
    ctx.globalAlpha = s.tool === 'hi' ? 0.38 : 1;
    if (s.tool === 'pen' || s.tool === 'hi') {
      if (!s.pts.length) { ctx.restore(); return; }
      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
      ctx.stroke();
    } else if (s.tool === 'rect') {
      ctx.strokeRect(s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0);
    } else if (s.tool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(s.x0, s.y0); ctx.lineTo(s.x1, s.y1);
      ctx.stroke();
      const ang = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
      const hl = Math.max(10, s.size * 3);
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x1 - hl * Math.cos(ang - 0.45), s.y1 - hl * Math.sin(ang - 0.45));
      ctx.lineTo(s.x1 - hl * Math.cos(ang + 0.45), s.y1 - hl * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
    } else if (s.tool === 'text' && s.text) {
      ctx.font = `700 ${Math.max(14, s.size * 3)}px Segoe UI, sans-serif`;
      ctx.fillText(s.text, s.x0, s.y0);
    }
    ctx.restore();
  }

  function redrawCanvas() {
    if (!st.baseW || !st.baseH) return;
    cv.width = st.baseW; cv.height = st.baseH;
    const ctx = cv.getContext && cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, st.baseW, st.baseH);
    if (st.baseImg) ctx.drawImage(st.baseImg, 0, 0, st.baseW, st.baseH);
    for (const s of st.strokes) drawStroke(ctx, s);
    if (curStroke) drawStroke(ctx, curStroke);
  }

  function loadCapture(cap) {
    st.baseW = cap.width; st.baseH = cap.height; st.baseUrl = cap.url;
    st.strokes = []; st.lastSavedPath = null;
    emptyBox.classList.add('hidden');
    cv.classList.remove('hidden');
    statusEl.textContent = `Captured ${cap.width} × ${cap.height} px — Ready to annotate or save`;
    if (typeof Image === 'function') {
      const im = new Image();
      im.onload = () => { st.baseImg = im; redrawCanvas(); };
      im.src = cap.url;
    }
    redrawCanvas();
  }

  function doCapture(mode) {
    if (mode === 'region') {
      win.el.style.visibility = 'hidden';
      snipStartRegionOverlay(
        rect => { win.el.style.visibility = ''; loadCapture(snipCaptureRect(rect, win)); win.focus(); },
        () => { win.el.style.visibility = ''; win.focus(); }
      );
      return;
    }
    if (mode === 'window') {
      const target = WM.wins.filter(w => !w.closed && !w.min && w !== win).sort((a, b) => (+b.el.style.zIndex || 0) - (+a.el.style.zIndex || 0))[0];
      if (!target) { loadCapture(snipCaptureRect(null, win)); return; }
      loadCapture(snipCaptureRect(localRect(target.el), win));
      return;
    }
    loadCapture(snipCaptureRect(null, win));
  }

  const canvasPos = e => {
    const r = cv.getBoundingClientRect();
    const scaleX = r.width ? (cv.width / r.width) : 1;
    const scaleY = r.height ? (cv.height / r.height) : 1;
    return { x: (e.clientX - r.left) * scaleX, y: (e.clientY - r.top) * scaleY };
  };

  cv.addEventListener('pointerdown', async e => {
    if (e.button !== 0 || !st.baseW) return;
    const p = canvasPos(e);
    if (st.tool === 'text') {
      const txt = await promptBox({ title: 'Add Text Annotation', label: 'Annotation text:', parent: win });
      if (txt) { st.strokes.push({ tool: 'text', color: st.color, size: st.size, x0: p.x, y0: p.y, text: txt }); redrawCanvas(); }
      return;
    }
    curStroke = { tool: st.tool, color: st.color, size: st.size, pts: [p], x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  });
  cv.addEventListener('pointermove', e => {
    if (!curStroke) return;
    const p = canvasPos(e);
    if (curStroke.tool === 'pen' || curStroke.tool === 'hi') curStroke.pts.push(p);
    else { curStroke.x1 = p.x; curStroke.y1 = p.y; }
    redrawCanvas();
  });
  cv.addEventListener('pointerup', () => {
    if (!curStroke) return;
    st.strokes.push(curStroke);
    curStroke = null;
    redrawCanvas();
  });

  function exportDataUrl() {
    if (st.baseW && cv.toDataURL) {
      try {
        redrawCanvas();
        const out = cv.toDataURL('image/png');
        if (out && out.startsWith('data:image/')) return out;
      } catch (e) {}
    }
    return st.baseUrl || snipRenderFallbackSvgUrl(800, 500, [], 'Windows Lab Capture');
  }

  function saveToPictures() {
    if (!st.baseW) doCapture('screen');
    const dataUrl = exportDataUrl();
    const p = localParts(Date.now());
    const bn = `Screenshot_${p.y}${pad(p.mo)}${pad(p.d)}_${pad(p.h)}${pad(p.mi)}${pad(p.s)}.png`;
    const picPath = userDir('Pictures');
    const dir = ensureDirs(picPath);
    const finalName = uniqueName(dir, bn);
    const full = joinPath(picPath, finalName);
    const meta = typeof photosInspectDataUrl === 'function' ? photosInspectDataUrl(dataUrl, finalName) : { format: 'PNG', width: st.baseW, height: st.baseH, exif: {} };
    if (!meta.width && st.baseW) { meta.width = st.baseW; meta.height = st.baseH; }
    const now = Date.now();
    dir.c[lc(finalName)] = F(finalName, Math.round(dataUrl.length * 0.75), { ct: now, mt: now, imgData: dataUrl, imgMeta: meta });
    touch(dir);
    fsChanged();
    if (typeof sysmonFileCreate === 'function') sysmonFileCreate(full);
    st.lastSavedPath = full;
    statusEl.textContent = `Saved to ${full}`;
    toast({ app: 'Snipping Tool', icon: 'snip', title: 'Screenshot Saved', text: full });
    return full;
  }

  bNew.addEventListener('click', () => doCapture(modeSel.value));
  bUndo.addEventListener('click', () => { st.strokes.pop(); redrawCanvas(); });
  bClear.addEventListener('click', () => { st.strokes = []; redrawCanvas(); });
  bSave.addEventListener('click', () => saveToPictures());
  bPhotos.addEventListener('click', () => {
    const path = st.lastSavedPath || saveToPictures();
    launchApp('photos', { args: path });
  });
  bDl.addEventListener('click', () => {
    const url = exportDataUrl();
    const a = document.createElement('a');
    a.href = url;
    a.download = 'screenshot.png';
    a.click();
  });

  if (c && c.opts && c.opts.mode === 'region') {
    setTimeout(() => doCapture('region'), 60);
  } else {
    doCapture('screen');
  }

  return win;
}
