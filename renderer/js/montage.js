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
  dur(it) { return it.type === 'clip' ? Math.max(0.1, it.out - it.in) : Math.max(0.5, Number(it.dur) || 3); },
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
    return { pos: 'bottom-left', bg: '#0f2747', accent: '#2f8cff', fg: '#ffffff', style: 'banda', size: 1, ...(this.m.textStyle || {}) };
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
    $('#mExport').onclick = () => this.export();
    $('#mAddTitle').onclick = () => this.addTitle();
    $('#mAddText').onclick = () => this.addText();
    $('#mAuto').onclick = () => this.autoCompile();
    $('#mSplit').onclick = () => this.split();
    $('#mDup').onclick = () => this.duplicate();
    $('#mDel').onclick = () => this.remove();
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

    this.v.addEventListener('ended', () => { if (this.playing && this.cur) { this.t = this.cur.start + this.dur(this.cur.it); this.next(); } });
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
    const card = (text, sub, accent) => ({ id: uid(), type: 'title', text, sub, dur: 3, bg: st.bg || '#0f2747', fg: '#ffffff', accent: accent || '#2f8cff', align: 'center', fadeIn: true, fadeOut: true });
    if (o.cover) {
      const H = App.p.teams.home.name, A = App.p.meta.rival || App.p.teams.away.name;
      const title = (o.coverTitle || '').trim() || `${H} vs ${A}`;
      const sub = o.coverSub != null ? o.coverSub.trim() : [App.p.meta.competicion, App.p.meta.fecha].filter(Boolean).join(' · ');
      this.m.track.push({ ...card(title, sub, App.p.teams.home.color), dur: 4 });
    }
    // Pausa al cambiar de botón: pantalla con el nombre del botón sobre su color
    const pause = o.pause != null ? Number(o.pause) : (o.groupTitles ? 3 : 0);
    let lastCat = null;
    list.forEach((e, i) => {
      const c = catById(e.cat) || { name: '', color: '#2f8cff' };
      const title = labelOf(e);
      if (pause > 0 && e.cat !== lastCat) {
        let n = 0;
        for (let j = i; j < list.length && list[j].cat === e.cat; j++) n++;
        this.m.track.push({ ...card(c.name, `${catAbbr(c)} · ${n} secuencia${n > 1 ? 's' : ''}`, c.color), dur: pause, bg: darkHex(c.color, 0.6), sep: true });
      }
      lastCat = e.cat;
      if (o.perTitle) this.m.track.push({ ...card(title, `${teamName(e.team)} · ${fmtTime(e.t)}`, c.color), dur: 2.5, fadeOut: false });
      const clip = { id: uid(), type: 'clip', src: b.id, name: title, cat: e.cat, eventId: e.id, in: Math.max(0, e.start), out: Math.min(b.duration || e.end, e.end), fadeIn: false, fadeOut: false, muted: false };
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
    const cover = el('input', { type: 'checkbox' });
    cover.checked = true;
    // Título de la portada: por defecto, el nombre del vídeo importado (análisis o scouting)
    const videoName = String(App.p.video || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const coverTitle = el('input', { type: 'text', value: videoName || App.p.name || '', placeholder: 'Título de la portada' });
    const coverSub = el('input', { type: 'text', value: [App.p.meta.competicion, App.p.meta.fecha].filter(Boolean).join(' · '), placeholder: 'Segunda línea (opcional): competición, fecha, «Scouting»…' });
    // Vista previa de la portada (se actualiza al escribir)
    const prev = el('canvas', { width: 640, height: 360, class: 'cover-preview', title: 'Así se verá la portada del vídeo' });
    const st0 = this.textStyle();
    const drawPrev = () => {
      const H = App.p.teams.home.name, A = App.p.meta.rival || App.p.teams.away.name;
      drawTitleCard(prev.getContext('2d'), 640, 360, { text: coverTitle.value.trim() || `${H} vs ${A}`, sub: coverSub.value.trim(), bg: st0.bg || '#0f2747', fg: '#ffffff', accent: App.p.teams.home.color || '#2f8cff', align: 'center' });
    };
    coverTitle.addEventListener('input', drawPrev);
    coverSub.addEventListener('input', drawPrev);
    setTimeout(drawPrev, 0);
    const coverBox = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' } }, [coverTitle, coverSub, prev]);
    cover.addEventListener('change', () => { coverBox.style.opacity = cover.checked ? '1' : '.4'; coverTitle.disabled = coverSub.disabled = !cover.checked; });
    const mode = el('select', {}, [el('option', { value: 'replace', text: 'Sustituir el montaje actual' }), el('option', { value: 'append', text: 'Añadir al final del montaje actual' })]);
    if (!this.m.track.length) mode.value = 'replace';
    const form = el('div', { class: 'form' }, [
      el('label', { text: 'Secuencias' }), src,
      el('label', { text: 'Orden' }), order,
      el('label', { text: 'Pausa al cambiar de botón' }), el('div', {}, [pause, el('div', { class: 'muted small', style: { marginTop: '4px' }, text: 'Pantalla con el nombre del botón (sobre su color) cada vez que cambia el tipo de jugada, para que se note el cambio.' })]),
      el('label', { text: 'Portada' }), el('div', {}, [el('label', { class: 'inline' }, [cover, 'Poner una portada al principio']), coverBox]),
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
          pause: Number(pause.value), cover: cover.checked, coverTitle: coverTitle.value, coverSub: coverSub.value, replace: mode.value === 'replace',
        });
      } },
    ], { width: '640px' });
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

  addTitle() {
    commit();
    const it = { id: uid(), type: 'title', text: 'TITULAR', sub: '', dur: 4, bg: '#0f2747', fg: '#ffffff', accent: '#2f8cff', align: 'center', fadeIn: true, fadeOut: true };
    const r = this.itemAt(this.t);
    let idx = this.m.track.length;
    if (r) idx = this.m.track.indexOf(r.it) + (this.t > r.start + this.dur(r.it) / 2 ? 1 : 0);
    this.m.track.splice(idx, 0, it);
    this.sel = it.id;
    this.render();
    this.seek(this.starts()[idx].start);
  },

  addText() {
    commit();
    const r = this.itemAt(this.t);
    const o = { id: uid(), type: 'text', text: 'Rótulo', sub: '', start: this.t, dur: 4, ...this.textStyle() };
    // Si el cabezal está sobre un clip, el rótulo se pega a ese clip
    if (r && r.it.type === 'clip' && this.t >= r.start && this.t < r.start + this.dur(r.it)) { o.clip = r.it.id; o.offset = this.t - r.start; o.dur = Math.min(4, this.dur(r.it) - o.offset); }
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
    if (a.type === 'clip') { a.out = a.in + off; b.in = a.out; } else { b.dur = a.dur - off; a.dur = off; }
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

  select(id) { this.sel = id; this.renderTimeline(); this.renderProps(); },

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
      const name = it.type === 'clip' ? (it.name || (this.binItem(it.src) || {}).name || 'Clip') : `T · ${it.text}`;
      const node = el('div', { class: `m-item ${it.type}` + (it.id === this.sel ? ' sel' : ''), style: { left: start * this.pps + 'px', width: Math.max(4, d * this.pps) + 'px', ...(it.sep ? { background: it.accent, color: textOn(it.accent) } : {}) }, title: `${name}\n${fmtTime(d, true)}` }, [
        el('div', { class: 'nm', text: name }),
        el('div', { class: 'du', text: fmtTime(d, true) + (it.muted ? ' · 🔇' : '') }),
        el('div', { class: 'h l' }), el('div', { class: 'h r' }),
      ]);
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
      const ds = dx / this.pps;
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
        el('label', { text: 'Archivo' }), el('span', { class: 'muted small', text: b ? b.path : '—', style: { wordBreak: 'break-all' } }),
      ]);
      box.append(el('h4', { text: 'Clip de vídeo', style: { margin: '0 0 10px' } }), form,
        el('p', { class: 'hint', text: 'También puedes recortar arrastrando los bordes del clip en la línea de tiempo.' }));
    } else if (s.type === 'title') {
      form = el('div', { class: 'form' }, [
        el('label', { text: 'Titular' }), text('text', true),
        el('label', { text: 'Subtítulo' }), text('sub'),
        el('label', { text: 'Duración (s)' }), num('dur', 0.5, 120),
        el('label', { text: 'Fondo' }), color('bg'),
        el('label', { text: 'Texto' }), color('fg'),
        el('label', { text: 'Acento' }), color('accent'),
        el('label', { text: 'Alineación' }), sel('align', [['center', 'Centrado'], ['left', 'Izquierda']]),
        el('label', { text: 'Fundidos' }), el('div', {}, [check('fadeIn', 'Entrada'), ' ', check('fadeOut', 'Salida')]),
      ]);
      box.append(el('h4', { text: 'Titular (pantalla completa)', style: { margin: '0 0 10px' } }), form);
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
        el('label', { text: 'Texto' }), text('text'),
        el('label', { text: 'Segunda línea' }), text('sub'),
        el('label', { text: 'Estilo' }), sel('style', [['banda', 'Banda con color (clásico)'], ['caja', 'Caja con borde'], ['pildora', 'Píldora de color'], ['texto', 'Solo texto con sombra']]),
        el('label', { text: 'Tamaño letra' }), el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, [size, sizeLbl]),
        el('label', { text: 'Posición' }), sel('pos', [['bottom-left', 'Abajo izquierda'], ['bottom-center', 'Abajo centro'], ['bottom-right', 'Abajo derecha'], ['top-left', 'Arriba izquierda'], ['top-center', 'Arriba centro'], ['top-right', 'Arriba derecha'], ['center', 'Centro']]),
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
      this.v.currentTime = r.it.in + (this.t - r.start);
      this.v.style.visibility = 'visible';
      if (play && this.playing) { try { await this.v.play(); } catch { /* nada */ } } else this.v.pause();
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
        if (!this.v.paused && this.v.dataset.src) {
          this.t = start + (this.v.currentTime - it.in);
          if (this.v.currentTime >= it.out - 0.02) { this.t = start + this.dur(it); this.next(); }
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
      case 'End': this.seek(this.total()); break;
      case 'Delete': case 'Backspace': this.remove(); break;
      case 's': case 'S': this.split(); break;
      case 'd': case 'D': if (e.ctrlKey) { e.preventDefault(); this.duplicate(); } break;
      default: break;
    }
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
        return { type: 'clip', path: b.path, in: it.in, dur: d, fadeIn: it.fadeIn, fadeOut: it.fadeOut, muted: it.muted, overlays };
      }
      return { type: 'still', png: png((ctx) => drawTitleCard(ctx, W, H, it)), dur: d, fadeIn: it.fadeIn, fadeOut: it.fadeOut, overlays };
    });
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

function drawTitleCard(ctx, W, H, it) {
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
  const left = it.align === 'left';
  const x = left ? W * 0.08 : W / 2;
  ctx.textAlign = left ? 'left' : 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = it.fg;
  const size = Math.round(H * 0.095);
  ctx.font = `900 ${size}px "Segoe UI", sans-serif`;
  const lines = wrapLines(ctx, it.text, W * 0.84);
  const subSize = Math.round(H * 0.045);
  const block = lines.length * size * 1.1 + (it.sub ? subSize * 1.8 : 0);
  let y = H / 2 - block / 2 + size * 0.55;
  for (const l of lines) { ctx.fillText(l, x, y); y += size * 1.1; }
  const barW = W * 0.12;
  ctx.fillStyle = it.accent;
  ctx.fillRect(left ? x : x - barW / 2, y - size * 0.35, barW, Math.max(3, H * 0.008));
  if (it.sub) {
    ctx.fillStyle = it.fg;
    ctx.globalAlpha = 0.8;
    ctx.font = `600 ${subSize}px "Segoe UI", sans-serif`;
    ctx.fillText(it.sub, x, y + subSize * 0.7);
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

function drawLowerThird(ctx, W, H, o) {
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
  const m = H * 0.06;
  const pos = o.pos || 'bottom-left';
  let x = m, y = H - bh - m;
  if (/center/.test(pos)) x = (W - bw) / 2;
  if (/right/.test(pos)) x = W - bw - m;
  if (/^top/.test(pos)) y = m;
  if (pos === 'center') y = (H - bh) / 2;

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
