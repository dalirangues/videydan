// Estadísticas del partido e informe PDF
const Stats = {
  period: 'all',

  filtered(p) {
    const sh = p.meta.secondHalf;
    return p.events.filter((e) => {
      if (this.period === 'all' || sh == null) return true;
      return this.period === '1' ? e.t < sh : e.t >= sh;
    });
  },

  compute(p) {
    const evs = this.filtered(p);
    const byCat = p.categories.map((c) => {
      const list = evs.filter((e) => e.cat === c.id);
      const home = list.filter((e) => e.team === 'home');
      const away = list.filter((e) => e.team === 'away');
      const rated = home.filter((e) => e.rating);
      const pos = home.filter((e) => e.rating > 0).length;
      return {
        cat: c, home: home.length, away: away.length,
        pct: rated.length ? Math.round((pos / rated.length) * 100) : null,
        dur: home.reduce((a, e) => a + (e.end - e.start), 0),
      };
    }).filter((r) => r.home + r.away > 0);

    const players = (p.roster.home || []).map((pl) => {
      const list = evs.filter((e) => e.team === 'home' && (e.players || []).includes(pl.id));
      const per = {};
      for (const e of list) per[e.cat] = (per[e.cat] || 0) + 1;
      return { pl, total: list.length, per, pos: list.filter((e) => e.rating > 0).length, neg: list.filter((e) => e.rating < 0).length };
    }).filter((r) => r.total > 0).sort((a, b) => b.total - a.total);

    const find = (n) => p.categories.find((c) => c.name.toLowerCase().startsWith(n));
    const cnt = (cat, team) => (cat ? evs.filter((e) => e.cat === cat.id && e.team === team).length : null);
    const gol = find('gol'), tiro = find('tiro'), rec = find('recuper'), per = find('pérdida') || find('perdida');
    const kpis = [
      { k: 'Acciones etiquetadas', v: evs.length },
      gol && { k: 'Goles', v: `${cnt(gol, 'home')} <small>– ${cnt(gol, 'away')}</small>` },
      tiro && { k: 'Tiros', v: `${cnt(tiro, 'home')} <small>– ${cnt(tiro, 'away')}</small>` },
      rec && { k: 'Recuperaciones', v: cnt(rec, 'home') },
      per && { k: 'Pérdidas', v: cnt(per, 'home') },
    ].filter(Boolean);

    // Actividad por tramos de 5 minutos
    const dur = Math.max(1, ...p.events.map((e) => e.end), App.video ? App.video.duration || 0 : 0);
    const bins = Math.ceil(dur / 300);
    const act = Array.from({ length: bins }, (_, i) => ({ t: i * 300, home: 0, away: 0 }));
    for (const e of evs) { const b = act[Math.min(bins - 1, Math.floor(e.t / 300))]; if (b) b[e.team]++; }

    return { evs, byCat, players, kpis, act };
  },

  render(p) {
    const body = $('#statsBody');
    const s = this.compute(p);
    const H = p.teams.home, A = p.teams.away;
    $('#statsTitle').textContent = `${H.name} vs ${p.meta.rival || A.name}`;
    const catsWithPlayers = p.categories.filter((c) => s.players.some((r) => r.per[c.id]));

    body.innerHTML = `
      <div class="kpis">${s.kpis.map((k) => `<div class="kpi"><div class="k">${esc(k.k)}</div><div class="v">${k.v}</div></div>`).join('')}</div>
      <div class="cards">
        <div class="card"><h3>Acciones por categoría</h3>
          <div class="legend"><span><i style="background:${H.color}"></i>${esc(H.name)}</span><span><i style="background:${A.color}"></i>${esc(p.meta.rival || A.name)}</span></div>
          <canvas id="chBars"></canvas></div>
        <div class="card"><h3>Tabla por categoría</h3><div class="scroll-x"><table class="st">
          <tr><th>Categoría</th><th>${esc(H.name)}</th><th>${esc(p.meta.rival || A.name)}</th><th>% positivas</th><th>Tiempo</th></tr>
          ${s.byCat.map((r) => `<tr><td><span class="dot" style="background:${r.cat.color}"></span>${esc(r.cat.name)}</td><td>${r.home}</td><td>${r.away}</td><td>${r.pct == null ? '–' : r.pct + '%'}</td><td>${fmtTime(r.dur)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin datos</td></tr>'}
        </table></div></div>
        <div class="card"><h3>Mapa de la pista
          <select id="mapCat"><option value="">Todas las categorías</option>${p.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></h3>
          <canvas id="chCourt"></canvas>
          <p class="muted small">Las posiciones se marcan al editar cada evento (clic sobre la pista). ${esc(H.name)} ataca hacia la derecha.</p></div>
        <div class="card"><h3>Actividad cada 5 minutos</h3><canvas id="chAct"></canvas></div>
        <div class="card wide"><h3>Jugadores (${esc(H.name)})</h3><div class="scroll-x"><table class="st">
          <tr><th>Jugador</th><th>Total</th><th>+</th><th>−</th>${catsWithPlayers.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr>
          ${s.players.map((r) => `<tr><td>${esc(r.pl.num ? r.pl.num + '. ' : '')}${esc(r.pl.name)}</td><td>${r.total}</td><td class="rate-pos">${r.pos}</td><td class="rate-neg">${r.neg}</td>${catsWithPlayers.map((c) => `<td>${r.per[c.id] || ''}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="4" class="muted">Asigna jugadores a los eventos para ver sus datos (añádelos en ⚙ Configurar → Jugadores).</td></tr>`}
        </table></div></div>
      </div>`;

    this.drawBars($('#chBars'), s, p);
    this.drawAct($('#chAct'), s, p);
    const drawMap = () => this.drawCourtMap($('#chCourt'), p, s.evs, $('#mapCat').value);
    $('#mapCat').addEventListener('change', drawMap);
    drawMap();
    this.last = s;
  },

  setupCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth || 500;
    c.style.height = h + 'px';
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  },

  drawBars(c, s, p, light = false) {
    const rowH = 24;
    const { ctx, w, h } = this.setupCanvas(c, Math.max(60, s.byCat.length * rowH + 10));
    const ink = light ? '#222' : '#c9d0dc';
    const max = Math.max(1, ...s.byCat.map((r) => Math.max(r.home, r.away)));
    const lw = 150, mid = lw + (w - lw) / 2;
    ctx.font = '12px Segoe UI';
    ctx.textBaseline = 'middle';
    s.byCat.forEach((r, i) => {
      const y = 5 + i * rowH;
      ctx.fillStyle = ink;
      ctx.textAlign = 'left';
      ctx.fillText(r.cat.name, 0, y + rowH / 2);
      const half = (w - lw) / 2 - 24;
      const hw = (r.home / max) * half, aw = (r.away / max) * half;
      ctx.fillStyle = p.teams.home.color;
      ctx.fillRect(mid - hw, y + 4, hw, rowH - 8);
      ctx.fillStyle = p.teams.away.color;
      ctx.fillRect(mid + 1, y + 4, aw, rowH - 8);
      ctx.fillStyle = ink;
      ctx.textAlign = 'right';
      ctx.fillText(r.home, mid - hw - 4, y + rowH / 2);
      ctx.textAlign = 'left';
      ctx.fillText(r.away, mid + aw + 5, y + rowH / 2);
    });
    ctx.fillStyle = light ? '#999' : '#3a4250';
    ctx.fillRect(mid, 0, 1, h);
    if (!s.byCat.length) { ctx.fillStyle = '#8f98a8'; ctx.fillText('Sin datos todavía', 10, 25); }
  },

  drawAct(c, s, p, light = false) {
    const { ctx, w, h } = this.setupCanvas(c, 200);
    const ink = light ? '#444' : '#8f98a8';
    const n = s.act.length;
    const max = Math.max(1, ...s.act.map((b) => b.home + b.away));
    const bw = (w - 30) / Math.max(1, n);
    ctx.font = '10px Segoe UI';
    s.act.forEach((b, i) => {
      const x = 30 + i * bw;
      const hh = (b.home / max) * (h - 30), ah = (b.away / max) * (h - 30);
      ctx.fillStyle = p.teams.home.color;
      ctx.fillRect(x + 2, h - 18 - hh, bw - 4, hh);
      ctx.fillStyle = p.teams.away.color;
      ctx.fillRect(x + 2, h - 18 - hh - ah, bw - 4, ah);
      if (n < 25 || i % 2 === 0) { ctx.fillStyle = ink; ctx.fillText(Math.round(b.t / 60) + "'", x + 2, h - 5); }
    });
    if (p.meta.secondHalf != null) {
      const x = 30 + (p.meta.secondHalf / 300) * bw;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(x, 0, 2, h - 16);
    }
  },

  drawCourtMap(c, p, evs, catId, light = false) {
    const { ctx, w, h } = this.setupCanvas(c, Math.min(320, (c.clientWidth || 500) / 2));
    const g = drawCourt(ctx, 0, 0, w, h, { fill: light ? '#2d6f9c' : '#1f5f8b' });
    for (const e of evs) {
      if (!e.pos || (catId && e.cat !== catId)) continue;
      const cat = p.categories.find((x) => x.id === e.cat);
      const x = g.ox + e.pos.x * g.w, y = g.oy + e.pos.y * g.h;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fillStyle = cat ? cat.color : '#fff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = e.team === 'away' ? p.teams.away.color : '#fff';
      ctx.stroke();
    }
  },

  csv(p) {
    const cat = (id) => (p.categories.find((c) => c.id === id) || {}).name || '';
    const pl = (ids) => (ids || []).map((id) => {
      const x = [...p.roster.home, ...p.roster.away].find((r) => r.id === id);
      return x ? `${x.num ? x.num + ' ' : ''}${x.name}` : '';
    }).join(' / ');
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows = [['Titular', 'Categoría', 'Equipo', 'Inicio', 'Fin', 'Momento', 'Parte', 'Jugadores', 'Valoración', 'Pos X', 'Pos Y', 'Notas']];
    const sh = p.meta.secondHalf;
    for (const e of [...p.events].sort((a, b) => a.t - b.t)) {
      rows.push([labelOf(e), cat(e.cat), e.team === 'home' ? p.teams.home.name : (p.meta.rival || p.teams.away.name), fmtTime(e.start), fmtTime(e.end), fmtTime(e.t),
        sh == null ? '' : (e.t < sh ? '1' : '2'), pl(e.players), e.rating > 0 ? 'Positiva' : e.rating < 0 ? 'Negativa' : '',
        e.pos ? e.pos.x.toFixed(3) : '', e.pos ? e.pos.y.toFixed(3) : '', e.notes || '']);
    }
    return '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n');
  },

  reportHtml(p) {
    const s = this.compute(p);
    const H = p.teams.home, A = p.teams.away;
    const mk = (fn, w) => { const c = document.createElement('canvas'); c.style.width = w + 'px'; document.body.append(c); Object.defineProperty(c, 'clientWidth', { value: w }); fn(c); const u = c.toDataURL('image/png'); c.remove(); return u; };
    const bars = mk((c) => this.drawBars(c, s, p, true), 700);
    const act = mk((c) => this.drawAct(c, s, p, true), 700);
    const court = mk((c) => this.drawCourtMap(c, p, s.evs, '', true), 640);
    const per = { all: 'Partido completo', 1: '1ª parte', 2: '2ª parte' }[this.period];
    return `<!doctype html><html><head><meta charset="utf-8"><style>
      body{font-family:'Segoe UI',sans-serif;color:#1d2433;margin:0;padding:28px 34px;font-size:12px}
      .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid ${H.color};padding-bottom:10px;margin-bottom:16px}
      h1{margin:0;font-size:22px} .sub{color:#667} .brand{font-weight:800;color:${H.color};font-size:14px}
      h2{font-size:14px;margin:18px 0 8px;color:${H.color}}
      .k{display:flex;gap:10px;flex-wrap:wrap}.k div{border:1px solid #dde;border-radius:8px;padding:8px 12px;min-width:110px}
      .k b{display:block;font-size:20px} table{width:100%;border-collapse:collapse} td,th{padding:4px 6px;border-bottom:1px solid #e3e6ee;text-align:right}
      td:first-child,th:first-child{text-align:left} th{color:#667;font-size:11px} img{max-width:100%} .pb{page-break-before:always}
      .dot{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px}
    </style></head><body>
      <div class="hd"><div><div class="brand">VIDEYDAN 1.0 · Informe de partido</div><h1>${esc(H.name)} vs ${esc(p.meta.rival || A.name)}</h1>
      <div class="sub">${esc(p.meta.competicion || '')} ${p.meta.fecha ? '· ' + esc(p.meta.fecha) : ''} ${p.meta.lugar ? '· ' + esc(p.meta.lugar) : ''} ${p.meta.resultado ? '· Resultado: ' + esc(p.meta.resultado) : ''}</div></div>
      <div class="sub">${esc(per)}</div></div>
      <div class="k">${s.kpis.map((k) => `<div>${esc(k.k)}<b>${String(k.v).replace(/<\/?small>/g, '')}</b></div>`).join('')}</div>
      <h2>Acciones por categoría</h2><img src="${bars}">
      <table><tr><th>Categoría</th><th>${esc(H.name)}</th><th>${esc(p.meta.rival || A.name)}</th><th>% positivas</th><th>Tiempo</th></tr>
      ${s.byCat.map((r) => `<tr><td><span class="dot" style="background:${r.cat.color}"></span>${esc(r.cat.name)}</td><td>${r.home}</td><td>${r.away}</td><td>${r.pct == null ? '–' : r.pct + '%'}</td><td>${fmtTime(r.dur)}</td></tr>`).join('')}</table>
      <h2 class="pb">Actividad cada 5 minutos</h2><img src="${act}">
      <h2>Mapa de acciones</h2><img src="${court}">
      ${s.players.length ? `<h2>Jugadores</h2><table><tr><th>Jugador</th><th>Acciones</th><th>Positivas</th><th>Negativas</th></tr>
      ${s.players.map((r) => `<tr><td>${esc(r.pl.num ? r.pl.num + '. ' : '')}${esc(r.pl.name)}</td><td>${r.total}</td><td>${r.pos}</td><td>${r.neg}</td></tr>`).join('')}</table>` : ''}
    </body></html>`;
  },
};
