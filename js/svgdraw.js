/**
 * 极简 SVG → Canvas 渲染器（只覆盖人物 SVG 用到的子集）：
 * rect / ellipse / circle / path / g，填充或描边（纯色、线性渐变、径向渐变），
 * opacity / stroke-opacity / stroke-linecap / transform="rotate(a cx cy)"。
 * 小游戏没有 DOM / Path2D，这里自己解析路径命令并直接调用 ctx。
 */

function parseAttrs(s) {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(s))) out[m[1]] = m[2];
  return out;
}

function parsePct(v, def) {
  if (v == null || v === '') return def;
  v = String(v).trim();
  if (v.endsWith('%')) return parseFloat(v) / 100;
  return parseFloat(v);
}

function parseSvg(str) {
  const grads = {};
  // 渐变定义
  const gre = /<(linearGradient|radialGradient)([^>]*)>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = gre.exec(str))) {
    const a = parseAttrs(m[2]);
    const stops = [];
    const sre = /<stop([^>]*)\/?>/g;
    let sm;
    while ((sm = sre.exec(m[3]))) {
      const sa = parseAttrs(sm[1]);
      stops.push([parsePct(sa.offset, 0), sa['stop-color'] || '#000', sa['stop-opacity'] != null ? parseFloat(sa['stop-opacity']) : 1]);
    }
    if (m[1] === 'linearGradient') {
      grads[a.id] = { type: 'lin', x1: parsePct(a.x1, 0), y1: parsePct(a.y1, 0), x2: parsePct(a.x2, 1), y2: parsePct(a.y2, 0), stops };
    } else {
      grads[a.id] = { type: 'rad', cx: parsePct(a.cx, 0.5), cy: parsePct(a.cy, 0.5), r: parsePct(a.r, 0.5), stops };
    }
  }
  const body = str.replace(/<defs>[\s\S]*?<\/defs>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const ops = [];
  const stack = [{}];
  const tre = /<(\/?)(g|rect|ellipse|circle|path|svg)\b([^>]*?)(\/?)>/g;
  while ((m = tre.exec(body))) {
    const closing = m[1] === '/';
    const tag = m[2];
    if (tag === 'svg') continue;
    if (tag === 'g') {
      if (closing) { if (stack.length > 1) stack.pop(); }
      else {
        const a = parseAttrs(m[3]);
        const inh = Object.assign({}, stack[stack.length - 1], a);
        if (stack[stack.length - 1].opacity != null && a.opacity != null) inh.opacity = String(parseFloat(stack[stack.length - 1].opacity) * parseFloat(a.opacity));
        if (m[4] !== '/') stack.push(inh);
      }
      continue;
    }
    if (closing) continue;
    const a = Object.assign({}, stack[stack.length - 1], parseAttrs(m[3]));
    a.__tag = tag;
    ops.push(a);
  }
  return { grads, ops };
}

// ---------- 路径 ----------
const NUM_RE = /[MmLlHhVvCcSsQqTtZz]|-?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?/g;

function tracePath(ctx, d, bb) {
  const toks = d.match(NUM_RE) || [];
  let i = 0;
  let cmd = '';
  let x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const num = () => parseFloat(toks[i++]);
  const isNum = () => i < toks.length && !/[A-Za-z]/.test(toks[i]);
  const add = (px, py) => { if (px < bb[0]) bb[0] = px; if (py < bb[1]) bb[1] = py; if (px > bb[2]) bb[2] = px; if (py > bb[3]) bb[3] = py; };
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') { ctx.closePath(); x = sx; y = sy; prev = 'Z'; continue; }
    if (!isNum()) { i++; continue; }
    if (C === 'M') {
      let nx = num(), ny = num();
      if (rel) { nx += x; ny += y; }
      ctx.moveTo(nx, ny); add(nx, ny);
      x = sx = nx; y = sy = ny;
      cmd = rel ? 'l' : 'L';
      prev = 'M';
    } else if (C === 'L') {
      let nx = num(), ny = num();
      if (rel) { nx += x; ny += y; }
      ctx.lineTo(nx, ny); add(nx, ny); x = nx; y = ny; prev = 'L';
    } else if (C === 'H') {
      let nx = num(); if (rel) nx += x;
      ctx.lineTo(nx, y); add(nx, y); x = nx; prev = 'H';
    } else if (C === 'V') {
      let ny = num(); if (rel) ny += y;
      ctx.lineTo(x, ny); add(x, ny); y = ny; prev = 'V';
    } else if (C === 'C') {
      let x1 = num(), y1 = num(), x2 = num(), y2 = num(), nx = num(), ny = num();
      if (rel) { x1 += x; y1 += y; x2 += x; y2 += y; nx += x; ny += y; }
      ctx.bezierCurveTo(x1, y1, x2, y2, nx, ny); add(x1, y1); add(x2, y2); add(nx, ny);
      lcx = x2; lcy = y2; x = nx; y = ny; prev = 'C';
    } else if (C === 'S') {
      let x2 = num(), y2 = num(), nx = num(), ny = num();
      if (rel) { x2 += x; y2 += y; nx += x; ny += y; }
      const x1 = prev === 'C' ? 2 * x - lcx : x;
      const y1 = prev === 'C' ? 2 * y - lcy : y;
      ctx.bezierCurveTo(x1, y1, x2, y2, nx, ny); add(x1, y1); add(x2, y2); add(nx, ny);
      lcx = x2; lcy = y2; x = nx; y = ny; prev = 'C';
    } else if (C === 'Q') {
      let x1 = num(), y1 = num(), nx = num(), ny = num();
      if (rel) { x1 += x; y1 += y; nx += x; ny += y; }
      ctx.quadraticCurveTo(x1, y1, nx, ny); add(x1, y1); add(nx, ny);
      lqx = x1; lqy = y1; x = nx; y = ny; prev = 'Q';
    } else if (C === 'T') {
      let nx = num(), ny = num();
      if (rel) { nx += x; ny += y; }
      const x1 = prev === 'Q' ? 2 * x - lqx : x;
      const y1 = prev === 'Q' ? 2 * y - lqy : y;
      ctx.quadraticCurveTo(x1, y1, nx, ny); add(x1, y1); add(nx, ny);
      lqx = x1; lqy = y1; x = nx; y = ny; prev = 'Q';
    } else {
      i++;
    }
  }
}

function ellipsePath(ctx, cx, cy, rx, ry) {
  // 不依赖 ctx.ellipse，兼容老基础库
  const k = 0.5522847498;
  ctx.moveTo(cx + rx, cy);
  ctx.bezierCurveTo(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry);
  ctx.bezierCurveTo(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy);
  ctx.bezierCurveTo(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry);
  ctx.bezierCurveTo(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy);
  ctx.closePath();
}

function rrPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function buildShape(ctx, a) {
  const bb = [Infinity, Infinity, -Infinity, -Infinity];
  ctx.beginPath();
  const t = a.__tag;
  if (t === 'rect') {
    const x = +a.x || 0, y = +a.y || 0, w = +a.width, h = +a.height, r = +(a.rx || a.ry || 0);
    rrPath(ctx, x, y, w, h, r);
    bb[0] = x; bb[1] = y; bb[2] = x + w; bb[3] = y + h;
  } else if (t === 'ellipse' || t === 'circle') {
    const cx = +a.cx || 0, cy = +a.cy || 0;
    const rx = t === 'circle' ? +a.r : +a.rx;
    const ry = t === 'circle' ? +a.r : +a.ry;
    ellipsePath(ctx, cx, cy, rx, ry);
    bb[0] = cx - rx; bb[1] = cy - ry; bb[2] = cx + rx; bb[3] = cy + ry;
  } else if (t === 'path') {
    tracePath(ctx, a.d || '', bb);
  }
  return bb;
}

function paintWith(ctx, grads, paint, bb, isStroke, alpha) {
  const um = /^url\(#([^)]+)\)$/.exec(paint || '');
  const w = Math.max(1e-3, bb[2] - bb[0]);
  const h = Math.max(1e-3, bb[3] - bb[1]);
  ctx.globalAlpha = alpha;
  if (!um) {
    if (isStroke) { ctx.strokeStyle = paint; ctx.stroke(); }
    else { ctx.fillStyle = paint; ctx.fill(); }
    return;
  }
  const g = grads[um[1]];
  if (!g) return;
  if (g.type === 'lin') {
    const grad = ctx.createLinearGradient(bb[0] + g.x1 * w, bb[1] + g.y1 * h, bb[0] + g.x2 * w, bb[1] + g.y2 * h);
    g.stops.forEach(s => grad.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
    if (isStroke) { ctx.strokeStyle = grad; ctx.stroke(); }
    else { ctx.fillStyle = grad; ctx.fill(); }
    return;
  }
  // 径向渐变：objectBoundingBox 坐标系，用变换实现椭圆
  if (isStroke) {
    const grad = ctx.createRadialGradient(bb[0] + g.cx * w, bb[1] + g.cy * h, 0, bb[0] + g.cx * w, bb[1] + g.cy * h, g.r * Math.max(w, h));
    g.stops.forEach(s => grad.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
    ctx.strokeStyle = grad; ctx.stroke();
    return;
  }
  ctx.save();
  ctx.translate(bb[0], bb[1]);
  ctx.scale(w, h);
  const grad = ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, g.r);
  g.stops.forEach(s => grad.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawSvg(ctx, parsed) {
  const { grads, ops } = parsed;
  ops.forEach(a => {
    ctx.save();
    if (a.transform) {
      const rm = /rotate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+)[\s,]+([-\d.]+))?\s*\)/.exec(a.transform);
      if (rm) {
        const ang = parseFloat(rm[1]) * Math.PI / 180;
        const cx = rm[2] ? parseFloat(rm[2]) : 0, cy = rm[3] ? parseFloat(rm[3]) : 0;
        ctx.translate(cx, cy); ctx.rotate(ang); ctx.translate(-cx, -cy);
      }
    }
    const op = a.opacity != null ? parseFloat(a.opacity) : 1;
    const bb = buildShape(ctx, a);
    const fill = a.fill == null ? '#000' : a.fill;
    if (fill !== 'none') paintWith(ctx, grads, fill, bb, false, op * (a['fill-opacity'] != null ? parseFloat(a['fill-opacity']) : 1));
    if (a.stroke && a.stroke !== 'none') {
      ctx.lineWidth = a['stroke-width'] != null ? parseFloat(a['stroke-width']) : 1;
      ctx.lineCap = a['stroke-linecap'] || 'butt';
      ctx.lineJoin = a['stroke-linejoin'] || 'miter';
      paintWith(ctx, grads, a.stroke, bb, true, op * (a['stroke-opacity'] != null ? parseFloat(a['stroke-opacity']) : 1));
    }
    ctx.restore();
  });
}

module.exports = { parseSvg, drawSvg, ellipsePath, rrPath };
