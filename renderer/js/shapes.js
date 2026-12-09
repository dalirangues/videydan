// Dibujo de formas (pizarra sobre el vídeo) y de la pista de fútbol sala
// Las coordenadas de las formas están normalizadas (0-1) respecto al fotograma.

function shapeScale(H) { return H / 720; }

function drawArrowHead(ctx, x1, y1, x2, y2, size) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(a - 0.45), y2 - size * Math.sin(a - 0.45));
  ctx.lineTo(x2 - size * Math.cos(a + 0.45), y2 - size * Math.sin(a + 0.45));
  ctx.closePath();
  ctx.fill();
}

function drawShape(ctx, s, W, H) {
  const sc = shapeScale(H);
  const lw = (s.w || 5) * sc;
  const X = (v) => v * W;
  const Y = (v) => v * H;
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 4 * sc;

  switch (s.type) {
    case 'pen': {
      if (!s.pts || s.pts.length < 2) break;
      ctx.beginPath();
      ctx.moveTo(X(s.pts[0][0]), Y(s.pts[0][1]));
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(X(s.pts[i][0]), Y(s.pts[i][1]));
      ctx.stroke();
      break;
    }
    case 'line':
    case 'arrow':
    case 'dash': {
      const x1 = X(s.x1), y1 = Y(s.y1), x2 = X(s.x2), y2 = Y(s.y2);
      const head = Math.max(12 * sc, lw * 3.2);
      const len = Math.hypot(x2 - x1, y2 - y1);
      let ex = x2, ey = y2;
      if (s.type !== 'line' && len > head) { ex = x2 - ((x2 - x1) / len) * head * 0.8; ey = y2 - ((y2 - y1) / len) * head * 0.8; }
      if (s.type === 'dash') ctx.setLineDash([lw * 2.4, lw * 2]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.type !== 'line') drawArrowHead(ctx, x1, y1, x2, y2, head);
      break;
    }
    case 'ellipse': {
      const cx = X((s.x1 + s.x2) / 2), cy = Y((s.y1 + s.y2) / 2);
      const rx = Math.abs(X(s.x2) - X(s.x1)) / 2, ry = Math.abs(Y(s.y2) - Y(s.y1)) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'zone': {
      const x = X(Math.min(s.x1, s.x2)), y = Y(Math.min(s.y1, s.y2));
      const w = Math.abs(X(s.x2) - X(s.x1)), h = Math.abs(Y(s.y2) - Y(s.y1));
      ctx.shadowBlur = 0;
      ctx.fillStyle = hexToRgba(s.color, 0.28);
      ctx.fillRect(x, y, w, h);
      ctx.setLineDash([lw * 1.5, lw * 1.2]);
      ctx.lineWidth = Math.max(2 * sc, lw * 0.6);
      ctx.strokeRect(x, y, w, h);
      break;
    }
    case 'spot': {
      const cx = X((s.x1 + s.x2) / 2), cy = Y((s.y1 + s.y2) / 2);
      const rx = Math.max(4, Math.abs(X(s.x2) - X(s.x1)) / 2), ry = Math.max(4, Math.abs(Y(s.y2) - Y(s.y1)) / 2);
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fill('evenodd');
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(2 * sc, lw * 0.6);
      ctx.stroke();
      break;
    }
    case 'cone': {
      // Ángulo / campo libre: dos líneas desde un punto (el jugador) con el hueco sombreado
      const ox = X(s.x), oy = Y(s.y), ax = X(s.ax), ay = Y(s.ay), bx = X(s.bx), by = Y(s.by);
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ax, ay); ctx.lineTo(bx, by); ctx.closePath();
      ctx.fillStyle = hexToRgba(s.color, 0.2);
      ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ox, oy); ctx.lineTo(bx, by);
      ctx.stroke();
      // Arco que marca la abertura
      const a1 = Math.atan2(ay - oy, ax - ox), a2 = Math.atan2(by - oy, bx - ox);
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const rr = Math.min(Math.hypot(ax - ox, ay - oy), Math.hypot(bx - ox, by - oy)) * 0.22;
      ctx.lineWidth = Math.max(2 * sc, lw * 0.5);
      ctx.beginPath(); ctx.arc(ox, oy, Math.max(8 * sc, rr), a1, a1 + d, d < 0); ctx.stroke();
      break;
    }
    case 'player': {
      const r = 17 * sc * (s.scale || 1);
      const x = X(s.x), y = Y(s.y);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.5 * sc;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = isLight(s.color) ? '#111' : '#fff';
      ctx.font = `bold ${Math.round(17 * sc * (s.scale || 1))}px Segoe UI, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(s.label || ''), x, y + 1 * sc);
      break;
    }
    case 'text': {
      const size = Math.round((s.size || 30) * sc);
      ctx.font = `bold ${size}px Segoe UI, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(3, size / 6);
      ctx.strokeStyle = 'rgba(0,0,0,.85)';
      ctx.strokeText(s.text, X(s.x), Y(s.y));
      ctx.fillText(s.text, X(s.x), Y(s.y));
      break;
    }
    default: break;
  }
  ctx.restore();
}

function isLight(hex) {
  const h = (hex || '#000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 160;
}

function drawShapes(ctx, shapes, W, H) {
  // Los focos primero para que el resto se vea encima
  for (const s of shapes) if (s.type === 'spot') drawShape(ctx, s, W, H);
  for (const s of shapes) if (s.type !== 'spot') drawShape(ctx, s, W, H);
}

// ---------- Edición de formas: caja, asas, selección y arrastre ----------
let _measureCtx = null;
function textBox(s, W, H) {
  const sc = shapeScale(H);
  const size = Math.round((s.size || 30) * sc);
  if (!_measureCtx) _measureCtx = document.createElement('canvas').getContext('2d');
  _measureCtx.font = `bold ${size}px Segoe UI, sans-serif`;
  const w = _measureCtx.measureText(s.text || '').width;
  return { x: s.x * W, y: s.y * H, w: Math.max(10, w), h: size * 1.2 };
}

// Caja en píxeles que ocupa la forma
function shapeBox(s, W, H) {
  if (s.type === 'text') return textBox(s, W, H);
  if (s.type === 'player') { const r = 17 * shapeScale(H) * (s.scale || 1); return { x: s.x * W - r, y: s.y * H - r, w: 2 * r, h: 2 * r }; }
  if (s.type === 'pen' || s.type === 'cone') {
    const pts = s.type === 'cone' ? [[s.x, s.y], [s.ax, s.ay], [s.bx, s.by]] : s.pts;
    const xs = pts.map((p) => p[0] * W), ys = pts.map((p) => p[1] * H);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  const x = Math.min(s.x1, s.x2) * W, y = Math.min(s.y1, s.y2) * H;
  return { x, y, w: Math.abs(s.x2 - s.x1) * W, h: Math.abs(s.y2 - s.y1) * H };
}

// Asas para cambiar el tamaño o los extremos (en píxeles)
function shapeHandles(s, W, H) {
  switch (s.type) {
    case 'line': case 'arrow': case 'dash':
      return [{ k: 'p1', x: s.x1 * W, y: s.y1 * H }, { k: 'p2', x: s.x2 * W, y: s.y2 * H }];
    case 'ellipse': case 'zone': case 'spot':
      return [{ k: 'a', x: s.x1 * W, y: s.y1 * H }, { k: 'b', x: s.x2 * W, y: s.y2 * H }, { k: 'c', x: s.x1 * W, y: s.y2 * H }, { k: 'd', x: s.x2 * W, y: s.y1 * H }];
    case 'cone': return [{ k: 'o', x: s.x * W, y: s.y * H }, { k: 'ca', x: s.ax * W, y: s.ay * H }, { k: 'cb', x: s.bx * W, y: s.by * H }];
    case 'text': { const b = textBox(s, W, H); return [{ k: 'size', x: b.x + b.w, y: b.y + b.h }]; }
    case 'player': { const b = shapeBox(s, W, H); return [{ k: 'size', x: b.x + b.w, y: b.y + b.h }]; }
    default: return [];
  }
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L = dx * dx + dy * dy;
  const t = L ? clamp(((px - x1) * dx + (py - y1) * dy) / L, 0, 1) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// ¿El punto (px,py en píxeles) toca la forma?
function hitShape(s, px, py, W, H) {
  const tol = 10;
  switch (s.type) {
    case 'line': case 'arrow': case 'dash': return segDist(px, py, s.x1 * W, s.y1 * H, s.x2 * W, s.y2 * H) < tol;
    case 'cone': {
      const o = [s.x * W, s.y * H], a = [s.ax * W, s.ay * H], b = [s.bx * W, s.by * H];
      if (segDist(px, py, ...o, ...a) < tol || segDist(px, py, ...o, ...b) < tol) return true;
      const sg = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]);
      const P = [px, py], d1 = sg(P, o, a), d2 = sg(P, a, b), d3 = sg(P, b, o);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    }
    case 'pen': for (let i = 1; i < s.pts.length; i++) if (segDist(px, py, s.pts[i - 1][0] * W, s.pts[i - 1][1] * H, s.pts[i][0] * W, s.pts[i][1] * H) < tol) return true; return false;
    case 'ellipse': case 'spot': {
      const b = shapeBox(s, W, H);
      const rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
      const d = Math.hypot((px - b.x - rx) / rx, (py - b.y - ry) / ry);
      return d < 1 + tol / Math.min(rx, ry);
    }
    default: { const b = shapeBox(s, W, H); return px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol; }
  }
}

// Índice de la forma de más arriba bajo el punto (o -1)
function shapeAt(shapes, px, py, W, H) {
  for (let i = shapes.length - 1; i >= 0; i--) if (hitShape(shapes[i], px, py, W, H)) return i;
  return -1;
}

function handleAt(s, px, py, W, H) {
  for (const h of shapeHandles(s, W, H)) if (Math.hypot(px - h.x, py - h.y) < 11) return h.k;
  return null;
}

// Desplaza una forma (dx, dy normalizados)
function moveShape(s, dx, dy) {
  if (s.type === 'pen') s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]);
  else if (s.type === 'text' || s.type === 'player') { s.x += dx; s.y += dy; }
  else if (s.type === 'cone') { s.x += dx; s.y += dy; s.ax += dx; s.ay += dy; s.bx += dx; s.by += dy; }
  else { s.x1 += dx; s.x2 += dx; s.y1 += dy; s.y2 += dy; }
}

// Arrastra un asa hasta el punto (nx, ny normalizados). orig = copia de la forma al empezar.
function dragHandle(s, k, nx, ny, W, H, orig) {
  if (k === 'o') { s.x = nx; s.y = ny; }
  else if (k === 'ca') { s.ax = nx; s.ay = ny; }
  else if (k === 'cb') { s.bx = nx; s.by = ny; }
  else if (k === 'p1' || k === 'a') { s.x1 = nx; s.y1 = ny; }
  else if (k === 'p2' || k === 'b') { s.x2 = nx; s.y2 = ny; }
  else if (k === 'c') { s.x1 = nx; s.y2 = ny; }
  else if (k === 'd') { s.x2 = nx; s.y1 = ny; }
  else if (k === 'size') {
    const b = shapeBox(orig, W, H);
    const f = clamp(Math.max((nx * W - b.x) / Math.max(1, b.w), (ny * H - b.y) / Math.max(1, b.h)), 0.25, 6);
    if (s.type === 'text') s.size = clamp(Math.round((orig.size || 30) * f), 10, 160);
    else s.scale = clamp((orig.scale || 1) * f, 0.4, 4);
  }
}

// Marco de selección con sus asas
function drawSelection(ctx, s, W, H) {
  const b = shapeBox(s, W, H);
  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
  ctx.setLineDash([]);
  for (const h of shapeHandles(s, W, H)) {
    ctx.beginPath();
    ctx.arc(h.x, h.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

// Ángulo nuevo: del origen hacia (tx,ty), con una abertura de ±half radianes (en píxeles para que no se deforme)
function coneFrom(x, y, tx, ty, W, H, half = 0.33) {
  const dx = (tx - x) * W, dy = (ty - y) * H;
  const L = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  return { ax: x + (L * Math.cos(a - half)) / W, ay: y + (L * Math.sin(a - half)) / H, bx: x + (L * Math.cos(a + half)) / W, by: y + (L * Math.sin(a + half)) / H };
}

// Renderiza un dibujo en un PNG transparente del tamaño del vídeo (para exportar)
function shapesToPng(shapes, W, H) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  drawShapes(c.getContext('2d'), shapes, W, H);
  return c.toDataURL('image/png');
}

// ---------- Pista de fútbol sala (40 x 20 m) ----------
function drawCourt(ctx, x, y, w, h, opts = {}) {
  const s = Math.min(w / 40, h / 20);
  const ox = x + (w - 40 * s) / 2;
  const oy = y + (h - 20 * s) / 2;
  const P = (mx, my) => [ox + mx * s, oy + my * s];
  ctx.save();
  ctx.fillStyle = opts.fill || '#1f5f8b';
  ctx.fillRect(ox, oy, 40 * s, 20 * s);
  ctx.strokeStyle = opts.line || 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(1, s * 0.12);
  ctx.strokeRect(ox, oy, 40 * s, 20 * s);
  // Medio campo
  ctx.beginPath(); ctx.moveTo(...P(20, 0)); ctx.lineTo(...P(20, 20)); ctx.stroke();
  ctx.beginPath(); ctx.arc(...P(20, 10), 3 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  ctx.beginPath(); ctx.arc(...P(20, 10), s * 0.2, 0, Math.PI * 2); ctx.fill();
  // Áreas
  for (const side of [0, 1]) {
    const gx = side ? 40 : 0;
    const dir = side ? -1 : 1;
    ctx.beginPath();
    const [p1x, p1y] = P(gx, 8.5);
    const [p2x, p2y] = P(gx, 11.5);
    if (!side) {
      ctx.arc(p1x, p1y, 6 * s, -Math.PI / 2, 0);
      ctx.lineTo(...P(6, 11.5));
      ctx.arc(p2x, p2y, 6 * s, 0, Math.PI / 2);
    } else {
      ctx.arc(p1x, p1y, 6 * s, -Math.PI / 2, -Math.PI, true);
      ctx.lineTo(...P(34, 11.5));
      ctx.arc(p2x, p2y, 6 * s, Math.PI, Math.PI / 2, true);
    }
    ctx.stroke();
    // Puntos de penalti y doble penalti
    for (const d of [6, 10]) { ctx.beginPath(); ctx.arc(...P(gx + dir * d, 10), s * 0.18, 0, Math.PI * 2); ctx.fill(); }
    // Portería
    ctx.strokeRect(...P(side ? 40 : -0.8, 8.5), 0.8 * s, 3 * s);
  }
  ctx.restore();
  return { ox, oy, s, w: 40 * s, h: 20 * s };
}
