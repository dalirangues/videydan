// Videydan 1.0 — proceso principal (Electron)
const { app, BrowserWindow, ipcMain, dialog, shell, session, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

let win = null;
let dirty = false;
let forceClose = false;

const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'mts', 'm2ts', 'wmv', 'mpg', 'mpeg', '3gp'];
const PROJECT_EXT = 'sfa';

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1150,
    minHeight: 700,
    backgroundColor: '#0e1116',
    title: 'Videydan 1.0',
    icon: path.join(__dirname, 'renderer', 'img', 'logo.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });

  win.on('close', (e) => {
    if (forceClose || !dirty) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Guardar', 'No guardar', 'Cancelar'],
      defaultId: 0,
      cancelId: 2,
      title: 'Cambios sin guardar',
      message: 'El análisis tiene cambios sin guardar.',
      detail: '¿Quieres guardarlos antes de salir?',
    });
    if (choice === 0) win.webContents.send('save-and-close');
    else if (choice === 1) { forceClose = true; win.close(); }
  });
}

const IS_MAC = process.platform === 'darwin';

app.whenReady().then(() => {
  // En Mac hace falta el menú de la app para que funcionen Cmd+C / Cmd+V / Cmd+Q
  // En Windows/Linux el menú lo dibuja la propia app (barra «Archivo, Edición…»)
  if (!IS_MAC) Menu.setApplicationMenu(null);
  if (IS_MAC) Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  createWindow();
  // Buscar actualizaciones al arrancar (solo en la versión instalada)
  if (app.isPackaged) setTimeout(() => checkUpdates(false), 6000);
});

// ---------- Actualizaciones (GitHub Releases) ----------
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch { autoUpdater = null; }
let updateInfo = null;
const sendUpdate = (d) => { if (win && !win.isDestroyed()) win.webContents.send('update-status', d); };
// En Mac, sin firma de Apple, no se puede instalar sola: se avisa y se descarga desde la web
const UPDATE_MANUAL = IS_MAC;
function releasesPage() {
  try {
    const pub = (require('./package.json').build.publish || [])[0];
    return `https://github.com/${pub.owner}/${pub.repo}/releases/latest`;
  } catch { return null; }
}
if (autoUpdater) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (i) => { updateInfo = i; sendUpdate({ state: 'available', version: i.version, current: app.getVersion(), manual: UPDATE_MANUAL, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes.replace(/<[^>]+>/g, '').slice(0, 600) : '' }); });
  autoUpdater.on('update-not-available', () => sendUpdate({ state: 'none', current: app.getVersion() }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ state: 'downloading', percent: p.percent || 0 }));
  autoUpdater.on('update-downloaded', (i) => sendUpdate({ state: 'downloaded', version: i.version }));
  autoUpdater.on('error', (e) => sendUpdate({ state: 'error', message: String(e && e.message || e).split('\n')[0] }));
}
async function checkUpdates(manual) {
  if (!autoUpdater || !app.isPackaged) { if (manual) sendUpdate({ state: 'dev', current: app.getVersion() }); return; }
  try { await autoUpdater.checkForUpdates(); } catch (e) { if (manual) sendUpdate({ state: 'error', message: String(e.message || e).split('\n')[0] }); }
}
ipcMain.handle('app-version', () => { try { return require('./package.json').version; } catch { return app.getVersion(); } });
ipcMain.handle('update-check', () => checkUpdates(true));
ipcMain.handle('update-download', async () => {
  if (UPDATE_MANUAL) { const u = releasesPage(); if (u) shell.openExternal(u); return 'manual'; }
  await autoUpdater.downloadUpdate();
  return 'ok';
});
ipcMain.handle('update-install', () => { forceClose = true; setImmediate(() => autoUpdater.quitAndInstall(false, true)); });
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });

// ---------- utilidades ----------
function run(cmd, args, onLine) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = spawn(cmd, args, { windowsHide: true }); } catch (e) { return reject(e); }
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d.toString(); });
    p.stderr.on('data', (d) => {
      const s = d.toString();
      err += s;
      if (err.length > 40000) err = err.slice(-20000);
      if (onLine) onLine(s);
    });
    p.on('error', (e) => reject(new Error(`No se pudo ejecutar ${cmd}: ${e.message}`)));
    p.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} terminó con error (${code})\n${err.slice(-1500)}`));
    });
  });
}

// Programas auxiliares: se usan los que vienen dentro del instalador (carpeta bin) y, si no, los del sistema
// Instalado: <recursos>/bin · En desarrollo: bin/win o bin/mac
const BIN = app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, 'bin', process.platform === 'win32' ? 'win' : 'mac');
function binPath(name) {
  const p = path.join(BIN, process.platform === 'win32' ? `${name}.exe` : name);
  if (fs.existsSync(p)) return p;
  // Mac: si no viene incluido, probar las rutas típicas de Homebrew (las apps abiertas desde el Finder no ven el PATH)
  if (IS_MAC) for (const d of ['/opt/homebrew/bin', '/usr/local/bin']) if (fs.existsSync(path.join(d, name))) return path.join(d, name);
  return name;
}
const FFMPEG = binPath('ffmpeg');
const YTDLP = binPath('yt-dlp');

// Lee duración, tamaño, fps y si hay audio usando solo ffmpeg (sin ffprobe)
function probe(file) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = spawn(FFMPEG, ['-hide_banner', '-i', file], { windowsHide: true }); } catch (e) { return reject(e); }
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.on('error', (e) => reject(new Error(`No se pudo ejecutar ffmpeg: ${e.message}`)));
    p.on('close', () => {
      const dm = /Duration: (\d+):(\d+):([\d.]+)/.exec(err);
      const vline = err.split(/\r?\n/).find((l) => /Stream #.*Video:/.test(l)) || '';
      if (!dm && !vline) return reject(new Error('No se reconoce el archivo de vídeo'));
      const size = /, (\d{2,5})x(\d{2,5})/.exec(vline);
      const fpsm = /, ([\d.]+) fps/.exec(vline) || /, ([\d.]+) tbr/.exec(vline);
      const codec = /Video: (\w+)/.exec(vline);
      resolve({
        hasAudio: /Stream #.*Audio:/.test(err),
        width: size ? Number(size[1]) : 1280,
        height: size ? Number(size[2]) : 720,
        fps: Math.min(60, Math.max(10, Math.round(fpsm ? Number(fpsm[1]) : 25))),
        codec: codec ? codec[1] : '',
        duration: dm ? Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3]) : 0,
      });
    });
  });
}

function even(n) { n = Math.round(n); return n % 2 ? n - 1 : n; }

function outSize(w, h) {
  let W = w, H = h;
  if (W > 1920) { H = (H * 1920) / W; W = 1920; }
  return { W: even(W), H: even(H) };
}

function progress(data) { if (win) win.webContents.send('task-progress', data); }

function writeDataUrl(dataUrl, file) {
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
}

function concatLine(p) { return `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`; }

// Construye los segmentos (trozos de vídeo + pausas con dibujo) de un clip
async function renderClip(ctx, item, prefix) {
  const { video, info, W, H, fps, tmp } = ctx;
  const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p`;
  const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '128k'];
  const segs = [];
  const anns = (item.annotations || []).filter((a) => a.t > item.start - 0.01 && a.t < item.end + 0.01).sort((a, b) => a.t - b.t);
  let cursor = item.start;
  let n = 0;

  const videoSeg = async (s, e) => {
    if (e - s < 0.05) return;
    const out = path.join(tmp, `${prefix}_${n++}.mp4`);
    const args = ['-y', '-ss', s.toFixed(3), '-i', video];
    if (!info.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    args.push('-t', (e - s).toFixed(3), '-vf', vf, '-map', '0:v:0', '-map', info.hasAudio ? '0:a:0' : '1:a:0', ...enc, out);
    await run(FFMPEG, args);
    segs.push(out);
  };

  const stillSeg = async (a) => {
    const frame = path.join(tmp, `${prefix}_${n}_f.png`);
    const ovl = path.join(tmp, `${prefix}_${n}_o.png`);
    const out = path.join(tmp, `${prefix}_${n++}.mp4`);
    await run(FFMPEG, ['-y', '-ss', Math.max(0, a.t).toFixed(3), '-i', video, '-frames:v', '1',
      '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1`, frame]);
    writeDataUrl(a.png, ovl);
    await run(FFMPEG, ['-y', '-loop', '1', '-framerate', String(fps), '-i', frame,
      '-loop', '1', '-framerate', String(fps), '-i', ovl,
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-filter_complex', `[1:v]scale=${W}:${H}[o];[0:v][o]overlay=0:0,fps=${fps},format=yuv420p[v]`,
      '-map', '[v]', '-map', '2:a', '-t', String(Math.max(0.5, a.dur || 3)), ...enc, out]);
    segs.push(out);
  };

  for (const a of anns) {
    await videoSeg(cursor, a.t);
    if (a.png) await stillSeg(a);
    cursor = Math.max(cursor, a.t);
  }
  await videoSeg(cursor, item.end);
  return segs;
}

async function concat(ctx, segs, outFile) {
  const list = path.join(ctx.tmp, `list_${Date.now()}_${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(list, segs.map(concatLine).join('\n'), 'utf8');
  await run(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', outFile]);
}

function safeName(s) { return String(s || 'clip').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80) || 'clip'; }

// ---------- IPC ----------
ipcMain.on('set-dirty', (_e, v) => { dirty = !!v; });
ipcMain.on('force-close', () => { forceClose = true; if (win) win.close(); });
ipcMain.on('set-title', (_e, t) => { if (win) win.setTitle(t); });

ipcMain.handle('path-to-url', (_e, p) => pathToFileURL(p).href);
ipcMain.handle('file-exists', (_e, p) => { try { return fs.existsSync(p); } catch { return false; } });

ipcMain.handle('open-video', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Abrir vídeo del partido',
    properties: ['openFile'],
    filters: [{ name: 'Vídeo', extensions: VIDEO_EXT }, { name: 'Todos', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  return { path: p, url: pathToFileURL(p).href };
});

ipcMain.handle('open-project', async (_e, givenPath) => {
  let p = givenPath;
  if (!p) {
    const r = await dialog.showOpenDialog(win, {
      title: 'Abrir análisis',
      properties: ['openFile'],
      filters: [{ name: 'Análisis Videydan', extensions: [PROJECT_EXT, 'json'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    p = r.filePaths[0];
  }
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  addRecent(p, data && data.name);
  return { path: p, data };
});

ipcMain.handle('save-project', async (_e, { filePath, data, suggested }) => {
  let p = filePath;
  if (!p) {
    const r = await dialog.showSaveDialog(win, {
      title: 'Guardar análisis',
      defaultPath: `${safeName(suggested || 'Analisis')}.${PROJECT_EXT}`,
      filters: [{ name: 'Análisis Videydan', extensions: [PROJECT_EXT] }],
    });
    if (r.canceled || !r.filePath) return null;
    p = r.filePath;
  }
  fs.writeFileSync(p, JSON.stringify(data, null, 1), 'utf8');
  addRecent(p, data && data.name);
  return p;
});

// ---------- Proyectos recientes ----------
const RECENT_FILE = () => path.join(app.getPath('userData'), 'recientes.json');
const RECENT_MAX = 12;
function readRecent() {
  try { const r = JSON.parse(fs.readFileSync(RECENT_FILE(), 'utf8')); return Array.isArray(r) ? r : []; } catch { return []; }
}
function writeRecent(list) {
  try { fs.writeFileSync(RECENT_FILE(), JSON.stringify(list.slice(0, RECENT_MAX), null, 1), 'utf8'); } catch { /* nada */ }
}
function addRecent(p, name) {
  const key = path.resolve(p).toLowerCase();
  const list = readRecent().filter((r) => path.resolve(r.path).toLowerCase() !== key);
  list.unshift({ path: p, name: name || path.basename(p, path.extname(p)), at: Date.now() });
  writeRecent(list);
  try { app.addRecentDocument(p); } catch { /* nada */ }
}
ipcMain.handle('recent-list', () => readRecent().map((r) => ({ ...r, exists: fs.existsSync(r.path) })));
ipcMain.handle('recent-remove', (_e, p) => { writeRecent(readRecent().filter((r) => r.path !== p)); return true; });
ipcMain.handle('recent-clear', () => { writeRecent([]); try { app.clearRecentDocuments(); } catch { /* nada */ } return true; });

// ---------- Acciones de ventana (menú superior) ----------
ipcMain.handle('win-action', (_e, a) => {
  if (!win) return;
  const wc = win.webContents;
  if (a === 'quit') win.close();
  else if (a === 'fullscreen') win.setFullScreen(!win.isFullScreen());
  else if (a === 'zoom-in') wc.setZoomLevel(Math.min(3, wc.getZoomLevel() + 0.5));
  else if (a === 'zoom-out') wc.setZoomLevel(Math.max(-3, wc.getZoomLevel() - 0.5));
  else if (a === 'zoom-reset') wc.setZoomLevel(0);
  else if (a === 'devtools') wc.toggleDevTools();
});

ipcMain.handle('save-text', async (_e, { defaultName, filters, content }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, content, 'utf8');
  return r.filePath;
});

ipcMain.handle('open-text', async (_e, { filters }) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});

// Elegir una imagen (escudo, fondo…) y devolverla como data URL
ipcMain.handle('read-image', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Elegir imagen', properties: ['openFile'], filters: [{ name: 'Imagen', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  const ext = path.extname(p).slice(1).toLowerCase();
  const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' }[ext] || 'application/octet-stream';
  return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
});

ipcMain.handle('ffmpeg-check', async () => {
  try { await run(FFMPEG, ['-version']); return true; } catch { return false; }
});

ipcMain.handle('probe', async (_e, file) => probe(file));

ipcMain.handle('export-clips', async (_e, { video, items, mode, defaultName, policy, dir }) => {
  let outFile = null;
  let outDir = null;
  const names = [];
  if (mode === 'separate') {
    if (dir) outDir = dir;
    else {
      const r = await dialog.showOpenDialog(win, { title: 'Carpeta donde guardar los clips', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      outDir = r.filePaths[0];
    }
    for (const it of items) names.push(path.join(outDir, `${safeName(it.label)}.mp4`));
    const conflicts = names.filter((p) => fs.existsSync(p)).map((p) => path.basename(p));
    if (policy === 'ask' && conflicts.length) return { conflicts, dir: outDir };
    if (policy === 'number') for (let i = 0; i < names.length; i++) names[i] = uniquePath(names[i]);
  } else {
    const r = await dialog.showSaveDialog(win, {
      title: 'Exportar vídeo',
      defaultPath: `${safeName(defaultName || 'Playlist')}.mp4`,
      filters: [{ name: 'Vídeo MP4', extensions: ['mp4'] }],
    });
    if (r.canceled || !r.filePath) return null;
    outFile = r.filePath;
  }

  const info = await probe(video);
  const { W, H } = outSize(info.width, info.height);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfa-'));
  const ctx = { video, info, W, H, fps: info.fps, tmp };
  try {
    const all = [];
    for (let i = 0; i < items.length; i++) {
      progress({ label: `Procesando clip ${i + 1} de ${items.length}`, value: i / items.length });
      const segs = await renderClip(ctx, items[i], `c${i}`);
      if (mode === 'separate') {
        if (segs.length) await concat(ctx, segs, names[i]);
      } else all.push(...segs);
    }
    if (mode !== 'separate') {
      progress({ label: 'Uniendo clips…', value: 0.98 });
      if (!all.length) throw new Error('No hay contenido para exportar.');
      await concat(ctx, all, outFile);
    }
    progress({ label: 'Terminado', value: 1 });
    return outFile || outDir;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  }
});

ipcMain.handle('export-frame', async (_e, { video, t, png, defaultName }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Guardar fotograma',
    defaultPath: `${safeName(defaultName || 'Fotograma')}.png`,
    filters: [{ name: 'Imagen PNG', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const info = await probe(video);
  const { W, H } = outSize(info.width, info.height);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfa-'));
  try {
    const frame = path.join(tmp, 'f.png');
    await run(FFMPEG, ['-y', '-ss', Math.max(0, t).toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${W}:${H},setsar=1`, frame]);
    if (png) {
      const ovl = path.join(tmp, 'o.png');
      writeDataUrl(png, ovl);
      await run(FFMPEG, ['-y', '-i', frame, '-i', ovl, '-filter_complex', `[1:v]scale=${W}:${H}[o];[0:v][o]overlay=0:0`, '-frames:v', '1', r.filePath]);
    } else fs.copyFileSync(frame, r.filePath);
    return r.filePath;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  }
});

ipcMain.handle('convert-video', async (_e, file) => {
  const info = await probe(file);
  const ext = path.extname(file);
  const out = file.slice(0, file.length - ext.length) + '_compatible.mp4';
  const total = info.duration || 1;
  await run(FFMPEG, ['-y', '-i', file, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], (s) => {
    const m = /time=(\d+):(\d+):([\d.]+)/.exec(s);
    if (m) {
      const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      progress({ label: 'Convirtiendo vídeo…', value: Math.min(0.99, sec / total) });
    }
  });
  progress({ label: 'Terminado', value: 1 });
  return { path: out, url: pathToFileURL(out).href };
});

ipcMain.handle('export-pdf', async (_e, { html, defaultName }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Guardar informe PDF',
    defaultPath: `${safeName(defaultName || 'Informe')}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const tmp = path.join(os.tmpdir(), `sfa-informe-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', landscape: false });
    fs.writeFileSync(r.filePath, pdf);
    return r.filePath;
  } finally {
    w.destroy();
    try { fs.unlinkSync(tmp); } catch { /* nada */ }
  }
});

ipcMain.handle('open-videos', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Importar clips al montaje',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Vídeo', extensions: VIDEO_EXT }, { name: 'Todos', extensions: ['*'] }],
  });
  if (r.canceled) return [];
  return r.filePaths;
});

// Montaje: clips recortados + titulares + rótulos superpuestos + fundidos
ipcMain.handle('export-montage', async (_e, { segments, W, H, fps, defaultName }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Exportar montaje',
    defaultPath: `${safeName(defaultName || 'Montaje')}.mp4`,
    filters: [{ name: 'Vídeo MP4', extensions: ['mp4'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vyd-'));
  const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '160k'];
  const probes = new Map();
  try {
    const outs = [];
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      progress({ label: `Montando parte ${i + 1} de ${segments.length}`, value: i / segments.length });
      const out = path.join(tmp, `s${i}.mp4`);
      const dur = Math.max(0.1, s.dur);
      const args = ['-y'];
      let hasA = false;
      if (s.type === 'clip') {
        if (!probes.has(s.path)) probes.set(s.path, await probe(s.path));
        hasA = probes.get(s.path).hasAudio && !s.muted;
        args.push('-ss', Math.max(0, s.in).toFixed(3));
        if (s.srcDur) args.push('-t', (s.srcDur + 0.1).toFixed(3));
        args.push('-i', s.path);
      } else if (s.type === 'freeze') {
        // Pausa con dibujo: fotograma congelado del vídeo original
        const p = path.join(tmp, `s${i}_bg.png`);
        await run(FFMPEG, ['-y', '-ss', Math.max(0, s.at).toFixed(3), '-i', s.path, '-frames:v', '1', p]);
        args.push('-loop', '1', '-framerate', String(fps), '-i', p);
      } else {
        const p = path.join(tmp, `s${i}_bg.png`);
        writeDataUrl(s.png, p);
        args.push('-loop', '1', '-framerate', String(fps), '-i', p);
      }
      const speed = s.type === 'clip' ? Math.min(4, Math.max(0.1, Number(s.speed) || 1)) : 1;
      const ovs = s.overlays || [];
      ovs.forEach((o, k) => {
        const p = path.join(tmp, `s${i}_o${k}.png`);
        writeDataUrl(o.png, p);
        args.push('-loop', '1', '-framerate', String(fps), '-i', p);
      });
      const nullIdx = 1 + ovs.length;
      if (!hasA) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');

      const f = [];
      const slow = speed !== 1 ? `setpts=(PTS-STARTPTS)/${speed},` : '';
      f.push(`[0:v]${slow}scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps}[b0]`);
      ovs.forEach((o, k) => {
        f.push(`[${1 + k}:v]scale=${W}:${H}[o${k}];[b${k}][o${k}]overlay=0:0:enable='between(t,${o.from.toFixed(3)},${o.to.toFixed(3)})'[b${k + 1}]`);
      });
      const fd = Math.min(0.5, dur / 3);
      let vfx = 'format=yuv420p';
      if (s.fadeIn) vfx += `,fade=t=in:st=0:d=${fd.toFixed(2)}`;
      if (s.fadeOut) vfx += `,fade=t=out:st=${(dur - fd).toFixed(3)}:d=${fd.toFixed(2)}`;
      f.push(`[b${ovs.length}]${vfx}[v]`);
      if (hasA) {
        let afx = 'aresample=48000,aformat=channel_layouts=stereo';
        if (speed !== 1) {
          // atempo admite 0,5–2: se encadena para velocidades menores
          let r = speed;
          const t = [];
          while (r < 0.5) { t.push('atempo=0.5'); r /= 0.5; }
          t.push(`atempo=${r.toFixed(4)}`);
          afx = `asetpts=PTS-STARTPTS,${t.join(',')},` + afx;
        }
        if (s.fadeIn) afx += `,afade=t=in:st=0:d=${fd.toFixed(2)}`;
        if (s.fadeOut) afx += `,afade=t=out:st=${(dur - fd).toFixed(3)}:d=${fd.toFixed(2)}`;
        f.push(`[0:a]${afx}[a]`);
      } else f.push(`[${nullIdx}:a]anull[a]`);

      args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', '-t', dur.toFixed(3), ...enc, out);
      await run(FFMPEG, args);
      outs.push(out);
    }
    progress({ label: 'Uniendo el montaje…', value: 0.98 });
    await concat({ tmp }, outs, r.filePath);
    progress({ label: 'Terminado', value: 1 });
    return r.filePath;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* nada */ }
  }
});

// ---------- Utilidad: convertir formatos y descargar ----------
ipcMain.handle('choose-folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Carpeta de destino', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('default-folder', () => app.getPath('videos'));

const FORMATS = {
  mp4: { ext: 'mp4', v: ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'], a: ['-c:a', 'aac', '-b:a', '160k'], extra: ['-movflags', '+faststart'] },
  mov: { ext: 'mov', v: ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'], a: ['-c:a', 'aac', '-b:a', '160k'], extra: [] },
  mkv: { ext: 'mkv', v: ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p'], a: ['-c:a', 'aac', '-b:a', '160k'], extra: [] },
  webm: { ext: 'webm', v: ['-c:v', 'libvpx-vp9', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1'], a: ['-c:a', 'libopus', '-b:a', '128k'], extra: [] },
  avi: { ext: 'avi', v: ['-c:v', 'mpeg4', '-vtag', 'xvid'], a: ['-c:a', 'libmp3lame', '-b:a', '192k'], extra: [] },
  mp3: { ext: 'mp3', audioOnly: true, a: ['-c:a', 'libmp3lame', '-q:a', '2'] },
  m4a: { ext: 'm4a', audioOnly: true, a: ['-c:a', 'aac', '-b:a', '192k'] },
  wav: { ext: 'wav', audioOnly: true, a: ['-c:a', 'pcm_s16le'] },
};

function uniquePath(p) {
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(p);
  const base = p.slice(0, p.length - ext.length);
  for (let i = 2; ; i++) { const c = `${base} (${i})${ext}`; if (!fs.existsSync(c)) return c; }
}

ipcMain.handle('convert-files', async (_e, { files, format, quality, height, outDir }) => {
  const F = FORMATS[format];
  if (!F) throw new Error('Formato no válido');
  const crf = { alta: 18, media: 23, baja: 28 }[quality] || 23;
  const results = [];
  for (let i = 0; i < files.length; i++) {
    const src = files[i];
    const name = path.basename(src, path.extname(src));
    const dir = outDir || path.dirname(src);
    let out = path.join(dir, `${name}.${F.ext}`);
    if (path.resolve(out).toLowerCase() === path.resolve(src).toLowerCase()) out = path.join(dir, `${name}_convertido.${F.ext}`);
    out = uniquePath(out);
    let total = 1;
    try { total = (await probe(src)).duration || 1; } catch { /* sin duración */ }
    const label = `Convirtiendo ${i + 1} de ${files.length}: ${path.basename(src)}`;
    const args = ['-y', '-i', src];
    if (F.audioOnly) args.push('-vn', ...F.a);
    else {
      const q = format === 'webm' ? ['-crf', String(crf + 8)] : format === 'avi' ? ['-q:v', String(Math.round((crf - 14) / 3))] : ['-crf', String(crf)];
      if (height) args.push('-vf', `scale=-2:'min(${height},ih)'`);
      args.push(...F.v, ...q, ...F.a, ...F.extra);
    }
    args.push(out);
    try {
      await run(FFMPEG, args, (s) => {
        const m = /time=(\d+):(\d+):([\d.]+)/.exec(s);
        if (m) {
          const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
          progress({ label, value: (i + Math.min(1, sec / total)) / files.length });
        }
      });
      results.push({ src, out, ok: true });
    } catch (err) {
      try { fs.unlinkSync(out); } catch { /* nada */ }
      results.push({ src, ok: false, error: err.message.split('\n').slice(-3).join(' ') });
    }
  }
  progress({ label: 'Terminado', value: 1 });
  return results;
});

ipcMain.handle('ytdlp-check', async () => {
  try { return (await run(YTDLP, ['--version'])).trim(); } catch { return null; }
});

let dlProc = null;
let dlCancelled = false;
// yt-dlp necesita un motor de JavaScript para YouTube; si Node.js está instalado lo usamos
let hasNode = false;
run('node', ['-v']).then(() => { hasNode = true; }).catch(() => { hasNode = false; });

ipcMain.handle('cancel-download', () => {
  if (!dlProc) return false;
  dlCancelled = true;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(dlProc.pid), '/T', '/F'], { windowsHide: true });
    else process.kill(-dlProc.pid, 'SIGTERM'); // grupo de procesos (yt-dlp + ffmpeg)
  } catch { try { dlProc.kill(); } catch { /* nada */ } }
  return true;
});

// ---------- Sesión de YouTube dentro de Videydan (para vídeos privados) ----------
const YT_PART = 'persist:youtube';

async function ytCookies() {
  const s = session.fromPartition(YT_PART);
  const a = await s.cookies.get({ domain: 'youtube.com' });
  const b = await s.cookies.get({ domain: 'google.com' });
  return [...a, ...b];
}
async function ytLoggedIn() {
  const c = await ytCookies();
  return c.some((x) => ['SAPISID', '__Secure-3PAPISID', 'LOGIN_INFO'].includes(x.name));
}
async function writeYtCookies() {
  const list = await ytCookies();
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of list) {
    const dom = c.hostOnly ? c.domain.replace(/^\./, '') : (c.domain.startsWith('.') ? c.domain : '.' + c.domain);
    lines.push([dom, c.hostOnly ? 'FALSE' : 'TRUE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', Math.round(c.expirationDate || 0), c.name, c.value].join('\t'));
  }
  const file = path.join(app.getPath('userData'), 'yt-cookies.txt');
  fs.writeFileSync(file, lines.join('\n') + '\n', { encoding: 'utf8', mode: 0o600 });
  return file;
}

// Devuelve la cuenta de Google con la que se ha iniciado sesión (o null)
async function ytAccount() {
  if (!(await ytLoggedIn())) return null;
  try {
    const r = await session.fromPartition(YT_PART).fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard', { method: 'POST' });
    const j = await r.json();
    const a = (j.accounts || []).find((x) => x.valid !== false) || (j.accounts || [])[0] || {};
    return { email: a.display_email || a.email || '', name: a.display_name || a.name || '' };
  } catch { return { email: '', name: '' }; }
}
ipcMain.handle('yt-status', () => ytAccount());
ipcMain.handle('yt-logout', async () => {
  await session.fromPartition(YT_PART).clearStorageData();
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'yt-cookies.txt')); } catch { /* nada */ }
  return false;
});
// Google no deja iniciar sesión dentro de ventanas integradas, así que se abre el Chrome/Edge
// del usuario (con un perfil propio de Videydan). Al terminar se copia la sesión y se cierra.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=youtube&continue=' + encodeURIComponent('https://www.youtube.com/');

function findBrowsers() {
  const list = [];
  if (process.platform === 'win32') {
    const bases = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const b of bases) list.push(['Chrome', path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe')]);
    for (const b of bases) list.push(['Edge', path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]);
    for (const b of bases) list.push(['Brave', path.join(b, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')]);
  } else if (IS_MAC) {
    list.push(['Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
      ['Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
      ['Brave', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']);
  } else list.push(['Chrome', '/usr/bin/google-chrome'], ['Chromium', '/usr/bin/chromium']);
  return list.filter(([, p]) => fs.existsSync(p));
}

function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    let closed = false;
    const pend = new Map();
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && pend.has(d.id)) { const { res, rej } = pend.get(d.id); pend.delete(d.id); if (d.error) rej(new Error(d.error.message)); else res(d.result); }
    };
    // Si el navegador se cierra, no dejar peticiones esperando para siempre
    ws.onclose = () => { closed = true; for (const { rej } of pend.values()) rej(new Error('Navegador cerrado')); pend.clear(); };
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res, rej) => {
        if (closed) return rej(new Error('Navegador cerrado'));
        const i = ++id;
        pend.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
        setTimeout(() => { if (pend.has(i)) { pend.delete(i); rej(new Error('Sin respuesta del navegador')); } }, 15000);
      }),
      close: () => { try { ws.close(); } catch { /* nada */ } },
    });
    ws.onerror = () => { if (!closed) reject(new Error('No se pudo conectar con el navegador')); };
  });
}

// Copia las cookies de Google/YouTube del navegador a la sesión interna de Videydan
async function importCookies(list) {
  const s = session.fromPartition(YT_PART);
  await s.clearStorageData({ storages: ['cookies'] });
  const now = Date.now() / 1000;
  let n = 0;
  for (const c of list) {
    const host = String(c.domain || '').replace(/^\./, '');
    if (!/(^|\.)(youtube\.com|google\.com)$/.test(host)) continue;
    const d = {
      url: `https://${host}${c.path || '/'}`, name: c.name, value: c.value, path: c.path || '/',
      secure: !!c.secure, httpOnly: !!c.httpOnly, expirationDate: c.expires && c.expires > 0 ? c.expires : now + 30 * 86400,
    };
    if (String(c.domain).startsWith('.') && !c.name.startsWith('__Host-')) d.domain = c.domain;
    const ss = { Strict: 'strict', Lax: 'lax', None: 'no_restriction' }[c.sameSite];
    if (ss) d.sameSite = ss;
    try { await s.cookies.set(d); n++; } catch { /* cookie no válida: se ignora */ }
  }
  return n;
}

const isLoggedIn = (cs) => cs.some((c) => /(^|\.)youtube\.com$/.test(String(c.domain).replace(/^\./, '')) && ['LOGIN_INFO', 'SAPISID', '__Secure-3PAPISID'].includes(c.name));
const loginStatus = (d) => { if (win && !win.isDestroyed()) win.webContents.send('yt-login-status', d); };

// Abre el navegador con el perfil de Videydan. Con control (debug) para detectar el inicio de sesión, o normal.
async function openBrowser(br, prof, args) {
  try { fs.unlinkSync(path.join(prof, 'DevToolsActivePort')); } catch { /* nada */ }
  const proc = spawn(br[1], [`--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', ...args], { stdio: 'ignore' });
  const st = { proc, exited: false };
  proc.on('exit', () => { st.exited = true; });
  proc.on('error', () => { st.exited = true; });
  return st;
}
async function attachCdp(st, prof) {
  for (let i = 0; i < 60 && !st.exited; i++) {
    await sleep(500);
    try {
      const [p, w] = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
      if (p && w) return await cdpConnect(`ws://127.0.0.1:${p.trim()}${w.trim()}`);
    } catch { /* aún no */ }
  }
  return null;
}
const killLater = (st) => setTimeout(() => { try { if (!st.exited) st.proc.kill(); } catch { /* nada */ } }, 3000);

ipcMain.handle('yt-login', async () => {
  const br = findBrowsers()[0];
  if (!br) return { error: 'nobrowser' };
  const prof = path.join(app.getPath('userData'), 'google-login');
  fs.mkdirSync(prof, { recursive: true });
  let ok = false;
  let rejected = false;

  // 1) Navegador con control: detecta solo cuándo has iniciado sesión y se cierra
  const st = await openBrowser(br, prof, ['--remote-debugging-port=0', '--new-window', LOGIN_URL]);
  const cdp = await attachCdp(st, prof);
  if (!cdp) { try { st.proc.kill(); } catch { /* nada */ } return { error: 'start', browser: br[0] }; }
  const deadline = Date.now() + 15 * 60000;
  while (!st.exited && Date.now() < deadline) {
    await sleep(1500);
    let r;
    try { r = await cdp.send('Storage.getCookies'); } catch { break; }
    if (isLoggedIn(r.cookies || [])) {
      await sleep(2000); // dejar que YouTube termine de guardar la sesión
      try { r = await cdp.send('Storage.getCookies'); } catch { /* usar las anteriores */ }
      ok = (await importCookies(r.cookies || [])) > 0;
      break;
    }
    // ¿Google ha rechazado este navegador?
    try {
      const t = await cdp.send('Target.getTargets');
      if ((t.targetInfos || []).some((x) => x.type === 'page' && /signin\/rejected|\/rejected\?/.test(x.url))) { rejected = true; break; }
    } catch { /* nada */ }
  }
  try { await cdp.send('Browser.close'); } catch { /* ya cerrado */ }
  cdp.close();
  killLater(st);

  // 2) Plan B: navegador normal; cuando lo cierres, se lee la sesión sin mostrar nada
  if (rejected) {
    await sleep(1500);
    loginStatus({ step: 'manual', browser: br[0] });
    const st2 = await openBrowser(br, prof, ['--new-window', LOGIN_URL]);
    const until = Date.now() + 20 * 60000;
    while (!st2.exited && Date.now() < until) await sleep(1000);
    killLater(st2);
    await sleep(1500);
    const st3 = await openBrowser(br, prof, ['--headless=new', '--remote-debugging-port=0', 'about:blank']);
    const cdp3 = await attachCdp(st3, prof);
    if (cdp3) {
      try {
        const r = await cdp3.send('Storage.getCookies');
        if (isLoggedIn(r.cookies || [])) ok = (await importCookies(r.cookies || [])) > 0;
      } catch { /* nada */ }
      try { await cdp3.send('Browser.close'); } catch { /* nada */ }
      cdp3.close();
    }
    killLater(st3);
  }

  if (win && !win.isDestroyed()) { win.show(); win.focus(); }
  if (!ok) return null;
  return (await ytAccount()) || { email: '', name: '' };
});

// Mac: abrir Ajustes del Sistema → Privacidad y seguridad → Acceso total al disco (necesario para leer la sesión de Safari)
ipcMain.handle('open-privacy-settings', () => {
  if (IS_MAC) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
});

ipcMain.handle('choose-cookies', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Archivo de cookies (cookies.txt)', properties: ['openFile'], filters: [{ name: 'Cookies', extensions: ['txt'] }] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('ytdlp-download', (_e, { url, mode, outDir, playlist, auth, password }) => new Promise(async (resolve, reject) => {
  const tpl = path.join(outDir, '%(title).120B.%(ext)s');
  // --print activa el modo silencioso: pedimos el progreso y los datos de cada vídeo con plantillas propias
  const args = ['--newline', '--encoding', 'utf-8', playlist ? '--yes-playlist' : '--no-playlist', '--restrict-filenames', '-o', tpl,
    '--print', 'before_dl:VYDITEM %(playlist_autonumber|1)s/%(n_entries|1)s %(title)s',
    '--print', 'after_move:filepath',
    '--progress', '--progress-template', 'download:VYDPCT %(progress._percent)s',
    '--progress-template', 'postprocess:VYDPOST %(progress.postprocessor)s'];
  // Motor JavaScript para YouTube: Node.js si está instalado; si no, el propio Videydan en modo Node
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
  if (hasNode) args.push('--js-runtimes', 'node');
  else { args.push('--js-runtimes', `node:${process.execPath}`); env.ELECTRON_RUN_AS_NODE = '1'; }
  if (path.isAbsolute(FFMPEG)) args.push('--ffmpeg-location', FFMPEG);
  // Sesión para vídeos privados / con restricción de edad
  if (auth && auth.mode === 'app') {
    try { args.push('--cookies', await writeYtCookies()); } catch (e) { return reject(new Error('No se pudo preparar la sesión de YouTube: ' + e.message)); }
  } else if (auth && auth.mode === 'file' && auth.file) args.push('--cookies', auth.file);
  else if (auth && auth.mode === 'browser' && auth.browser) args.push('--cookies-from-browser', auth.browser);
  // Vídeos con contraseña (Vimeo y otras webs)
  if (password) args.push('--video-password', String(password));
  if (mode === 'audio') args.push('-x', '--audio-format', 'mp3');
  else {
    const h = { '1080': 1080, '720': 720, '480': 480 }[mode] || 1080;
    args.push('-f', `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/b[height<=${h}][ext=mp4]/bv*[height<=${h}]+ba/b`, '--merge-output-format', 'mp4');
  }
  args.push(url);
  let p;
  try { p = spawn(YTDLP, args, { windowsHide: true, env, detached: process.platform !== 'win32' }); } catch (e) { return reject(e); }
  dlProc = p;
  dlCancelled = false;
  const files = [];
  let item = 1, count = 0, name = '';
  let err = '';
  let buf = '';
  const show = (pct, extra) => {
    const head = count > 1 ? `Vídeo ${item} de ${count}` : 'Descargando';
    const value = count > 1 ? ((item - 1) + pct / 100) / count : pct / 100;
    progress({ label: `${head}${name ? ' · ' + name : ''}${extra ? ' · ' + extra : ` · ${pct.toFixed(0)}%`}`, value: Math.min(0.99, value) });
  };
  p.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      if (process.env.VYD_DEBUG) console.log('[yt-dlp]', line);
      let m;
      if ((m = /^VYDITEM (\S+)\/(\S+) (.*)$/.exec(line))) {
        item = Number(m[1]) || 1;
        count = Number(m[2]) || 0;
        name = m[3].trim().slice(0, 60);
        show(0);
      } else if ((m = /^VYDPCT ([\d.]+)/.exec(line))) show(Number(m[1]));
      else if (/^VYDPOST/.test(line)) show(100, 'preparando el archivo…');
      else if (line.trim() && !/^(VYD|\[|WARNING)/.test(line) && /[\\/]/.test(line)) files.push(line.trim());
    }
  });
  p.stderr.on('data', (d) => { err += d.toString(); if (err.length > 8000) err = err.slice(-4000); });
  p.on('error', (e) => { dlProc = null; reject(new Error('No se pudo ejecutar yt-dlp: ' + e.message)); });
  p.on('close', (code) => {
    dlProc = null;
    if (dlCancelled) { resolve({ files, cancelled: true }); return; }
    if (code === 0 || files.length) { progress({ label: 'Terminado', value: 1 }); resolve({ files, cancelled: false }); }
    else reject(new Error((err.split('\n').filter((l) => /ERROR/.test(l)).pop() || `yt-dlp terminó con error ${code}`).replace(/^ERROR:\s*/, '')));
  });
}));

ipcMain.handle('show-in-folder', (_e, p) => { if (p) shell.showItemInFolder(p); });
ipcMain.handle('open-path', (_e, p) => { if (p) shell.openPath(p); });
