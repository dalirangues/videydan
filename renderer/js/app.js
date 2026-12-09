// Videydan 1.0 — controlador principal
const APP_NAME = 'Videydan 1.0';

const App = {
  p: newProject(),
  path: null,
  dirty: false,
  video: null,
  team: 'home',
  view: 'analysis',
  selectedId: null,
  sel: new Set(),
  history: [],
  future: [],
  queue: null,
  pending: null,
  lastEventId: null,
  // dibujo
  drawing: false,
  tool: 'arrow',
  color: '#ffeb3b',
  width: 5,
  draft: [],
  editingAnnId: null,
  current: null,
  playerNum: 1,
  activeAnn: null,
  pauseTimer: null,
  prevTime: 0,
  ffmpeg: true,
  currentPlaylist: null,
};

// ================== Utilidades de interfaz ==================
function toast(msg, action, ms = 3500) {
  const t = $('#toast');
  t.innerHTML = esc(msg);
  if (action) {
    const a = el('a', { text: action.label, onclick: () => { t.classList.add('hidden'); action.fn(); } });
    t.append(a);
  }
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), action ? ms + 4000 : ms);
}

function openModal(title, body, buttons = [], opts = {}) {
  $('#modalTitle').textContent = title;
  const b = $('#modalBody');
  b.innerHTML = '';
  b.append(body);
  const f = $('#modalFoot');
  f.innerHTML = '';
  for (const btn of buttons) f.append(el('button', { class: btn.cls || '', text: btn.label, onclick: btn.onClick }));
  $('.modal-box', $('#modal')).style.width = opts.width || '';
  $('#modal').classList.remove('hidden');
  App.onModalClose = opts.onClose || null;
}
function closeModal() {
  $('#modal').classList.add('hidden');
  if (App.onModalClose) { const f = App.onModalClose; App.onModalClose = null; f(); }
}
function modalOpen() { return !$('#modal').classList.contains('hidden') || !$('#progress').classList.contains('hidden'); }

function askText(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    let done = false;
    const inp = el('input', { type: 'text', value, placeholder, style: { width: '100%' } });
    const ok = () => { done = true; const v = inp.value.trim(); closeModal(); resolve(v || null); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') closeModal(); });
    openModal(title, inp, [{ label: 'Cancelar', onClick: () => closeModal() }, { label: 'Aceptar', cls: 'accent', onClick: ok }],
      { width: '440px', onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}

function confirmBox(title, text, okLabel = 'Aceptar', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    openModal(title, el('p', { text }), [
      { label: 'Cancelar', onClick: () => closeModal() },
      { label: okLabel, cls: danger ? 'danger' : 'accent', onClick: () => { done = true; closeModal(); resolve(true); } },
    ], { width: '460px', onClose: () => { if (!done) resolve(false); } });
  });
}

function showProgress(label, opts = {}) {
  $('#progressLabel').textContent = label;
  $('#progressBar').style.width = '0%';
  $('#progressNote').textContent = opts.note || 'Puede tardar unos minutos según la duración de los clips.';
  const c = $('#progressCancel');
  c.classList.toggle('hidden', !opts.onCancel);
  c.disabled = false;
  c.onclick = opts.onCancel ? () => { c.disabled = true; $('#progressLabel').textContent = 'Cancelando…'; opts.onCancel(); } : null;
  $('#progress').classList.remove('hidden');
}
function hideProgress() { $('#progress').classList.add('hidden'); }

// ================== Proyecto ==================
function markDirty() {
  App.dirty = true;
  window.api.setDirty(true);
  $('#projectName').classList.add('dirty');
}
function commit() {
  App.history.push(JSON.stringify(App.p));
  if (App.history.length > 60) App.history.shift();
  App.future = [];
  markDirty();
}
function undo() {
  if (!App.history.length) return toast('Nada que deshacer');
  App.future.push(JSON.stringify(App.p));
  App.p = JSON.parse(App.history.pop());
  markDirty();
  renderAll();
  toast('Deshecho');
}
function redo() {
  if (!App.future.length) return;
  App.history.push(JSON.stringify(App.p));
  App.p = JSON.parse(App.future.pop());
  markDirty();
  renderAll();
}

function updateTitle() {
  $('#projectName').textContent = App.p.name + (App.path ? '' : ' (sin guardar)');
  $('#projectName').classList.toggle('dirty', App.dirty);
  window.api.setTitle(`${App.p.name} — ${APP_NAME}`);
}

async function saveProject(saveAs = false) {
  const p = await window.api.saveProject({ filePath: saveAs ? null : App.path, data: App.p, suggested: App.p.name });
  if (!p) return false;
  App.path = p;
  App.dirty = false;
  window.api.setDirty(false);
  try { localStorage.removeItem('sfa.recovery'); } catch { /* nada */ }
  updateTitle();
  if (typeof Recent !== 'undefined') Recent.renderEmpty();
  toast('Análisis guardado');
  return true;
}

async function maybeDiscard() {
  if (!App.dirty) return true;
  return confirmBox('Cambios sin guardar', 'Hay cambios sin guardar en el análisis actual. ¿Descartarlos?', 'Descartar', true);
}

async function newAnalysis() {
  if (!(await maybeDiscard())) return;
  App.p = newProject();
  App.path = null;
  App.dirty = false;
  App.history = [];
  App.future = [];
  window.api.setDirty(false);
  unloadVideo();
  renderAll();
}

async function openProject(given) {
  if (!given && !(await maybeDiscard())) return;
  let r;
  try { r = await window.api.openProject(given); } catch (e) { return toast('No se pudo abrir el archivo: ' + e.message); }
  if (!r) return;
  loadProjectData(r.data, r.path);
}

async function loadProjectData(data, path) {
  const base = newProject();
  App.p = { ...base, ...data, meta: { ...base.meta, ...(data.meta || {}) } };
  App.p.playlists = App.p.playlists && App.p.playlists.length ? App.p.playlists : base.playlists;
  App.path = path || null;
  if (path && typeof Recent !== 'undefined') Recent.renderEmpty();
  App.dirty = false;
  App.history = [];
  App.future = [];
  window.api.setDirty(false);
  unloadVideo();
  renderAll();
  if (App.p.video) {
    if (await window.api.fileExists(App.p.video)) await loadVideo(App.p.video);
    else {
      const ok = await confirmBox('Vídeo no encontrado', `No se encuentra el vídeo:\n${App.p.video}\n\n¿Quieres buscarlo?`, 'Buscar vídeo');
      if (ok) pickVideo();
    }
  }
}

// ================== Vídeo ==================
function unloadVideo() {
  const v = App.video;
  v.pause();
  v.removeAttribute('src');
  v.load();
  $('#emptyStage').classList.remove('hidden');
  App.tl.setDuration(0);
  stopQueue();
}

async function pickVideo() {
  const r = await window.api.openVideo();
  if (!r) return;
  if (!App.p.video || App.p.events.length === 0) {
    const name = r.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    if (App.p.name === 'Nuevo análisis') App.p.name = name;
  }
  App.p.video = r.path;
  markDirty();
  await loadVideo(r.path);
  updateTitle();
}

async function loadVideo(path) {
  const url = await window.api.pathToUrl(path);
  const v = App.video;
  App.loadingPath = path;
  v.src = url;
  v.playbackRate = Number($('#cSpeed').value);
}

async function onVideoError() {
  if (!App.loadingPath) return;
  const path = App.loadingPath;
  App.loadingPath = null;
  if (!App.ffmpeg) return toast('Este formato de vídeo no se puede reproducir y no se ha encontrado ffmpeg para convertirlo.');
  const ok = await confirmBox('Formato no compatible', 'Este vídeo no se puede reproducir directamente (códec no compatible). ¿Quieres convertirlo a un MP4 compatible? Se guardará una copia junto al original.', 'Convertir');
  if (!ok) return;
  showProgress('Convirtiendo vídeo…');
  try {
    const r = await window.api.convertVideo(path);
    App.p.video = r.path;
    markDirty();
    await loadVideo(r.path);
    toast('Vídeo convertido');
  } catch (e) {
    toast('Error al convertir: ' + e.message.split('\n')[0]);
  } finally { hideProgress(); }
}

function togglePlay() {
  const v = App.video;
  if (!v.src) return;
  if (App.pauseTimer) { resumeFromPause(); return; }
  if (v.paused) { if (App.drawing) exitDraw(); v.play(); } else v.pause();
}

function seek(t, { keepQueue = false, triggerAt = false } = {}) {
  const v = App.video;
  if (!v.src || !isFinite(v.duration)) return;
  if (!keepQueue) stopQueue();
  clearPause();
  t = clamp(t, 0, v.duration);
  v.currentTime = t;
  App.prevTime = triggerAt ? t - 0.02 : t;
  App.tl.setTime(t);
  updateTimeLabel();
  renderOverlay();
}

function step(d) { seek(App.video.currentTime + d, { keepQueue: !!App.queue }); }

function updateTimeLabel() {
  const v = App.video;
  $('#cTime').textContent = `${fmtTime(v.currentTime || 0)} / ${fmtTime(v.duration || 0)}`;
  $('#cPlay').textContent = v.paused && !App.pauseTimer ? '▶' : '❚❚';
}

function clearPause() {
  if (App.pauseTimer) { clearTimeout(App.pauseTimer); App.pauseTimer = null; }
  App.activeAnn = null;
  $('#pauseBadge').classList.add('hidden');
}

function resumeFromPause() {
  clearPause();
  renderOverlay();
  App.video.play();
}

function startAnnPause(a) {
  const v = App.video;
  v.pause();
  v.currentTime = a.t;
  App.prevTime = a.t;
  App.activeAnn = a;
  $('#pauseBadge').classList.remove('hidden');
  $('#pauseBadge').textContent = `Pausa de dibujo · ${a.dur}s (Espacio para seguir)`;
  renderOverlay();
  App.pauseTimer = setTimeout(() => { App.pauseTimer = null; resumeFromPause(); }, (a.dur || 3) * 1000);
}

function frameLoop() {
  const v = App.video;
  if (v.src && !v.paused) {
    const cur = v.currentTime;
    // Pausas de dibujo
    if ($('#cPauses').checked && !App.drawing && (!App.queue || App.queue.drawings)) {
      const a = App.p.annotations.find((x) => x.t > App.prevTime && x.t <= cur && cur - x.t < 0.6);
      if (a) { App.prevTime = cur; startAnnPause(a); requestAnimationFrame(frameLoop); return; }
    }
    App.prevTime = cur;
    // Reproducción de cola (clip / playlist)
    if (App.queue) {
      const it = App.queue.items[App.queue.i];
      if (it && cur >= it.end) nextQueueItem();
    }
    App.tl.setTime(cur);
    updateTimeLabel();
    if (App.view === 'analysis') renderOverlay();
  }
  requestAnimationFrame(frameLoop);
}

// ---------- Cola de reproducción (clips y playlists) ----------
function playQueue(items, name, drawings = true) {
  if (!App.video.src) return toast('Carga primero el vídeo');
  if (!items.length) return toast('No hay clips para reproducir');
  if (App.drawing) exitDraw();
  App.queue = { items, i: -1, name, drawings };
  nextQueueItem();
}
function nextQueueItem() {
  const q = App.queue;
  if (!q) return;
  q.i++;
  if (q.i >= q.items.length) { stopQueue(); App.video.pause(); toast('Fin de la reproducción'); return; }
  const it = q.items[q.i];
  seek(it.start, { keepQueue: true, triggerAt: true });
  App.video.play();
  const b = $('#playlistBadge');
  b.textContent = q.items.length > 1 ? `${q.name} · ${q.i + 1}/${q.items.length} · ${it.label || ''}` : `${it.label || 'Clip'}`;
  b.classList.remove('hidden');
  highlightPlaying(it.eventId);
}
function stopQueue() {
  App.queue = null;
  $('#playlistBadge').classList.add('hidden');
  highlightPlaying(null);
}
function highlightPlaying(id) {
  $$('.row.playing, .seq.playing').forEach((r) => r.classList.remove('playing'));
  if (id) $$(`.row[data-id="${id}"], .seq[data-id="${id}"]`).forEach((r) => r.classList.add('playing'));
}

// ================== Botonera / etiquetado ==================
function catById(id) { return App.p.categories.find((c) => c.id === id); }
function teamName(t) { return t === 'home' ? App.p.teams.home.name : (App.p.meta.rival || App.p.teams.away.name); }

function setTeam(t) {
  App.team = t;
  $$('.team-toggle button').forEach((b) => b.classList.toggle('active', b.dataset.team === t));
}

function renderTeams() {
  const h = $('#teamHomeBtn'), a = $('#teamAwayBtn');
  h.textContent = App.p.teams.home.name;
  a.textContent = App.p.meta.rival || App.p.teams.away.name;
  h.style.setProperty('--tc', App.p.teams.home.color);
  a.style.setProperty('--tc', App.p.teams.away.color);
  $('#fTeam').options[1].textContent = h.textContent;
  $('#fTeam').options[2].textContent = a.textContent;
}

function renderTags() {
  const grid = $('#tagGrid');
  grid.innerHTML = '';
  const edit = Boards.editMode;
  const groups = [];
  for (const c of App.p.categories) {
    let g = groups.find((x) => x.name === (c.group || 'Otras'));
    if (!g) groups.push((g = { name: c.group || 'Otras', cats: [] }));
    g.cats.push(c);
  }
  for (const g of groups) {
    grid.append(el('div', { class: 'tag-group-title', text: g.name }));
    const box = el('div', { class: 'tag-group' });
    for (const c of g.cats) {
      const n = App.p.events.filter((e) => e.cat === c.id);
      const b = el('button', {
        class: 'tag-btn' + (edit ? ' editing' : ''), 'data-cat': c.id, style: { '--c': c.color },
        title: `${c.name} · ${c.pre}s antes / ${c.post}s después${edit ? '\nClic para editar' : '\nClic derecho para editar'}`,
        onclick: () => (edit ? Boards.editButton(c.id) : tag(c.id)),
        oncontextmenu: (e) => { e.preventDefault(); Boards.editButton(c.id); },
      }, [
        el('span', { class: 'abbr', style: { background: c.color, color: textOn(c.color) }, text: catAbbr(c) }),
        c.name,
        c.key ? el('span', { class: 'key', text: c.key }) : null,
        edit ? el('span', { class: 'hex', text: String(c.color).toUpperCase() }) : null,
        edit ? el('span', { class: 'durs', text: `⏪ ${c.pre}s · ${c.post}s ⏩` })
          : el('span', { class: 'cnt', text: `${n.filter((e) => e.team === 'home').length} · ${n.filter((e) => e.team === 'away').length}` }),
        edit ? el('span', { class: 'mv' }, [
          el('span', { text: '◀', title: 'Mover antes', onclick: (e) => { e.stopPropagation(); Boards.move(c.id, -1); } }),
          el('span', { text: '▶', title: 'Mover después', onclick: (e) => { e.stopPropagation(); Boards.move(c.id, 1); } }),
        ]) : null,
      ]);
      if (App.pending && App.pending.cat === c.id) b.classList.add('recording');
      box.append(b);
    }
    if (edit) box.append(el('button', { class: 'tag-btn add', text: '＋ Añadir botón', onclick: () => { Boards.lastGroup = g.name; Boards.editButton(null); } }));
    grid.append(box);
  }
  if (edit || !App.p.categories.length) {
    grid.append(el('div', { class: 'tag-group', style: { marginTop: '10px' } }, [
      el('button', { class: 'tag-btn add', text: App.p.categories.length ? '＋ Botón en un grupo nuevo' : '＋ Crear el primer botón', onclick: async () => {
        if (App.p.categories.length) { const gname = await askText('Nombre del grupo nuevo', '', 'Ej.: Porteros'); if (!gname) return; Boards.lastGroup = gname; }
        Boards.editButton(null);
      } }),
    ]));
  }
  Boards.renderBar();
}

// ================== Secuencias (columna izquierda) ==================
function labelOf(e) {
  const t = (e.title || '').trim();
  if (t) return t;
  const c = catById(e.cat);
  return `${c ? c.name : 'Secuencia'} ${fmtTime(e.t).replace(':', '.')}`;
}
function titleTaken(t, exceptId) {
  const k = t.trim().toLowerCase();
  return !!k && App.p.events.some((e) => e.id !== exceptId && labelOf(e).toLowerCase() === k);
}
function defaultTitle(catId) {
  const c = catById(catId);
  const base = c ? c.name : 'Secuencia';
  let n = App.p.events.filter((e) => e.cat === catId).length + 1;
  let t = `${base} ${n}`;
  while (titleTaken(t)) t = `${base} ${++n}`;
  return t;
}
function duplicateNames(names) {
  const count = new Map();
  for (const n of names) { const k = n.trim().toLowerCase(); count.set(k, (count.get(k) || 0) + 1); }
  return new Set([...count].filter(([, v]) => v > 1).map(([k]) => k));
}

function renderSeqs() {
  const box = $('#seqList');
  const q = $('#seqSearch').value.trim().toLowerCase();
  const order = $('#seqOrder').value;
  const chrono = [...App.p.events].sort((a, b) => a.start - b.start);
  const num = new Map(chrono.map((e, i) => [e.id, i + 1]));
  const catIdx = (e) => App.p.categories.findIndex((c) => c.id === e.cat);
  let list = chrono;
  if (order === 'new') list = [...App.p.events].reverse();
  if (order === 'cat') list = [...chrono].sort((a, b) => catIdx(a) - catIdx(b) || a.start - b.start);
  if (q) list = list.filter((e) => labelOf(e).toLowerCase().includes(q) || ((catById(e.cat) || {}).name || '').toLowerCase().includes(q));
  const dups = duplicateNames(App.p.events.map(labelOf));
  $('#seqCount').textContent = App.p.events.length;
  box.innerHTML = '';
  if (!list.length) {
    box.append(el('div', { class: 'empty-list', text: App.p.events.length ? 'Ninguna secuencia coincide.' : 'Cada vez que pulses un botón de la botonera aparecerá aquí una secuencia. Haz clic en su nombre para ponerle tu titular.' }));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const e of list) {
    const c = catById(e.cat) || { name: '?', color: '#888' };
    const chk = el('input', { type: 'checkbox', title: 'Marcar para exportar, playlist o montaje', onclick: (ev) => { ev.stopPropagation(); if (chk.checked) App.sel.add(e.id); else App.sel.delete(e.id); syncSelChecks(); } });
    chk.checked = App.sel.has(e.id);
    const isDup = dups.has(labelOf(e).toLowerCase());
    let committed = false;
    const inp = el('input', { class: 'ttl', type: 'text', value: e.title || '', placeholder: labelOf(e), title: isDup ? '⚠ Nombre repetido' : 'Titular de la secuencia (será el nombre del archivo al exportar)' });
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.addEventListener('focus', () => { committed = false; });
    inp.addEventListener('input', () => {
      if (!committed) { commit(); committed = true; }
      e.title = inp.value;
      row.classList.toggle('dup', titleTaken(labelOf(e), e.id));
    });
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === 'Escape') inp.blur(); });
    inp.addEventListener('change', () => {
      e.title = inp.value.trim();
      if (titleTaken(labelOf(e), e.id)) toast(`⚠ Ya hay otra secuencia llamada «${labelOf(e)}». Al exportar se pisarían: cámbiale el nombre.`, null, 6000);
      renderSeqs(); renderEvents(); renderPlaylists();
    });
    const row = el('div', {
      class: 'seq' + (e.id === App.selectedId ? ' sel' : '') + (isDup ? ' dup' : ''), 'data-id': e.id,
      onclick: () => { selectEvent(e); playEvent(e); },
      oncontextmenu: (ev) => { ev.preventDefault(); changeCategory(e.id); },
    }, [
      el('div', { class: 'num' }, [chk, `#${num.get(e.id)}`]),
      el('div', { class: 'cat-badge', style: { background: c.color, color: textOn(c.color) }, text: catAbbr(c), title: `${c.name} · ${String(c.color).toUpperCase()}` }),
      el('div', { class: 'body' }, [
        inp,
        el('div', { class: 'meta' }, [
          isDup ? '⚠ repetido · ' : null,
          el('span', { class: 'cat-chip', text: `⇄ ${c.name}`, title: 'Cambiar esta secuencia a otro botón', onclick: (ev) => { ev.stopPropagation(); changeCategory(e.id); } }),
          ` · ${teamName(e.team)} · ${fmtTime(e.start)} · ${Math.round(e.end - e.start)}s${e.rating > 0 ? ' · ✔' : e.rating < 0 ? ' · ✖' : ''}`,
        ]),
      ]),
      el('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } }, [
        el('button', { class: 'go', text: '▶', title: 'Ver', onclick: (ev) => { ev.stopPropagation(); selectEvent(e); playEvent(e); } }),
        el('button', { class: 'go', text: '⬇', title: 'Exportar esta secuencia con su nombre', onclick: (ev) => { ev.stopPropagation(); exportSequences([e], 'separate'); } }),
      ]),
    ]);
    frag.append(row);
  }
  box.append(frag);
}

function syncSelChecks() {
  $$('#seqList .seq, #eventList .row').forEach((r) => { const c = $('input[type=checkbox]', r); if (c) c.checked = App.sel.has(r.dataset.id); });
}

function markedOrAll() {
  const chrono = [...App.p.events].sort((a, b) => a.start - b.start);
  const marked = chrono.filter((e) => App.sel.has(e.id));
  return { list: marked.length ? marked : chrono, all: !marked.length };
}

// Exporta secuencias con su titular como nombre de archivo, avisando de nombres repetidos
async function exportSequences(evs, mode) {
  if (!evs.length) return toast('No hay secuencias');
  let names = evs.map(labelOf);
  const d = duplicateNames(names);
  if (d.size) {
    const rep = [...d].map((k) => `«${names.find((n) => n.toLowerCase() === k)}» (${names.filter((n) => n.toLowerCase() === k).length} veces)`).join(', ');
    const r = await Boards.choice(`⚠ Hay nombres repetidos: ${rep}. Si exportas así, unos archivos pisarían a otros.`, [['fix', 'Cancelar y cambiarlos'], ['auto', 'Numerar automáticamente']], 'Nombres repetidos');
    if (r !== 'auto') return;
    const seen = new Map();
    names = names.map((n) => { const k = n.toLowerCase(); const c = (seen.get(k) || 0) + 1; seen.set(k, c); return c > 1 ? `${n} (${c})` : n; });
  }
  const items = evs.map((e, i) => ({ start: e.start, end: e.end, label: names[i], eventId: e.id }));
  const withDrawings = App.p.annotations.length ? $('#plDrawings').checked : false;
  await exportItems(items, mode, evs.length === 1 ? names[0] : `${App.p.name} - secuencias`, withDrawings);
}

function tag(catId) {
  const v = App.video;
  if (!v.src || !isFinite(v.duration)) return toast('Carga primero el vídeo del partido');
  const c = catById(catId);
  const now = v.currentTime;
  let ev;
  if ($('#durMode').checked) {
    if (App.pending && App.pending.cat === catId) {
      ev = { start: App.pending.start, end: Math.max(now, App.pending.start + 0.5), t: App.pending.start, team: App.pending.team };
      App.pending = null;
    } else {
      App.pending = { cat: catId, start: now, team: App.team };
      renderTags();
      toast(`Grabando «${c.name}»… pulsa otra vez para terminar`);
      return;
    }
  } else {
    ev = { start: Math.max(0, now - (Number(c.pre) || 0)), end: Math.min(v.duration, now + (Number(c.post) || 0)), t: now, team: App.team };
  }
  commit();
  const e = { id: uid(), cat: catId, players: [], rating: 0, notes: '', pos: null, title: defaultTitle(catId), ...ev };
  App.p.events.push(e);
  App.lastEventId = e.id;
  App.selectedId = e.id;
  renderTags();
  renderEvents();
  renderSeqs();
  refreshTimeline();
  renderQuickBar();
  const r = $(`#seqList .seq[data-id="${e.id}"]`);
  if (r) { r.scrollIntoView({ block: 'nearest' }); r.classList.add('flash'); }
  const btn = $(`.tag-btn[data-cat="${catId}"]`);
  if (btn) { btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash'); }
}

function renderQuickBar() {
  const bar = $('#quickBar');
  const e = App.p.events.find((x) => x.id === App.lastEventId);
  if (!e) { bar.classList.add('hidden'); return; }
  const c = catById(e.cat);
  bar.innerHTML = '';
  bar.classList.remove('hidden');
  bar.append(el('span', { class: 'qtitle' }, [
    el('span', { class: 'dot', style: { width: '10px', height: '10px', borderRadius: '3px', background: c ? c.color : '#888', display: 'inline-block' } }),
    `${labelOf(e)} · ${teamName(e.team)} · ${fmtTime(e.t)}`,
  ]));
  bar.append(el('button', { text: '✎ Titular', title: 'Cambiar el nombre de esta secuencia', onclick: () => {
    const inp = $(`#seqList .seq[data-id="${e.id}"] input.ttl`);
    if (inp) { inp.scrollIntoView({ block: 'nearest' }); inp.focus(); inp.select(); }
  } }));
  const roster = App.p.roster[e.team] || [];
  if (roster.length) {
    bar.append(el('span', { class: 'sep' }));
    for (const pl of roster) {
      const on = e.players.includes(pl.id);
      bar.append(el('button', {
        class: 'chip' + (on ? ' on' : ''), text: pl.num || pl.name.split(' ')[0], title: pl.name,
        onclick: () => { commit(); e.players = on ? e.players.filter((x) => x !== pl.id) : [...e.players, pl.id]; renderQuickBar(); renderEvents(); },
      }));
    }
  }
  bar.append(el('span', { class: 'sep' }));
  const rate = (r, cls, txt, title) => el('button', {
    class: `rate ${cls}` + (e.rating === r ? ' on' : ''), text: txt, title,
    onclick: () => { commit(); e.rating = e.rating === r ? 0 : r; renderQuickBar(); renderEvents(); refreshTimeline(); },
  });
  bar.append(rate(1, 'pos', '✔', 'Acción positiva'), rate(-1, 'neg', '✖', 'Acción negativa'));
  bar.append(el('span', { class: 'grow' }));
  bar.append(el('button', { text: '⇄ Botón', title: 'Me he equivocado de botón: cambiarla a otro', onclick: () => changeCategory(e.id) }));
  bar.append(el('button', { text: '✎ Editar', onclick: () => editEvent(e.id) }));
  bar.append(el('button', { text: '🗑', title: 'Eliminar', onclick: () => deleteEvent(e.id) }));
  bar.append(el('button', { text: '✕', title: 'Cerrar', onclick: () => { App.lastEventId = null; renderQuickBar(); } }));
}

// ================== Eventos ==================
function playerLabel(id) {
  const pl = [...App.p.roster.home, ...App.p.roster.away].find((r) => r.id === id);
  return pl ? (pl.num ? `${pl.num} ${pl.name}` : pl.name) : '';
}

function filteredEvents() {
  const fc = $('#fCat').value, ft = $('#fTeam').value, fp = $('#fPlayer').value, fr = $('#fRating').value;
  const txt = $('#fText').value.trim().toLowerCase();
  return App.p.events.filter((e) => (!fc || e.cat === fc) && (!ft || e.team === ft) && (!fp || e.players.includes(fp))
    && (fr === '' || String(e.rating || 0) === fr) && (!txt || (e.notes || '').toLowerCase().includes(txt)))
    .sort((a, b) => a.start - b.start);
}

function renderFilters() {
  const keep = (sel, opts) => {
    const v = sel.value;
    const first = sel.options[0].outerHTML;
    sel.innerHTML = first + opts;
    sel.value = [...sel.options].some((o) => o.value === v) ? v : '';
  };
  keep($('#fCat'), App.p.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join(''));
  keep($('#fPlayer'), [...App.p.roster.home, ...App.p.roster.away].map((p) => `<option value="${p.id}">${esc(playerLabel(p.id))}</option>`).join(''));
}

function renderEvents() {
  const list = $('#eventList');
  const evs = filteredEvents();
  $('#evCount').textContent = App.p.events.length;
  list.innerHTML = '';
  if (!evs.length) { list.append(el('div', { class: 'empty-list', text: App.p.events.length ? 'Ningún evento coincide con los filtros.' : 'Todavía no hay eventos.' })); return; }
  const frag = document.createDocumentFragment();
  for (const e of evs) {
    const c = catById(e.cat) || { name: '?', color: '#888' };
    const tcol = e.team === 'home' ? App.p.teams.home.color : App.p.teams.away.color;
    const chk = el('input', { type: 'checkbox', onclick: (ev) => { ev.stopPropagation(); if (chk.checked) App.sel.add(e.id); else App.sel.delete(e.id); } });
    chk.checked = App.sel.has(e.id);
    const row = el('div', { class: 'row' + (e.id === App.selectedId ? ' sel' : ''), 'data-id': e.id, onclick: () => { selectEvent(e); playEvent(e); } }, [
      chk,
      el('span', { class: 'cat-badge sm', style: { background: c.color, color: textOn(c.color) }, text: catAbbr(c), title: c.name }),
      el('div', { class: 'main' }, [
        el('div', { class: 'title' }, [labelOf(e) + ' ', e.rating > 0 ? el('span', { class: 'rate-pos', text: '✔' }) : e.rating < 0 ? el('span', { class: 'rate-neg', text: '✖' }) : null]),
        el('div', { class: 'sub', text: `${c.name} · ${fmtTime(e.start)} · ${Math.round(e.end - e.start)}s${e.players.length ? ' · ' + e.players.map(playerLabel).join(', ') : ''}${e.notes ? ' · ' + e.notes : ''}` }),
      ]),
      el('span', { class: 'badge', style: { background: tcol }, text: e.team === 'home' ? 'NOS' : 'RIV' }),
      el('div', { class: 'acts' }, [
        el('button', { text: '⇄', title: 'Cambiar a otro botón', onclick: (ev) => { ev.stopPropagation(); changeCategory(e.id); } }),
        el('button', { text: '＋', title: 'Añadir a la playlist', onclick: (ev) => { ev.stopPropagation(); addToPlaylist([e.id]); } }),
        el('button', { text: '✎', title: 'Editar', onclick: (ev) => { ev.stopPropagation(); editEvent(e.id); } }),
        el('button', { text: '🗑', title: 'Eliminar', onclick: (ev) => { ev.stopPropagation(); deleteEvent(e.id); } }),
      ]),
    ]);
    frag.append(row);
  }
  list.append(frag);
}

// Pasar una secuencia a otro botón (cuando uno se ha equivocado al etiquetar)
function changeCategory(id) {
  const e = App.p.events.find((x) => x.id === id);
  if (!e) return;
  const old = catById(e.cat) || { name: '', pre: 0, post: 0 };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const autoTitle = !e.title || new RegExp(`^${escRe(old.name)} \\d+$`).test(e.title.trim());
  const adjust = el('input', { type: 'checkbox' });
  adjust.checked = true;
  const grid = el('div');
  const groups = [];
  for (const c of App.p.categories) {
    let g = groups.find((x) => x.name === (c.group || 'Otras'));
    if (!g) groups.push((g = { name: c.group || 'Otras', cats: [] }));
    g.cats.push(c);
  }
  for (const g of groups) {
    grid.append(el('div', { class: 'tag-group-title', text: g.name }));
    grid.append(el('div', { class: 'tag-group', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' } }, g.cats.map((c) => el('button', {
      class: 'tag-btn' + (c.id === e.cat ? ' current' : ''), style: { '--c': c.color }, disabled: c.id === e.cat ? 'disabled' : false,
      title: `${c.pre}s antes / ${c.post}s después`,
      onclick: () => {
        commit();
        if (autoTitle) e.title = defaultTitle(c.id);
        e.cat = c.id;
        if (adjust.checked && isFinite(e.t)) {
          const dur = App.video && isFinite(App.video.duration) ? App.video.duration : Infinity;
          e.start = Math.max(0, e.t - (Number(c.pre) || 0));
          e.end = Math.min(dur, e.t + (Number(c.post) || 0));
          if (e.end <= e.start) e.end = e.start + 1;
        }
        closeModal();
        renderAll();
        toast(`Secuencia pasada a «${c.name}»${autoTitle ? ` · ahora se llama «${e.title}»` : ''}`, { label: 'Deshacer', fn: undo });
      },
    }, [c.name, el('span', { class: 'cnt', text: c.id === e.cat ? 'botón actual' : `${c.pre}s · ${c.post}s` })]))));
  }
  const body = el('div', {}, [
    el('p', { html: `«<b>${esc(labelOf(e))}</b>» está ahora en <b>${esc(old.name)}</b>. Elige el botón correcto:` }),
    grid,
    el('label', { class: 'inline', style: { marginTop: '14px' } }, [adjust, 'Ajustar el corte a los segundos antes/después del nuevo botón']),
    el('p', { class: 'hint', text: autoTitle ? 'Como su nombre es el automático, se renombrará con el nuevo botón.' : 'Su titular se mantiene (lo has escrito tú).' }),
  ]);
  openModal('Cambiar de botón', body, [{ label: 'Cancelar', onClick: () => closeModal() }], { width: '760px' });
}

function selectEvent(e) {
  App.selectedId = e ? e.id : null;
  $$('#eventList .row, #seqList .seq').forEach((r) => r.classList.toggle('sel', r.dataset.id === App.selectedId));
  refreshTimeline();
}

function playEvent(e) {
  playQueue([{ start: e.start, end: e.end, label: labelOf(e), eventId: e.id }], 'Clip');
}

async function deleteEvent(id) {
  commit();
  App.p.events = App.p.events.filter((e) => e.id !== id);
  for (const pl of App.p.playlists) pl.items = pl.items.filter((it) => it.eventId !== id);
  if (App.lastEventId === id) App.lastEventId = null;
  App.sel.delete(id);
  renderAll();
  toast('Evento eliminado', { label: 'Deshacer', fn: undo });
}

function editEvent(id) {
  const e = App.p.events.find((x) => x.id === id);
  if (!e) return;
  const w = JSON.parse(JSON.stringify(e));
  const catSel = el('select', {}, App.p.categories.map((c) => el('option', { value: c.id, text: c.name })));
  catSel.value = w.cat;
  const teamSeg = el('div', { class: 'seg' });
  const players = el('div', { class: 'chips' });
  const drawTeam = () => {
    teamSeg.innerHTML = '';
    for (const t of ['home', 'away']) teamSeg.append(el('button', { class: w.team === t ? 'on' : '', text: teamName(t), onclick: () => { w.team = t; drawTeam(); drawPlayers(); } }));
  };
  const drawPlayers = () => {
    players.innerHTML = '';
    const r = App.p.roster[w.team] || [];
    if (!r.length) players.append(el('span', { class: 'muted small', text: 'Sin jugadores (añádelos en ⚙ Configurar).' }));
    for (const pl of r) {
      const on = w.players.includes(pl.id);
      players.append(el('button', { class: on ? 'on' : '', text: playerLabel(pl.id), onclick: () => { w.players = on ? w.players.filter((x) => x !== pl.id) : [...w.players, pl.id]; drawPlayers(); } }));
    }
  };
  drawTeam(); drawPlayers();
  const timeInput = (key) => {
    const inp = el('input', { type: 'text', value: fmtTime(w[key], true), style: { width: '90px' } });
    inp.addEventListener('change', () => { const t = parseTime(inp.value); if (!isNaN(t)) w[key] = t; inp.value = fmtTime(w[key], true); });
    const now = el('button', { text: 'Ahora', title: 'Usar el tiempo actual del vídeo', onclick: () => { w[key] = App.video.currentTime; inp.value = fmtTime(w[key], true); } });
    return el('div', { style: { display: 'flex', gap: '6px' } }, [inp, now]);
  };
  const rateSeg = el('div', { class: 'seg' });
  const drawRate = () => {
    rateSeg.innerHTML = '';
    for (const [r, t] of [[1, '✔ Positiva'], [0, 'Sin valorar'], [-1, '✖ Negativa']]) rateSeg.append(el('button', { class: w.rating === r ? 'on' : '', text: t, onclick: () => { w.rating = r; drawRate(); } }));
  };
  drawRate();
  const notes = el('textarea', { placeholder: 'Notas para el informe o para la charla…' });
  notes.value = w.notes || '';
  const court = el('canvas', { class: 'court-pick', title: 'Haz clic para marcar dónde ocurre la acción' });
  const drawPick = () => {
    const r = court.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    court.width = r.width * dpr; court.height = r.height * dpr;
    const ctx = court.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = drawCourt(ctx, 0, 0, r.width, r.height);
    court._g = g;
    if (w.pos) {
      ctx.beginPath();
      ctx.arc(g.ox + w.pos.x * g.w, g.oy + w.pos.y * g.h, 8, 0, Math.PI * 2);
      ctx.fillStyle = (catById(catSel.value) || {}).color || '#ff0';
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
  };
  court.addEventListener('click', (ev) => {
    const r = court.getBoundingClientRect();
    const g = court._g;
    w.pos = { x: clamp((ev.clientX - r.left - g.ox) / g.w, 0, 1), y: clamp((ev.clientY - r.top - g.oy) / g.h, 0, 1) };
    drawPick();
  });
  const clearPos = el('button', { text: 'Quitar posición', onclick: () => { w.pos = null; drawPick(); } });

  const form = el('div', { class: 'form' }, [
    el('label', { text: 'Categoría' }), catSel,
    el('label', { text: 'Equipo' }), teamSeg,
    el('label', { text: 'Inicio' }), timeInput('start'),
    el('label', { text: 'Fin' }), timeInput('end'),
    el('label', { text: 'Jugadores' }), players,
    el('label', { text: 'Valoración' }), rateSeg,
    el('label', { text: 'Notas' }), notes,
    el('label', { text: 'Posición en pista' }), el('div', {}, [court, clearPos]),
  ]);
  openModal('Editar evento', form, [
    { label: '▶ Ver clip', onClick: () => { closeModal(); playEvent(e); } },
    { label: 'Cancelar', onClick: () => closeModal() },
    { label: 'Guardar', cls: 'accent', onClick: () => {
      w.cat = catSel.value;
      w.notes = notes.value.trim();
      if (w.end <= w.start) w.end = w.start + 1;
      commit();
      Object.assign(e, w);
      closeModal();
      renderAll();
    } },
  ], { width: '640px' });
  setTimeout(drawPick, 20);
}

// ================== Playlists ==================
function currentPlaylist() {
  let pl = App.p.playlists.find((x) => x.id === App.currentPlaylist);
  if (!pl) { pl = App.p.playlists[0]; App.currentPlaylist = pl ? pl.id : null; }
  return pl;
}

function renderPlaylists() {
  const pl = currentPlaylist();
  const opts = App.p.playlists.map((x) => `<option value="${x.id}">${esc(x.name)} (${x.items.length})</option>`).join('');
  $('#plSelect').innerHTML = opts;
  $('#selPlaylist').innerHTML = opts;
  if (pl) { $('#plSelect').value = pl.id; $('#selPlaylist').value = pl.id; }
  const box = $('#plItems');
  box.innerHTML = '';
  if (!pl) return;
  const items = pl.items.map((it) => App.p.events.find((e) => e.id === it.eventId)).filter(Boolean);
  const total = items.reduce((a, e) => a + (e.end - e.start), 0);
  $('#plInfo').textContent = `${items.length} clips · ${fmtTime(total)} de vídeo`;
  if (!items.length) { box.append(el('div', { class: 'empty-list', text: 'Playlist vacía. Añade clips desde la pestaña Eventos.' })); return; }
  items.forEach((e, i) => {
    const c = catById(e.cat) || { name: '?', color: '#888' };
    const row = el('div', { class: 'row', draggable: 'true', 'data-id': e.id, 'data-i': i, onclick: () => playEvent(e) }, [
      el('span', { class: 'muted', text: String(i + 1).padStart(2, '0') }),
      el('span', { class: 'cat-badge sm', style: { background: c.color, color: textOn(c.color) }, text: catAbbr(c), title: c.name }),
      el('div', { class: 'main' }, [
        el('div', { class: 'title', text: labelOf(e) }),
        el('div', { class: 'sub', text: `${c.name} · ${teamName(e.team)} · ${fmtTime(e.start)} · ${Math.round(e.end - e.start)}s` }),
      ]),
      el('div', { class: 'acts' }, [
        el('button', { text: '↑', title: 'Subir', onclick: (ev) => { ev.stopPropagation(); movePl(i, i - 1); } }),
        el('button', { text: '↓', title: 'Bajar', onclick: (ev) => { ev.stopPropagation(); movePl(i, i + 1); } }),
        el('button', { text: '✕', title: 'Quitar de la playlist', onclick: (ev) => { ev.stopPropagation(); commit(); pl.items.splice(i, 1); renderPlaylists(); } }),
      ]),
    ]);
    row.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/plain', String(i)); row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', (ev) => { ev.preventDefault(); row.classList.add('drop-before'); });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before'));
    row.addEventListener('drop', (ev) => {
      ev.preventDefault();
      row.classList.remove('drop-before');
      const from = Number(ev.dataTransfer.getData('text/plain'));
      movePl(from, from < i ? i - 1 : i, true);
    });
    box.append(row);
  });
}

function movePl(from, to) {
  const pl = currentPlaylist();
  if (to < 0 || to >= pl.items.length || from === to) { renderPlaylists(); return; }
  commit();
  const [it] = pl.items.splice(from, 1);
  pl.items.splice(to, 0, it);
  renderPlaylists();
}

function addToPlaylist(ids, plId) {
  const pl = App.p.playlists.find((x) => x.id === (plId || $('#selPlaylist').value)) || currentPlaylist();
  if (!pl) return;
  const nuevos = ids.filter((id) => !pl.items.some((it) => it.eventId === id));
  if (!nuevos.length) return toast('Esos clips ya están en la playlist');
  commit();
  pl.items.push(...nuevos.map((id) => ({ eventId: id })));
  renderPlaylists();
  toast(`${nuevos.length} clip(s) añadidos a «${pl.name}»`);
}

function queueFromPlaylist(pl) {
  return pl.items.map((it) => App.p.events.find((e) => e.id === it.eventId)).filter(Boolean)
    .map((e) => ({ start: e.start, end: e.end, label: labelOf(e), eventId: e.id }));
}

async function exportItems(items, mode, name, withDrawings) {
  if (!App.video.src) return toast('Carga primero el vídeo');
  if (!App.ffmpeg) return toast('No se ha encontrado ffmpeg: no se puede exportar vídeo.');
  if (!items.length) return toast('No hay clips para exportar');
  const W = App.video.videoWidth || 1280, H = App.video.videoHeight || 720;
  const payload = items.map((it) => ({
    start: it.start, end: it.end, label: it.label,
    annotations: withDrawings ? App.p.annotations.filter((a) => a.t >= it.start - 0.01 && a.t <= it.end + 0.01)
      .map((a) => ({ t: a.t, dur: a.dur, png: shapesToPng(a.shapes, W, H) })) : [],
  }));
  // Nombres repetidos dentro de lo que se exporta (clips sueltos = un archivo por nombre)
  if (mode === 'separate') {
    const d = duplicateNames(payload.map((p) => p.label));
    if (d.size) {
      const r = await Boards.choice(`⚠ Hay clips con el mismo nombre (${[...d].join(', ')}). Se pisarían al guardarse.`, [['fix', 'Cancelar'], ['auto', 'Numerar automáticamente']], 'Nombres repetidos');
      if (r !== 'auto') return;
      const seen = new Map();
      payload.forEach((p) => { const k = p.label.toLowerCase(); const c = (seen.get(k) || 0) + 1; seen.set(k, c); if (c > 1) p.label = `${p.label} (${c})`; });
    }
  }
  showProgress('Preparando exportación…');
  try {
    let out = await window.api.exportClips({ video: App.p.video, items: payload, mode, defaultName: name, policy: 'ask' });
    if (out && out.conflicts) {
      hideProgress();
      const list = out.conflicts.slice(0, 6).join(', ') + (out.conflicts.length > 6 ? '…' : '');
      const r = await Boards.choice(`⚠ En esa carpeta ya existen ${out.conflicts.length} archivo(s) con el mismo nombre: ${list}`, [['overwrite', 'Sobrescribir'], ['number', 'Guardar con número']], 'Archivos que ya existen');
      if (!r) return;
      showProgress('Preparando exportación…');
      out = await window.api.exportClips({ video: App.p.video, items: payload, mode, defaultName: name, policy: r, dir: out.dir });
    }
    hideProgress();
    if (!out) return;
    if (mode === 'separate') toast('Clips exportados', { label: 'Abrir carpeta', fn: () => window.api.openPath(out) });
    else toast('Vídeo exportado', { label: 'Llevar al montaje', fn: () => { Montage.addFiles([out]); setView('montage'); } });
  } catch (e) {
    hideProgress();
    toast('Error al exportar: ' + e.message.split('\n')[0]);
    console.error(e);
  }
}

// ================== Dibujo ==================
function contentRect() {
  const st = $('#stage').getBoundingClientRect();
  const v = App.video;
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9;
  const s = Math.min(st.width / vw, st.height / vh);
  const w = vw * s, h = vh * s;
  return { x: (st.width - w) / 2, y: (st.height - h) / 2, w, h };
}

function layoutOverlay() {
  const c = $('#overlay');
  const r = contentRect();
  const dpr = window.devicePixelRatio || 1;
  c.style.left = r.x + 'px';
  c.style.top = r.y + 'px';
  c.style.width = r.w + 'px';
  c.style.height = r.h + 'px';
  c.width = Math.max(1, Math.round(r.w * dpr));
  c.height = Math.max(1, Math.round(r.h * dpr));
  App.ov = { w: r.w, h: r.h, dpr };
  renderOverlay();
}

function visibleShapes() {
  if (App.drawing && App.drawHost === 'analysis') return App.current ? [...App.draft, App.current] : App.draft;
  if (App.activeAnn) return App.activeAnn.shapes;
  const v = App.video;
  if (v.src && v.paused) {
    const a = App.p.annotations.find((x) => Math.abs(x.t - v.currentTime) < 0.08);
    if (a) return a.shapes;
  }
  return [];
}

function renderOverlay() {
  const c = $('#overlay');
  if (!App.ov) return;
  const ctx = c.getContext('2d');
  ctx.setTransform(App.ov.dpr, 0, 0, App.ov.dpr, 0, 0);
  ctx.clearRect(0, 0, App.ov.w, App.ov.h);
  const shapes = visibleShapes();
  if (shapes.length) drawShapes(ctx, shapes, App.ov.w, App.ov.h);
  if (App.drawing && App.drawHost === 'analysis' && App.draft[App.drawSel]) drawSelection(ctx, App.draft[App.drawSel], App.ov.w, App.ov.h);
}

// ---------- Modo dibujo (sirve para Análisis y para Montaje) ----------
function drawEl() { return App.drawHost === 'montage' ? $('#mCanvas') : $('#overlay'); }
function drawRender() { if (App.drawHost === 'montage') Montage.draw(); else renderOverlay(); }

// Abre la barra de dibujo sobre el escenario indicado con las formas dadas
function startDrawUI(host, shapes, dur) {
  App.drawHost = host;
  App.draft = JSON.parse(JSON.stringify(shapes || []));
  App.current = null;
  App.drawSel = -1;
  App.drag = null;
  App.drawing = true;
  App.playerNum = 1 + App.draft.filter((s) => s.type === 'player').length;
  $('#drawDur').value = dur || 3;
  // Si ya hay dibujo, empezar con ✥ Seleccionar para poder moverlo y cambiarlo
  if (App.draft.length) { App.tool = 'select'; $$('#drawBar .tools button').forEach((x) => x.classList.toggle('active', x.dataset.tool === 'select')); }
  const bar = $('#drawBar');
  (host === 'montage' ? $('#mStage') : App.drawBarHome).append(bar);
  bar.classList.remove('hidden');
  $('#drawFrame').classList.toggle('hidden', host === 'montage');
  drawEl().classList.add('drawing');
  if (host === 'analysis') $('#cDraw').classList.add('accent'); else $('#mDraw').classList.add('accent');
  drawRender();
}

function enterDraw(ann) {
  const v = App.video;
  if (!v.src) return toast('Carga primero el vídeo');
  stopQueue();
  clearPause();
  v.pause();
  if (ann) { seek(ann.t); App.editingAnnId = ann.id; startDrawUI('analysis', ann.shapes, ann.dur); return; }
  const near = App.p.annotations.find((x) => Math.abs(x.t - v.currentTime) < 0.08);
  App.editingAnnId = near ? near.id : null;
  startDrawUI('analysis', near ? near.shapes : [], near ? near.dur : 3);
}

function exitDraw() {
  const host = App.drawHost;
  App.drawing = false;
  App.draft = [];
  App.current = null;
  App.editingAnnId = null;
  App.drawSel = -1;
  App.drag = null;
  App.montageDraw = null;
  $('#drawBar').classList.add('hidden');
  $('#overlay').classList.remove('drawing');
  $('#mCanvas').classList.remove('drawing');
  $('#cDraw').classList.remove('accent');
  $('#mDraw').classList.remove('accent');
  App.drawHost = 'analysis';
  App.drawBarHome.append($('#drawBar'));
  if (host === 'montage') Montage.draw(); else renderOverlay();
}

function saveDrawing() {
  if (App.drawHost === 'montage') return Montage.saveDrawing();
  if (!App.draft.length) {
    if (App.editingAnnId) { commit(); App.p.annotations = App.p.annotations.filter((a) => a.id !== App.editingAnnId); }
    exitDraw(); renderDrawings(); refreshTimeline();
    return;
  }
  commit();
  const dur = clamp(Number($('#drawDur').value) || 3, 0.5, 60);
  if (App.editingAnnId) {
    const a = App.p.annotations.find((x) => x.id === App.editingAnnId);
    if (a) { a.shapes = App.draft; a.dur = dur; }
  } else {
    App.p.annotations.push({ id: uid(), t: App.video.currentTime, dur, shapes: App.draft });
    App.p.annotations.sort((a, b) => a.t - b.t);
  }
  App.draft = [];
  exitDraw();
  renderDrawings();
  refreshTimeline();
  toast('Dibujo guardado. Al reproducir, el vídeo se parará aquí.');
}

function ovPoint(ev) {
  const r = ev.currentTarget.getBoundingClientRect();
  return [clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)];
}
function ovSize(ev) { const r = ev.currentTarget.getBoundingClientRect(); return { W: r.width, H: r.height }; }

async function ovDown(ev) {
  if (!App.drawing || ev.button !== 0) return;
  const [x, y] = ovPoint(ev);
  const { W, H } = ovSize(ev);
  const px = x * W, py = y * H;
  // Asas de la forma seleccionada: cambiar tamaño o extremos (con cualquier herramienta)
  const sel = App.draft[App.drawSel];
  if (sel) {
    const k = handleAt(sel, px, py, W, H);
    if (k) { App.drag = { mode: 'handle', k, s: sel, orig: JSON.parse(JSON.stringify(sel)), W, H }; ev.currentTarget.setPointerCapture(ev.pointerId); return; }
  }
  if (App.tool === 'select') {
    const i = shapeAt(App.draft, px, py, W, H);
    App.drawSel = i;
    if (i >= 0) { App.drag = { mode: 'move', s: App.draft[i], last: [x, y] }; ev.currentTarget.setPointerCapture(ev.pointerId); }
    drawRender();
    return;
  }
  const base = { color: App.color, w: App.width };
  if (App.tool === 'player') {
    App.draft.push({ type: 'player', x, y, label: String(App.playerNum++), ...base });
    App.drawSel = App.draft.length - 1;
    drawRender();
    return;
  }
  if (App.tool === 'text') {
    const t = await askText('Texto en el vídeo', '', 'Ej.: ¡Vigilar el segundo palo!');
    if (t) { App.draft.push({ type: 'text', x, y, text: t, size: 30, ...base }); App.drawSel = App.draft.length - 1; drawRender(); }
    return;
  }
  if (App.tool === 'cone') App.current = { type: 'cone', x, y, ax: x, ay: y, bx: x, by: y, tx: x, ty: y, ...base };
  else App.current = App.tool === 'pen' ? { type: 'pen', pts: [[x, y]], ...base } : { type: App.tool, x1: x, y1: y, x2: x, y2: y, ...base };
  ev.currentTarget.setPointerCapture(ev.pointerId);
}
function ovMove(ev) {
  if (!App.drawing) return;
  const [x, y] = ovPoint(ev);
  if (App.drag) {
    const d = App.drag;
    if (d.mode === 'move') { moveShape(d.s, x - d.last[0], y - d.last[1]); d.last = [x, y]; }
    else dragHandle(d.s, d.k, x, y, d.W, d.H, d.orig);
    drawRender();
    return;
  }
  if (!App.current) {
    // Cursor según lo que hay debajo
    const { W, H } = ovSize(ev);
    const sel = App.draft[App.drawSel];
    let cur = App.tool === 'select' ? 'default' : 'crosshair';
    if (sel && handleAt(sel, x * W, y * H, W, H)) cur = 'nwse-resize';
    else if (App.tool === 'select' && shapeAt(App.draft, x * W, y * H, W, H) >= 0) cur = 'move';
    ev.currentTarget.style.cursor = cur;
    return;
  }
  if (App.current.type === 'pen') App.current.pts.push([x, y]);
  else if (App.current.type === 'cone') { const { W, H } = ovSize(ev); Object.assign(App.current, { tx: x, ty: y }, coneFrom(App.current.x, App.current.y, x, y, W, H)); }
  else { App.current.x2 = x; App.current.y2 = y; }
  drawRender();
}
function ovUp() {
  if (App.drag) { App.drag = null; drawRender(); return; }
  const s = App.current;
  if (!s) return;
  App.current = null;
  if (s.type === 'cone') { delete s.tx; delete s.ty; }
  const big = s.type === 'pen' ? s.pts.length > 2 : s.type === 'cone' ? Math.hypot(s.ax - s.x, s.ay - s.y) > 0.02 : Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > 0.01;
  if (big) { App.draft.push(s); App.drawSel = App.draft.length - 1; }
  drawRender();
}
// Doble clic: editar el texto o el número del jugador
async function ovDbl(ev) {
  if (!App.drawing) return;
  const [x, y] = ovPoint(ev);
  const { W, H } = ovSize(ev);
  const i = shapeAt(App.draft, x * W, y * H, W, H);
  const s = App.draft[i];
  if (!s || (s.type !== 'text' && s.type !== 'player')) return;
  App.drawSel = i;
  const t = await askText(s.type === 'text' ? 'Editar texto' : 'Número o letra del jugador', s.type === 'text' ? s.text : s.label, '');
  if (t) { if (s.type === 'text') s.text = t; else s.label = t; }
  drawRender();
}
function deleteDrawSel() {
  if (!App.draft[App.drawSel]) return;
  App.draft.splice(App.drawSel, 1);
  App.drawSel = -1;
  drawRender();
}

function renderDrawings() {
  const box = $('#drawList');
  box.innerHTML = '';
  if (!App.p.annotations.length) { box.append(el('div', { class: 'empty-list', text: 'Sin dibujos guardados.' })); return; }
  for (const a of App.p.annotations) {
    const ev = App.p.events.find((e) => a.t >= e.start && a.t <= e.end);
    const c = ev ? catById(ev.cat) : null;
    box.append(el('div', { class: 'row', onclick: () => { exitDraw(); seek(a.t); } }, [
      el('span', { text: '✎', style: { color: '#ffeb3b' } }),
      el('div', { class: 'main' }, [
        el('div', { class: 'title', text: `${fmtTime(a.t)} · pausa ${a.dur}s` }),
        el('div', { class: 'sub', text: `${a.shapes.length} elemento(s)${c ? ' · dentro de ' + c.name : ''}` }),
      ]),
      el('div', { class: 'acts' }, [
        el('button', { text: '✎', title: 'Editar', onclick: (e) => { e.stopPropagation(); enterDraw(a); } }),
        el('button', { text: '🗑', title: 'Eliminar', onclick: (e) => { e.stopPropagation(); commit(); App.p.annotations = App.p.annotations.filter((x) => x.id !== a.id); renderDrawings(); refreshTimeline(); renderOverlay(); } }),
      ]),
    ]));
  }
}

async function exportFrame() {
  const v = App.video;
  if (!v.src) return toast('Carga primero el vídeo');
  if (!App.ffmpeg) return toast('No se ha encontrado ffmpeg.');
  const shapes = visibleShapes();
  const W = v.videoWidth || 1280, H = v.videoHeight || 720;
  try {
    const out = await window.api.exportFrame({ video: App.p.video, t: v.currentTime, png: shapes.length ? shapesToPng(shapes, W, H) : null, defaultName: `${App.p.name} ${fmtTime(v.currentTime).replace(/:/g, '-')}` });
    if (out) toast('Imagen guardada', { label: 'Ver', fn: () => window.api.openPath(out) });
  } catch (e) { toast('Error: ' + e.message.split('\n')[0]); }
}

// ================== Configuración ==================
function openConfig(tab = 'cats') {
  const w = JSON.parse(JSON.stringify({ categories: App.p.categories, roster: App.p.roster, teams: App.p.teams, meta: App.p.meta, name: App.p.name }));
  const body = el('div');
  const tabs = el('div', { class: 'subtabs' });
  const pane = el('div');
  body.append(tabs, pane);
  const tabDefs = [['cats', 'Botonera'], ['players', 'Jugadores'], ['match', 'Partido']];
  const show = (t) => {
    tab = t;
    tabs.innerHTML = '';
    for (const [k, l] of tabDefs) tabs.append(el('button', { class: k === t ? 'on' : '', text: l, onclick: () => show(k) }));
    pane.innerHTML = '';
    if (t === 'cats') pane.append(catsEditor());
    if (t === 'players') pane.append(rosterEditor());
    if (t === 'match') pane.append(matchEditor());
  };

  const catsEditor = () => {
    const tbl = el('table', { class: 'edit' });
    tbl.append(el('tr', {}, ['Nombre', 'Grupo', 'Color', 'Tecla', 'Antes (s)', 'Después (s)', ''].map((h) => el('th', { text: h }))));
    w.categories.forEach((c, i) => {
      const inp = (k, type = 'text', extra = {}) => {
        const x = el('input', { type, value: c[k], ...extra });
        x.addEventListener('input', () => { c[k] = type === 'number' ? Number(x.value) : (k === 'key' ? x.value.toUpperCase().slice(0, 1) : x.value); if (k === 'key') x.value = c.key; });
        return x;
      };
      tbl.append(el('tr', {}, [
        el('td', {}, inp('name')), el('td', {}, inp('group')), el('td', {}, inp('color', 'color')),
        el('td', {}, inp('key', 'text', { class: 'key', maxlength: '1' })), el('td', {}, inp('pre', 'number', { min: '0', max: '60' })), el('td', {}, inp('post', 'number', { min: '0', max: '120' })),
        el('td', {}, el('div', { style: { display: 'flex', gap: '2px' } }, [
          el('button', { text: '↑', onclick: () => { if (i) { [w.categories[i - 1], w.categories[i]] = [w.categories[i], w.categories[i - 1]]; show('cats'); } } }),
          el('button', { text: '🗑', onclick: () => {
            const n = App.p.events.filter((e) => e.cat === c.id).length;
            if (n && !window.confirm(`«${c.name}» tiene ${n} eventos que también se borrarán. ¿Seguir?`)) return;
            w.categories.splice(i, 1); show('cats');
          } }),
        ])),
      ]));
    });
    const add = el('button', { text: '+ Añadir botón', onclick: () => { w.categories.push({ id: uid(), name: 'Nueva acción', group: 'Otras', color: '#90a4ae', key: '', pre: 3, post: 5 }); show('cats'); } });
    const tools = el('div', { style: { display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' } }, [
      add,
      el('span', { class: 'grow' }),
      el('button', { text: 'Guardar como plantilla por defecto', onclick: () => { localStorage.setItem('sfa.template', JSON.stringify({ categories: w.categories, roster: w.roster, teams: w.teams })); toast('Plantilla guardada: se usará en los análisis nuevos'); } }),
      el('button', { text: 'Exportar plantilla', onclick: () => window.api.saveText({ defaultName: 'Plantilla Videydan.json', filters: [{ name: 'Plantilla', extensions: ['json'] }], content: JSON.stringify({ categories: w.categories, roster: w.roster, teams: w.teams }, null, 1) }) }),
      el('button', { text: 'Importar plantilla', onclick: async () => {
        const txt = await window.api.openText({ filters: [{ name: 'Plantilla', extensions: ['json'] }] });
        if (!txt) return;
        try { const t = JSON.parse(txt); if (t.categories) w.categories = t.categories.map((c) => ({ ...c, id: c.id || uid() })); if (t.roster) w.roster = t.roster; if (t.teams) w.teams = t.teams; show('cats'); } catch { toast('Archivo de plantilla no válido'); }
      } }),
      el('button', { text: 'Restaurar fútbol sala', onclick: () => { w.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() })); show('cats'); } }),
    ]);
    return el('div', {}, [tbl, tools, el('p', { class: 'hint', text: 'Antes/Después: segundos que se guardan alrededor del momento en que pulsas el botón. Las teclas deben ser únicas (letras o números).' })]);
  };

  const rosterEditor = () => {
    const box = el('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' } });
    for (const team of ['home', 'away']) {
      const list = w.roster[team] = w.roster[team] || [];
      const col = el('div');
      col.append(el('h4', { text: team === 'home' ? w.teams.home.name : (w.meta.rival || w.teams.away.name), style: { margin: '0 0 8px' } }));
      const tbl = el('table', { class: 'edit' });
      tbl.append(el('tr', {}, [el('th', { text: 'Dorsal' }), el('th', { text: 'Nombre' }), el('th')]));
      list.forEach((pl, i) => {
        const n = el('input', { type: 'text', value: pl.num || '', style: { width: '50px' } });
        n.addEventListener('input', () => { pl.num = n.value; });
        const nm = el('input', { type: 'text', value: pl.name });
        nm.addEventListener('input', () => { pl.name = nm.value; });
        tbl.append(el('tr', {}, [el('td', {}, n), el('td', {}, nm), el('td', {}, el('button', { text: '🗑', onclick: () => { list.splice(i, 1); show('players'); } }))]));
      });
      col.append(tbl);
      col.append(el('button', { text: '+ Jugador', style: { marginTop: '6px' }, onclick: () => { list.push({ id: uid(), num: String(list.length + 1), name: '' }); show('players'); } }));
      const paste = el('button', { text: 'Pegar lista', title: 'Una línea por jugador: «dorsal nombre»', style: { marginTop: '6px', marginLeft: '6px' }, onclick: async () => {
        const txt = await askTextArea('Pega la lista de jugadores', 'Una línea por jugador, por ejemplo:\n1 Iker\n7 Unai');
        if (!txt) { show('players'); return; }
        for (const line of txt.split(/\r?\n/)) {
          const m = /^\s*(\d+)?[\s.\-]*(.+?)\s*$/.exec(line);
          if (m && m[2]) list.push({ id: uid(), num: m[1] || '', name: m[2] });
        }
        show('players');
      } });
      col.append(paste);
      box.append(col);
    }
    return box;
  };

  const askTextArea = (title, ph) => new Promise((resolve) => {
    const prevBody = Array.from($('#modalBody').childNodes);
    const ta = el('textarea', { placeholder: ph, style: { minHeight: '180px' } });
    const wrap = el('div', {}, [el('p', { class: 'muted small', text: ph.split('\n')[0] }), ta,
      el('div', { style: { display: 'flex', gap: '6px', justifyContent: 'flex-end', marginTop: '8px' } }, [
        el('button', { text: 'Cancelar', onclick: () => { $('#modalBody').innerHTML = ''; $('#modalBody').append(...prevBody); resolve(null); } }),
        el('button', { class: 'accent', text: 'Añadir', onclick: () => { $('#modalBody').innerHTML = ''; $('#modalBody').append(...prevBody); resolve(ta.value); } }),
      ])]);
    $('#modalBody').innerHTML = '';
    $('#modalBody').append(wrap);
    ta.focus();
  });

  const matchEditor = () => {
    const f = (obj, k, type = 'text') => { const x = el('input', { type, value: obj[k] || '' }); x.addEventListener('input', () => { obj[k] = x.value; }); return x; };
    const sh = el('input', { type: 'text', value: w.meta.secondHalf != null ? fmtTime(w.meta.secondHalf) : '', placeholder: 'mm:ss' });
    sh.addEventListener('change', () => { const t = parseTime(sh.value); w.meta.secondHalf = sh.value.trim() && !isNaN(t) ? t : null; });
    return el('div', { class: 'form' }, [
      el('label', { text: 'Nombre del análisis' }), f(w, 'name'),
      el('label', { text: 'Mi equipo' }), el('div', { style: { display: 'flex', gap: '6px' } }, [f(w.teams.home, 'name'), f(w.teams.home, 'color', 'color')]),
      el('label', { text: 'Rival' }), el('div', { style: { display: 'flex', gap: '6px' } }, [f(w.meta, 'rival'), f(w.teams.away, 'color', 'color')]),
      el('label', { text: 'Competición' }), f(w.meta, 'competicion'),
      el('label', { text: 'Fecha' }), f(w.meta, 'fecha', 'date'),
      el('label', { text: 'Lugar' }), f(w.meta, 'lugar'),
      el('label', { text: 'Resultado' }), f(w.meta, 'resultado'),
      el('label', { text: 'Inicio 2ª parte' }), sh,
    ]);
  };

  show(tab);
  openModal('Configurar', body, [
    { label: 'Cancelar', onClick: () => closeModal() },
    { label: 'Aplicar', cls: 'accent', onClick: () => {
      const keys = w.categories.map((c) => c.key).filter(Boolean);
      if (new Set(keys).size !== keys.length) return toast('Hay teclas repetidas en la botonera');
      commit();
      const ids = new Set(w.categories.map((c) => c.id));
      App.p.events = App.p.events.filter((e) => ids.has(e.cat));
      for (const r of ['home', 'away']) w.roster[r] = (w.roster[r] || []).filter((p) => p.name.trim() || p.num);
      Object.assign(App.p, { categories: w.categories, roster: w.roster, teams: w.teams, meta: w.meta, name: w.name || App.p.name });
      closeModal();
      renderAll();
    } },
  ], { width: '880px' });
}

function showHelp() {
  const rows = [
    ['Espacio', 'Reproducir / pausa'], ['← / →', 'Retroceder / avanzar 3 s'], ['Shift + ← / →', 'Fotograma a fotograma'],
    ['↑ / ↓', 'Más / menos velocidad'], ['Tab', 'Cambiar equipo (Salburua / Rival)'], ['Teclas de la botonera', 'Etiquetar la acción'],
    ['D', 'Modo dibujo'], ['Esc', 'Salir del dibujo / cerrar'], ['F', 'Vídeo a pantalla completa'], ['Supr', 'Borrar el evento seleccionado'],
    ['Ctrl + Z / Ctrl + Y', 'Deshacer / rehacer'], ['Ctrl + N', 'Nuevo análisis'], ['Ctrl + S', 'Guardar'], ['Ctrl + Mayús + S', 'Guardar como…'], ['Ctrl + O', 'Abrir análisis'], ['F11', 'Pantalla completa'], ['Ctrl + rueda', 'Zoom en la línea de tiempo'],
  ];
  const t = el('table', { class: 'st' }, rows.map(([k, d]) => el('tr', {}, [el('td', {}, el('kbd', { text: k })), el('td', { text: d, style: { textAlign: 'left' } })])));
  const ver = el('p', { class: 'muted small', text: `Videydan 1.0 (compilación ${Updates.version || '—'})`, style: { marginTop: '12px' } });
  openModal(`${APP_NAME} · Atajos de teclado`, el('div', {}, [t, ver]), [
    { label: '⟳ Buscar actualizaciones', onClick: () => { closeModal(); Updates.check(); } },
    { label: 'Cerrar', cls: 'accent', onClick: closeModal },
  ], { width: '520px' });
}

// ================== Vistas ==================
function setView(v) {
  if (App.drawing) exitDraw();
  App.view = v;
  $$('.views button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $('#analysisView').classList.toggle('hidden', v !== 'analysis');
  $('#statsView').classList.toggle('hidden', v !== 'stats');
  $('#montageView').classList.toggle('hidden', v !== 'montage');
  $('#toolsView').classList.toggle('hidden', v !== 'tools');
  if (v !== 'analysis') { App.video.pause(); clearPause(); }
  if (v === 'stats') Stats.render(App.p);
  if (v === 'montage') Montage.show();
  else Montage.hide();
  if (v === 'analysis') setTimeout(layoutOverlay, 0);
}

function refreshTimeline() {
  App.tl.setData({ events: App.p.events, categories: App.p.categories, annotations: App.p.annotations, teams: App.p.teams, secondHalf: App.p.meta.secondHalf, selectedId: App.selectedId });
}

function renderAll() {
  renderTeams();
  renderTags();
  renderFilters();
  renderEvents();
  renderSeqs();
  renderPlaylists();
  renderDrawings();
  renderQuickBar();
  refreshTimeline();
  updateTitle();
  renderOverlay();
  if (App.view === 'stats') Stats.render(App.p);
  if (App.view === 'montage') { Montage.sel = null; Montage.render(); Montage.seek(Math.min(Montage.t, Montage.total())); }
}

// ================== Teclado ==================
function onKey(e) {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = ['input', 'textarea', 'select'].includes(tag) && e.target.type !== 'checkbox' && e.target.type !== 'range';
  if (e.key === 'Escape') {
    if (!$('#modal').classList.contains('hidden')) { closeModal(); return; }
    if (App.drawing) { exitDraw(); return; }
    if (document.body.classList.contains('fullstage')) { document.body.classList.remove('fullstage'); setTimeout(layoutOverlay, 50); return; }
    if (App.pending) { App.pending = null; renderTags(); return; }
    App.lastEventId = null; renderQuickBar();
    return;
  }
  if (modalOpen()) return;
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveProject(e.shiftKey); }
    else if (k === 'o') { e.preventDefault(); openProject(); }
    else if (k === 'z' && !typing) { e.preventDefault(); if (App.drawing) { App.draft.pop(); App.drawSel = -1; drawRender(); } else undo(); }
    else if (k === 'y' && !typing) { e.preventDefault(); redo(); }
    else if (k === 'd' && !typing && App.view === 'montage') { e.preventDefault(); Montage.duplicate(); }
    return;
  }
  if (typing) return;
  if (App.drawing && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteDrawSel(); return; }
  if (App.drawing && App.drawHost === 'montage') return;
  if (App.view === 'montage') { Montage.onKey(e); return; }
  if (App.view !== 'analysis') return;
  const v = App.video;
  switch (e.key) {
    case ' ': e.preventDefault(); togglePlay(); return;
    case 'ArrowLeft': e.preventDefault(); step(e.shiftKey ? -0.04 : -3); return;
    case 'ArrowRight': e.preventDefault(); step(e.shiftKey ? 0.04 : 3); return;
    case 'ArrowUp': case 'ArrowDown': {
      e.preventDefault();
      const s = $('#cSpeed');
      s.selectedIndex = clamp(s.selectedIndex + (e.key === 'ArrowUp' ? 1 : -1), 0, s.options.length - 1);
      v.playbackRate = Number(s.value);
      toast(`Velocidad ${s.value}×`, null, 900);
      return;
    }
    case 'Tab': e.preventDefault(); setTeam(App.team === 'home' ? 'away' : 'home'); return;
    case 'Delete': if (App.selectedId) deleteEvent(App.selectedId); return;
    default: break;
  }
  const key = e.key.toUpperCase();
  if (key === 'D' && !App.p.categories.some((c) => c.key === 'D')) { App.drawing ? exitDraw() : enterDraw(); return; }
  if (key === 'F' && !App.p.categories.some((c) => c.key === 'F')) { document.body.classList.toggle('fullstage'); setTimeout(layoutOverlay, 50); return; }
  if (App.drawing) return;
  const c = App.p.categories.find((x) => x.key && x.key.toUpperCase() === key);
  if (c) { e.preventDefault(); tag(c.id); }
}

// ================== Arranque ==================
function bind() {
  const v = App.video = $('#video');
  v.addEventListener('loadedmetadata', () => {
    App.loadingPath = null;
    $('#emptyStage').classList.add('hidden');
    App.tl.setDuration(v.duration);
    App.tl.setTime(0);
    layoutOverlay();
    updateTimeLabel();
  });
  v.addEventListener('error', onVideoError);
  v.addEventListener('play', updateTimeLabel);
  v.addEventListener('pause', () => { updateTimeLabel(); renderOverlay(); });
  v.addEventListener('seeked', renderOverlay);
  new ResizeObserver(layoutOverlay).observe($('#stage'));

  App.tl = new Timeline($('#timeline'), {
    onSeek: (t) => seek(t),
    onSelect: (e) => { selectEvent(e); playEvent(e); },
  });
  App.tl.onZoom = (z) => { $('#tlZoom').value = z; };
  $('#tlZoom').addEventListener('input', (e) => App.tl.setZoom(Number(e.target.value)));
  $('#tlFit').addEventListener('click', () => { App.tl.setZoom(1); $('#tlZoom').value = 1; });

  // Barra superior
  $('#btnNew').onclick = newAnalysis;
  $('#btnOpenProject').onclick = () => openProject();
  $('#btnSave').onclick = () => saveProject();
  $('#btnOpenVideo').onclick = pickVideo;
  $('#btnEmptyOpen').onclick = pickVideo;
  $('#btnEmptyProject').onclick = () => openProject();
  $('#btnTemplate').onclick = () => openConfig();
  $('#btnHelp').onclick = showHelp;
  $('#projectName').onclick = () => openConfig('match');
  $$('.views button').forEach((b) => { b.onclick = () => setView(b.dataset.view); });

  // Controles
  $('#cPlay').onclick = togglePlay;
  $('#cBack').onclick = () => step(-3);
  $('#cFwd').onclick = () => step(3);
  $('#cPrevFrame').onclick = () => step(-0.04);
  $('#cNextFrame').onclick = () => step(0.04);
  $('#cSpeed').onchange = (e) => { v.playbackRate = Number(e.target.value); };
  $('#cMute').onclick = () => { v.muted = !v.muted; $('#cMute').textContent = v.muted ? '🔇' : '🔊'; };
  $('#cDraw').onclick = () => (App.drawing ? exitDraw() : enterDraw());
  $('#cFrame').onclick = exportFrame;
  $('#cFull').onclick = () => { document.body.classList.toggle('fullstage'); setTimeout(layoutOverlay, 50); };
  v.addEventListener('click', togglePlay);

  // Pestañas
  $$('.tabs button').forEach((b) => {
    b.onclick = () => {
      $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
      $$('.tabpane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + b.dataset.tab));
    };
  });
  $$('.team-toggle button').forEach((b) => { b.onclick = () => setTeam(b.dataset.team); });
  $('#btnHalf').onclick = () => {
    if (!v.src) return;
    commit();
    App.p.meta.secondHalf = v.currentTime;
    refreshTimeline();
    toast(`2ª parte marcada en ${fmtTime(v.currentTime)}`);
  };
  $('#durMode').onchange = () => { App.pending = null; renderTags(); };

  // Eventos
  ['#fCat', '#fTeam', '#fPlayer', '#fRating'].forEach((s) => { $(s).onchange = renderEvents; });
  $('#fText').oninput = renderEvents;
  $('#selAll').onchange = (e) => { const evs = filteredEvents(); App.sel = e.target.checked ? new Set(evs.map((x) => x.id)) : new Set(); renderEvents(); };
  $('#btnAddSel').onclick = () => {
    const ids = filteredEvents().filter((e) => App.sel.has(e.id)).map((e) => e.id);
    if (!ids.length) return toast('Marca primero algún evento (casilla de la izquierda)');
    addToPlaylist(ids);
  };
  $('#btnPlaySel').onclick = () => {
    const evs = filteredEvents();
    playQueue(evs.map((e) => ({ start: e.start, end: e.end, label: `${catById(e.cat).name} · ${teamName(e.team)}`, eventId: e.id })), 'Filtrados');
  };

  // Playlists
  $('#plSelect').onchange = (e) => { App.currentPlaylist = e.target.value; renderPlaylists(); };
  $('#selPlaylist').onchange = (e) => { App.currentPlaylist = e.target.value; renderPlaylists(); };
  $('#plNew').onclick = async () => {
    const n = await askText('Nueva playlist', '', 'Ej.: Errores en defensa');
    if (!n) return;
    commit();
    const pl = { id: uid(), name: n, items: [] };
    App.p.playlists.push(pl);
    App.currentPlaylist = pl.id;
    renderPlaylists();
  };
  $('#plRename').onclick = async () => {
    const pl = currentPlaylist(); if (!pl) return;
    const n = await askText('Renombrar playlist', pl.name);
    if (!n) return;
    commit(); pl.name = n; renderPlaylists();
  };
  $('#plDelete').onclick = async () => {
    const pl = currentPlaylist(); if (!pl) return;
    if (!(await confirmBox('Eliminar playlist', `¿Eliminar «${pl.name}»? Los eventos no se borran.`, 'Eliminar', true))) return;
    commit();
    App.p.playlists = App.p.playlists.filter((x) => x !== pl);
    if (!App.p.playlists.length) App.p.playlists.push({ id: uid(), name: 'Playlist', items: [] });
    App.currentPlaylist = null;
    renderPlaylists();
  };
  $('#plPlay').onclick = () => { const pl = currentPlaylist(); if (pl) playQueue(queueFromPlaylist(pl), pl.name, $('#plDrawings').checked); };
  $('#plExport').onclick = () => { const pl = currentPlaylist(); if (pl) exportItems(queueFromPlaylist(pl), 'single', `${App.p.name} - ${pl.name}`, $('#plDrawings').checked); };
  $('#plExportSep').onclick = () => { const pl = currentPlaylist(); if (pl) exportItems(queueFromPlaylist(pl), 'separate', pl.name, $('#plDrawings').checked); };

  // Dibujo
  App.drawBarHome = $('#drawBar').parentElement;
  App.drawHost = 'analysis';
  App.drawSel = -1;
  for (const ov of [$('#overlay'), $('#mCanvas')]) {
    ov.addEventListener('pointerdown', ovDown);
    ov.addEventListener('pointermove', ovMove);
    ov.addEventListener('pointerup', ovUp);
    ov.addEventListener('dblclick', ovDbl);
  }
  $$('#drawBar .tools button').forEach((b) => { b.onclick = () => { App.tool = b.dataset.tool; $$('#drawBar .tools button').forEach((x) => x.classList.toggle('active', x === b)); }; });
  $$('#drawBar .colors button').forEach((b) => { b.onclick = () => { App.color = b.dataset.color; $$('#drawBar .colors button').forEach((x) => x.classList.toggle('active', x === b)); const s = App.draft[App.drawSel]; if (s) { s.color = App.color; drawRender(); } }; });
  $('#drawWidth').onchange = (e) => { App.width = Number(e.target.value); const s = App.draft[App.drawSel]; if (s) { s.w = App.width; drawRender(); } };
  $('#drawUndo').onclick = () => { App.draft.pop(); App.drawSel = -1; drawRender(); };
  $('#drawDelSel').onclick = deleteDrawSel;
  $('#drawClear').onclick = () => { App.draft = []; App.drawSel = -1; App.playerNum = 1; drawRender(); };
  $('#drawSave').onclick = saveDrawing;
  $('#drawFrame').onclick = exportFrame;
  $('#drawExit').onclick = exitDraw;
  $('#btnNewDrawing').onclick = () => enterDraw();

  // Estadísticas
  $('#sPeriod').onchange = (e) => { Stats.period = e.target.value; Stats.render(App.p); };
  $('#sCsv').onclick = () => window.api.saveText({ defaultName: `${App.p.name} - eventos.csv`, filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }], content: Stats.csv(App.p) }).then((p) => p && toast('CSV guardado'));
  $('#sJson').onclick = () => window.api.saveText({ defaultName: `${App.p.name} - datos.json`, filters: [{ name: 'JSON', extensions: ['json'] }], content: JSON.stringify({ ...App.p, resumen: Stats.compute(App.p).byCat.map((r) => ({ categoria: r.cat.name, nosotros: r.home, rival: r.away, positivas: r.pct })) }, null, 1) }).then((p) => p && toast('Datos guardados'));
  $('#sPdf').onclick = async () => {
    try {
      const out = await window.api.exportPdf({ html: Stats.reportHtml(App.p), defaultName: `Informe ${App.p.name}` });
      if (out) toast('Informe PDF guardado', { label: 'Abrir', fn: () => window.api.openPath(out) });
    } catch (e) { toast('Error al crear el PDF: ' + e.message); }
  };

  // Modal
  $('#modalClose').onclick = closeModal;
  $('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });

  document.addEventListener('keydown', onKey);
  window.api.onProgress((d) => {
    $('#progressLabel').textContent = d.label;
    $('#progressBar').style.width = Math.round((d.value || 0) * 100) + '%';
  });
  window.api.onSaveAndClose(async () => { if (await saveProject()) window.api.forceClose(); });

  // Copia de seguridad automática
  setInterval(() => {
    if (App.dirty) try { localStorage.setItem('sfa.recovery', JSON.stringify({ data: App.p, path: App.path, at: Date.now() })); } catch { /* nada */ }
  }, 30000);
}

function bindSeqs() {
  $('#seqSearch').oninput = renderSeqs;
  $('#seqOrder').onchange = renderSeqs;
  $('#seqAll').onchange = (e) => { App.sel = e.target.checked ? new Set(App.p.events.map((x) => x.id)) : new Set(); renderSeqs(); renderEvents(); };
  $('#seqToPl').onclick = () => {
    const ids = App.p.events.filter((e) => App.sel.has(e.id)).sort((a, b) => a.start - b.start).map((e) => e.id);
    if (!ids.length) return toast('Marca primero alguna secuencia (casilla de la izquierda)');
    addToPlaylist(ids, (currentPlaylist() || {}).id);
  };
  $('#seqExport').onclick = async () => {
    const { list, all } = markedOrAll();
    if (!list.length) return toast('Todavía no hay secuencias');
    const mode = await Boards.choice(`${all ? `No hay ninguna marcada: se exportarán TODAS (${list.length}).` : `Se exportarán ${list.length} secuencia(s) marcadas.`} ¿Cómo?`,
      [['single', 'Un solo vídeo seguido'], ['separate', 'Un archivo por secuencia (con su nombre)']], 'Exportar secuencias');
    if (mode) exportSequences(list, mode);
  };
  $('#seqToMontage').onclick = () => Montage.autoCompile();
}

// ================== Paneles redimensionables ==================
function initSplitters() {
  const root = document.documentElement;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('vyd.sizes') || '{}'); } catch { saved = {}; }
  const persist = () => { try { localStorage.setItem('vyd.sizes', JSON.stringify(saved)); } catch { /* nada */ } };
  delete saved['--tag-scale'];
  for (const [k, v] of Object.entries(saved)) root.style.setProperty(k, v + 'px');

  const afterResize = () => { layoutOverlay(); if (App.view === 'montage') { Montage.layoutCanvas(); Montage.draw(); Montage.renderTimeline(); } };
  $$('.splitter').forEach((sp) => {
    const v = sp.dataset.var, side = sp.dataset.side;
    const min = Number(sp.dataset.min || 100), max = Number(sp.dataset.max || 3000);
    sp.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const box = sp.parentElement.getBoundingClientRect();
      const rows = side === 'bottom' || side === 'top';
      sp.classList.add('active');
      document.body.classList.add('resizing');
      if (rows) document.body.classList.add('rows');
      const mv = (ev) => {
        let size;
        if (side === 'right') size = box.right - ev.clientX - 3;
        else if (side === 'left') size = ev.clientX - box.left - 3;
        else if (side === 'bottom') size = box.bottom - ev.clientY - 3;
        else size = ev.clientY - box.top - 3;
        const lim = rows ? box.height - 140 : box.width - 320;
        size = Math.round(clamp(size, min, Math.max(min, Math.min(max, lim))));
        root.style.setProperty(v, size + 'px');
        saved[v] = size;
        if (App.view === 'montage') { Montage.layoutCanvas(); Montage.draw(); }
      };
      const up = () => {
        window.removeEventListener('mousemove', mv);
        window.removeEventListener('mouseup', up);
        sp.classList.remove('active');
        document.body.classList.remove('resizing', 'rows');
        persist();
        afterResize();
      };
      window.addEventListener('mousemove', mv);
      window.addEventListener('mouseup', up);
    });
    sp.addEventListener('dblclick', () => { root.style.removeProperty(v); delete saved[v]; persist(); setTimeout(afterResize, 0); });
  });
}

async function start() {
  bind();
  initSplitters();
  Boards.init();
  bindSeqs();
  Montage.init();
  Tools.init();
  Updates.init();
  renderAll();
  requestAnimationFrame(frameLoop);
  App.ffmpeg = await window.api.ffmpegCheck();
  if (!App.ffmpeg) toast('Aviso: no se encuentra ffmpeg. Podrás analizar, pero no exportar vídeo.', null, 8000);
  let rec = null;
  try { rec = JSON.parse(localStorage.getItem('sfa.recovery') || 'null'); } catch { rec = null; }
  if (rec && rec.data && (rec.data.events || []).length) {
    const ok = await confirmBox('Recuperar análisis', `Hay un análisis sin guardar de ${new Date(rec.at).toLocaleString('es-ES')} («${rec.data.name}», ${rec.data.events.length} eventos). ¿Recuperarlo?`, 'Recuperar');
    if (ok) { await loadProjectData(rec.data, rec.path); markDirty(); }
    else localStorage.removeItem('sfa.recovery');
  }
}

window.addEventListener('DOMContentLoaded', start);
