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
    case 'player': {
      const r = 17 * sc;
      const x = X(s.x), y = Y(s.y);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.5 * sc;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = isLight(s.color) ? '#111' : '#fff';
      ctx.font = `bold ${Math.round(17 * sc)}px Segoe UI, sans-serif`;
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
