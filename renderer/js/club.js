// Videydan — «Mi club»: escudo, colores, foto de fondo y mascota para las plantillas del montaje
'use strict';

const Club = {
  KEY: 'vyd.club',
  // Por defecto: Salburua (imágenes que vienen con el programa)
  DEFAULT: { preset: 'salburua', name: 'Salburua Futsal', c1: '#14532d', c2: '#22c55e', accent: '#a3e635', crest: null, bg: null, mascot: null },
  _imgs: {},

  get() {
    if (this._cache) return this._cache;
    let c = null;
    try { c = JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch { c = null; }
    this._cache = { ...this.DEFAULT, ...(c || {}) };
    return this._cache;
  },
  isDefault() { return this.get().preset === 'salburua'; },

  set(c) {
    const v = { ...this.DEFAULT, ...c };
    try { localStorage.setItem(this.KEY, JSON.stringify(v)); } catch (e) { toast('No se pudo guardar: la imagen es demasiado grande'); return false; }
    this._cache = v;
    this._imgs = {};
    try { if (Montage.visible) { Montage.render(); Montage.draw(); } } catch { /* nada */ }
    return true;
  },

  // Imagen ya cargada (o null mientras carga)
  _img(field, url) {
    const cur = this._imgs[field];
    if (!cur || cur.src !== url) {
      const im = new Image();
      im.onload = () => { try { if (Montage.visible) Montage.draw(); } catch { /* nada */ } };
      im.src = url;
      this._imgs[field] = im;
    }
    const im = this._imgs[field];
    return im.complete && im.naturalWidth ? im : null;
  },
  crestImg() { const c = this.get(); return c.crest ? this._img('crest', c.crest) : (this.isDefault() ? cardImg('escudo.png') : null); },
  bgImg() { const c = this.get(); return c.bg ? this._img('bg', c.bg) : (this.isDefault() ? cardImg('fondo-estadio.jpg') : null); },
  mascotImg() { const c = this.get(); return c.mascot ? this._img('mascot', c.mascot) : (this.isDefault() ? cardImg('txuri-celebra.webp') : null); },
  accent() { return this.get().accent || '#a3e635'; },

  // Colores de las plantillas «Club»: degradado de fondo y franjas
  palette() {
    const c = this.get();
    if (this.isDefault()) return { base: ['#14532d', '#0b3d1f', '#03170b'], bands: [[0.22, '#22c55e'], [0.16, '#4ade80'], [0.12, '#16a34a']], tint: 'rgba(6,50,24,.55)' };
    return {
      base: [c.c1, shadeHex(c.c1, -0.45), shadeHex(c.c1, -0.8)],
      bands: [[0.24, c.c2], [0.16, shadeHex(c.c2, 0.35)], [0.12, shadeHex(c.c2, -0.25)]],
      tint: hexToRgba(shadeHex(c.c1, -0.55), 0.55),
    };
  },

  // Estilo por defecto de los rótulos según el club
  textDefaults() {
    if (this.isDefault()) return { bg: '#0f2747', accent: '#2f8cff' };
    const c = this.get();
    return { bg: shadeHex(c.c1, -0.55), accent: c.c2 };
  },

  // Reduce la imagen para que ocupe poco (escudo y mascota en PNG con transparencia, fondo en JPG)
  shrink(dataUrl, max, type) {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        const cv = el('canvas', { width: Math.round(im.naturalWidth * s) || max, height: Math.round(im.naturalHeight * s) || max });
        cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL(type, 0.86));
      };
      im.onerror = () => resolve(null);
      im.src = dataUrl;
    });
  },

  // ---------- Diálogo «Mi club» ----------
  dialog() {
    const d = { ...this.get() };
    const prevA = el('canvas', { width: 480, height: 270, class: 'club-prev' });
    const prevB = el('canvas', { width: 480, height: 270, class: 'club-prev' });
    const draw = () => {
      const saved = this._cache, savedImgs = this._imgs;
      this._cache = { ...d };
      try {
        drawTitleCard(prevA.getContext('2d'), 480, 270, { text: 'ATAQUE', sub: d.name, template: 'salburua', fg: '#ffffff', accent: d.accent, bg: '#0f2747', align: 'center' });
        drawTitleCard(prevB.getContext('2d'), 480, 270, { text: 'FIN', sub: d.name, template: 'estadio', fg: '#ffffff', accent: d.accent, bg: '#0f2747', align: 'center', mascot: true });
      } finally { this._cache = saved; this._imgs = { ...savedImgs, ...this._imgs }; }
    };
    const redraw = () => { draw(); setTimeout(draw, 150); setTimeout(draw, 600); };
    const custom = () => { if (d.preset === 'salburua') d.preset = 'custom'; };

    const name = el('input', { type: 'text', value: d.name, placeholder: 'Nombre del club', style: { width: '100%' } });
    name.addEventListener('input', () => { d.name = name.value; custom(); redraw(); });
    const color = (k) => {
      const x = el('input', { type: 'color', value: d[k] });
      x.addEventListener('input', () => { d[k] = x.value; custom(); redraw(); });
      return x;
    };
    const imgRow = (k, label, max, type, hint) => {
      const thumb = el('div', { class: 'club-thumb' });
      const paint = () => {
        thumb.innerHTML = '';
        const src = d[k] || (d.preset === 'salburua' ? { crest: 'img/escudo.png', bg: 'img/fondo-estadio.jpg', mascot: 'img/txuri-celebra.webp' }[k] : null);
        thumb.append(src ? el('img', { src }) : el('span', { class: 'muted small', text: 'Sin imagen' }));
      };
      paint();
      return el('div', { class: 'club-img-row' }, [
        thumb,
        el('div', {}, [
          el('b', { text: label }), el('div', { class: 'muted small', text: hint }),
          el('div', { style: { display: 'flex', gap: '6px', marginTop: '6px' } }, [
            el('button', { text: 'Elegir imagen…', onclick: async () => {
              const raw = await window.api.readImage();
              if (!raw) return;
              const v = await this.shrink(raw, max, type);
              if (!v) return toast('No se pudo leer esa imagen');
              d[k] = v; custom(); paint(); redraw();
            } }),
            el('button', { text: 'Quitar', onclick: () => { d[k] = null; custom(); paint(); redraw(); } }),
          ]),
        ]),
      ]);
    };

    const body = el('div', { class: 'club-dlg' }, [
      el('div', { class: 'club-form' }, [
        el('p', { class: 'muted small', style: { marginTop: 0 }, text: 'Lo que pongas aquí se usa en las portadas, titulares, pausas y carátula final de todos los montajes de este ordenador.' }),
        el('label', { text: 'Nombre del club' }), name,
        imgRow('crest', 'Escudo', 640, 'image/png', 'PNG con fondo transparente queda mejor'),
        imgRow('bg', 'Foto de fondo', 1920, 'image/jpeg', 'Para la plantilla «Foto» (pista, grada, equipo…)'),
        imgRow('mascot', 'Mascota o jugador recortado', 900, 'image/png', 'Opcional: sale en la carátula final'),
        el('div', { class: 'club-colors' }, [
          el('label', {}, ['Color principal ', color('c1')]),
          el('label', {}, ['Color secundario ', color('c2')]),
          el('label', {}, ['Color de las líneas ', color('accent')]),
        ]),
      ]),
      el('div', { class: 'club-prevs' }, [el('div', { class: 'muted small', text: 'Vista previa' }), prevA, prevB]),
    ]);
    openModal('Mi club · plantillas del montaje', body, [
      { label: '↺ Volver a Salburua', onClick: () => { closeModal(); this.set({ ...this.DEFAULT }); toast('Plantillas de Salburua restauradas'); } },
      { label: 'Exportar…', onClick: async () => { const p = await window.api.saveText({ defaultName: `${safeFile(d.name || 'club')}.vydclub`, filters: [{ name: 'Plantilla de club', extensions: ['vydclub'] }], content: JSON.stringify({ videydanClub: 1, ...d }) }); if (p) toast('Plantilla del club exportada'); } },
      { label: 'Importar…', onClick: async () => {
        const txt = await window.api.openText({ filters: [{ name: 'Plantilla de club', extensions: ['vydclub', 'json'] }] });
        if (!txt) return;
        try { const o = JSON.parse(txt); if (!o.videydanClub) throw new Error(); delete o.videydanClub; closeModal(); this.set(o); toast('Plantilla del club importada'); this.dialog(); } catch { toast('Ese archivo no es una plantilla de club de Videydan'); }
      } },
      { label: 'Cancelar', onClick: closeModal },
      { label: 'Guardar', cls: 'accent', onClick: () => { if (this.set(d)) { closeModal(); toast('Plantillas del club guardadas'); } } },
    ], { width: '980px' });
    redraw();
  },
};

// Como shade() pero devuelve #rrggbb (válido para <input type=color>)
function shadeHex(hex, f) {
  const m = shade(hex, f).match(/\d+/g) || [0, 0, 0];
  return '#' + m.map((v) => Number(v).toString(16).padStart(2, '0')).join('');
}
function safeFile(s) { return String(s).replace(/[\\/:*?"<>|]+/g, '').trim() || 'club'; }
