// Montaje: biblioteca de clips, línea de tiempo con pista de vídeo y de rótulos, titulares y exportación
const Montage = {
  pps: 30,
  t: 0,
  playing: false,
  sel: null,
  cur: null,
  token: 0,
  urls: new Map(),
  visible: false,

  get m() {
    if (!App.p.montage) App.p.montage = { bin: [], track: [], texts: [] };
    return App.p.montage;
  },

  // ---------- utilidades ----------
  dur(it) {
    if (it.type !== 'clip') return Math.max(0.5, Number(it.dur) || 3);
    const p = this.clipParts(it);
    return Math.max(0.1, p.length ? p[p.length - 1].l1 : it.out - it.in);
  },
  // Dibujos del clip (dentro de su recorte), por orden
  clipAnns(it) { return (it.anns || []).filter((a) => a.at >= it.in - 0.01 && a.at < it.out - 0.01).sort((a, b) => a.at - b.at); },
  // Trozos del clip en el montaje: vídeo (a su velocidad) y pausas congeladas con dibujo
  // Tramos a cámara lenta del clip (en segundos del vídeo original), ordenados y recortados al clip
  clipSlows(it) {
    return (it.slow || []).map((r) => ({ r, a: Math.max(it.in, r.from), b: Math.min(it.out, r.to) })).filter((x) => x.b - x.a > 0.05).sort((x, y) => x.a - y.a);
  },
  // Trozos del clip en el montaje: vídeo (cada uno a su velocidad) y pausas congeladas con dibujo
  clipParts(it) {
    const base = it.speed || 1;
    const slows = this.clipSlows(it);
    const anns = this.clipAnns(it);
    const cuts = new Set([it.in, it.out]);
    for (const x of slows) { cuts.add(x.a); cuts.add(x.b); }
    for (const a of anns) cuts.add(Math.max(it.in, a.at));
    const pts = [...cuts].sort((a, b) => a - b);
    const parts = [];
    let l = 0;
    const usedAnn = new Set();
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      for (const an of anns) {
        if (usedAnn.has(an) || Math.abs(Math.max(it.in, an.at) - a) > 0.0005) continue;
        usedAnn.add(an);
        const d = clamp(Number(an.dur) || 3, 0.5, 60);
        parts.push({ k: 'f', ann: an, at: a, l0: l, l1: l + d });
        l += d;
      }
      const b = pts[i + 1];
      if (b == null || b - a < 0.001) continue;
      const mid = (a + b) / 2;
      const sl = slows.find((x) => mid >= x.a && mid < x.b);
      const sp = sl ? (Number(sl.r.speed) || 0.5) : base;
      const d = (b - a) / sp;
      parts.push({ k: 'v', s0: a, s1: b, sp, slow: sl ? sl.r : null, l0: l, l1: l + d });
      l += d;
    }
    return parts;
  },
  // Posición (en el montaje, relativa al clip) de un segundo del vídeo original
  localAt(it, src) {
    for (const p of this.clipParts(it)) if (p.k === 'v' && src >= p.s0 - 0.0005 && src <= p.s1 + 0.0005) return p.l0 + (src - p.s0) / p.sp;
    return 0;
  },
  partAt(it, local) {
    const ps = this.clipParts(it);
    for (const p of ps) if (local >= p.l0 && local < p.l1) return p;
    return ps[ps.length - 1] || { k: 'v', s0: it.in, s1: it.out, sp: 1, l0: 0, l1: it.out - it.in };
  },
  // Segundo del vídeo original que se ve en un momento del clip
  srcAt(it, local) { const p = this.partAt(it, local); return p.k === 'f' ? p.at : p.s0 + (local - p.l0) * p.sp; },
  starts() { let s = 0; return this.m.track.map((it) => { const r = { it, start: s }; s += this.dur(it); return r; }); },
  total() { return this.m.track.reduce((a, it) => a + this.dur(it), 0); },
  itemAt(t) {
    const st = this.starts();
    for (const r of st) if (t >= r.start && t < r.start + this.dur(r.it) - 0.001) return r;
    return st[st.length - 1] || null;
  },
  binItem(id) { return this.m.bin.find((b) => b.id === id); },
  async url(binId) {
    const b = this.binItem(binId);
    if (!b) return null;
    if (!this.urls.has(b.path)) this.urls.set(b.path, await window.api.pathToUrl(b.path));
    return this.urls.get(b.path);
  },
  findSel() {
    return this.m.track.find((x) => x.id === this.sel) || this.m.texts.find((x) => x.id === this.sel) || null;
  },
  // Rótulos pegados a un clip: su inicio = inicio del clip + desfase (se mueven con el clip)
  clipStart(id) { const r = this.starts().find((x) => x.it.id === id); return r ? r.start : null; },
  tStart(o) {
    if (o.clip) { const s = this.clipStart(o.clip); if (s != null) return s + (o.offset || 0); }
    return o.start || 0;
  },
  setTStart(o, t) {
    t = Math.max(0, t);
    if (o.clip) { const s = this.clipStart(o.clip); if (s != null) { o.offset = t - s; return; } }
    o.start = t;
  },
  // Estilo por defecto de los rótulos nuevos (se puede cambiar con «Aplicar a todos»)
  textStyle() {
    return { pos: 'bottom-left', ...Club.textDefaults(), fg: '#ffffff', style: 'banda', size: 1, ...(this.m.textStyle || {}) };
  },
  outSize() {
    const first = this.m.track.find((x) => x.type === 'clip');
    const b = first && this.binItem(first.src);
    let W = (b && b.w) || 1920, H = (b && b.h) || 1080;
    if (W > 1920) { H = (H * 1920) / W; W = 1920; }
    const even = (n) => { n = Math.round(n); return n % 2 ? n - 1 : n; };
    return { W: even(W), H: even(H) };
  },

  // ---------- inicio ----------
  init() {
    this.v = $('#mVideo');
    this.c = $('#mCanvas');
    $('#mImport').onclick = async () => { const r = await window.api.openVideos(); if (r && r.length) this.addFiles(r); };
    $('#mPlay').onclick = () => this.toggle();
    $('#mStart').onclick = () => this.seek(0);
    $('#mEnd').onclick = () => this.seek(this.total());
    $('#mBack').onclick = () => this.seek(this.t - 3);
    $('#mFwd').onclick = () => this.seek(this.t + 3);
    $('#mPrevClip').onclick = () => this.jumpClip(-1);
    $('#mNextClip').onclick = () => this.jumpClip(1);
    $('#mScrollL').onclick = () => { const sc = $('#mScroll'); sc.scrollLeft -= sc.clientWidth * 0.8; };
    $('#mScrollR').onclick = () => { const sc = $('#mScroll'); sc.scrollLeft += sc.clientWidth * 0.8; };
    $('#mFit').onclick = () => this.fit();
    $('#mSlow').onclick = () => this.addSlow();
    $('#mExport').onclick = () => this.export();
    $('#mAddTitle').onclick = () => this.addTitle();
    $('#mAddText').onclick = () => this.addText();
    $('#mAddNote').onclick = () => this.addText({ style: 'nota', text: 'Escribe aquí la explicación', pos: 'top-left', dur: 5, size: 1, accent: '#facc15', fg: '#111827', bg: '#ffffff' });
    $('#mAuto').onclick = () => this.autoCompile();
    $('#mSplit').onclick = () => this.split();
    $('#mDup').onclick = () => this.duplicate();
    $('#mDel').onclick = () => this.remove();
    $('#mDraw').onclick = () => (App.drawing && App.drawHost === 'montage' ? exitDraw() : this.enterDraw());
    $('#mGaps').onclick = () => this.gapDialog();
    $('#mZoom').oninput = (e) => { this.pps = Number(e.target.value); this.renderTimeline(); };
    new ResizeObserver(() => { if (this.visible) { this.layoutCanvas(); this.draw(); } }).observe($('#mStage'));

    // Soltar archivos desde el Explorador
    const binList = $('#mBinList');
    binList.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); binList.classList.add('drop'); } });
    binList.addEventListener('dragleave', () => binList.classList.remove('drop'));
    binList.addEventListener('drop', (e) => {
      e.preventDefault();
      binList.classList.remove('drop');
      const paths = Array.from(e.dataTransfer.files).map((f) => window.api.pathForFile(f)).filter(Boolean);
      if (paths.length) this.addFiles(paths);
    });

    // Soltar clips de la biblioteca en la pista de vídeo
    const tv = $('#mTrackVideo');
    tv.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('text/videydan-clip') && !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      tv.classList.add('drop');
      this.showInsert(this.insertIndex(this.xToTime(e.clientX)));
    });
    tv.addEventListener('dragleave', () => { tv.classList.remove('drop'); this.hideInsert(); });
    tv.addEventListener('drop', async (e) => {
      e.preventDefault();
      tv.classList.remove('drop');
      this.hideInsert();
      const idx = this.insertIndex(this.xToTime(e.clientX));
      const id = e.dataTransfer.getData('text/videydan-clip');
      if (id) { this.insertClip(id, idx); return; }
      const paths = Array.from(e.dataTransfer.files).map((f) => window.api.pathForFile(f)).filter(Boolean);
      if (paths.length) { const added = await this.addFiles(paths); added.reverse().forEach((b) => this.insertClip(b.id, idx)); }
    });

    // Regla y pistas: buscar
    const scrub = (e) => { this.seek(clamp(this.xToTime(e.clientX), 0, this.total())); };
    $('#mRuler').addEventListener('mousedown', (e) => {
      scrub(e);
      const mv = (ev) => scrub(ev);
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
    for (const tr of [$('#mTrackVideo'), $('#mTrackText')]) {
      tr.addEventListener('mousedown', (e) => { if (e.target === tr) { this.select(null); scrub(e); } });
    }
    $('#mScroll').addEventListener('wheel', (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        this.pps = clamp(this.pps * (e.deltaY < 0 ? 1.2 : 0.83), 4, 200);
        $('#mZoom').value = this.pps;
        this.renderTimeline();
      } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        $('#mScroll').scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });

    this.v.addEventListener('ended', () => { if (this.playing && this.cur && !(this.part && this.part.k === 'f')) { this.t = this.cur.start + this.dur(this.cur.it); this.next(); } });
    const loop = (now) => { this.tick(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  },

  show() {
    this.visible = true;
    this.render();
    setTimeout(() => { this.layoutCanvas(); this.seek(this.t); }, 0);
  },
  hide() { this.visible = false; this.pause(); },

  render() { this.renderBin(); this.renderTimeline(); this.renderProps(); },

  // ---------- biblioteca ----------
  async addFiles(paths) {
    const added = [];
    showProgress('Importando clips…');
    try {
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i];
        $('#progressBar').style.width = Math.round((i / paths.length) * 100) + '%';
        let info = null;
        try { info = App.ffmpeg ? await window.api.probe(p) : null; } catch { info = null; }
        if (!info) info = await this.metaFromVideo(p);
        if (!info || !info.duration) { toast('No se pudo leer: ' + p.split(/[\\/]/).pop()); continue; }
        const b = { id: uid(), path: p, name: p.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), duration: info.duration, w: info.width, h: info.height };
        added.push(b);
      }
    } finally { hideProgress(); }
    if (added.length) {
      commit();
      this.m.bin.push(...added);
      this.renderBin();
      toast(`${added.length} clip(s) importados`);
    }
    return added;
  },

  // Lleva secuencias del análisis al montaje (recortes del vídeo del partido, sin exportar antes).
  // opts: { order: 'time'|'cat', rotulo: 'cat-title'|'title'|'cat'|'none', groupTitles, cover, replace, rotDur }
  // (compatibilidad: mode 'none' | 'text' | 'title' como antes)
  async addSequences(evs, opts) {
    if (typeof opts === 'string') opts = { order: 'keep', rotulo: opts === 'text' ? 'title' : 'none', perTitle: opts === 'title' };
    const o = { order: 'time', rotulo: 'cat-title', groupTitles: false, cover: false, replace: false, rotDur: 4, ...opts };
    const vpath = App.p.video;
    let b = this.m.bin.find((x) => x.path === vpath);
    commit();
    if (!b) {
      const v = App.video;
      b = { id: uid(), path: vpath, name: vpath.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), duration: v.duration || 0, w: v.videoWidth, h: v.videoHeight };
      if (!b.duration) { const info = await this.metaFromVideo(vpath); if (info) Object.assign(b, { duration: info.duration, w: info.width, h: info.height }); }
      this.m.bin.push(b);
    }
    if (o.replace) { this.m.track = []; this.m.texts = []; this.sel = null; this.t = 0; }
    // Orden de las secuencias
    let list = [...evs];
    const catIdx = (e) => App.p.categories.findIndex((c) => c.id === e.cat);
    if (o.order === 'time') list.sort((a, c) => a.start - c.start);
    if (o.order === 'cat') list.sort((a, c) => catIdx(a) - catIdx(c) || a.start - c.start);
    const st = this.textStyle();
    const tpl = o.template || this.m.cardTemplate || 'salburua';
    this.m.cardTemplate = tpl;
    const card = (text, sub, accent) => ({ id: uid(), type: 'title', text, sub, extra: '', template: tpl, dur: 3, bg: st.bg || '#0f2747', fg: '#ffffff', accent: accent || (tpl === 'basica' ? '#2f8cff' : Club.accent()), align: 'center', fadeIn: true, fadeOut: true });
    if (o.cover) {
      const H = App.p.teams.home.name, A = App.p.meta.rival || App.p.teams.away.name;
      const title = (o.coverTitle || '').trim() || `${H} vs ${A}`;
      const sub = o.coverSub != null ? o.coverSub.trim() : [App.p.meta.competicion, App.p.meta.fecha].filter(Boolean).join(' · ');
      this.m.track.push({ ...card(title, sub), extra: (o.coverExtra || '').trim(), dur: 4, cover: true });
    }
    // Titulares de bloque (ATAQUE, DEFENSA…) al cambiar de grupo de la botonera
    const blockNames = { ...defaultBlockNames(), ...(this.m.blockNames || {}), ...(o.blockNames || {}) };
    if (o.blockNames) this.m.blockNames = { ...(this.m.blockNames || {}), ...o.blockNames };
    let lastGroup = null;
    // Pausa al cambiar de botón: pantalla con el nombre del botón sobre su color
    const pause = o.pause != null ? Number(o.pause) : (o.groupTitles ? 3 : 0);
    let lastCat = null;
    list.forEach((e, i) => {
      const c = catById(e.cat) || { name: '', color: '#2f8cff' };
      const title = labelOf(e);
      const grp = c.group || 'Otras';
      if (o.blocks && grp !== lastGroup) {
        const txt = (blockNames[grp] || grp.toUpperCase()).trim();
        if (txt) this.m.track.push({ ...card(txt, ''), dur: 3, block: grp });
        lastCat = null; // tras un bloque, siempre se muestra la pausa del botón
      }
      lastGroup = grp;
      if (pause > 0 && e.cat !== lastCat) {
        let n = 0;
        for (let j = i; j < list.length && list[j].cat === e.cat; j++) n++;
        this.m.track.push({ ...card(c.name, `${catAbbr(c)} · ${n} secuencia${n > 1 ? 's' : ''}`, c.color), dur: pause, bg: darkHex(c.color, 0.6), sep: true });
      }
      lastCat = e.cat;
      if (o.perTitle) this.m.track.push({ ...card(title, `${teamName(e.team)} · ${fmtTime(e.t)}`, c.color), dur: 2.5, fadeOut: false });
      const clip = { id: uid(), type: 'clip', src: b.id, name: title, cat: e.cat, eventId: e.id, in: Math.max(0, e.start), out: Math.min(b.duration || e.end, e.end), fadeIn: false, fadeOut: false, muted: false, speed: Number(o.speed) || 1 };
      // Los dibujos del análisis viajan con la secuencia (copia editable en el montaje)
      if (o.drawings !== false) clip.anns = this.annsFromAnalysis(clip);
      this.m.track.push(clip);
      if (o.rotulo !== 'none') {
        const isAuto = new RegExp(`^${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`).test(title);
        let text = title, sub = '';
        if (o.rotulo === 'cat-title') { text = c.name; sub = isAuto ? '' : title; }
        if (o.rotulo === 'cat') text = c.name;
        // Pegado a su clip: si se mueve el vídeo, el rótulo va con él
        this.m.texts.push({ id: uid(), type: 'text', text, sub, clip: clip.id, offset: 0, dur: Math.min(o.rotDur, this.dur(clip)), ...st, accent: c.color });
      }
    });
    if (o.gap && o.gap !== 'none') this.applyGaps(o.gap, true, o.gapDur);
    // Carátula final «FIN»
    if (o.fin) {
      this.m.track.push({ ...card((o.finText || 'FIN').trim() || 'FIN', o.finSub != null ? o.finSub.trim() : Club.get().name), dur: 4, mascot: o.finMascot !== false, fin: true });
    }
    this.render();
    this.seek(0);
    toast(`${list.length} secuencia(s) en el montaje. Arrastra para reordenar; los rótulos van pegados a su vídeo.`, null, 6000);
  },

  // Ventana de compilación automática (todas / marcadas / una playlist, orden, rótulos y titulares)
  autoCompile() {
    if (!App.p.video) return toast('Primero carga el vídeo del partido en Análisis y marca algunas secuencias');
    if (!App.p.events.length) return toast('Todavía no hay secuencias: márcalas con la botonera en Análisis');
    const marked = App.p.events.filter((e) => App.sel.has(e.id));
    const src = el('select', {}, [
      el('option', { value: 'all', text: `Todas las secuencias (${App.p.events.length})` }),
      marked.length ? el('option', { value: 'marked', text: `Solo las marcadas (${marked.length})` }) : null,
      ...App.p.playlists.filter((p) => p.items.length).map((p) => el('option', { value: 'pl:' + p.id, text: `Playlist «${p.name}» (${p.items.length})` })),
    ]);
    if (marked.length) src.value = 'marked';
    const order = el('select', {}, [el('option', { value: 'time', text: 'Por minuto del partido' }), el('option', { value: 'cat', text: 'Agrupadas por botón (orden de la botonera)' })]);
    order.value = 'cat';
    const rot = el('select', {}, [
      el('option', { value: 'cat-title', text: 'Nombre del botón + tu titular debajo' }),
      el('option', { value: 'title', text: 'Solo tu titular' }),
      el('option', { value: 'cat', text: 'Solo el nombre del botón' }),
      el('option', { value: 'none', text: 'Sin rótulos' }),
    ]);
    const rotDur = el('input', { type: 'number', min: '1', max: '30', step: '0.5', value: '4' });
    const pause = el('select', {}, [
      el('option', { value: '0', text: 'Sin pausa' }),
      el('option', { value: '2', text: '2 segundos' }),
      el('option', { value: '3', text: '3 segundos (recomendado)' }),
      el('option', { value: '4', text: '4 segundos' }),
    ]);
    pause.value = '3';
    const gap = el('select', {}, [
      el('option', { value: 'blank', text: 'Minipausa en negro (vacío)' }),
      el('option', { value: 'card', text: 'Cortinilla con el número de secuencia' }),
      el('option', { value: 'black', text: 'Fundido a negro, sin pausa' }),
      el('option', { value: 'none', text: 'Seguidas, sin separación' }),
    ]);
    gap.value = this.m.gap || 'blank';
    const gapDur = this.gapDurSelect();
    const speed = el('select', {}, [['1', 'Normal (1×)'], ['0.75', 'Un poco más lenta (0,75×)'], ['0.5', 'Cámara lenta (0,5×)']].map(([v, t]) => el('option', { value: v, text: t })));
    const withDraw = el('input', { type: 'checkbox' });
    withDraw.checked = true;
    const cover = el('input', { type: 'checkbox' });
    cover.checked = true;
    // Título de la portada: por defecto, el nombre del vídeo importado (análisis o scouting)
    const videoName = String(App.p.video || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const coverTitle = el('input', { type: 'text', value: videoName || App.p.name || '', placeholder: 'Título de la portada' });
    const coverSub = el('input', { type: 'text', value: [App.p.meta.competicion, App.p.meta.fecha].filter(Boolean).join(' · '), placeholder: 'Segunda línea (opcional): competición, fecha, «Scouting»…' });
    const coverExtra = el('input', { type: 'text', value: '', placeholder: 'Campo adicional (opcional): sale debajo de una línea. P. ej. «Jornada 8 · Análisis defensivo»' });
    // Plantilla de las portadas (portada, bloques y FIN)
    const tplSel = { value: this.m.cardTemplate || 'salburua' };
    let drawPrevRef = () => {};
    const tplPick = templatePicker(tplSel.value, (v) => { tplSel.value = v; drawPrevRef(); });
    // Vista previa de la portada (se actualiza al escribir)
    const prev = el('canvas', { width: 640, height: 360, class: 'cover-preview', title: 'Así se verá la portada del vídeo' });
    const st0 = this.textStyle();
    const drawPrev = () => {
      const H = App.p.teams.home.name, A = App.p.meta.rival || App.p.teams.away.name;
      drawTitleCard(prev.getContext('2d'), 640, 360, { text: coverTitle.value.trim() || `${H} vs ${A}`, sub: coverSub.value.trim(), extra: coverExtra.value, template: tplSel.value, bg: st0.bg || '#0f2747', fg: '#ffffff', accent: tplSel.value === 'basica' ? '#2f8cff' : Club.accent(), align: 'center' });
    };
    for (const i of [coverTitle, coverSub, coverExtra]) i.addEventListener('input', drawPrev);
    drawPrevRef = drawPrev;
    setTimeout(drawPrev, 0);
    setTimeout(drawPrev, 400); // cuando terminan de cargar las imágenes
    const coverBox = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' } }, [coverTitle, coverSub, coverExtra, prev]);
    cover.addEventListener('change', () => { coverBox.style.opacity = cover.checked ? '1' : '.4'; coverTitle.disabled = coverSub.disabled = coverExtra.disabled = !cover.checked; });
    // Titulares de bloque: ATAQUE, DEFENSA, BALÓN PARADO… (editables)
    const blocks = el('input', { type: 'checkbox' });
    blocks.checked = true;
    const names = { ...defaultBlockNames(), ...(this.m.blockNames || {}) };
    const nameInputs = {};
    const blockList = el('div', { class: 'block-names' }, Object.keys(names).map((g) => {
      nameInputs[g] = el('input', { type: 'text', value: names[g], placeholder: g.toUpperCase() });
      return el('label', { class: 'inline' }, [el('span', { class: 'muted small', text: g, style: { minWidth: '92px' } }), nameInputs[g]]);
    }));
    blocks.addEventListener('change', () => { blockList.style.opacity = blocks.checked ? '1' : '.4'; });
    // Carátula final
    const fin = el('input', { type: 'checkbox' });
    fin.checked = true;
    const finText = el('input', { type: 'text', value: 'FIN', style: { width: '120px' } });
    const finMascot = el('input', { type: 'checkbox' });
    finMascot.checked = true;
    const mode = el('select', {}, [el('option', { value: 'replace', text: 'Sustituir el montaje actual' }), el('option', { value: 'append', text: 'Añadir al final del montaje actual' })]);
    if (!this.m.track.length) mode.value = 'replace';
    const form = el('div', { class: 'form' }, [
      el('label', { text: '¿Qué plantilla quieres?' }), tplPick,
      el('label', { text: 'Secuencias' }), src,
      el('label', { text: 'Orden' }), order,
      el('label', { text: 'Portada' }), el('div', {}, [el('label', { class: 'inline' }, [cover, 'Poner una portada al principio']), coverBox]),
      el('label', { text: 'Titulares de bloque' }), el('div', {}, [el('label', { class: 'inline' }, [blocks, 'Pantalla al empezar cada bloque de la botonera (puedes cambiar el texto)']), blockList,
        el('div', { class: 'muted small', style: { marginTop: '4px' }, text: 'Consejo: con «Agrupadas por botón» cada bloque sale una sola vez.' })]),
      el('label', { text: 'Pausa al cambiar de botón' }), el('div', {}, [pause, el('div', { class: 'muted small', style: { marginTop: '4px' }, text: 'Pantalla con el nombre del botón (sobre su color) cada vez que cambia el tipo de jugada, para que se note el cambio.' })]),
      el('label', { text: 'Entre secuencias' }), el('div', {}, [el('div', { style: { display: 'flex', gap: '6px' } }, [gap, gapDur]), el('div', { class: 'muted small', style: { marginTop: '4px' }, text: 'Una pausa corta entre cada secuencia y la siguiente, para que se note cuándo acaba un vídeo y empieza otro.' })]),
      el('label', { text: 'Velocidad' }), el('div', {}, [speed, el('div', { class: 'muted small', style: { marginTop: '4px' }, text: 'Luego puedes cambiarla en cada clip, o añadir una repetición a cámara lenta.' })]),
      el('label', { text: 'Dibujos' }), el('label', { class: 'inline' }, [withDraw, `Incluir los dibujos del análisis con su pausa (${App.p.annotations.length})`]),
      el('label', { text: 'Carátula final' }), el('div', { class: 'inline' }, [fin, 'Al final, con el texto', finText, finMascot, 'con Txuri']),
      el('label', { text: 'Rótulos' }), rot,
      el('label', { text: 'Duración rótulo (s)' }), rotDur,
      el('label', { text: 'Montaje actual' }), mode,
    ]);
    const body = el('div', {}, [
      el('p', { class: 'muted small', text: 'Monta una compilación estándar con tus secuencias. Cada rótulo lleva el color de su botón y va pegado a su vídeo. Después puedes arrastrar, recortar o borrar lo que quieras.' }),
      form,
    ]);
    openModal('⚡ Compilación automática', body, [
      { label: 'Cancelar', onClick: () => closeModal() },
      { label: '⚡ Crear compilación', cls: 'accent', onClick: async () => {
        let evs = App.p.events;
        if (src.value === 'marked') evs = marked;
        if (src.value.startsWith('pl:')) {
          const pl = App.p.playlists.find((p) => p.id === src.value.slice(3));
          evs = pl.items.map((it) => App.p.events.find((e) => e.id === it.eventId)).filter(Boolean);
        }
        closeModal();
        setView('montage');
        await this.addSequences(evs, {
          order: src.value.startsWith('pl:') && order.value === 'time' ? 'keep' : order.value,
          rotulo: rot.value, rotDur: clamp(Number(rotDur.value) || 4, 1, 30),
          pause: Number(pause.value), cover: cover.checked, coverTitle: coverTitle.value, coverSub: coverSub.value, coverExtra: coverExtra.value,
          template: tplSel.value, blocks: blocks.checked, blockNames: Object.fromEntries(Object.entries(nameInputs).map(([g, i]) => [g, i.value])),
          fin: fin.checked, finText: finText.value, finMascot: finMascot.checked, replace: mode.value === 'replace',
          gap: gap.value, gapDur: Number(gapDur.value), speed: Number(speed.value), drawings: withDraw.checked,
        });
      } },
    ], { width: '780px' });
  },

  metaFromVideo(p) {
    return new Promise(async (resolve) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
      v.onerror = () => resolve(null);
      v.src = await window.api.pathToUrl(p);
    });
  },

  renderBin() {
    const box = $('#mBinList');
    box.innerHTML = '';
    if (!this.m.bin.length) { box.append(el('div', { class: 'empty-list', style: { gridColumn: '1 / -1' }, text: 'Sin clips. Pulsa «+ Importar» o arrastra vídeos aquí.' })); return; }
    for (const b of this.m.bin) {
      const cv = el('canvas', { width: 160, height: 90 });
      const card = el('div', { class: 'm-clip', draggable: 'true', title: `${b.name}\n${b.path}`, ondblclick: () => this.insertClip(b.id, this.m.track.length) }, [
        cv,
        el('div', { class: 'n', text: b.name }),
        el('div', { class: 'd', text: fmtTime(b.duration) + (b.w ? ` · ${b.w}×${b.h}` : '') }),
        el('button', { class: 'x', text: '✕', title: 'Quitar de la biblioteca', onclick: (e) => { e.stopPropagation(); this.removeBin(b.id); } }),
      ]);
      card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/videydan-clip', b.id); e.dataTransfer.effectAllowed = 'copy'; });
      box.append(card);
      this.thumb(b, cv);
    }
  },

  async thumb(b, cv) {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = await this.url(b.id);
    v.addEventListener('loadeddata', () => { v.currentTime = Math.min(b.duration * 0.3, 2); }, { once: true });
    v.addEventListener('seeked', () => {
      try {
        const ctx = cv.getContext('2d');
        const s = Math.min(160 / v.videoWidth, 90 / v.videoHeight);
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 160, 90);
        ctx.drawImage(v, (160 - v.videoWidth * s) / 2, (90 - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
      } catch { /* sin miniatura */ }
      v.removeAttribute('src');
      v.load();
    }, { once: true });
  },

  async removeBin(id) {
    const used = this.m.track.some((x) => x.src === id);
    if (used && !(await confirmBox('Quitar clip', 'Este clip está en la línea de tiempo. Se quitará también de ahí.', 'Quitar', true))) return;
    commit();
    this.m.bin = this.m.bin.filter((b) => b.id !== id);
    this.m.track = this.m.track.filter((x) => x.src !== id);
    this.render();
    this.seek(this.t);
  },

  // ---------- edición ----------
  insertClip(binId, idx) {
    const b = this.binItem(binId);
    if (!b) return;
    commit();
    const it = { id: uid(), type: 'clip', src: b.id, name: b.name, in: 0, out: b.duration, fadeIn: false, fadeOut: false, muted: false };
    this.m.track.splice(clamp(idx, 0, this.m.track.length), 0, it);
    this.sel = it.id;
    this.render();
    this.seek(this.t);
  },

  // Antes de añadir un titular, pregunta qué plantilla usar (con miniaturas)
  addTitle() {
    const pick = templatePicker(this.m.cardTemplate || 'salburua', (v) => { closeModal(); this.insertTitle(v); });
    pick.classList.add('big');
    openModal('¿Qué plantilla quieres para el titular?', el('div', {}, [
      el('p', { class: 'muted small', text: 'Pulsa una para añadir el titular. Luego puedes cambiar el texto, el campo adicional y la plantilla en Propiedades.' }),
      pick,
    ]), [{ label: 'Cancelar', onClick: () => closeModal() }], { width: '700px' });
  },

  insertTitle(tpl) {
    commit();
    this.m.cardTemplate = tpl;
    const it = { id: uid(), type: 'title', text: 'TITULAR', sub: '', extra: '', template: tpl, dur: 4, bg: '#0f2747', fg: '#ffffff', accent: tpl === 'basica' ? '#2f8cff' : Club.accent(), align: 'center', fadeIn: true, fadeOut: true };
    const r = this.itemAt(this.t);
    let idx = this.m.track.length;
    if (r) idx = this.m.track.indexOf(r.it) + (this.t > r.start + this.dur(r.it) / 2 ? 1 : 0);
    this.m.track.splice(idx, 0, it);
    this.sel = it.id;
    this.render();
    this.seek(this.starts()[idx].start);
  },

  addText(extra) {
    commit();
    const r = this.itemAt(this.t);
    const o = { id: uid(), type: 'text', text: 'Rótulo', sub: '', start: this.t, dur: 4, ...this.textStyle(), ...(extra || {}) };
    // Si el cabezal está sobre un clip, el rótulo se pega a ese clip
    if (r && r.it.type === 'clip' && this.t >= r.start && this.t < r.start + this.dur(r.it)) { o.clip = r.it.id; o.offset = this.t - r.start; o.dur = Math.min(o.dur || 4, this.dur(r.it) - o.offset); }
    this.m.texts.push(o);
    this.sel = o.id;
    this.render();
    this.draw();
  },

  split() {
    const r = this.itemAt(this.t);
    if (!r) return;
    const off = this.t - r.start;
    if (off < 0.1 || off > this.dur(r.it) - 0.1) return toast('Coloca el cabezal dentro de un clip para cortarlo');
    commit();
    const a = r.it;
    const b = { ...JSON.parse(JSON.stringify(a)), id: uid() };
    if (a.type === 'clip') {
      const src = this.srcAt(a, off);
      if (src <= a.in + 0.05 || src >= a.out - 0.05) return toast('Coloca el cabezal dentro del vídeo, no en una pausa de dibujo');
      a.out = src; b.in = src;
      a.anns = (a.anns || []).filter((x) => x.at < src);
      b.anns = (b.anns || []).filter((x) => x.at >= src);
      a.slow = (a.slow || []).filter((x) => x.from < src).map((x) => ({ ...x, to: Math.min(x.to, src) }));
      b.slow = (b.slow || []).filter((x) => x.to > src).map((x) => ({ ...x, id: uid(), from: Math.max(x.from, src) }));
    } else { b.dur = a.dur - off; a.dur = off; }
    a.fadeOut = false; b.fadeIn = false;
    this.m.track.splice(this.m.track.indexOf(a) + 1, 0, b);
    // Los rótulos que caen en la segunda parte pasan a ir pegados a ella
    for (const o of this.m.texts) if (o.clip === a.id && (o.offset || 0) >= off) { o.clip = b.id; o.offset -= off; }
    this.sel = b.id;
    this.render();
  },

  duplicate() {
    const s = this.findSel();
    if (!s) return;
    commit();
    const c = { ...JSON.parse(JSON.stringify(s)), id: uid() };
    if (s.type === 'text') { if (c.clip) c.offset = (s.offset || 0) + s.dur; else c.start = (s.start || 0) + s.dur; this.m.texts.push(c); }
    else this.m.track.splice(this.m.track.indexOf(s) + 1, 0, c);
    this.sel = c.id;
    this.render();
  },

  remove() {
    const s = this.findSel();
    if (!s) return;
    commit();
    if (s.type === 'text') this.m.texts = this.m.texts.filter((x) => x !== s);
    else { this.m.track = this.m.track.filter((x) => x !== s); this.m.texts = this.m.texts.filter((x) => x.clip !== s.id); }
    this.sel = null;
    this.render();
    this.seek(Math.min(this.t, this.total()));
  },

  select(id) { this.sel = id; this.selSlow = null; this.renderTimeline(); this.renderProps(); },

  // ---------- línea de tiempo ----------
  xToTime(clientX) {
    const r = $('#mInner').getBoundingClientRect();
    return Math.max(0, (clientX - r.left) / this.pps);
  },
  insertIndex(t) {
    const st = this.starts();
    for (let i = 0; i < st.length; i++) if (t < st[i].start + this.dur(st[i].it) / 2) return i;
    return st.length;
  },
  showInsert(idx, skip) {
    const st = this.starts().filter((r) => r.it !== skip);
    const x = idx < st.length ? st[idx].start : st.reduce((a, r) => a + this.dur(r.it), 0);
    let m = $('#mTrackVideo .m-insert');
    if (!m) { m = el('div', { class: 'm-insert' }); $('#mTrackVideo').append(m); }
    m.style.left = (x * this.pps - 1) + 'px';
  },
  hideInsert() { const m = $('#mTrackVideo .m-insert'); if (m) m.remove(); },

  renderTimeline() {
    const total = this.total();
    const inner = $('#mInner');
    const viewW = $('#mScroll').clientWidth || 800;
    inner.style.width = Math.max(viewW, (total + 20) * this.pps) + 'px';
    // regla
    const ruler = $('#mRuler');
    ruler.innerHTML = '';
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * this.pps >= 60) || 600;
    const width = Math.max(viewW, (total + 20) * this.pps);
    for (let t = 0; t * this.pps < width; t += step) ruler.append(el('div', { class: 'tick', style: { left: t * this.pps + 'px' }, text: fmtTime(t) }));
    // vídeo
    const tv = $('#mTrackVideo');
    tv.innerHTML = '';
    for (const { it, start } of this.starts()) {
      const d = this.dur(it);
      const name = it.type === 'clip' ? (it.name || (this.binItem(it.src) || {}).name || 'Clip') : it.blank ? '⏸ pausa' : `T · ${it.text}`;
      const node = el('div', { class: `m-item ${it.type}` + (it.id === this.sel ? ' sel' : '') + (it.gap ? ' gap' : ''), style: { left: start * this.pps + 'px', width: Math.max(4, d * this.pps) + 'px', ...(it.sep ? { background: it.accent, color: textOn(it.accent) } : {}) }, title: `${name}\n${fmtTime(d, true)}` }, [
        el('div', { class: 'nm', text: name }),
        el('div', { class: 'du', text: fmtTime(d, true) + (it.muted ? ' · 🔇' : '') + ((it.speed || 1) !== 1 ? ` · 🐢 ${it.speed}×` : '') + (it.type === 'clip' && this.clipAnns(it).length ? ` · ✎${this.clipAnns(it).length}` : '') }),
        el('div', { class: 'h l' }), el('div', { class: 'h r' }),
      ]);
      if (it.type === 'clip') {
        for (const x of this.clipSlows(it)) this.slowBand(node, it, x.r, start);
        for (const p of this.clipParts(it)) {
          if (p.k !== 'f') continue;
          const mk = el('div', { class: 'm-ann', style: { left: p.l0 * this.pps + 'px', width: Math.max(6, (p.l1 - p.l0) * this.pps) + 'px' }, title: `Pausa con dibujo (${p.ann.shapes.length} elem. · ${p.ann.dur} s)\nClic: ir · Doble clic: editar` }, [el('span', { text: '✎' })]);
          // (el doble clic se detecta aquí porque al seleccionar se redibuja la pista)
          mk.addEventListener('mousedown', (e) => {
            e.stopPropagation(); e.preventDefault();
            if (this.sel !== it.id) this.select(it.id);
            this.seek(start + p.l0 + 0.01);
            if (e.detail >= 2) setTimeout(() => this.enterDraw(), 150);
          });
          node.append(mk);
        }
      }
      node.addEventListener('mousedown', (e) => this.itemDown(e, it, node, start));
      tv.append(node);
    }
    // rótulos
    const tt = $('#mTrackText');
    tt.innerHTML = '';
    for (const o of this.m.texts) {
      const node = el('div', {
        class: 'm-item text' + (o.id === this.sel ? ' sel' : '') + (o.clip && this.clipStart(o.clip) != null ? ' linked' : ''),
        style: { left: this.tStart(o) * this.pps + 'px', width: Math.max(4, o.dur * this.pps) + 'px', '--acc': o.accent || '#2f8cff' },
        title: `${o.text}${o.sub ? ' · ' + o.sub : ''}${o.clip ? '\n🔗 Pegado a su vídeo (se mueve con él)' : ''}\nDoble clic para editar el texto`,
      }, [
        el('div', { class: 'nm', text: (o.clip ? '🔗 ' : '') + o.text }), el('div', { class: 'h l' }), el('div', { class: 'h r' }),
      ]);
      node.addEventListener('mousedown', (e) => this.textDown(e, o, node));
      node.addEventListener('dblclick', () => { this.select(o.id); const i = $('#mPropsBody input[type=text]'); if (i) { i.focus(); i.select(); } });
      tt.append(node);
    }
    $('#mTotal').textContent = `Duración total ${fmtTime(total)}`;
    this.updatePlayhead();
  },

  updatePlayhead() {
    $('#mPlayhead').style.left = this.t * this.pps + 'px';
    $('#mTime').textContent = `${fmtTime(this.t, true)} / ${fmtTime(this.total())}`;
    $('#mPlay').textContent = this.playing ? '❚❚' : '▶';
    if (this.playing) {
      const sc = $('#mScroll');
      const x = this.t * this.pps;
      if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - 60;
    }
  },

  itemDown(e, it, node, start) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.select(it.id);
    const handle = e.target.classList.contains('h') ? (e.target.classList.contains('l') ? 'l' : 'r') : null;
    const x0 = e.clientX;
    const orig = { in: it.in, out: it.out, dur: it.dur };
    const b = it.type === 'clip' ? this.binItem(it.src) : null;
    let moved = false;
    let idx = null;
    const mv = (ev) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) { moved = true; commit(); }
      const ds = (dx / this.pps) * (it.type === 'clip' ? (it.speed || 1) : 1);
      if (handle === 'l' && it.type === 'clip') it.in = clamp(orig.in + ds, 0, it.out - 0.2);
      else if (handle === 'r' && it.type === 'clip') it.out = clamp(orig.out + ds, it.in + 0.2, b ? b.duration : orig.out);
      else if (handle && it.type === 'title') it.dur = clamp(orig.dur + (handle === 'r' ? ds : -ds), 0.5, 120);
      else {
        node.classList.add('ghost');
        node.style.left = (start * this.pps + dx) + 'px';
        idx = this.insertIndex(this.xToTime(ev.clientX));
        this.showInsert(idx);
        return;
      }
      this.renderTimeline();
      this.renderProps();
    };
    const up = (ev) => {
      window.removeEventListener('mousemove', mv);
      window.removeEventListener('mouseup', up);
      this.hideInsert();
      if (!moved) { this.seek(clamp(this.xToTime(ev.clientX), 0, this.total())); return; }
      if (!handle && idx != null) {
        const from = this.m.track.indexOf(it);
        this.m.track.splice(from, 1);
        this.m.track.splice(idx > from ? idx - 1 : idx, 0, it);
      }
      this.renderTimeline();
      this.renderProps();
      this.seek(Math.min(this.t, this.total()));
    };
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  },

  textDown(e, o, node) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.select(o.id);
    const handle = e.target.classList.contains('h') ? (e.target.classList.contains('l') ? 'l' : 'r') : null;
    const x0 = e.clientX;
    const orig = { start: this.tStart(o), dur: o.dur };
    let moved = false;
    const mv = (ev) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) { moved = true; commit(); }
      const ds = dx / this.pps;
      if (handle === 'r') o.dur = clamp(orig.dur + ds, 0.5, 300);
      else if (handle === 'l') { const s = clamp(orig.start + ds, 0, orig.start + orig.dur - 0.5); o.dur = orig.dur - (s - orig.start); this.setTStart(o, s); }
      else this.setTStart(o, orig.start + ds);
      node.style.left = this.tStart(o) * this.pps + 'px';
      node.style.width = o.dur * this.pps + 'px';
      this.draw();
    };
    const up = (ev) => {
      window.removeEventListener('mousemove', mv);
      window.removeEventListener('mouseup', up);
      if (!moved) this.seek(clamp(this.xToTime(ev.clientX), 0, this.total()));
      this.renderTimeline();
      this.renderProps();
    };
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  },

  // ---------- propiedades ----------
  renderProps() {
    const box = $('#mPropsBody');
    box.innerHTML = '';
    if (this.selSlow) {
      const c = this.m.track.find((x) => x.id === this.selSlow.clip);
      const r = c && (c.slow || []).find((x) => x.id === this.selSlow.id);
      if (r) { this.slowProps(box, c, r); return; }
      this.selSlow = null;
    }
    const s = this.findSel();
    if (!s) {
      box.append(el('p', { class: 'muted', text: 'Selecciona un elemento de la línea de tiempo para ver y cambiar sus propiedades.' }),
        el('p', { class: 'hint', html: '<b>Atajos:</b> Espacio reproducir · S cortar · Supr eliminar · Ctrl+D duplicar · ← → mover 1 s · Ctrl+rueda zoom' }));
      return;
    }
    let committed = false;
    const ch = (fn) => () => { if (!committed) { commit(); committed = true; } fn(); this.renderTimeline(); this.draw(); };
    const text = (k, multi = false) => { const x = el(multi ? 'textarea' : 'input', { type: 'text' }); x.value = s[k] || ''; x.addEventListener('input', ch(() => { s[k] = x.value; })); return x; };
    const color = (k) => { const x = el('input', { type: 'color', value: s[k] }); x.addEventListener('input', ch(() => { s[k] = x.value; })); return x; };
    const num = (k, min, max, stepV = 0.5) => { const x = el('input', { type: 'number', min, max, step: stepV, value: Number(s[k]).toFixed(1) }); x.addEventListener('change', ch(() => { s[k] = clamp(Number(x.value) || min, min, max); })); return x; };
    const check = (k, label) => { const x = el('input', { type: 'checkbox' }); x.checked = !!s[k]; x.addEventListener('change', ch(() => { s[k] = x.checked; })); return el('label', { class: 'inline' }, [x, label]); };
    const time = (get, set) => { const x = el('input', { type: 'text', value: fmtTime(get(), true), style: { width: '90px' } }); x.addEventListener('change', ch(() => { const t = parseTime(x.value); if (!isNaN(t)) set(t); x.value = fmtTime(get(), true); })); return x; };
    const sel = (k, opts) => { const x = el('select', {}, opts.map(([v, l]) => el('option', { value: v, text: l }))); x.value = s[k]; x.addEventListener('change', ch(() => { s[k] = x.value; })); return x; };

    let form;
    if (s.type === 'clip') {
      const b = this.binItem(s.src);
      form = el('div', { class: 'form' }, [
        el('label', { text: 'Nombre' }), text('name'),
        el('label', { text: 'Entrada' }), time(() => s.in, (t) => { s.in = clamp(t, 0, s.out - 0.2); }),
        el('label', { text: 'Salida' }), time(() => s.out, (t) => { s.out = clamp(t, s.in + 0.2, b ? b.duration : t); }),
        el('label', { text: 'Duración' }), el('span', { text: fmtTime(this.dur(s), true) }),
        el('label', { text: 'Fundidos' }), el('div', {}, [check('fadeIn', 'Entrada'), ' ', check('fadeOut', 'Salida')]),
        el('label', { text: 'Audio' }), check('muted', 'Silenciar'),
        el('label', { text: 'Velocidad' }), (() => {
          const x = el('select', {}, [['1', 'Normal (1×)'], ['0.75', '0,75×'], ['0.5', 'Cámara lenta 0,5×'], ['0.25', 'Muy lenta 0,25×']].map(([v, t]) => el('option', { value: v, text: t })));
          x.value = String(s.speed || 1);
          x.addEventListener('change', ch(() => { s.speed = Number(x.value); this.renderProps(); this.seek(this.t); }));
          return x;
        })(),
        el('label', { text: 'Dibujos' }), this.annList(s),
        el('label', { text: 'Archivo' }), el('span', { class: 'muted small', text: b ? b.path : '—', style: { wordBreak: 'break-all' } }),
      ]);
      box.append(el('h4', { text: 'Clip de vídeo', style: { margin: '0 0 10px' } }), form,
        el('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' } }, [
          el('button', { text: '🐢 Tramo a cámara lenta aquí', title: 'Solo un trozo de la secuencia a cámara lenta, empezando en el cabezal', onclick: () => this.addSlow() }),
          el('button', { text: '🐢 Añadir repetición a cámara lenta', title: 'Pone justo detrás una copia de este clip a 0,5×', onclick: () => this.slowRepeat(s) }),
          s.src === (this.m.bin.find((x) => x.path === App.p.video) || {}).id ? el('button', { text: '↺ Traer de nuevo los dibujos del análisis', title: 'Sustituye los dibujos de este clip por los que tiene ahora el análisis en ese tramo', onclick: () => { commit(); s.anns = this.annsFromAnalysis(s); this.render(); this.seek(this.t); toast(`${s.anns.length} dibujo(s) traídos del análisis`); } }) : null,
        ]),
        el('p', { class: 'hint', text: 'Para ver solo un trozo a cámara lenta: pon el cabezal donde empieza y pulsa «🐢 Tramo lento». Aparece una franja verde en el clip: arrástrala o estira sus bordes. Para dibujar, pon el cabezal en el fotograma y pulsa ✎ Dibujar.' }),
        el('p', { class: 'hint', text: 'También puedes recortar arrastrando los bordes del clip en la línea de tiempo.' }));
    } else if (s.type === 'title') {
      form = el('div', { class: 'form' }, [
        el('label', { text: 'Plantilla' }), (() => {
          const p = templatePicker(s.template || 'basica', (v) => { if (!committed) { commit(); committed = true; } s.template = v; this.renderTimeline(); this.draw(); }, { text: (s.text || '').slice(0, 18), sub: s.sub });
          p.classList.add('big');
          return p;
        })(),
        el('label', { text: 'Titular' }), text('text', true),
        el('label', { text: 'Subtítulo' }), text('sub'),
        el('label', { text: 'Campo adicional' }), (() => { const x = text('extra', true); x.placeholder = 'Opcional: sale debajo, separado por una línea'; return x; })(),
        el('label', { text: 'Tamaño letra' }), (() => {
          const lbl = el('span', { class: 'muted small', text: Math.round((s.size || 1) * 100) + '%' });
          const r = el('input', { type: 'range', min: '0.6', max: '1.8', step: '0.05', value: s.size || 1, style: { flex: '1' } });
          r.addEventListener('input', ch(() => { s.size = Number(r.value); lbl.textContent = Math.round(s.size * 100) + '%'; }));
          return el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, [r, lbl]);
        })(),
        el('label', { text: 'Duración (s)' }), num('dur', 0.5, 120),
        el('label', { text: 'Extras' }), el('div', {}, [
          (() => { const x = el('input', { type: 'checkbox' }); x.checked = s.crest !== false; x.addEventListener('change', ch(() => { s.crest = x.checked; })); return el('label', { class: 'inline' }, [x, 'Escudo arriba']); })(), ' ',
          check('mascot', 'Mascota'),
        ]),
        el('label', { text: 'Color acento' }), color('accent'),
        el('label', { text: 'Color texto' }), color('fg'),
        el('label', { text: 'Fondo (Básica)' }), color('bg'),
        el('label', { text: 'Alineación' }), sel('align', [['center', 'Centrado'], ['left', 'Izquierda']]),
        el('label', { text: 'Fundidos' }), el('div', {}, [check('fadeIn', 'Entrada'), ' ', check('fadeOut', 'Salida')]),
      ]);
      box.append(el('h4', { text: s.fin ? 'Carátula final' : s.block ? `Titular de bloque (${s.block})` : s.sep ? 'Pausa entre botones' : s.cover ? 'Portada' : 'Titular (pantalla completa)', style: { margin: '0 0 10px' } }), form,
        el('button', { class: 'wide', style: { marginTop: '12px' }, text: '✓ Usar esta plantilla en todos los titulares', onclick: () => {
          commit();
          for (const t of this.m.track) if (t.type === 'title') t.template = s.template;
          this.m.cardTemplate = s.template;
          this.render(); this.draw();
          toast('Plantilla aplicada a todos los titulares');
        } }),
        el('button', { class: 'wide', style: { marginTop: '6px' }, text: '🛡 Mi club: escudo, colores y foto…', title: 'Personaliza las plantillas con el escudo y los colores de tu equipo', onclick: () => Club.dialog() }));
    } else {
      if (!s.style) s.style = 'banda';
      if (!s.size) s.size = 1;
      const sizeLbl = el('span', { class: 'muted small', text: Math.round(s.size * 100) + '%' });
      const size = el('input', { type: 'range', min: '0.6', max: '2.2', step: '0.05', value: s.size, style: { flex: '1' } });
      size.addEventListener('input', ch(() => { s.size = Number(size.value); sizeLbl.textContent = Math.round(s.size * 100) + '%'; }));
      const linkedClip = s.clip ? this.m.track.find((x) => x.id === s.clip) : null;
      const linkRow = linkedClip
        ? el('div', { class: 'small' }, [`🔗 Pegado a «${linkedClip.name || 'clip'}» (se mueve con él) `, el('button', { text: 'Despegar', onclick: () => { commit(); s.start = this.tStart(s); delete s.clip; delete s.offset; this.render(); } })])
        : el('div', { class: 'small' }, ['Suelto en la línea de tiempo ', el('button', { text: '🔗 Pegar al vídeo de debajo', onclick: () => {
          const st = this.tStart(s);
          const r = this.starts().find((x) => x.it.type === 'clip' && st >= x.start && st < x.start + this.dur(x.it));
          if (!r) return toast('No hay ningún vídeo debajo de este rótulo');
          commit(); s.clip = r.it.id; s.offset = st - r.start; this.render();
        } })]);
      form = el('div', { class: 'form' }, [
        el('label', { text: 'Texto' }), text('text', s.style === 'nota'),
        el('label', { text: 'Segunda línea' }), text('sub'),
        el('label', { text: 'Estilo' }), sel('style', [['banda', 'Banda con color (clásico)'], ['caja', 'Caja con borde'], ['pildora', 'Píldora de color'], ['texto', 'Solo texto con sombra'], ['nota', 'Nota explicativa (cuadro blanco, varias líneas)']]),
        el('label', { text: 'Tamaño letra' }), el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, [size, sizeLbl]),
        el('label', { text: 'Posición' }), sel('pos', [['bottom-left', 'Abajo izquierda'], ['bottom-center', 'Abajo centro'], ['bottom-right', 'Abajo derecha'], ['top-left', 'Arriba izquierda'], ['top-center', 'Arriba centro'], ['top-right', 'Arriba derecha'], ['middle-left', 'Centro izquierda'], ['middle-right', 'Centro derecha'], ['center', 'Centro']]),
        el('label', { text: 'Color acento' }), color('accent'),
        el('label', { text: 'Color fondo' }), color('bg'),
        el('label', { text: 'Color texto' }), color('fg'),
        el('label', { text: 'Empieza' }), time(() => this.tStart(s), (t) => { this.setTStart(s, t); }),
        el('label', { text: 'Duración (s)' }), num('dur', 0.5, 300),
        el('label', { text: 'Vídeo' }), linkRow,
      ]);
      box.append(el('h4', { text: 'Rótulo sobre el vídeo', style: { margin: '0 0 10px' } }), form,
        el('button', { class: 'wide', style: { marginTop: '12px' }, text: '✓ Aplicar este estilo a todos los rótulos', title: 'Estilo, tamaño, posición, fondo y color de texto. Cada rótulo mantiene su color de acento (el de su botón).', onclick: () => {
          commit();
          const keys = ['style', 'size', 'pos', 'bg', 'fg'];
          for (const o of this.m.texts) for (const k of keys) o[k] = s[k];
          this.m.textStyle = { ...(this.m.textStyle || {}), ...Object.fromEntries(keys.map((k) => [k, s[k]])) };
          this.render(); this.draw();
          toast(`Estilo aplicado a ${this.m.texts.length} rótulo(s). Los nuevos también lo usarán.`);
        } }));
    }
    box.append(el('div', { style: { display: 'flex', gap: '6px', marginTop: '14px' } }, [
      el('button', { text: '⧉ Duplicar', onclick: () => this.duplicate() }),
      el('button', { class: 'danger', text: '🗑 Eliminar', onclick: () => this.remove() }),
    ]));
  },

  // ---------- reproducción ----------
  toggle() { this.playing ? this.pause() : this.play(); },
  play() {
    if (!this.m.track.length) return toast('La línea de tiempo está vacía');
    if (this.t >= this.total() - 0.05) this.t = 0;
    this.playing = true;
    this.enter(true);
  },
  pause() { this.playing = false; this.v.pause(); this.updatePlayhead(); },
  seek(t) {
    this.t = clamp(t, 0, this.total());
    this.enter(this.playing);
    this.updatePlayhead();
  },
  next() {
    if (this.t >= this.total() - 0.01) { this.t = this.total(); this.pause(); this.draw(); return; }
    this.enter(true);
  },

  async enter(play) {
    const tok = ++this.token;
    $('#mEmpty').classList.toggle('hidden', this.m.track.length > 0);
    const r = this.itemAt(this.t);
    this.cur = r;
    if (!r) { this.v.pause(); this.v.style.visibility = 'hidden'; this.draw(); return; }
    if (r.it.type === 'clip') {
      const url = await this.url(r.it.src);
      if (tok !== this.token) return;
      if (this.v.dataset.src !== url) {
        this.v.dataset.src = url;
        this.v.src = url;
        await new Promise((res) => { this.v.addEventListener('loadedmetadata', res, { once: true }); this.v.addEventListener('error', res, { once: true }); });
        if (tok !== this.token) return;
      }
      this.v.muted = !!r.it.muted;
      const local = this.t - r.start;
      const part = this.partAt(r.it, local);
      this.part = part;
      this.v.playbackRate = part.sp || 1;
      this.v.style.visibility = 'visible';
      if (part.k === 'f') {
        // Pausa con dibujo: vídeo congelado
        this.v.pause();
        this.v.currentTime = part.at;
        this.clock = performance.now();
      } else {
        this.v.currentTime = part.s0 + (local - part.l0) * part.sp;
        if (play && this.playing) { try { await this.v.play(); } catch { /* nada */ } } else this.v.pause();
      }
    } else {
      this.v.pause();
      this.v.style.visibility = 'hidden';
      this.clock = performance.now();
    }
    this.draw();
  },

  tick(now) {
    if (!this.visible) return;
    if (this.playing && this.cur) {
      const { it, start } = this.cur;
      if (it.type === 'clip') {
        const p = this.part;
        const end = start + this.dur(it);
        if (p && p.k === 'f') {
          const dt = (now - (this.clock || now)) / 1000;
          this.clock = now;
          this.t += dt;
          if (this.t >= start + p.l1 - 0.001) { this.t = start + p.l1; if (this.t >= end - 0.01) this.next(); else this.enter(true); }
        } else if (p && !this.v.paused && this.v.dataset.src) {
          this.t = start + p.l0 + (this.v.currentTime - p.s0) / p.sp;
          if (this.v.currentTime >= p.s1 - 0.02) {
            this.t = start + p.l1;
            const ps = this.clipParts(it);
            const nx = ps.find((x) => Math.abs(x.l0 - p.l1) < 0.001);
            if (this.t >= end - 0.01) this.next();
            // Entrar o salir de un tramo lento sin saltos: solo se cambia la velocidad
            else if (nx && nx.k === 'v' && Math.abs(nx.s0 - p.s1) < 0.001) { this.part = nx; this.v.playbackRate = nx.sp; }
            else this.enter(true);
          }
        }
      } else {
        const dt = (now - (this.clock || now)) / 1000;
        this.clock = now;
        this.t += dt;
        if (this.t >= start + this.dur(it)) { this.t = start + this.dur(it); this.next(); }
      }
      this.updatePlayhead();
      this.draw();
    }
  },

  // ---------- lienzo (titulares y rótulos) ----------
  frameRect() {
    const st = $('#mStage').getBoundingClientRect();
    const { W, H } = this.outSize();
    const s = Math.min(st.width / W, st.height / H);
    return { x: (st.width - W * s) / 2, y: (st.height - H * s) / 2, w: W * s, h: H * s };
  },
  layoutCanvas() {
    const r = this.frameRect();
    const dpr = window.devicePixelRatio || 1;
    Object.assign(this.c.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    this.c.width = Math.max(1, r.w * dpr);
    this.c.height = Math.max(1, r.h * dpr);
    this.cw = r.w; this.ch = r.h; this.dpr = dpr;
  },
  draw() {
    if (!this.cw) return;
    const ctx = this.c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cw, this.ch);
    const r = this.cur;
    if (r) {
      const d = this.dur(r.it);
      const local = this.t - r.start;
      if (r.it.type === 'title') drawTitleCard(ctx, this.cw, this.ch, r.it);
      const drawingHere = App.drawing && App.drawHost === 'montage';
      if (r.it.type === 'clip' && !drawingHere) {
        const p = this.partAt(r.it, local);
        if (p.k === 'f') drawShapes(ctx, p.ann.shapes, this.cw, this.ch);
        if (p.k === 'v' && p.slow && p.slow.label !== false) drawSlowBadge(ctx, this.cw, this.ch, p.sp);
      }
      if (drawingHere) {
        drawShapes(ctx, App.current ? [...App.draft, App.current] : App.draft, this.cw, this.ch);
        if (App.draft[App.drawSel]) drawSelection(ctx, App.draft[App.drawSel], this.cw, this.ch);
      }
      let a = 0;
      if (r.it.fadeIn && local < 0.5) a = 1 - local / 0.5;
      if (r.it.fadeOut && local > d - 0.5) a = Math.max(a, 1 - (d - local) / 0.5);
      if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${clamp(a, 0, 1)})`; ctx.fillRect(0, 0, this.cw, this.ch); }
    }
    for (const o of this.m.texts) { const s = this.tStart(o); if (this.t >= s && this.t < s + o.dur) drawLowerThird(ctx, this.cw, this.ch, o); }
  },

  onKey(e) {
    switch (e.key) {
      case ' ': e.preventDefault(); this.toggle(); break;
      case 'ArrowLeft': e.preventDefault(); this.seek(this.t - (e.shiftKey ? 1 / 30 : 1)); break;
      case 'ArrowRight': e.preventDefault(); this.seek(this.t + (e.shiftKey ? 1 / 30 : 1)); break;
      case 'Home': this.seek(0); break;
      case 'PageUp': e.preventDefault(); this.jumpClip(-1); break;
      case 'l': case 'L': this.addSlow(); break;
      case 'PageDown': e.preventDefault(); this.jumpClip(1); break;
      case 'End': this.seek(this.total()); break;
      case 'Delete': case 'Backspace': this.remove(); break;
      case 's': case 'S': this.split(); break;
      case 'd': case 'D': if (e.ctrlKey) { e.preventDefault(); this.duplicate(); } break;
      default: break;
    }
  },

  // ---------- tramos a cámara lenta ----------
  addSlow() {
    const r = this.cur;
    if (!r || r.it.type !== 'clip' || this.t >= r.start + this.dur(r.it)) return toast('Pon el cabezal dentro de una secuencia, donde quieres que empiece la cámara lenta');
    const it = r.it;
    const src = this.srcAt(it, this.t - r.start);
    const inside = this.clipSlows(it).find((x) => src >= x.a && src < x.b);
    if (inside) { this.selectSlow(it, inside.r); return toast('Ya hay un tramo lento aquí: cambia su velocidad o estíralo'); }
    // Hasta 2 s de vídeo, sin pisar el siguiente tramo lento ni salirse del clip
    const nextA = Math.min(it.out, ...this.clipSlows(it).filter((x) => x.a > src).map((x) => x.a));
    const to = Math.min(src + 2, nextA);
    if (to - src < 0.2) return toast('No hay sitio para un tramo lento aquí');
    commit();
    const sr = { id: uid(), from: src, to, speed: 0.5, label: true };
    it.slow = [...(it.slow || []), sr];
    this.selectSlow(it, sr);
    this.seek(r.start + this.localAt(it, src) + 0.01);
    toast('Tramo lento añadido (franja verde). Estira sus bordes o arrástralo; la velocidad se cambia a la derecha.', null, 5000);
  },
  selectSlow(it, sr) {
    this.sel = it.id;
    this.selSlow = { clip: it.id, id: sr.id };
    this.renderTimeline();
    this.renderProps();
  },
  // Franja del tramo lento en la pista de vídeo: arrastrar para mover, bordes para estirar o encoger
  slowBand(node, it, sr, start) {
    const l0 = this.localAt(it, Math.max(it.in, sr.from)), l1 = this.localAt(it, Math.min(it.out, sr.to));
    const on = this.selSlow && this.selSlow.id === sr.id;
    const band = el('div', { class: 'm-slow' + (on ? ' on' : ''), style: { left: l0 * this.pps + 'px', width: Math.max(8, (l1 - l0) * this.pps) + 'px' }, title: `Cámara lenta ${sr.speed}× · ${fmtTime(sr.from, true)} – ${fmtTime(sr.to, true)}\nArrastra para moverla · bordes para estirar o encoger` }, [
      el('span', { text: `🐢 ${String(sr.speed).replace('.', ',')}×` }), el('div', { class: 'sh l' }), el('div', { class: 'sh r' }),
    ]);
    band.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      const edge = e.target.classList.contains('sh') ? (e.target.classList.contains('l') ? 'l' : 'r') : null;
      if (!on) this.selectSlow(it, sr);
      const x0 = e.clientX, o = { from: sr.from, to: sr.to };
      let moved = false;
      const others = (it.slow || []).filter((x) => x !== sr);
      const mv = (ev) => {
        const dx = ev.clientX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        if (!moved) { moved = true; commit(); }
        const ds = (dx / this.pps) * (edge ? (edge === 'r' ? sr.speed : (it.speed || 1)) : sr.speed);
        // Límites: el propio clip y los tramos vecinos
        const lo = Math.max(it.in, ...others.filter((x) => x.to <= o.from + 0.001).map((x) => x.to));
        const hi = Math.min(it.out, ...others.filter((x) => x.from >= o.to - 0.001).map((x) => x.from));
        if (edge === 'l') sr.from = clamp(o.from + ds, lo, sr.to - 0.2);
        else if (edge === 'r') sr.to = clamp(o.to + ds, sr.from + 0.2, hi);
        else { const len = o.to - o.from; sr.from = clamp(o.from + ds, lo, hi - len); sr.to = sr.from + len; }
        this.renderTimeline();
        this.renderProps();
      };
      const up = () => {
        window.removeEventListener('mousemove', mv);
        window.removeEventListener('mouseup', up);
        if (!moved) this.seek(start + this.localAt(it, Math.max(it.in, sr.from)) + 0.01);
        else this.seek(Math.min(this.t, this.total()));
      };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
    node.append(band);
  },
  slowProps(box, c, r) {
    let committed = false;
    const ch = (fn) => () => { if (!committed) { commit(); committed = true; } fn(); this.renderTimeline(); this.seek(Math.min(this.t, this.total())); };
    const speed = el('div', { class: 'speed-pick' }, [['0.75', '0,75×'], ['0.5', '0,5×'], ['0.33', '0,33×'], ['0.25', '0,25×']].map(([v, t]) =>
      el('button', { class: Number(v) === Number(r.speed) ? 'accent' : '', text: t, onclick: ch(() => { r.speed = Number(v); this.renderProps(); }) })));
    const time = (k) => { const x = el('input', { type: 'text', value: fmtTime(r[k], true), style: { width: '90px' } }); x.addEventListener('change', ch(() => { const t = parseTime(x.value); if (!isNaN(t)) r[k] = clamp(t, c.in, c.out); if (r.to - r.from < 0.2) r.to = Math.min(c.out, r.from + 0.2); x.value = fmtTime(r[k], true); })); return x; };
    const lab = el('input', { type: 'checkbox' });
    lab.checked = r.label !== false;
    lab.addEventListener('change', ch(() => { r.label = lab.checked; }));
    box.append(
      el('h4', { text: '🐢 Tramo a cámara lenta', style: { margin: '0 0 10px' } }),
      el('div', { class: 'form' }, [
        el('label', { text: 'Velocidad' }), speed,
        el('label', { text: 'Empieza' }), time('from'),
        el('label', { text: 'Acaba' }), time('to'),
        el('label', { text: 'Dura' }), el('span', { text: `${fmtTime(r.to - r.from, true)} de juego → ${fmtTime((r.to - r.from) / r.speed, true)} en el vídeo` }),
        el('label', { text: 'Aviso' }), el('label', { class: 'inline' }, [lab, 'Mostrar «🐢 Cámara lenta» en la esquina']),
      ]),
      el('p', { class: 'hint', text: 'Al acabar el tramo el vídeo vuelve solo a velocidad normal. En la línea de tiempo, arrastra la franja verde para moverla o estira sus bordes.' }),
      el('div', { style: { display: 'flex', gap: '6px', marginTop: '12px', flexWrap: 'wrap' } }, [
        el('button', { text: '← Volver a la secuencia', onclick: () => { this.selSlow = null; this.renderTimeline(); this.renderProps(); } }),
        el('button', { class: 'danger', text: '🗑 Quitar tramo lento', onclick: () => { commit(); c.slow = (c.slow || []).filter((x) => x !== r); this.selSlow = null; this.render(); this.seek(Math.min(this.t, this.total())); } }),
      ]),
    );
  },

  // ---------- navegación ----------
  // Salta al principio de la secuencia (clip) anterior o siguiente
  jumpClip(dir) {
    const st = this.starts().filter((r) => r.it.type === 'clip');
    if (!st.length) return;
    let target;
    if (dir > 0) target = st.find((r) => r.start > this.t + 0.05);
    else { const prev = st.filter((r) => r.start < this.t - 0.5); target = prev[prev.length - 1] || st[0]; }
    if (!target) return;
    this.seek(target.start);
    const sc = $('#mScroll'), x = target.start * this.pps;
    if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - 60;
  },
  fit() {
    const w = ($('#mScroll').clientWidth || 800) - 30;
    this.pps = clamp(w / Math.max(1, this.total()), 4, 200);
    $('#mZoom').value = this.pps;
    this.renderTimeline();
    $('#mScroll').scrollLeft = 0;
  },

  // ---------- dibujos en el montaje ----------
  annsFromAnalysis(clip) {
    return App.p.annotations.filter((a) => a.t >= clip.in - 0.01 && a.t <= clip.out + 0.01)
      .map((a) => ({ id: uid(), at: clamp(a.t, clip.in, clip.out - 0.05), dur: a.dur, shapes: JSON.parse(JSON.stringify(a.shapes)) }));
  },
  annList(s) {
    const anns = this.clipAnns(s);
    const box = el('div', { class: 'small', style: { display: 'flex', flexDirection: 'column', gap: '4px' } });
    if (!anns.length) box.append(el('span', { class: 'muted', text: 'Sin dibujos. Pon el cabezal en el fotograma y pulsa ✎ Dibujar.' }));
    const st = this.clipStart(s.id);
    for (const a of anns) {
      const p = this.clipParts(s).find((x) => x.k === 'f' && x.ann === a);
      const dur = el('input', { type: 'number', min: '0.5', max: '60', step: '0.5', value: a.dur, style: { width: '58px' }, title: 'Segundos de pausa' });
      dur.addEventListener('change', () => { commit(); a.dur = clamp(Number(dur.value) || 3, 0.5, 60); this.render(); this.seek(this.t); });
      box.append(el('div', { style: { display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' } }, [
        el('span', { text: `✎ ${fmtTime(a.at)} · ${a.shapes.length} elem.`, style: { flex: '1 1 100%', cursor: 'pointer' }, title: 'Ir a esta pausa', onclick: () => { if (p && st != null) this.seek(st + p.l0 + 0.01); } }),
        dur, el('span', { class: 'muted', text: 's' }),
        el('button', { text: '✎', title: 'Editar este dibujo', onclick: () => { if (p && st != null) { this.seek(st + p.l0 + 0.01); setTimeout(() => this.enterDraw(), 150); } } }),
        el('button', { text: '🗑', title: 'Quitar este dibujo del montaje', onclick: () => { commit(); s.anns = (s.anns || []).filter((x) => x !== a); this.render(); this.seek(Math.min(this.t, this.total())); } }),
      ]));
    }
    return box;
  },
  enterDraw() {
    const r = this.cur;
    if (!r || r.it.type !== 'clip' || this.t >= r.start + this.dur(r.it)) return toast('Coloca el cabezal sobre un vídeo para dibujar');
    this.pause();
    const local = this.t - r.start;
    const p = this.partAt(r.it, local);
    const at = p.k === 'f' ? p.at : this.srcAt(r.it, local);
    const ann = p.k === 'f' ? p.ann : (r.it.anns || []).find((a) => Math.abs(a.at - at) < 0.08);
    // Si el clip ya tiene dibujos y no estamos encima de uno, preguntar cuál editar o crear uno nuevo
    const others = this.clipAnns(r.it);
    if (!ann && others.length) {
      const goEdit = (a) => {
        closeModal();
        const fp = this.clipParts(r.it).find((x) => x.k === 'f' && x.ann === a);
        this.seek(r.start + fp.l0 + 0.01);
        setTimeout(() => { App.montageDraw = { clip: r.it, ann: a, at: a.at }; startDrawUI('montage', a.shapes, a.dur); }, 200);
      };
      openModal('Dibujos de esta secuencia', el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, [
        el('p', { class: 'muted small', text: 'El cabezal no está justo en la pausa de un dibujo. ¿Qué quieres hacer?' }),
        ...others.map((a) => el('button', { class: 'wide', text: `✎ Editar el dibujo de ${fmtTime(a.at)} (${a.shapes.length} elemento${a.shapes.length > 1 ? 's' : ''})`, onclick: () => goEdit(a) })),
        el('button', { class: 'wide', text: '＋ Nuevo dibujo en este fotograma', onclick: () => { closeModal(); App.montageDraw = { clip: r.it, ann: null, at }; startDrawUI('montage', [], 3); } }),
      ]), [{ label: 'Cancelar', onClick: () => closeModal() }], { width: '460px' });
      return;
    }
    App.montageDraw = { clip: r.it, ann, at };
    startDrawUI('montage', ann ? ann.shapes : [], ann ? ann.dur : 3);
  },
  saveDrawing() {
    const md = App.montageDraw;
    if (!md) return exitDraw();
    commit();
    const dur = clamp(Number($('#drawDur').value) || 3, 0.5, 60);
    let ann = md.ann;
    if (!App.draft.length) { if (ann) md.clip.anns = md.clip.anns.filter((a) => a !== ann); ann = null; }
    else if (ann) { ann.shapes = App.draft; ann.dur = dur; }
    else { ann = { id: uid(), at: md.at, dur, shapes: App.draft }; md.clip.anns = [...(md.clip.anns || []), ann]; }
    App.draft = [];
    exitDraw();
    this.sel = md.clip.id;
    this.render();
    const st = this.clipStart(md.clip.id);
    const p = ann && this.clipParts(md.clip).find((x) => x.k === 'f' && x.ann === ann);
    this.seek(p && st != null ? st + p.l0 + 0.01 : this.t);
    toast(ann ? 'Dibujo guardado: el montaje se parará aquí también al exportar.' : 'Dibujo quitado');
  },
  slowRepeat(s) {
    commit();
    const c = { ...JSON.parse(JSON.stringify(s)), id: uid(), speed: 0.5, fadeIn: false };
    this.m.track.splice(this.m.track.indexOf(s) + 1, 0, c);
    this.m.texts.push({ id: uid(), type: 'text', text: '🐢 Cámara lenta', sub: '', clip: c.id, offset: 0, dur: Math.min(3, this.dur(c)), ...this.textStyle(), pos: 'top-right', accent: '#facc15' });
    this.sel = c.id;
    this.render();
    this.seek(this.clipStart(c.id));
  },

  // ---------- separación entre secuencias ----------
  gapDurSelect() {
    const d = el('select', { title: 'Duración de la pausa' }, [['0.5', '0,5 s'], ['1', '1 s'], ['1.5', '1,5 s'], ['2', '2 s'], ['3', '3 s']].map(([v, t]) => el('option', { value: v, text: t })));
    d.value = String(this.m.gapDur || 1);
    return d;
  },
  // mode: 'blank' (minipausa en negro), 'card' (cortinilla con número), 'black' (fundido a negro sin pausa) o 'none'
  // La pausa va entre CADA secuencia y la siguiente, sean o no del mismo botón
  applyGaps(mode, silent, dur) {
    this.m.track = this.m.track.filter((x) => !x.gap);
    this.m.gap = mode;
    if (dur) this.m.gapDur = dur;
    const gd = this.m.gapDur || 1;
    const tr = this.m.track;
    const clips = tr.filter((x) => x.type === 'clip');
    for (const c of clips) { c.fadeIn = mode === 'black'; c.fadeOut = mode === 'black'; }
    if (mode === 'blank' || mode === 'card') {
      const out = [];
      let n = 0;
      tr.forEach((it, i) => {
        if (it.type === 'clip') {
          n++;
          // Antes de cada vídeo, salvo el primero o si justo delante ya hay un titular (portada de bloque)
          const prev = out[out.length - 1];
          if (prev && !(prev.type === 'title' && !prev.gap)) {
            const c = catById(it.cat);
            out.push({ id: uid(), type: 'title', gap: true, blank: mode === 'blank', text: mode === 'blank' ? '' : `${n} / ${clips.length}`, sub: mode === 'blank' ? '' : (c ? c.name : (it.name || '')), dur: gd, bg: '#000000', fg: '#ffffff', accent: c ? c.color : '#2f8cff', align: 'center', fadeIn: false, fadeOut: false });
          }
        }
        out.push(it);
      });
      this.m.track = out;
    }
    if (!silent) {
      this.render(); this.seek(Math.min(this.t, this.total()));
      const k = this.m.track.filter((x) => x.gap).length;
      toast(mode === 'none' ? 'Sin separación entre secuencias' : mode === 'black' ? 'Fundido a negro en cada secuencia' : `${k} pausa${k === 1 ? '' : 's'} de ${String(gd).replace('.', ',')} s entre secuencias`);
    }
  },
  gapDialog() {
    const sel = el('select', {}, [
      el('option', { value: 'blank', text: 'Minipausa en negro (vacío)' }),
      el('option', { value: 'card', text: 'Cortinilla con el número de secuencia' }),
      el('option', { value: 'black', text: 'Fundido a negro, sin pausa' }),
      el('option', { value: 'none', text: 'Seguidas, sin separación' }),
    ]);
    sel.value = this.m.gap || 'blank';
    const dur = this.gapDurSelect();
    const sync = () => { dur.disabled = sel.value === 'black' || sel.value === 'none'; };
    sel.addEventListener('change', sync); sync();
    openModal('Separación entre secuencias', el('div', {}, [
      el('p', { class: 'muted small', text: 'Pone una pausa corta entre cada secuencia y la siguiente (también entre las del mismo botón), para que se note cuándo acaba un vídeo y empieza otro. Se aplica a todo el montaje; si luego añades vídeos, vuelve a pulsar ↔ Separación.' }),
      el('div', { class: 'form' }, [el('label', { text: 'Tipo' }), sel, el('label', { text: 'Duración' }), dur]),
    ]), [
      { label: 'Cancelar', onClick: () => closeModal() },
      { label: 'Aplicar', cls: 'accent', onClick: () => { closeModal(); commit(); this.applyGaps(sel.value, false, Number(dur.value)); } },
    ], { width: '520px' });
  },

  // ---------- exportar ----------
  async export() {
    if (!this.m.track.length) return toast('La línea de tiempo está vacía');
    if (!App.ffmpeg) return toast('No se ha encontrado ffmpeg: no se puede exportar.');
    this.pause();
    const { W, H } = this.outSize();
    const png = (fn) => { const c = document.createElement('canvas'); c.width = W; c.height = H; fn(c.getContext('2d')); return c.toDataURL('image/png'); };
    const segments = this.starts().map(({ it, start }) => {
      const d = this.dur(it);
      const overlays = this.m.texts.filter((o) => this.tStart(o) < start + d && this.tStart(o) + o.dur > start).map((o) => ({
        png: png((ctx) => drawLowerThird(ctx, W, H, o)),
        from: Math.max(0, this.tStart(o) - start),
        to: Math.min(d, this.tStart(o) + o.dur - start),
      }));
      if (it.type === 'clip') {
        const b = this.binItem(it.src);
        const parts = this.clipParts(it);
        // Cada trozo lleva los rótulos que le caen encima, con su tiempo local
        return parts.map((p, i) => {
          const pd = p.l1 - p.l0;
          const ovs = overlays.filter((o) => o.from < p.l1 && o.to > p.l0).map((o) => ({ png: o.png, from: Math.max(0, o.from - p.l0), to: Math.min(pd, o.to - p.l0) }));
          const fadeIn = it.fadeIn && i === 0, fadeOut = it.fadeOut && i === parts.length - 1;
          if (p.k === 'f') return { type: 'freeze', path: b.path, at: p.at, dur: pd, fadeIn, fadeOut, overlays: [{ png: png((ctx) => drawShapes(ctx, p.ann.shapes, W, H)), from: 0, to: pd }, ...ovs] };
          if (p.slow && p.slow.label !== false) ovs.unshift({ png: png((ctx) => drawSlowBadge(ctx, W, H, p.sp)), from: 0, to: pd });
          return { type: 'clip', path: b.path, in: p.s0, srcDur: p.s1 - p.s0, speed: p.sp, dur: pd, fadeIn, fadeOut, muted: it.muted, overlays: ovs };
        });
      }
      return [{ type: 'still', png: png((ctx) => drawTitleCard(ctx, W, H, it)), dur: d, fadeIn: it.fadeIn, fadeOut: it.fadeOut, overlays }];
    }).flat();
    showProgress('Preparando montaje…');
    try {
      const out = await window.api.exportMontage({ segments, W, H, fps: 30, defaultName: `${App.p.name} - montaje` });
      hideProgress();
      if (out) toast('Montaje exportado', { label: 'Abrir vídeo', fn: () => window.api.openPath(out) });
    } catch (e) {
      hideProgress();
      toast('Error al exportar: ' + e.message.split('\n')[0]);
      console.error(e);
    }
  },
};

// ---------- Dibujo de titulares y rótulos (vista previa y exportación) ----------
function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
    }
    out.push(line);
  }
  return out;
}

// Galería visual de plantillas: miniaturas clicables. onPick(valor) al elegir.
function templatePicker(current, onPick, sample) {
  const box = el('div', { class: 'tpl-picker' });
  const draw = () => {
    box.innerHTML = '';
    for (const [v, label] of cardTemplates()) {
      const c = el('canvas', { width: 320, height: 180 });
      drawTitleCard(c.getContext('2d'), 320, 180, { text: (sample && sample.text) || 'Titular', sub: (sample && sample.sub) || Club.get().name, template: v, bg: '#0f2747', fg: '#ffffff', accent: v === 'basica' ? '#2f8cff' : Club.accent(), align: 'center' });
      const card = el('button', { class: 'tpl-card' + (v === current ? ' on' : ''), title: label, onclick: () => { current = v; draw(); onPick(v); } }, [c, el('span', { text: label.split(' · ')[0] })]);
      box.append(card);
    }
  };
  draw();
  setTimeout(draw, 400); // repintar cuando terminan de cargar las imágenes
  box.redraw = draw;
  return box;
}

// Nombres por defecto de los titulares de bloque, según el grupo de la botonera
function defaultBlockNames() {
  const map = { ataque: 'ATAQUE', defensa: 'DEFENSA', 'balón parado': 'BALÓN PARADO', 'balon parado': 'BALÓN PARADO', acciones: 'ACCIONES VARIAS', transiciones: 'TRANSICIONES', porteros: 'PORTEROS' };
  const out = {};
  for (const c of (App.p.categories || [])) {
    const g = c.group || 'Otras';
    if (!(g in out)) out[g] = map[g.toLowerCase()] || g.toUpperCase();
  }
  return out;
}

// ---------- Plantillas de portada (imágenes de la web del club) ----------
const CARD_TEMPLATES = [
  ['salburua', 'Salburua · verdes con el escudo'],
  ['estadio', 'Estadio · foto de la pista con el escudo'],
  ['cosmico', 'Cósmico · escudo galáctico'],
  ['basica', 'Básica · sin imágenes'],
];
// Con un club propio: «Club» (franjas con sus colores) y «Foto» (su foto de fondo)
function cardTemplates() {
  if (Club.isDefault()) return CARD_TEMPLATES;
  const name = Club.get().name || 'Club';
  return [
    ['salburua', `Club · ${name} con sus colores y escudo`],
    ['estadio', 'Foto · tu foto de fondo con el escudo'],
    ['basica', 'Básica · sin imágenes'],
  ];
}
const CARD_IMG = {};
function cardImg(name) {
  if (!CARD_IMG[name]) {
    const im = new Image();
    im.onload = () => { try { if (Montage.visible) Montage.draw(); } catch { /* nada */ } };
    im.src = 'img/' + name;
    CARD_IMG[name] = im;
  }
  const im = CARD_IMG[name];
  return im.complete && im.naturalWidth ? im : null;
}
['escudo.png', 'fondo-estadio.jpg', 'fondo-cosmico.jpg', 'txuri-celebra.webp'].forEach(cardImg);

// Escudo encajado en un cuadrado de lado d centrado en (cx, cy), sin deformarlo
function drawFit(ctx, im, cx, cy, d) {
  const s = d / Math.max(im.naturalWidth, im.naturalHeight);
  const w = im.naturalWidth * s, h = im.naturalHeight * s;
  ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h);
}
function mascotOn(it) { return !!(it.mascot && Club.mascotImg()); }

// Dibuja una imagen cubriendo el área (como «cover»), con desenfoque y transparencia
function drawCover(ctx, im, W, H, blur, alpha) {
  const s = Math.max(W / im.naturalWidth, H / im.naturalHeight);
  const w = im.naturalWidth * s, h = im.naturalHeight * s;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (blur) ctx.filter = `blur(${blur}px)`;
  ctx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
  ctx.restore();
}

function drawCardBackground(ctx, W, H, it) {
  const tpl = it.template || 'basica';
  if (tpl === 'basica') {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, it.bg);
    g.addColorStop(1, shade(it.bg, -0.45));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = it.accent;
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.moveTo(W * 0.62, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(W * 0.42, H);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  // Base: verdes del club (o el color del botón en las pausas entre botones)
  const pal = Club.palette();
  const base = it.sep ? [it.bg, shade(it.bg, -0.5), shade(it.bg, -0.75)] : pal.base;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, base[0]); g.addColorStop(0.55, base[1]); g.addColorStop(1, base[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const escudo = Club.crestImg();
  const foto = tpl === 'estadio' ? Club.bgImg() : null;
  if (foto) {
    drawCover(ctx, foto, W, H, H * 0.012, 0.75);
    ctx.fillStyle = it.sep ? hexToRgba(it.bg, 0.55) : pal.tint;
    ctx.fillRect(0, 0, W, H);
  } else if (tpl === 'cosmico' && Club.isDefault() && cardImg('fondo-cosmico.jpg')) {
    drawCover(ctx, cardImg('fondo-cosmico.jpg'), W, H, H * 0.008, 0.8);
    ctx.fillStyle = it.sep ? hexToRgba(it.bg, 0.5) : 'rgba(2,24,12,.5)';
    ctx.fillRect(0, 0, W, H);
  } else {
    // Club: franjas diagonales en distintas intensidades de su color + escudo grande difuminado
    const bands = it.sep ? [[0.18, '#ffffff'], [0.1, '#ffffff'], [0.06, '#000000']] : pal.bands;
    bands.forEach(([a, col], i) => {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = col;
      const x0 = W * (0.5 + i * 0.13);
      ctx.beginPath();
      ctx.moveTo(x0, 0); ctx.lineTo(x0 + W * 0.09, 0); ctx.lineTo(x0 - W * 0.25, H); ctx.lineTo(x0 - W * 0.34, H);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    });
    if (escudo) {
      const d = H * 1.15;
      ctx.save();
      ctx.globalAlpha = it.sep ? 0.13 : 0.2;
      ctx.filter = `blur(${Math.round(H * 0.012)}px)`;
      drawFit(ctx, escudo, W * 0.72, H * 0.5, d);
      ctx.restore();
    }
  }
  // Viñeta para que el texto se lea siempre
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  // Escudo pequeño nítido arriba (portada, bloques y FIN)
  if (escudo && !it.sep && it.crest !== false) {
    const d = H * 0.17;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = H * 0.03;
    const cx = it.align === 'left' ? W * 0.08 + d / 2 : (mascotOn(it) ? W * 0.4 : W / 2);
    drawFit(ctx, escudo, cx, H * 0.09 + d / 2, d);
    ctx.restore();
  }
  // Mascota (Txuri en Salburua) en la carátula de FIN
  const masc = it.mascot ? Club.mascotImg() : null;
  if (masc) {
    const im = masc;
    const h = H * 0.78, w = h * im.naturalWidth / im.naturalHeight;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = H * 0.03;
    ctx.drawImage(im, W * 0.97 - w, H - h, w, h);
    ctx.restore();
  }
}

// Aviso «Cámara lenta» en la esquina superior derecha
function drawSlowBadge(ctx, W, H, sp) {
  const sc = H / 720;
  const txt = `🐢 Cámara lenta ${String(Math.round(sp * 100) / 100).replace('.', ',')}×`;
  ctx.save();
  ctx.font = `700 ${Math.round(22 * sc)}px "Segoe UI", "Segoe UI Emoji", sans-serif`;
  const w = ctx.measureText(txt).width + 28 * sc, h = 40 * sc;
  const x = W - w - 24 * sc, y = 24 * sc;
  ctx.fillStyle = 'rgba(15,23,42,.82)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, 10 * sc); else ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(x, y, 5 * sc, h);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, x + 16 * sc, y + h / 2 + 1);
  ctx.restore();
}

// Cortinilla entre secuencias: fondo oscuro liso, número y nombre del botón
function drawGapCard(ctx, W, H, it) {
  ctx.save();
  ctx.fillStyle = it.bg || '#0b0f16';
  ctx.fillRect(0, 0, W, H);
  if (it.blank) { ctx.restore(); return; }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.font = `800 ${Math.round(H * 0.075)}px "Segoe UI", sans-serif`;
  ctx.fillText(it.text || '', W / 2, H * 0.46);
  ctx.fillStyle = it.accent || '#2f8cff';
  ctx.fillRect(W / 2 - W * 0.05, H * 0.53, W * 0.1, Math.max(3, H * 0.007));
  if (it.sub) {
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.font = `600 ${Math.round(H * 0.038)}px "Segoe UI", sans-serif`;
    ctx.fillText(it.sub, W / 2, H * 0.6);
  }
  ctx.restore();
}

function drawTitleCard(ctx, W, H, it) {
  if (it.gap) return drawGapCard(ctx, W, H, it);
  drawCardBackground(ctx, W, H, it);
  const left = it.align === 'left';
  const x = left ? W * 0.08 : W / 2;
  ctx.textAlign = left ? 'left' : 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = it.fg;
  const big = (it.template && it.template !== 'basica') ? 1.1 : 1;
  const size = Math.round(H * 0.095 * big * (Number(it.size) || 1));
  ctx.font = `900 ${size}px "Segoe UI Black", "Segoe UI", sans-serif`;
  const lines = wrapLines(ctx, it.text, mascotOn(it) ? W * 0.6 : W * 0.84);
  const subSize = Math.round(H * 0.045 * (Number(it.size) || 1));
  const block = lines.length * size * 1.1 + (it.sub ? subSize * 1.8 : 0);
  let y = H / 2 - block / 2 + size * 0.55 + ((it.template && it.template !== 'basica' && !it.sep && it.crest !== false) ? H * 0.06 : 0);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = H * 0.02;
  for (const l of lines) { ctx.fillText(l, mascotOn(it) && !left ? W * 0.4 : x, y); y += size * 1.1; }
  ctx.restore();
  const tx = mascotOn(it) && !left ? W * 0.4 : x;
  const barW = W * 0.12;
  ctx.fillStyle = it.accent;
  ctx.fillRect(left ? tx : tx - barW / 2, y - size * 0.35, barW, Math.max(3, H * 0.008));
  let yy = y;
  if (it.sub) {
    ctx.fillStyle = it.fg;
    ctx.globalAlpha = 0.85;
    ctx.font = `600 ${subSize}px "Segoe UI", sans-serif`;
    ctx.fillText(it.sub, tx, yy + subSize * 0.7);
    ctx.globalAlpha = 1;
    yy += subSize * 1.6;
  }
  // Campo adicional, separado por una línea horizontal
  if (it.extra && String(it.extra).trim()) {
    const lineW = W * 0.34;
    const ly = yy + subSize * 0.55;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = it.fg;
    ctx.fillRect(left ? tx : tx - lineW / 2, ly, lineW, Math.max(1.5, H * 0.003));
    ctx.restore();
    const exSize = Math.round(subSize * 0.85);
    ctx.fillStyle = it.fg;
    ctx.globalAlpha = 0.8;
    ctx.font = `500 ${exSize}px "Segoe UI", sans-serif`;
    wrapLines(ctx, String(it.extra), W * 0.7).slice(0, 3).forEach((l, i) => ctx.fillText(l, tx, ly + exSize * (1.25 + i * 1.25)));
    ctx.globalAlpha = 1;
  }
}

// Rótulo sobre el vídeo. Estilos: banda (clásico), caja, píldora y solo texto. o.size escala la letra.
function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Posición de una caja de ancho bw y alto bh según o.pos
function boxPos(W, H, bw, bh, pos) {
  const m = H * 0.06;
  let x = m, y = H - bh - m;
  pos = pos || 'bottom-left';
  if (/center/.test(pos)) x = (W - bw) / 2;
  if (/right/.test(pos)) x = W - bw - m;
  if (/^top/.test(pos)) y = m;
  if (/^middle/.test(pos) || pos === 'center') y = (H - bh) / 2;
  return { x, y };
}

// Texto explicativo: cuadro de nota con varias líneas
function drawNote(ctx, W, H, o) {
  const k = clamp(Number(o.size) || 1, 0.4, 3);
  const fs = Math.round(H * 0.04 * k), sfs = Math.round(fs * 0.8);
  const maxW = W * 0.42;
  ctx.font = `600 ${fs}px "Segoe UI", sans-serif`;
  const lines = wrapLines(ctx, o.text || '', maxW);
  let wMax = Math.max(...lines.map((l) => ctx.measureText(l).width), 10);
  ctx.font = `500 ${sfs}px "Segoe UI", sans-serif`;
  const subs = o.sub ? wrapLines(ctx, o.sub, maxW) : [];
  if (subs.length) wMax = Math.max(wMax, ...subs.map((l) => ctx.measureText(l).width));
  const pad = H * 0.025 * k, bar = H * 0.01 * k;
  const bw = wMax + pad * 2 + bar;
  const bh = lines.length * fs * 1.3 + (subs.length ? subs.length * sfs * 1.3 + fs * 0.3 : 0) + pad * 1.6;
  const { x, y } = boxPos(W, H, bw, bh, o.pos || 'top-left');
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = H * 0.025;
  roundRect(ctx, x, y, bw, bh, H * 0.014 * k);
  ctx.fillStyle = hexToRgba(o.bg || '#ffffff', 0.95);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = o.accent || '#facc15';
  roundRect(ctx, x, y, bar, bh, Math.min(bar / 2, H * 0.006));
  ctx.fill();
  ctx.fillStyle = o.fg || '#111827';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let ty = y + pad * 0.8;
  ctx.font = `600 ${fs}px "Segoe UI", sans-serif`;
  for (const l of lines) { ctx.fillText(l, x + bar + pad, ty); ty += fs * 1.3; }
  if (subs.length) {
    ty += fs * 0.3;
    ctx.globalAlpha = 0.75;
    ctx.font = `500 ${sfs}px "Segoe UI", sans-serif`;
    for (const l of subs) { ctx.fillText(l, x + bar + pad, ty); ty += sfs * 1.3; }
    ctx.globalAlpha = 1;
  }
}

function drawLowerThird(ctx, W, H, o) {
  if (o.style === 'nota') return drawNote(ctx, W, H, o);
  const k = clamp(Number(o.size) || 1, 0.4, 3);
  const style = o.style || 'banda';
  const accent = o.accent || '#2f8cff', bg = o.bg || '#0f2747', fg = o.fg || '#ffffff';
  const size = Math.round(H * 0.05 * k), sub = Math.round(H * 0.033 * k);
  ctx.font = `800 ${size}px "Segoe UI", sans-serif`;
  const w1 = ctx.measureText(o.text || '').width;
  ctx.font = `600 ${sub}px "Segoe UI", sans-serif`;
  const w2 = o.sub ? ctx.measureText(o.sub).width : 0;
  const padX = H * 0.03 * k, padY = H * 0.02 * k;
  const bar = style === 'banda' ? H * 0.014 * k : 0;
  const bw = Math.min(W * 0.94, Math.max(w1, w2) + padX * 2 + bar);
  const bh = size * 1.15 + (o.sub ? sub * 1.35 : 0) + padY * 2;
  const { x, y } = boxPos(W, H, bw, bh, o.pos || 'bottom-left');

  ctx.save();
  if (style === 'banda') {
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = H * 0.02;
    ctx.fillStyle = hexToRgba(bg, 0.88); ctx.fillRect(x, y, bw, bh);
    ctx.shadowBlur = 0;
    ctx.fillStyle = accent; ctx.fillRect(x, y, bar, bh);
  } else if (style === 'caja') {
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = H * 0.02;
    roundRect(ctx, x, y, bw, bh, H * 0.012 * k); ctx.fillStyle = hexToRgba(bg, 0.9); ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = Math.max(2, H * 0.005 * k); ctx.strokeStyle = accent; ctx.stroke();
  } else if (style === 'pildora') {
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = H * 0.02;
    roundRect(ctx, x, y, bw, bh, bh / 2); ctx.fillStyle = accent; ctx.fill();
  }
  ctx.restore();

  const tx = x + padX + bar;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const drawText = (txt, font, ty, alpha) => {
    ctx.font = font;
    ctx.globalAlpha = alpha;
    if (style === 'texto') {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, H * 0.008 * k);
      ctx.strokeStyle = 'rgba(0,0,0,.85)';
      ctx.strokeText(txt, tx, ty);
    }
    ctx.fillStyle = style === 'pildora' && isLight(accent) ? '#111111' : fg;
    ctx.fillText(txt, tx, ty);
    ctx.globalAlpha = 1;
  };
  drawText(o.text || '', `800 ${size}px "Segoe UI", sans-serif`, y + padY, 1);
  if (o.sub) drawText(o.sub, `600 ${sub}px "Segoe UI", sans-serif`, y + padY + size * 1.2, 0.88);
  if (style === 'texto') { // subrayado de color para identificar el botón
    ctx.fillStyle = accent;
    ctx.fillRect(tx, y + bh - padY * 0.6, Math.max(w1, w2) * 0.35, Math.max(3, H * 0.006 * k));
  }
}

function shade(hex, f) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const ch = (v) => Math.round(clamp(f < 0 ? v * (1 + f) : v + (255 - v) * f, 0, 255));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
