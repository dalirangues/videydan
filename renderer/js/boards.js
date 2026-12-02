// Botoneras: varias guardadas, con su formato (tamaño y columnas) y edición rápida de botones
const Boards = {
  editMode: false,

  list() {
    try { return JSON.parse(localStorage.getItem('vyd.boards') || '[]'); } catch { return []; }
  },
  store(list) {
    try { localStorage.setItem('vyd.boards', JSON.stringify(list)); } catch { toast('No se pudo guardar la botonera'); }
  },
  defaultId() { try { return localStorage.getItem('vyd.defaultBoard'); } catch { return null; } },
  setDefault(id) { try { localStorage.setItem('vyd.defaultBoard', id); } catch { /* nada */ } },

  clean(cats) { return cats.map(({ name, abbr, group, color, key, pre, post }) => ({ name, ...(abbr ? { abbr } : {}), group, color, key, pre: Number(pre) || 0, post: Number(post) || 0 })); },

  init() {
    // Primera vez: crear la botonera de fútbol sala de serie
    if (!this.list().length) {
      const b = { id: uid(), name: 'Fútbol sala', categories: this.clean(DEFAULT_CATEGORIES), scale: 1, cols: 0 };
      this.store([b]);
      this.setDefault(b.id);
      if (!App.p.board.id) App.p.board = { id: b.id, name: b.name, scale: 1, cols: 0 };
    }
    $('#boardSel').onchange = (e) => this.onSelect(e.target.value);
    $('#boardSave').onclick = () => this.save();
    $('#boardEdit').onclick = () => { this.editMode = !this.editMode; renderTags(); this.renderBar(); };
    $('#boardManage').onclick = () => this.manage();
    $('#tagSize').oninput = (e) => { App.p.board.scale = Number(e.target.value); this.applyFormat(); this.renderBar(); markDirty(); };
    $('#tagCols').onchange = (e) => { App.p.board.cols = Number(e.target.value); this.applyFormat(); this.renderBar(); markDirty(); };
  },

  current() { return this.list().find((b) => b.id === App.p.board.id) || null; },

  isDirty() {
    const b = this.current();
    if (!b) return true;
    return JSON.stringify(this.clean(App.p.categories)) !== JSON.stringify(this.clean(b.categories))
      || (b.scale || 1) !== (App.p.board.scale || 1) || (b.cols || 0) !== (App.p.board.cols || 0);
  },

  applyFormat() {
    const root = document.documentElement;
    const sc = App.p.board.scale || 1;
    const cols = App.p.board.cols || 0;
    root.style.setProperty('--tag-scale', String(sc));
    root.style.setProperty('--tag-cols', cols ? `repeat(${cols}, minmax(0, 1fr))` : `repeat(auto-fill, minmax(${Math.round(150 * sc)}px, 1fr))`);
    $('#tagSize').value = sc;
    $('#tagCols').value = String(cols);
  },

  renderBar() {
    const sel = $('#boardSel');
    const list = this.list();
    const def = this.defaultId();
    sel.innerHTML = '';
    if (!this.current()) sel.append(el('option', { value: '', text: `${App.p.board.name || 'Botonera del análisis'} (no guardada)` }));
    for (const b of list) sel.append(el('option', { value: b.id, text: `${b.id === def ? '★ ' : ''}${b.name}` }));
    sel.append(el('option', { value: '__new', text: '＋ Nueva botonera…' }));
    sel.value = this.current() ? App.p.board.id : '';
    const dirty = this.isDirty();
    $('#boardSave').classList.toggle('accent', dirty);
    $('#boardSave').title = dirty ? 'Hay cambios: guardar en la botonera' : 'Botonera guardada';
    $('#boardEdit').classList.toggle('accent', this.editMode);
    $('#boardEdit').textContent = this.editMode ? '✔ Hecho' : '✎ Editar';
    this.applyFormat();
  },

  async onSelect(v) {
    if (v === '__new') {
      this.renderBar();
      const name = await askText('Nueva botonera', '', 'Ej.: Scouting rival, Porteros, Balón parado…');
      if (!name) return;
      const copy = await this.choice('¿Cómo quieres empezar la botonera nueva?', [['empty', 'Vacía'], ['copy', 'Copia de la actual']]);
      if (!copy) return;
      const b = { id: uid(), name, categories: copy === 'copy' ? this.clean(App.p.categories) : [], scale: App.p.board.scale || 1, cols: App.p.board.cols || 0 };
      const list = this.list();
      list.push(b);
      this.store(list);
      this.apply(b);
      if (!b.categories.length) { this.editMode = true; renderTags(); this.renderBar(); toast('Botonera creada. Pulsa «＋ Añadir botón» para crear tus botones.'); }
      return;
    }
    const b = this.list().find((x) => x.id === v);
    if (!b) return;
    if (this.isDirty() && this.current()) {
      const ok = await confirmBox('Cambiar de botonera', `La botonera «${App.p.board.name}» tiene cambios sin guardar. ¿Cambiar igualmente? (los cambios se pierden de la botonera, pero los eventos ya etiquetados se conservan)`, 'Cambiar');
      if (!ok) { this.renderBar(); return; }
    }
    this.apply(b);
  },

  choice(text, options, title = 'Botonera') {
    return new Promise((resolve) => {
      let done = false;
      openModal(title, el('p', { text }), [
        { label: 'Cancelar', onClick: () => closeModal() },
        ...options.map(([v, l], i) => ({ label: l, cls: i === options.length - 1 ? 'accent' : '', onClick: () => { done = true; closeModal(); resolve(v); } })),
      ], { width: '560px', onClose: () => { if (!done) resolve(null); } });
    });
  },

  // Carga una botonera en el análisis. Los eventos ya etiquetados se conservan:
  // si la nueva botonera tiene un botón con el mismo nombre se enlazan con él.
  apply(b) {
    commit();
    const newCats = b.categories.map((c) => ({ ...c, id: uid() }));
    const byName = new Map(newCats.map((c) => [c.name.trim().toLowerCase(), c]));
    const keep = [];
    for (const c of App.p.categories) {
      if (!App.p.events.some((e) => e.cat === c.id)) continue;
      const n = byName.get(c.name.trim().toLowerCase());
      if (n) App.p.events.forEach((e) => { if (e.cat === c.id) e.cat = n.id; });
      else keep.push({ ...c });
    }
    const used = new Set(newCats.map((c) => c.key).filter(Boolean));
    keep.forEach((c) => { if (used.has(c.key)) c.key = ''; });
    App.p.categories = [...newCats, ...keep];
    App.p.board = { id: b.id, name: b.name, scale: b.scale || 1, cols: b.cols || 0 };
    renderAll();
    toast(keep.length ? `Botonera «${b.name}» cargada. Se mantienen ${keep.length} botón(es) antiguos porque tienen eventos.` : `Botonera «${b.name}» cargada`);
  },

  async save() {
    const list = this.list();
    let b = list.find((x) => x.id === App.p.board.id);
    if (!b) {
      const name = await askText('Guardar botonera', App.p.board.name || 'Mi botonera');
      if (!name) return;
      b = { id: uid(), name };
      list.push(b);
      App.p.board.id = b.id;
      App.p.board.name = name;
    }
    Object.assign(b, { categories: this.clean(App.p.categories), scale: App.p.board.scale || 1, cols: App.p.board.cols || 0 });
    this.store(list);
    this.renderBar();
    toast(`Botonera «${b.name}» guardada`);
  },

  // ---------- edición rápida de un botón ----------
  editButton(catId) {
    const isNew = !catId;
    const c = isNew ? { id: uid(), name: '', group: this.lastGroup || (App.p.categories.at(-1) || {}).group || 'Ataque', color: '#90a4ae', key: '', pre: 5, post: 5 }
      : { ...App.p.categories.find((x) => x.id === catId) };
    if (!c.id) return;
    const groups = [...new Set(App.p.categories.map((x) => x.group).filter(Boolean))];
    const name = el('input', { type: 'text', value: c.name, placeholder: 'Ej.: Ataque posicional largo' });
    const group = el('input', { type: 'text', value: c.group || '', list: 'grpList', placeholder: 'Ej.: Ataque' });
    const dl = el('datalist', { id: 'grpList' }, groups.map((g) => el('option', { value: g })));
    const color = el('input', { type: 'color', value: c.color });
    const key = el('input', { type: 'text', value: c.key || '', maxlength: '1', class: 'key', style: { width: '50px', textAlign: 'center', textTransform: 'uppercase' } });
    const abbr = el('input', { type: 'text', value: c.abbr || '', maxlength: '4', placeholder: catAbbr({ name: c.name || 'Nuevo' }), style: { width: '80px', textTransform: 'uppercase', fontWeight: '700' } });
    const abbrPrev = el('span', { class: 'cat-badge sm' });
    const abbrWarn = el('span', { class: 'small', style: { color: 'var(--warn)' } });
    const updAbbr = () => {
      const t = { name: name.value || 'Nuevo', abbr: abbr.value, color: color.value };
      const a = catAbbr(t);
      abbrPrev.textContent = a; abbrPrev.style.background = color.value; abbrPrev.style.color = textOn(color.value);
      abbr.placeholder = catAbbr({ name: name.value || 'Nuevo' });
      const same = App.p.categories.filter((x) => x.id !== c.id && catAbbr(x) === a);
      abbrWarn.textContent = same.length ? `⚠ «${a}» ya la usa «${same.map((x) => x.name).join('», «')}»: escribe otra para distinguirlos` : '';
    };
    name.addEventListener('input', updAbbr); abbr.addEventListener('input', updAbbr); color.addEventListener('input', updAbbr);
    setTimeout(updAbbr, 0);
    const pre = el('input', { type: 'number', min: '0', max: '120', step: '1', value: c.pre });
    const post = el('input', { type: 'number', min: '0', max: '300', step: '1', value: c.post });
    const preview = el('div', { class: 'muted small' });
    const upd = () => { preview.textContent = `Al pulsar el botón se guardará un corte de ${(Number(pre.value) || 0) + (Number(post.value) || 0)} s: ${Number(pre.value) || 0} s antes y ${Number(post.value) || 0} s después del momento en que lo pulses.`; };
    pre.oninput = upd; post.oninput = upd; upd();
    const presets = el('div', { class: 'chips' }, [[3, 3], [5, 5], [8, 8], [12, 10], [15, 15]].map(([a, d]) => el('button', { text: `${a}/${d}`, title: `${a} s antes / ${d} s después`, onclick: () => { pre.value = a; post.value = d; upd(); } })));
    // Color: muestra grande, código (#RRGGBB) editable y aviso si otro botón ya lo usa
    color.className = 'color-big';
    const hex = el('input', { type: 'text', class: 'hex-input', value: String(c.color).toUpperCase(), maxlength: '7', title: 'Código del color' });
    const colorInfo = el('div', { class: 'color-info' });
    const usedBy = (col) => App.p.categories.filter((x) => x.id !== c.id && String(x.color).toLowerCase() === String(col).toLowerCase());
    const PALETTE = ['#1e88e5', '#64b5f6', '#00acc1', '#3949ab', '#8e24aa', '#e53935', '#f4511e', '#fb8c00', '#43a047', '#7cb342', '#fdd835', '#ffb300', '#26a69a', '#ec407a', '#8d6e63', '#90a4ae', '#ffffff', '#000000'];
    const swatches = el('div', { class: 'swatches' });
    const setColor = (col, fromHex) => {
      color.value = col;
      if (!fromHex) hex.value = col.toUpperCase();
      const u = usedBy(col);
      colorInfo.innerHTML = '';
      colorInfo.append(u.length
        ? el('span', { class: 'warn', text: `⚠ Este color ya lo usa: ${u.map((x) => '«' + x.name + '»').join(', ')}. Elige otro para no confundirlos.` })
        : el('span', { class: 'ok', text: '✔ Ningún otro botón usa este color.' }));
      $$('button', swatches).forEach((b) => b.classList.toggle('on', b.dataset.col === col.toLowerCase()));
    };
    for (const col of PALETTE) {
      const u = usedBy(col);
      swatches.append(el('button', {
        'data-col': col, class: u.length ? 'used' : '', style: { background: col },
        title: `${col.toUpperCase()}${u.length ? ' · ya lo usa «' + u.map((x) => x.name).join('», «') + '»' : ' · libre'}`,
        onclick: () => setColor(col),
      }));
    }
    color.addEventListener('input', () => setColor(color.value));
    hex.addEventListener('input', () => {
      let v = hex.value.trim();
      if (!v.startsWith('#')) v = '#' + v;
      if (/^#[0-9a-f]{6}$/i.test(v)) setColor(v.toLowerCase(), true);
    });
    hex.addEventListener('blur', () => { hex.value = color.value.toUpperCase(); });
    setTimeout(() => setColor(color.value), 0);
    const form = el('div', { class: 'form' }, [
      el('label', { text: 'Nombre' }), name,
      el('label', { text: 'Grupo' }), el('div', {}, [group, dl]),
      el('label', { text: 'Color' }), el('div', {}, [
        el('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, [color, el('span', { class: 'muted small', text: 'Código' }), hex]),
        swatches, colorInfo,
      ]),
      el('label', { text: 'Abreviatura' }), el('div', {}, [el('div', { class: 'inline' }, [abbr, abbrPrev, 'Letras que salen dentro del color (vacío = automática)']), abbrWarn]),
      el('label', { text: 'Tecla' }), el('div', { class: 'inline' }, [key, 'Letra o número para etiquetar sin ratón (opcional)']),
      el('label', { text: 'Segundos antes' }), pre,
      el('label', { text: 'Segundos después' }), post,
      el('label', { text: 'Rápidos' }), presets,
      el('div', { class: 'full' }, preview),
    ]);
    const buttons = [{ label: 'Cancelar', onClick: () => closeModal() }];
    if (!isNew) buttons.unshift({ label: '🗑 Eliminar botón', cls: 'danger', onClick: async () => {
      const n = App.p.events.filter((e) => e.cat === c.id).length;
      closeModal();
      if (n && !(await confirmBox('Eliminar botón', `«${c.name}» tiene ${n} evento(s) etiquetados que también se borrarán.`, 'Eliminar', true))) return;
      commit();
      App.p.categories = App.p.categories.filter((x) => x.id !== c.id);
      App.p.events = App.p.events.filter((e) => e.cat !== c.id);
      renderAll();
    } });
    if (!isNew) buttons.splice(1, 0, { label: '⧉ Duplicar', onClick: () => {
      commit();
      const i = App.p.categories.findIndex((x) => x.id === c.id);
      App.p.categories.splice(i + 1, 0, { ...App.p.categories[i], id: uid(), name: App.p.categories[i].name + ' (copia)', key: '' });
      closeModal();
      renderAll();
    } });
    buttons.push({ label: isNew ? 'Añadir' : 'Guardar', cls: 'accent', onClick: () => {
      const nm = name.value.trim();
      if (!nm) return toast('Ponle un nombre al botón');
      const k = key.value.trim().toUpperCase().slice(0, 1);
      if (k === ' ') return;
      const clash = k && App.p.categories.find((x) => x.key === k && x.id !== c.id);
      if (clash) return toast(`La tecla ${k} ya la usa «${clash.name}»`);
      commit();
      const data = { name: nm, abbr: abbr.value.trim().toUpperCase().slice(0, 4), group: group.value.trim() || 'Otras', color: color.value, key: k, pre: clamp(Number(pre.value) || 0, 0, 120), post: clamp(Number(post.value) || 0, 0, 300) };
      this.lastGroup = data.group;
      if (isNew) App.p.categories.push({ id: c.id, ...data });
      else Object.assign(App.p.categories.find((x) => x.id === c.id), data);
      closeModal();
      renderAll();
    } });
    openModal(isNew ? 'Nuevo botón' : `Editar «${c.name}»`, form, buttons, { width: '560px' });
    setTimeout(() => name.focus(), 30);
  },

  move(catId, dir) {
    const i = App.p.categories.findIndex((x) => x.id === catId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= App.p.categories.length) return;
    commit();
    [App.p.categories[i], App.p.categories[j]] = [App.p.categories[j], App.p.categories[i]];
    renderTags();
    this.renderBar();
  },

  // ---------- gestión de botoneras ----------
  manage() {
    const body = el('div');
    const draw = () => {
      body.innerHTML = '';
      const def = this.defaultId();
      const list = this.list();
      const tbl = el('div', { class: 'list' });
      for (const b of list) {
        tbl.append(el('div', { class: 'row' + (b.id === App.p.board.id ? ' sel' : '') }, [
          el('span', { text: b.id === def ? '★' : '☆', title: b.id === def ? 'Predeterminada para análisis nuevos' : 'Hacer predeterminada', style: { cursor: 'pointer', color: '#ffb300', fontSize: '16px' }, onclick: () => { this.setDefault(b.id); draw(); this.renderBar(); } }),
          el('div', { class: 'main' }, [
            el('div', { class: 'title', text: b.name }),
            el('div', { class: 'sub', text: `${b.categories.length} botones · tamaño ${Math.round((b.scale || 1) * 100)}% · ${b.cols ? b.cols + ' columnas' : 'columnas automáticas'}` }),
          ]),
          el('button', { text: 'Usar', onclick: () => { closeModal(); this.onSelect(b.id); } }),
          el('button', { text: '✎', title: 'Renombrar', onclick: async () => {
            const n = await askText('Renombrar botonera', b.name);
            if (n) { const l = this.list(); l.find((x) => x.id === b.id).name = n; this.store(l); if (App.p.board.id === b.id) App.p.board.name = n; }
            this.manage();
          } }),
          el('button', { text: '⧉', title: 'Duplicar', onclick: () => { const l = this.list(); l.push({ ...JSON.parse(JSON.stringify(b)), id: uid(), name: b.name + ' (copia)' }); this.store(l); draw(); this.renderBar(); } }),
          el('button', { text: '⬇', title: 'Exportar a un archivo (para pasarla a otro ordenador o a un compañero)', onclick: () => window.api.saveText({ defaultName: `Botonera ${b.name}.json`, filters: [{ name: 'Botonera Videydan', extensions: ['json'] }], content: JSON.stringify({ videydanBoard: 1, ...b }, null, 1) }).then((p) => p && toast('Botonera exportada')) }),
          el('button', { text: '🗑', title: 'Eliminar', onclick: async () => {
            if (list.length <= 1) return toast('Tiene que quedar al menos una botonera');
            closeModal();
            if (await confirmBox('Eliminar botonera', `¿Eliminar la botonera «${b.name}»? Los análisis ya hechos no se ven afectados.`, 'Eliminar', true)) {
              const l = this.list().filter((x) => x.id !== b.id);
              this.store(l);
              if (this.defaultId() === b.id) this.setDefault(l[0].id);
              this.renderBar();
            }
            this.manage();
          } }),
        ]));
      }
      body.append(tbl, el('p', { class: 'hint', text: '★ = botonera que se carga al empezar un análisis nuevo. Cada botonera guarda sus botones, sus segundos antes/después, sus teclas y su formato (tamaño y columnas).' }));
    };
    draw();
    openModal('Mis botoneras', body, [
      { label: '⬆ Importar botonera', onClick: async () => {
        const txt = await window.api.openText({ filters: [{ name: 'Botonera Videydan', extensions: ['json'] }] });
        if (!txt) return;
        try {
          const j = JSON.parse(txt);
          if (!Array.isArray(j.categories)) throw new Error();
          const l = this.list();
          l.push({ id: uid(), name: j.name || 'Botonera importada', categories: this.clean(j.categories), scale: j.scale || 1, cols: j.cols || 0 });
          this.store(l);
          draw();
          this.renderBar();
          toast('Botonera importada');
        } catch { toast('Ese archivo no es una botonera válida'); }
      } },
      { label: 'Cerrar', cls: 'accent', onClick: () => closeModal() },
    ], { width: '640px' });
  },
};
