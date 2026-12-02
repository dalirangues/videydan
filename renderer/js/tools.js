// Utilidad «Convertir y descargar»
const Tools = {
  files: [],
  cvDir: null,
  dlDir: null,
  ytdlp: null,

  async init() {
    $('#cvAdd').onclick = async () => { const r = await window.api.openVideos(); if (r && r.length) this.add(r); };
    $('#cvClear').onclick = () => { this.files = []; this.render(); };
    $('#cvDirBtn').onclick = async () => { const d = await window.api.chooseFolder(); if (d) { this.cvDir = d; this.renderDirs(); } };
    $('#cvDirReset').onclick = () => { this.cvDir = null; this.renderDirs(); };
    $('#cvGo').onclick = () => this.convert();
    $('#dlDirBtn').onclick = async () => { const d = await window.api.chooseFolder(); if (d) { this.dlDir = d; this.renderDirs(); } };
    $('#dlGo').onclick = () => this.download();
    $('#dlRecheck').onclick = () => this.checkYtdlp(true);
    $('#dlUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.download(); });
    // Las opciones solo para Mac (Safari) se quitan en Windows
    if (window.api.platform !== 'darwin') $$('#dlAuth option.mac-only').forEach((o) => o.remove());
    try {
      const saved = localStorage.getItem('vyd.dlAuth');
      $('#dlAuth').value = saved && [...$('#dlAuth').options].some((o) => o.value === saved) ? saved : 'auto';
      this.cookieFile = localStorage.getItem('vyd.cookieFile') || null;
    } catch { /* nada */ }
    $('#dlAuth').onchange = async () => {
      try { localStorage.setItem('vyd.dlAuth', $('#dlAuth').value); } catch { /* nada */ }
      if ($('#dlAuth').value === 'file' && !this.cookieFile) await this.pickCookies();
      this.renderAuth();
    };
    this.renderAuth();
    this.renderAccount();
    window.api.onLoginStatus((d) => {
      if (d.step === 'manual') {
        openModal('Inicia sesión en el navegador', el('p', { text: `Google ha pedido usar ${d.browser} de forma normal. Se ha abierto de nuevo: inicia sesión allí y, cuando veas YouTube con tu cuenta, CIERRA esa ventana del navegador. Videydan copiará la sesión automáticamente.` }),
          [{ label: 'Entendido', cls: 'accent', onClick: () => closeModal() }], { width: '540px' });
      }
    });

    const zone = $('#cvDrop');
    zone.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); zone.classList.add('drop'); } });
    zone.addEventListener('dragleave', () => zone.classList.remove('drop'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drop');
      const paths = Array.from(e.dataTransfer.files).map((f) => window.api.pathForFile(f)).filter(Boolean);
      if (paths.length) this.add(paths);
    });

    try { this.dlDir = localStorage.getItem('vyd.dlDir') || await window.api.defaultFolder(); } catch { this.dlDir = await window.api.defaultFolder(); }
    this.renderDirs();
    this.render();
    this.checkYtdlp(false);
  },

  async checkYtdlp(verbose) {
    this.ytdlp = await window.api.ytdlpCheck();
    $('#dlMissing').classList.toggle('hidden', !!this.ytdlp);
    $('#dlVersion').textContent = this.ytdlp ? `Motor de descarga: yt-dlp ${this.ytdlp}` : '';
    if (verbose) toast(this.ytdlp ? 'Descargas activadas' : 'Sigue sin encontrarse yt-dlp. ¿Has cerrado y abierto Videydan después de instalarlo?');
  },

  add(paths) {
    for (const p of paths) if (!this.files.some((f) => f.path === p)) this.files.push({ path: p, status: '' });
    this.render();
  },

  renderDirs() {
    $('#cvDir').textContent = this.cvDir || 'La misma carpeta que el original';
    $('#cvDir').title = this.cvDir || '';
    $('#dlDir').textContent = this.dlDir || '';
    $('#dlDir').title = this.dlDir || '';
    try { if (this.dlDir) localStorage.setItem('vyd.dlDir', this.dlDir); } catch { /* nada */ }
  },

  render() {
    const box = $('#cvList');
    box.innerHTML = '';
    for (const f of this.files) {
      const name = f.path.split(/[\\/]/).pop();
      box.append(el('div', { class: 'row' }, [
        el('span', { text: '🎞' }),
        el('div', { class: 'main' }, [
          el('div', { class: 'title', text: name }),
          el('div', { class: 'sub' + (f.ok === true ? ' ok' : f.ok === false ? ' err' : ''), text: f.status || f.path, title: f.status || f.path }),
        ]),
        f.out ? el('button', { text: 'Abrir', onclick: () => window.api.showInFolder(f.out) }) : null,
        f.out ? el('button', { text: '→ Análisis', title: 'Abrir este vídeo para analizarlo', onclick: () => this.toAnalysis(f.out) }) : null,
        el('button', { text: '✕', title: 'Quitar de la lista', onclick: () => { this.files = this.files.filter((x) => x !== f); this.render(); } }),
      ]));
    }
    $('#cvGo').disabled = !this.files.length;
  },

  async convert() {
    if (!App.ffmpeg) return toast('No se ha encontrado ffmpeg: no se puede convertir.');
    const pend = this.files.filter((f) => f.ok !== true);
    if (!pend.length) return toast('Añade algún vídeo a la lista');
    showProgress('Convirtiendo…');
    try {
      const res = await window.api.convertFiles({
        files: pend.map((f) => f.path),
        format: $('#cvFormat').value,
        quality: $('#cvQuality').value,
        height: Number($('#cvHeight').value) || null,
        outDir: this.cvDir,
      });
      for (const r of res) {
        const f = this.files.find((x) => x.path === r.src);
        if (!f) continue;
        f.ok = r.ok;
        f.out = r.out;
        f.status = r.ok ? `✔ Guardado: ${r.out}` : `✖ Error: ${r.error}`;
      }
      const ok = res.filter((r) => r.ok).length;
      toast(`${ok} de ${res.length} vídeo(s) convertidos`);
    } catch (e) {
      toast('Error al convertir: ' + e.message);
    } finally {
      hideProgress();
      this.render();
    }
  },

  // ---------- sesión / cookies ----------
  // Recuadro de cuenta de Google con el botón estándar «Iniciar sesión con Google»
  async renderAccount() {
    const box = $('#gAccount');
    const acc = await window.api.ytStatus();
    this.account = acc;
    box.innerHTML = '';
    box.classList.toggle('on', !!acc);
    if (acc) {
      const label = acc.name || acc.email || 'Cuenta de Google';
      box.append(
        el('div', { class: 'g-avatar', text: (label.trim()[0] || 'G').toUpperCase() }),
        el('div', { class: 'g-text' }, [el('b', { text: `✔ Sesión iniciada${acc.name ? ' como ' + acc.name : ''}` }), el('span', { text: acc.email ? `${acc.email} · se usará para descargar vídeos privados de YouTube` : 'Se usará para descargar vídeos privados de YouTube' })]),
        el('button', { text: 'Cambiar de cuenta', onclick: async () => { await window.api.ytLogout(); await this.login(); } }),
        el('button', { text: 'Cerrar sesión', onclick: async () => { await window.api.ytLogout(); toast('Sesión de Google cerrada'); this.renderAccount(); } }),
      );
    } else {
      box.append(
        el('div', { class: 'g-text' }, [el('b', { text: '¿El vídeo es privado o de tu cuenta de YouTube?' }), el('span', { text: 'Inicia sesión con tu cuenta de Google y podrás descargar los vídeos que tu cuenta puede ver.' })]),
        el('button', { class: 'gsi-btn', html: `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>Iniciar sesión con Google</span>`, onclick: () => this.login() }),
      );
    }
  },

  async renderAuth() {
    const box = $('#dlAuthInfo');
    const v = $('#dlAuth').value;
    box.innerHTML = '';
    if (v === 'auto') {
      box.append(el('span', { text: 'Si has iniciado sesión con Google (recuadro de arriba), se usa tu cuenta; si no, se descarga sin sesión.' }));
    } else if (v === 'file') {
      box.append(el('span', { text: this.cookieFile ? this.cookieFile.split(/[\\/]/).pop() : 'Ningún archivo elegido', title: this.cookieFile || '' }),
        el('button', { text: 'Elegir archivo…', onclick: async () => { await this.pickCookies(); this.renderAuth(); } }));
    } else if (v === 'browser:safari') {
      box.append(el('span', { text: 'Necesitas tener abierta tu cuenta de YouTube en Safari. La primera vez, da a Videydan «Acceso total al disco» (macOS protege los datos de Safari).' }),
        el('button', { text: 'Dar permiso…', onclick: () => this.safariHelp() }));
    } else if (v.startsWith('browser:')) {
      const b = v.split(':')[1];
      box.append(el('span', { text: b === 'firefox' ? 'Debes tener abierta tu cuenta de YouTube en Firefox.' : `Cierra ${b === 'edge' ? 'Edge' : 'Chrome'} del todo antes de descargar. Si aun así falla, usa «Iniciar sesión con Google».` }));
    }
  },

  // Mac: cómo dar permiso para leer la sesión de Safari
  safariHelp() {
    const steps = el('ol', {}, [
      el('li', { text: 'Pulsa «Abrir Ajustes»: se abre Privacidad y seguridad → Acceso total al disco.' }),
      el('li', { text: 'Activa el interruptor de Videydan. Si no aparece, pulsa «+» y elige Videydan en la carpeta Aplicaciones.' }),
      el('li', { text: 'Cierra Videydan del todo (Cmd+Q) y vuelve a abrirlo.' }),
      el('li', { text: 'Asegúrate de tener iniciada tu cuenta de YouTube en Safari y vuelve a pulsar Descargar.' }),
    ]);
    openModal('Permiso para usar la sesión de Safari', el('div', {}, [el('p', { text: 'macOS protege los datos de Safari. Para que Videydan pueda usar tu sesión de YouTube:' }), steps]), [
      { label: 'Cerrar', onClick: () => closeModal() },
      { label: 'Abrir Ajustes', cls: 'accent', onClick: () => window.api.openPrivacySettings() },
    ], { width: '560px' });
  },

  async login() {
    toast('Se abre tu navegador (Chrome o Edge) con la página de Google. Inicia sesión allí: al terminar, la ventana se cierra sola y vuelves a Videydan.', null, 9000);
    const acc = await window.api.ytLogin();
    if (acc && acc.error) {
      openModal('No se pudo iniciar sesión', el('p', { text: acc.error === 'nobrowser'
        ? (window.api.platform === 'darwin'
          ? 'Para iniciar sesión con Google, Videydan necesita Google Chrome, Edge o Brave. Si solo usas Safari: abre «Otras formas de usar tu sesión» y elige «Sesión abierta en Safari» (inicia antes sesión en YouTube con Safari).'
          : 'Para iniciar sesión con Google, Videydan necesita Google Chrome o Microsoft Edge instalado en el ordenador. Instala uno de ellos y vuelve a probar, o usa «Otras formas de usar tu sesión» → «Archivo cookies.txt».')
        : `No se pudo abrir ${acc.browser || 'el navegador'}. Ciérralo si está colgado y vuelve a probar.` }),
      [{ label: 'Entendido', cls: 'accent', onClick: () => closeModal() }], { width: '520px' });
      await this.renderAccount();
      return null;
    }
    toast(acc ? `✔ Sesión iniciada${acc.email ? ' · ' + acc.email : ''}` : 'No se ha iniciado sesión (se cerró la ventana del navegador antes de terminar)', null, 6000);
    await this.renderAccount();
    return acc;
  },

  async pickCookies() {
    const f = await window.api.chooseCookies();
    if (f) { this.cookieFile = f; try { localStorage.setItem('vyd.cookieFile', f); } catch { /* nada */ } }
    return f;
  },

  async authParams() {
    const v = $('#dlAuth').value;
    if (v === 'auto') return (await window.api.ytStatus()) ? { mode: 'app' } : { mode: 'none' };
    if (v === 'file') return { mode: 'file', file: this.cookieFile };
    if (v.startsWith('browser:')) return { mode: 'browser', browser: v.split(':')[1] };
    return { mode: 'none' };
  },

  // Traduce los errores de yt-dlp a algo entendible
  friendlyError(raw) {
    const m = String(raw).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    const logged = !!this.account;
    const rules = [
      [/protected by a password|video-password/i, 'pass', 'Este vídeo tiene contraseña. Escríbela en «Contraseña del vídeo» y vuelve a pulsar Descargar.'],
      [/wrong password|invalid password|incorrect password/i, 'pass', 'La contraseña del vídeo no es correcta. Revísala (mayúsculas, espacios…) y prueba otra vez.'],
      [/Private video/i, logged ? null : 'login', logged ? 'Este vídeo es privado y tu cuenta de Google no tiene permiso para verlo. Pide al dueño que te dé acceso o que lo ponga en «Oculto».' : 'Este vídeo es privado. Inicia sesión con una cuenta de Google que tenga permiso para verlo, o pide al dueño que lo ponga en «Oculto».'],
      [/Sign in to confirm your age|age-restricted|inappropriate for some users/i, logged ? null : 'login', logged ? 'Este vídeo tiene restricción de edad y tu cuenta no puede verlo.' : 'Este vídeo tiene restricción de edad. Inicia sesión con una cuenta de Google de adulto.'],
      [/Sign in to confirm you.re not a bot|not a bot/i, logged ? null : 'login', logged ? 'YouTube sigue pidiendo comprobar que no eres un robot. Abre YouTube en tu navegador, ve un vídeo y vuelve a probar en un rato.' : 'YouTube pide comprobar que no eres un robot. Inicia sesión con Google y vuelve a probar.'],
      [/Join this channel|members-only|members only/i, logged ? null : 'login', 'Este vídeo es solo para miembros del canal. Necesitas una cuenta que sea miembro.'],
      [/safari/i.test(m) && /Operation not permitted|Permission denied|could not find|cookies/i.test(m) ? /./ : /^$x/, 'safari', 'Videydan no tiene permiso para leer la sesión de Safari. Dale «Acceso total al disco» en los Ajustes del Mac (te explico cómo).'],
      [/Could not copy .*cookie database|cookie database|Failed to decrypt|DPAPI|could not find .* cookies/i, 'cookies', 'No se pudo leer la sesión del navegador (suele pasar con Chrome y Edge). Ciérralo del todo o, mejor, usa «Iniciar sesión con Google».'],
      [/Video unavailable|This video has been removed|not available in your country/i, null, 'El vídeo no está disponible: lo han borrado, es privado de otra cuenta o está bloqueado en tu país.'],
      [/Unsupported URL|is not a valid URL/i, null, 'Ese enlace no es de un vídeo que se pueda descargar. Copia el enlace directo del vídeo.'],
      [/Unable to download webpage|getaddrinfo|timed out|Connection|network/i, null, 'No hay conexión con la web del vídeo. Comprueba internet y vuelve a probar.'],
      [/No se pudo ejecutar yt-dlp/i, null, 'No se encuentra el descargador (yt-dlp). Reinstala Videydan.'],
    ];
    for (const [re, kind, text] of rules) if (re.test(m)) return { kind, text };
    return { kind: null, text: m.split('\n')[0].slice(0, 220) };
  },

  async download() {
    const url = $('#dlUrl').value.trim();
    if (!/^https?:\/\//i.test(url)) return toast('Pega un enlace que empiece por http:// o https://');
    if (!this.ytdlp) { await this.checkYtdlp(false); if (!this.ytdlp) return toast('Primero instala yt-dlp (mira el recuadro amarillo).'); }
    if (!this.dlDir) return toast('Elige la carpeta de destino');
    const playlist = await this.askPlaylist(url);
    if (playlist === null) return;
    showProgress('Conectando…', {
      note: playlist ? 'Se descargan todos los vídeos de la lista, uno detrás de otro. Puedes cancelar cuando quieras: lo ya descargado se conserva.' : 'Puede tardar unos minutos según la duración del vídeo.',
      onCancel: () => window.api.cancelDownload(),
    });
    try {
      const auth = await this.authParams();
      if (auth.mode === 'file' && !auth.file) { hideProgress(); return toast('Elige primero el archivo cookies.txt'); }
      const r = await window.api.ytdlpDownload({ url, mode: $('#dlMode').value, outDir: this.dlDir, playlist, auth, password: $('#dlPass').value || null });
      hideProgress();
      $('#dlUrl').value = '';
      for (const out of r.files) this.addDone(out);
      if (r.cancelled) toast(`Descarga cancelada${r.files.length ? ` (${r.files.length} vídeo(s) ya descargados)` : ''}`);
      else toast(r.files.length > 1 ? `${r.files.length} vídeos descargados` : 'Descarga terminada');
    } catch (e) {
      hideProgress();
      const f = this.friendlyError(e.message);
      // Ofrecer la solución directamente
      const useGoogle = async () => {
        $('#dlAuth').value = 'auto';
        try { localStorage.setItem('vyd.dlAuth', 'auto'); } catch { /* nada */ }
        this.renderAuth();
        if (await this.login()) { $('#dlUrl').value = url; return this.download(); }
      };
      if (f.kind === 'login' && ['auto', 'none'].includes($('#dlAuth').value)) {
        const r = await Boards.choice(f.text, [['login', 'Iniciar sesión con Google y reintentar']], 'No se pudo descargar');
        if (r === 'login') return useGoogle();
        return;
      }
      if (f.kind === 'safari') return this.safariHelp();
      if (f.kind === 'cookies') {
        const r = await Boards.choice(f.text, [['login', 'Iniciar sesión con Google']], 'No se pudo leer la sesión');
        if (r === 'login') return useGoogle();
        return;
      }
      if (f.kind === 'pass') { $('#dlPass').focus(); $('#dlPass').select(); }
      openModal('No se pudo descargar', el('p', { text: f.text }), [{ label: 'Entendido', cls: 'accent', onClick: () => closeModal() }], { width: '520px' });
    }
  },

  // Devuelve true (lista completa), false (un solo vídeo) o null (cancelar)
  askPlaylist(url) {
    let u;
    try { u = new URL(url); } catch { return Promise.resolve(false); }
    if (!u.searchParams.get('list')) return Promise.resolve(false);
    const single = !!u.searchParams.get('v');
    return new Promise((resolve) => {
      let done = false;
      const pick = (v) => { done = true; closeModal(); resolve(v); };
      const buttons = [{ label: 'Cancelar', onClick: () => closeModal() }];
      if (single) buttons.push({ label: 'Solo este vídeo', onClick: () => pick(false) });
      buttons.push({ label: 'Toda la lista', cls: 'accent', onClick: () => pick(true) });
      openModal('Lista de reproducción', el('p', {
        text: single
          ? 'Este enlace es un vídeo dentro de una lista de reproducción. ¿Quieres descargar solo este vídeo o todos los de la lista?'
          : 'Este enlace es una lista de reproducción completa. Se descargarán todos sus vídeos, uno detrás de otro (puede tardar bastante). ¿Continuar?',
      }), buttons, { width: '500px', onClose: () => { if (!done) resolve(null); } });
    });
  },

  addDone(out) {
    const name = out.split(/[\\/]/).pop();
    const isVideo = /\.(mp4|mkv|webm|mov)$/i.test(out);
    $('#dlDone').prepend(el('div', { class: 'row' }, [
      el('span', { class: 'ok', text: '✔' }),
      el('div', { class: 'main' }, [el('div', { class: 'title', text: name }), el('div', { class: 'sub', text: out })]),
      el('button', { text: 'Abrir', onclick: () => window.api.showInFolder(out) }),
      isVideo ? el('button', { text: '→ Análisis', onclick: () => this.toAnalysis(out) }) : null,
      isVideo ? el('button', { text: '→ Montaje', onclick: () => { Montage.addFiles([out]); setView('montage'); } }) : null,
    ]));
  },

  async toAnalysis(p) {
    if (App.p.video && App.p.events.length) {
      const ok = await confirmBox('Abrir en Análisis', 'El análisis actual ya tiene un vídeo con eventos. ¿Empezar un análisis nuevo con este vídeo?', 'Nuevo análisis');
      if (!ok) return;
      if (!(await maybeDiscard())) return;
      App.p = newProject();
      App.path = null;
      App.dirty = false;
      App.history = [];
      window.api.setDirty(false);
    }
    App.p.video = p;
    if (App.p.name === 'Nuevo análisis') App.p.name = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    markDirty();
    renderAll();
    setView('analysis');
    await loadVideo(p);
  },
};
