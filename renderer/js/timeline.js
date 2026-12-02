// Línea de tiempo en canvas: una fila por categoría, barras por evento, cabezal de reproducción
class Timeline {
  constructor(canvas, { onSeek, onSelect }) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSeek = onSeek;
    this.onSelect = onSelect;
    this.duration = 0;
    this.time = 0;
    this.zoom = 1;
    this.viewStart = 0;
    this.scrollY = 0;
    this.data = { events: [], categories: [], annotations: [], teams: null, secondHalf: null, selectedId: null };
    this.labelW = 170;
    this.axisH = 22;
    this.hits = [];
    this.dragging = false;
    this.needs = true;

    new ResizeObserver(() => { this.resize(); }).observe(canvas.parentElement);
    canvas.addEventListener('mousedown', (e) => this.down(e));
    window.addEventListener('mousemove', (e) => this.move(e));
    window.addEventListener('mouseup', () => { this.dragging = false; });
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('mousemove', (e) => this.hover(e));
    this.resize();
    const loop = () => { if (this.needs) { this.needs = false; this.draw(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const r = this.c.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.W = r.width;
    this.H = r.height;
    this.c.width = Math.max(1, Math.round(r.width * dpr));
    this.c.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.needs = true;
  }

  get span() { return this.duration / this.zoom || 1; }
  get trackW() { return Math.max(10, this.W - this.labelW - 8); }
  t2x(t) { return this.labelW + ((t - this.viewStart) / this.span) * this.trackW; }
  x2t(x) { return this.viewStart + ((x - this.labelW) / this.trackW) * this.span; }

  setData(d) { Object.assign(this.data, d); this.needs = true; }
  setDuration(d) { this.duration = d || 0; this.clampView(); this.needs = true; }

  setTime(t, follow = true) {
    this.time = t;
    if (follow && this.zoom > 1 && !this.dragging) {
      if (t < this.viewStart || t > this.viewStart + this.span) {
        this.viewStart = t - this.span * 0.1;
        this.clampView();
      }
    }
    this.needs = true;
  }

  setZoom(z, anchorT) {
    const a = anchorT == null ? this.time : anchorT;
    const rel = (a - this.viewStart) / this.span;
    this.zoom = clamp(z, 1, 60);
    this.viewStart = a - rel * this.span;
    this.clampView();
    this.needs = true;
  }

  clampView() { this.viewStart = clamp(this.viewStart, 0, Math.max(0, this.duration - this.span)); }

  rows() {
    const used = new Set(this.data.events.map((e) => e.cat));
    return this.data.categories.filter((c) => used.has(c.id));
  }

  rowH(n) { return clamp((this.H - this.axisH - 4) / Math.max(1, n), 16, 26); }

  draw() {
    const ctx = this.ctx;
    const { W, H } = this;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#12161d';
    ctx.fillRect(0, 0, W, H);
    this.hits = [];
    if (!this.duration) {
      ctx.fillStyle = '#6b7385';
      ctx.font = '13px Segoe UI';
      ctx.fillText('Carga un vídeo para empezar a etiquetar.', 16, 40);
      return;
    }

    // Eje de tiempos
    const span = this.span;
    const steps = [5, 10, 15, 30, 60, 120, 300, 600, 900];
    const step = steps.find((s) => (s / span) * this.trackW > 70) || 1200;
    ctx.fillStyle = '#171c25';
    ctx.fillRect(this.labelW, 0, W - this.labelW, this.axisH);
    ctx.font = '11px Segoe UI';
    ctx.textBaseline = 'middle';
    for (let t = Math.floor(this.viewStart / step) * step; t <= this.viewStart + span; t += step) {
      const x = this.t2x(t);
      if (x < this.labelW) continue;
      ctx.fillStyle = '#2a303c';
      ctx.fillRect(x, this.axisH, 1, H);
      ctx.fillStyle = '#8f98a8';
      ctx.fillText(fmtTime(t), x + 3, this.axisH / 2);
    }

    // Filas
    const rows = this.rows();
    const rh = this.rowH(rows.length);
    const contentH = rows.length * rh;
    this.scrollY = clamp(this.scrollY, 0, Math.max(0, contentH - (H - this.axisH)));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, this.axisH, W, H - this.axisH);
    ctx.clip();
    const byCat = {};
    for (const e of this.data.events) (byCat[e.cat] = byCat[e.cat] || []).push(e);
    const homeC = this.data.teams ? this.data.teams.home.color : '#1e88e5';
    const awayC = this.data.teams ? this.data.teams.away.color : '#e53935';

    rows.forEach((cat, i) => {
      const y = this.axisH + i * rh - this.scrollY;
      if (y + rh < this.axisH || y > H) return;
      ctx.fillStyle = i % 2 ? '#141922' : '#161b24';
      ctx.fillRect(0, y, W, rh);
      // Cuadro de color con la abreviatura del botón (se distingue sin depender del color)
      const ab = catAbbr(cat);
      ctx.fillStyle = cat.color;
      ctx.fillRect(4, y + 2, 34, rh - 4);
      ctx.fillStyle = textOn(cat.color);
      ctx.font = 'bold 10px Segoe UI';
      ctx.textAlign = 'center';
      ctx.fillText(ab, 21, y + rh / 2);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#c9d0dc';
      ctx.font = '12px Segoe UI';
      ctx.textBaseline = 'middle';
      const list = byCat[cat.id] || [];
      const label = `${cat.name}`;
      ctx.fillText(label.length > 14 ? label.slice(0, 13) + '…' : label, 44, y + rh / 2);
      ctx.fillStyle = '#6b7385';
      ctx.textAlign = 'right';
      ctx.fillText(String(list.length), this.labelW - 8, y + rh / 2);
      ctx.textAlign = 'left';

      for (const e of list) {
        const x1 = Math.max(this.labelW, this.t2x(e.start));
        const x2 = Math.min(W, this.t2x(e.end));
        if (x2 < this.labelW || x1 > W) continue;
        const w = Math.max(3, x2 - x1);
        const half = (rh - 6) / 2;
        const by = e.team === 'away' ? y + 3 + half : y + 3;
        ctx.fillStyle = cat.color;
        ctx.globalAlpha = e.team === 'away' ? 0.7 : 1;
        ctx.fillRect(x1, by, w, half);
        ctx.globalAlpha = 1;
        ctx.fillStyle = e.team === 'away' ? awayC : homeC;
        ctx.fillRect(x1, by, 2, half);
        if (w > 30 && half >= 8) { // abreviatura dentro de la barra
          ctx.fillStyle = textOn(cat.color);
          ctx.font = `bold ${Math.min(10, half - 1)}px Segoe UI`;
          ctx.fillText(ab, x1 + 5, by + half / 2 + 0.5);
        }
        if (e.id === this.data.selectedId) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.strokeRect(x1 - 1, by - 1, w + 2, half + 2);
        }
        if (e.rating) {
          ctx.fillStyle = e.rating > 0 ? '#22c55e' : '#ef4444';
          ctx.fillRect(x1 + w - 4, by, 4, half);
        }
        this.hits.push({ x1, x2: x1 + w, y1: by, y2: by + half, e });
      }
    });
    ctx.restore();

    // Separador de etiquetas
    ctx.fillStyle = '#2a303c';
    ctx.fillRect(this.labelW - 1, 0, 1, H);

    // 2ª parte
    if (this.data.secondHalf != null) {
      const x = this.t2x(this.data.secondHalf);
      if (x >= this.labelW) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(x, 0, 2, H);
        ctx.font = 'bold 10px Segoe UI';
        ctx.fillText('2ª', x + 4, this.axisH + 8);
      }
    }

    // Dibujos (rombos en el eje)
    for (const a of this.data.annotations) {
      const x = this.t2x(a.t);
      if (x < this.labelW || x > W) continue;
      ctx.fillStyle = '#ffeb3b';
      ctx.beginPath();
      ctx.moveTo(x, this.axisH - 10); ctx.lineTo(x + 5, this.axisH - 5); ctx.lineTo(x, this.axisH); ctx.lineTo(x - 5, this.axisH - 5);
      ctx.closePath();
      ctx.fill();
    }

    if (!rows.length) {
      ctx.fillStyle = '#6b7385';
      ctx.font = '13px Segoe UI';
      ctx.fillText('Aún no hay acciones etiquetadas. Usa la botonera de la derecha o sus teclas.', this.labelW + 16, this.axisH + 30);
    }

    // Cabezal
    const px = this.t2x(this.time);
    if (px >= this.labelW && px <= W) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2, H);
      ctx.beginPath();
      ctx.moveTo(px - 6, 0); ctx.lineTo(px + 6, 0); ctx.lineTo(px, 8);
      ctx.closePath();
      ctx.fill();
    }
  }

  pos(e) { const r = this.c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  down(e) {
    if (!this.duration) return;
    const { x, y } = this.pos(e);
    if (x < this.labelW) return;
    const hit = y > this.axisH && this.hits.find((h) => x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2);
    if (hit) { this.onSelect(hit.e); return; }
    this.dragging = true;
    this.onSeek(clamp(this.x2t(x), 0, this.duration));
  }

  move(e) {
    if (!this.dragging) return;
    const { x } = this.pos(e);
    this.onSeek(clamp(this.x2t(Math.max(this.labelW, x)), 0, this.duration));
  }

  hover(e) {
    const { x, y } = this.pos(e);
    const hit = this.hits.find((h) => x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2);
    if (hit) {
      const cat = this.data.categories.find((c) => c.id === hit.e.cat);
      this.c.title = `${cat ? cat.name : ''} · ${fmtTime(hit.e.start)} – ${fmtTime(hit.e.end)}${hit.e.notes ? '\n' + hit.e.notes : ''}`;
      this.c.style.cursor = 'pointer';
    } else {
      this.c.title = '';
      this.c.style.cursor = x > this.labelW ? 'text' : 'default';
    }
  }

  wheel(e) {
    if (!this.duration) return;
    e.preventDefault();
    const { x } = this.pos(e);
    if (e.ctrlKey) {
      const t = x > this.labelW ? this.x2t(x) : this.time;
      this.setZoom(this.zoom * (e.deltaY < 0 ? 1.25 : 0.8), t);
      if (this.onZoom) this.onZoom(this.zoom);
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      this.viewStart += ((e.deltaX || e.deltaY) / this.trackW) * this.span;
      this.clampView();
    } else {
      this.scrollY += e.deltaY * 0.5;
    }
    this.needs = true;
  }
}
