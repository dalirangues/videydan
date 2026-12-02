// Actualizaciones de Videydan: avisa cuando hay versión nueva, la descarga y la instala
const Updates = {
  info: null,
  manualCheck: false,
  version: '',

  async init() {
    this.version = await window.api.appVersion();
    const vb = $('#btnVersion');
    vb.textContent = `v${this.version} ⟳`;
    vb.title = `Versión instalada: ${this.version}. Pulsa para buscar actualizaciones.`;
    vb.onclick = () => (this.info ? this.offer() : this.check());
    $('#btnUpdate').onclick = () => this.offer();
    window.api.onUpdate((d) => this.onStatus(d));
  },

  check() {
    this.manualCheck = true;
    const vb = $('#btnVersion');
    vb.classList.add('checking');
    vb.textContent = 'Buscando…';
    toast('Buscando actualizaciones…', null, 2500);
    window.api.updateCheck();
    clearTimeout(this.vbTimer);
    this.vbTimer = setTimeout(() => this.resetVersionBtn(), 20000);
  },

  resetVersionBtn() {
    const vb = $('#btnVersion');
    vb.classList.remove('checking');
    vb.textContent = `v${this.version} ⟳`;
  },

  onStatus(d) {
    const manual = this.manualCheck;
    if (d.state !== 'downloading') this.resetVersionBtn();
    if (d.state === 'available') {
      this.info = d;
      const b = $('#btnUpdate');
      b.textContent = `⬆ Actualizar a ${d.version}`;
      b.classList.remove('hidden');
      if (manual) this.offer();
      else toast(`Hay una versión nueva de Videydan (${d.version})`, { label: 'Ver', fn: () => this.offer() }, 8000);
    } else if (d.state === 'none') {
      if (manual) toast(`✔ Ya tienes la última versión (${d.current})`);
    } else if (d.state === 'dev') {
      if (manual) toast('Las actualizaciones solo funcionan en la versión instalada con el instalador.');
    } else if (d.state === 'downloading') {
      $('#progressLabel').textContent = `Descargando la actualización… ${Math.round(d.percent)}%`;
      $('#progressBar').style.width = Math.round(d.percent) + '%';
    } else if (d.state === 'downloaded') {
      hideProgress();
      this.ready(d.version);
    } else if (d.state === 'error') {
      hideProgress();
      if (manual) toast('No se pudo comprobar si hay actualizaciones. Revisa la conexión a internet y vuelve a probar.', null, 6000);
    }
    if (d.state !== 'downloading') this.manualCheck = false;
  },

  offer() {
    const d = this.info;
    if (!d) return this.check();
    const body = el('div', {}, [
      el('p', { html: `Hay una versión nueva de Videydan: <b>${esc(d.version)}</b>. Tú tienes la <b>${esc(d.current || this.version)}</b>.` }),
      d.notes ? el('div', { class: 'notice', style: { whiteSpace: 'pre-wrap', maxHeight: '180px', overflow: 'auto' }, text: d.notes }) : null,
      el('p', { class: 'muted small', text: d.manual
        ? 'Se abrirá la página de descarga: baja el archivo para Mac (.dmg), ábrelo y arrastra Videydan a Aplicaciones (sustituyendo el anterior). Tus análisis y botoneras se conservan.'
        : 'Se descarga la actualización y, al terminar, Videydan se reinicia ya actualizado. Tus análisis y botoneras se conservan.' }),
    ]);
    openModal('Nueva versión disponible', body, [
      { label: 'Más tarde', onClick: () => closeModal() },
      { label: d.manual ? 'Ir a la página de descarga' : 'Descargar e instalar', cls: 'accent', onClick: async () => {
        closeModal();
        if (!d.manual) showProgress('Descargando la actualización… 0%', { note: 'Puedes seguir trabajando cuando termine; te avisaré para reiniciar.' });
        try { await window.api.updateDownload(); } catch (e) { hideProgress(); toast('No se pudo descargar la actualización: ' + e.message.split('\n')[0]); }
      } },
    ], { width: '560px' });
  },

  ready(version) {
    openModal('Actualización lista', el('p', { text: `La versión ${version} está descargada. Videydan se cerrará y se volverá a abrir ya actualizado.` }), [
      { label: 'Al cerrar Videydan', onClick: () => { closeModal(); toast('Se instalará cuando cierres Videydan'); } },
      { label: 'Reiniciar ahora', cls: 'accent', onClick: async () => {
        closeModal();
        if (App.dirty) {
          const r = await Boards.choice('Tienes cambios sin guardar en el análisis. ¿Qué hago antes de reiniciar?', [['discard', 'No guardar'], ['save', 'Guardar y reiniciar']], 'Antes de actualizar');
          if (!r) return;
          if (r === 'save' && !(await saveProject())) return;
        }
        window.api.updateInstall();
      } },
    ], { width: '520px' });
  },
};
