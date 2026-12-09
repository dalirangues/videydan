// Videydan — menú superior (Archivo, Edición, Ver, Montaje, Ayuda) y proyectos recientes
'use strict';

const TopMenu = {
  open: null,

  items() {
    const mac = window.api.platform === 'darwin';
    const C = mac ? '⌘' : 'Ctrl+';
    return {
      Archivo: [
        { label: 'Nuevo análisis', key: C + 'N', fn: () => newAnalysis() },
        { label: 'Abrir…', key: C + 'O', fn: () => openProject() },
        { label: 'Abrir reciente', sub: 'recent' },
        '-',
        { label: 'Guardar', key: C + 'S', fn: () => saveProject() },
        { label: 'Guardar como…', key: C + 'Mayús+S', fn: () => saveProject(true) },
        '-',
        { label: 'Cargar vídeo del partido…', fn: () => { setView('analysis'); pickVideo(); } },
        '-',
        { label: 'Salir', key: mac ? '⌘Q' : 'Alt+F4', fn: () => window.api.winAction('quit') },
      ],
      Edición: [
        { label: 'Deshacer', key: C + 'Z', fn: () => undo() },
        { label: 'Rehacer', key: C + 'Y', fn: () => redo() },
        '-',
        { label: 'Botonera, jugadores y partido…', fn: () => openConfig() },
        { label: 'Mi club: escudo y colores…', fn: () => Club.dialog() },
      ],
      Ver: [
        { label: 'Análisis', check: () => App.view === 'analysis', fn: () => setView('analysis') },
        { label: 'Estadísticas', check: () => App.view === 'stats', fn: () => setView('stats') },
        { label: 'Montaje', check: () => App.view === 'montage', fn: () => setView('montage') },
        { label: 'Convertir y descargar', check: () => App.view === 'tools', fn: () => setView('tools') },
        '-',
        { label: 'Pantalla completa', key: 'F11', fn: () => window.api.winAction('fullscreen') },
        { label: 'Ampliar', key: C + '+', fn: () => window.api.winAction('zoom-in') },
        { label: 'Reducir', key: C + '-', fn: () => window.api.winAction('zoom-out') },
        { label: 'Tamaño normal', key: C + '0', fn: () => window.api.winAction('zoom-reset') },
      ],
      Montaje: [
        { label: 'Ir al montaje', fn: () => setView('montage') },
        { label: 'Plantillas del club (escudo y colores)…', fn: () => Club.dialog() },
      ],
      Ayuda: [
        { label: 'Atajos de teclado', fn: () => showHelp() },
        { label: 'Buscar actualizaciones', fn: () => Updates.check() },
        '-',
        { label: 'Acerca de Videydan', fn: () => TopMenu.about() },
      ],
    };
  },

  init() {
    const bar = $('#menubar');
    if (!bar) return;
    const items = this.items();
    for (const name of Object.keys(items)) {
      const b = el('button', { class: 'mb-top', text: name });
      b.addEventListener('mousedown', (e) => { e.preventDefault(); this.open === name ? this.close() : this.show(name, b); });
      b.addEventListener('mouseenter', () => { if (this.open && this.open !== name) this.show(name, b); });
      bar.append(b);
    }
    document.addEventListener('mousedown', (e) => { if (this.open && !e.target.closest('#menubar') && !e.target.closest('.mb-drop')) this.close(); });
    window.addEventListener('blur', () => this.close());
    window.addEventListener('resize', () => this.close());
  },

  async show(name, btn) {
    this.close();
    this.open = name;
    btn.classList.add('on');
    const drop = el('div', { class: 'mb-drop' });
    const r = btn.getBoundingClientRect();
    drop.style.left = r.left + 'px';
    drop.style.top = r.bottom + 'px';
    for (const it of this.items()[name]) {
      if (it === '-') { drop.append(el('div', { class: 'mb-sep' })); continue; }
      if (it.sub === 'recent') { drop.append(await this.recentSub()); continue; }
      drop.append(this.row(it));
    }
    if (this.open !== name) return; // se cerró mientras cargaba
    document.body.append(drop);
  },

  row(it) {
    const on = it.check && it.check();
    const row = el('button', { class: 'mb-item' + (it.disabled ? ' off' : '') }, [
      el('span', { class: 'mb-chk', text: on ? '✓' : '' }),
      el('span', { class: 'mb-lbl', text: it.label, title: it.title || '' }),
      el('span', { class: 'mb-key', text: it.key || '' }),
    ]);
    if (!it.disabled) row.addEventListener('click', () => { this.close(); it.fn(); });
    return row;
  },

  async recentSub() {
    const wrap = el('div', { class: 'mb-item mb-has-sub' }, [el('span', { class: 'mb-chk' }), el('span', { class: 'mb-lbl', text: 'Abrir reciente' }), el('span', { class: 'mb-key', text: '▸' })]);
    const sub = el('div', { class: 'mb-drop mb-sub' });
    const list = await Recent.list();
    if (!list.length) sub.append(el('div', { class: 'mb-empty', text: 'No hay proyectos recientes' }));
    for (const r of list) {
      sub.append(this.row({ label: r.name + (r.exists ? '' : ' (no encontrado)'), title: r.path, key: Recent.when(r.at), disabled: !r.exists, fn: () => Recent.open(r.path) }));
    }
    if (list.length) {
      sub.append(el('div', { class: 'mb-sep' }));
      sub.append(this.row({ label: 'Ver todos los recientes…', fn: () => Recent.dialog() }));
      sub.append(this.row({ label: 'Limpiar la lista', fn: async () => { await window.api.recentClear(); Recent.renderEmpty(); toast('Lista de recientes vacía'); } }));
    }
    wrap.append(sub);
    return wrap;
  },

  close() {
    this.open = null;
    $$('.mb-top.on').forEach((b) => b.classList.remove('on'));
    $$('body > .mb-drop').forEach((d) => d.remove());
  },

  about() {
    openModal('Acerca de Videydan', el('div', { style: { textAlign: 'center' } }, [
      el('img', { src: 'img/logo.png', style: { width: '90px' } }),
      el('h2', { text: 'VIDEYDAN 1.0', style: { margin: '8px 0 2px' } }),
      el('p', { class: 'muted', text: `Análisis de vídeo de fútbol sala · versión ${Updates.version || '—'}` }),
    ]), [{ label: 'Cerrar', cls: 'accent', onClick: closeModal }], { width: '420px' });
  },
};

// ---------- Proyectos recientes ----------
const Recent = {
  async list() { try { return await window.api.recentList(); } catch { return []; } },

  when(at) {
    if (!at) return '';
    const d = new Date(at), now = new Date();
    const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
    const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (days === 0) return 'hoy ' + hm;
    if (days === 1) return 'ayer ' + hm;
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' });
  },

  async open(p) {
    if (!(await maybeDiscard())) return;
    if (!(await window.api.fileExists(p))) { toast('Ese archivo ya no existe o se ha movido'); return this.renderEmpty(); }
    await openProject(p);
    if (App.view !== 'analysis' && App.view !== 'montage') setView('analysis');
  },

  folder(p) { return p.replace(/[\\/][^\\/]*$/, ''); },

  item(r, onDone) {
    return el('div', { class: 'recent-row' + (r.exists ? '' : ' missing'), title: r.path }, [
      el('button', { class: 'recent-open', onclick: () => { if (onDone) onDone(); this.open(r.path); }, disabled: !r.exists }, [
        el('b', { text: r.name }),
        el('span', { class: 'muted small', text: (r.exists ? '' : 'No encontrado · ') + this.folder(r.path) }),
      ]),
      el('span', { class: 'muted small recent-when', text: this.when(r.at) }),
      el('button', { class: 'icon', title: 'Quitar de la lista', text: '✕', onclick: async () => { await window.api.recentRemove(r.path); this.renderEmpty(); if (onDone) this.dialog(); } }),
    ]);
  },

  async dialog() {
    const list = await this.list();
    const body = el('div', { class: 'recent-list' }, list.length ? list.map((r) => this.item(r, closeModal)) : [el('p', { class: 'muted', text: 'Todavía no has abierto ni guardado ningún análisis.' })]);
    openModal('Proyectos recientes', body, [
      { label: 'Abrir otro…', onClick: () => { closeModal(); openProject(); } },
      { label: 'Cerrar', cls: 'accent', onClick: closeModal },
    ], { width: '640px' });
  },

  // Lista en la pantalla de inicio (sin vídeo cargado)
  async renderEmpty() {
    const box = $('#emptyRecent');
    if (!box) return;
    const list = (await this.list()).slice(0, 4);
    box.innerHTML = '';
    if (!list.length) return;
    box.append(el('div', { class: 'recent-head' }, [el('b', { text: 'Recientes' }), el('button', { class: 'link', text: 'Ver todos', onclick: () => this.dialog() })]));
    for (const r of list) box.append(this.item(r));
  },
};

// Atajos globales extra (Ctrl+N, F11, zoom)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && TopMenu.open) { TopMenu.close(); e.stopPropagation(); return; }
  if (e.key === 'F11') { e.preventDefault(); window.api.winAction('fullscreen'); return; }
  if (!(e.ctrlKey || e.metaKey) || modalOpen()) return;
  const k = e.key.toLowerCase();
  if (k === 'n' && !e.shiftKey) { e.preventDefault(); newAnalysis(); }
  else if (k === '+' || k === '=') { e.preventDefault(); window.api.winAction('zoom-in'); }
  else if (k === '-') { e.preventDefault(); window.api.winAction('zoom-out'); }
  else if (k === '0') { e.preventDefault(); window.api.winAction('zoom-reset'); }
}, true);

window.addEventListener('DOMContentLoaded', () => { TopMenu.init(); Recent.renderEmpty(); });
