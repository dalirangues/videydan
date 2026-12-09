// Utilidades generales y datos por defecto
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

function fmtTime(sec, withTenths = false) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const t = withTenths ? '.' + Math.floor((sec % 1) * 10) : '';
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}${t}` : `${mm}:${ss}${t}`;
}

function parseTime(str) {
  if (typeof str === 'number') return str;
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some((n) => isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function hexToRgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') {
      // Las variables CSS (--c) no se pueden asignar con Object.assign
      for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; }
    }
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

// Abreviatura de un botón (para reconocerlo sin depender del color): «Ataque posicional largo» → APL
function catAbbr(c) {
  if (!c) return '?';
  if (c.abbr && String(c.abbr).trim()) return String(c.abbr).trim().toUpperCase().slice(0, 4);
  const skip = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'a', 'al', 'con', 'por', 'tras']);
  const words = String(c.name || '').split(/[\s\-–·.,/]+/).filter((w) => w && !skip.has(w.toLowerCase()));
  let ab = words.map((w) => (/^\d/.test(w) ? w : w[0])).join('').toUpperCase();
  if (ab.length < 2 && words[0]) ab = words[0].slice(0, 3).toUpperCase();
  return ab.slice(0, 4);
}
// Color de texto legible sobre un fondo dado
function textOn(hex) {
  const h = String(hex || '#000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111111' : '#ffffff';
}
// Versión oscurecida de un color en hexadecimal (para fondos de titulares)
function darkHex(hex, f = 0.55) {
  const h = String(hex || '#2f8cff').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  const ch = (v) => Math.round(v * (1 - f)).toString(16).padStart(2, '0');
  return '#' + ch((n >> 16) & 255) + ch((n >> 8) & 255) + ch(n & 255);
}

// ---------- Plantilla por defecto de fútbol sala ----------
const DEFAULT_CATEGORIES = [
  { group: 'Ataque', name: 'Ataque posicional largo', color: '#1e88e5', key: '1', pre: 12, post: 10 },
  { group: 'Ataque', name: 'Ataque posicional corto', color: '#64b5f6', key: 'A', pre: 5, post: 5 },
  { group: 'Ataque', name: 'Contraataque', color: '#00acc1', key: '2', pre: 3, post: 8 },
  { group: 'Ataque', name: 'Salida de presión', color: '#3949ab', key: '3', pre: 3, post: 8 },
  { group: 'Ataque', name: 'Portero-jugador', color: '#8e24aa', key: '4', pre: 3, post: 15 },
  { group: 'Defensa', name: 'Defensa posicional', color: '#e53935', key: '5', pre: 5, post: 10 },
  { group: 'Defensa', name: 'Presión alta', color: '#f4511e', key: '6', pre: 3, post: 8 },
  { group: 'Defensa', name: 'Transición defensiva', color: '#fb8c00', key: '7', pre: 3, post: 8 },
  { group: 'Defensa', name: 'Defensa del 5x4', color: '#8d6e63', key: '8', pre: 3, post: 15 },
  { group: 'Balón parado', name: 'Córner', color: '#43a047', key: '9', pre: 2, post: 8 },
  { group: 'Balón parado', name: 'Falta', color: '#7cb342', key: '0', pre: 2, post: 8 },
  { group: 'Balón parado', name: 'Saque de banda', color: '#c0ca33', key: 'Q', pre: 2, post: 6 },
  { group: 'Acciones', name: 'Tiro', color: '#fdd835', key: 'W', pre: 4, post: 3 },
  { group: 'Acciones', name: 'Gol', color: '#ffb300', key: 'E', pre: 10, post: 5 },
  { group: 'Acciones', name: 'Recuperación', color: '#26a69a', key: 'R', pre: 3, post: 4 },
  { group: 'Acciones', name: 'Pérdida', color: '#ec407a', key: 'T', pre: 3, post: 4 },
  { group: 'Acciones', name: 'Parada del portero', color: '#5e35b1', key: 'Y', pre: 3, post: 3 },
];

function defaultTemplate() {
  // Botonera predeterminada elegida por el usuario
  try {
    const boards = JSON.parse(localStorage.getItem('vyd.boards') || '[]');
    const defId = localStorage.getItem('vyd.defaultBoard');
    const b = boards.find((x) => x.id === defId);
    if (b && b.categories && b.categories.length) {
      let tpl = null;
      try { tpl = JSON.parse(localStorage.getItem('sfa.template') || 'null'); } catch { tpl = null; }
      return {
        categories: b.categories.map((c) => ({ ...c, id: uid() })),
        roster: (tpl && tpl.roster) || { home: [], away: [] },
        teams: (tpl && tpl.teams) || null,
        board: { id: b.id, name: b.name, scale: b.scale || 1, cols: b.cols || 0 },
      };
    }
  } catch { /* sin botoneras guardadas */ }
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('sfa.template') || 'null'); } catch { saved = null; }
  if (saved && saved.categories && saved.categories.length) {
    return {
      categories: saved.categories.map((c) => ({ ...c, id: uid() })),
      roster: saved.roster || { home: [], away: [] },
      teams: saved.teams || null,
    };
  }
  return { categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() })), roster: { home: [], away: [] }, teams: null };
}

function newProject() {
  const t = defaultTemplate();
  return {
    version: 1,
    name: 'Nuevo análisis',
    video: null,
    meta: { rival: '', fecha: new Date().toISOString().slice(0, 10), competicion: '', lugar: '', resultado: '', secondHalf: null },
    teams: t.teams || { home: { name: (typeof Club !== 'undefined' && !Club.isDefault() && Club.get().name) || 'Salburua', color: '#1e88e5' }, away: { name: 'Rival', color: '#e53935' } },
    roster: t.roster,
    categories: t.categories,
    events: [],
    annotations: [],
    playlists: [{ id: uid(), name: 'Vídeo para el equipo', items: [] }],
    montage: { bin: [], track: [], texts: [] },
    board: t.board || { id: null, name: 'Fútbol sala', scale: 1, cols: 0 },
  };
}
