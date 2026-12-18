/**
 * Canvas 绘图工具：把网页版 CSS 里的渐变、圆角、多层投影、内高光、文字阴影
 * 翻成 Canvas 2D 调用。只用标准 CanvasRenderingContext2D API（小游戏可用）。
 */
const { ellipsePath, rrPath } = require('./svgdraw');

const FONT_FAMILY = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

function createGfx(ctx, xf) {
  // Canvas 的 shadowOffset / shadowBlur 不跟随变换矩阵：按像素比与软横屏旋转手动换算
  function setShadow(dx, dy, blur, color) {
    const t = xf ? xf() : { k: 1, rot: false };
    ctx.shadowColor = color;
    ctx.shadowBlur = (blur || 0) * t.k;
    if (t.rot) { ctx.shadowOffsetX = -(dy || 0) * t.k; ctx.shadowOffsetY = (dx || 0) * t.k; }
    else { ctx.shadowOffsetX = (dx || 0) * t.k; ctx.shadowOffsetY = (dy || 0) * t.k; }
  }
  function noShadow() { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

  function font(size, weight) {
    const w = weight && weight >= 600 ? 'bold ' : '';
    return w + size + 'px ' + FONT_FAMILY;
  }

  function rr(x, y, w, h, r) { ctx.beginPath(); rrPath(ctx, x, y, w, h, r); }
  function ell(cx, cy, rx, ry) { ctx.beginPath(); ellipsePath(ctx, cx, cy, rx, ry); }

  // CSS linear-gradient(angle) 等价
  function lin(x, y, w, h, angle, stops) {
    const a = (angle == null ? 180 : angle) * Math.PI / 180;
    const dx = Math.sin(a), dy = -Math.cos(a);
    const len = Math.abs(w * dx) + Math.abs(h * dy);
    const cx = x + w / 2, cy = y + h / 2;
    const g = ctx.createLinearGradient(cx - dx * len / 2, cy - dy * len / 2, cx + dx * len / 2, cy + dy * len / 2);
    stops.forEach(s => g.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
    return g;
  }

  // 用当前路径填充椭圆径向渐变（CSS radial-gradient(rx ry at cx cy)）
  function fillRadial(cx, cy, rx, ry, stops) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, Math.max(0.0001, ry / rx));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(0.0001, rx));
    stops.forEach(s => g.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  // paint: 颜色字符串 | {lin:角度, stops} | {rad:[cx,cy,rx,ry] (相对盒子比例), stops}
  function fillPaint(paint, x, y, w, h) {
    if (!paint) return;
    if (Array.isArray(paint)) {
      for (let i = paint.length - 1; i >= 0; i--) fillPaint(paint[i], x, y, w, h);
      return;
    }
    if (typeof paint === 'string') { ctx.fillStyle = paint; ctx.fill(); return; }
    if (paint.lin != null) { ctx.fillStyle = lin(x, y, w, h, paint.lin, paint.stops); ctx.fill(); return; }
    if (paint.rad) {
      const r = paint.rad;
      fillRadial(x + r[0] * w, y + r[1] * h, r[2] * w, r[3] * h, paint.stops);
    }
  }

  /**
   * 通用盒子：s = { bg, border, bw, drops:[[dy,color]], shadow:[dy,blur,color], glow:[blur,color],
   *                insetTop: color, insetBottom: color, alpha, shape:'rr'|'ell' }
   */
  function box(x, y, w, h, r, s) {
    s = s || {};
    const shape = s.shape === 'ell'
      ? (dx, dy) => ell(x + w / 2 + (dx || 0), y + h / 2 + (dy || 0), w / 2, h / 2)
      : (dx, dy) => rr(x + (dx || 0), y + (dy || 0), w, h, r);
    ctx.save();
    if (s.alpha != null) ctx.globalAlpha *= s.alpha;
    // 外投影 / 发光：只画在形状外面（裁掉形状本身，半透明背景也不会透出投影色块）
    const outside = (fn) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 400, y - 400, w + 800, h + 800);
      if (s.shape === 'ell') revEll(x + w / 2, y + h / 2, w / 2, h / 2);
      else holeRR(x, y, w, h, r);
      ctx.clip();
      fn();
      ctx.restore();
    };
    if (s.shadow) {
      outside(() => {
        shape();
        setShadow(0, s.shadow[0], s.shadow[1], s.shadow[2]);
        ctx.fillStyle = '#000';
        ctx.fill();
      });
    }
    if (s.glow) {
      outside(() => {
        shape();
        setShadow(0, 0, s.glow[0], s.glow[1]);
        ctx.fillStyle = s.glow[1];
        ctx.fill();
      });
    }
    // 硬投影（CSS 的 0 4px 0 color 立体厚度）
    if (s.drops) {
      outside(() => {
        for (let i = s.drops.length - 1; i >= 0; i--) {
          shape(0, s.drops[i][0]);
          ctx.fillStyle = s.drops[i][1];
          ctx.fill();
        }
      });
    }
    shape();
    fillPaint(s.bg, x, y, w, h);
    if (s.insetTop || s.insetBottom || s.insetShadow) {
      ctx.save();
      shape();
      ctx.clip();
      if (s.insetShadow) {
        const is = s.insetShadow; // [dy, blur, color]
        ctx.beginPath();
        ctx.rect(x - 200, y - 200, w + 400, h + 400);
        if (s.shape === 'ell') revEll(x + w / 2, y + h / 2, w / 2, h / 2);
        else holeRR(x, y, w, h, r);
        setShadow(0, is[0], is[1], is[2]);
        ctx.fillStyle = '#000';
        ctx.fill();
        noShadow();
      }
      if (s.insetTop) {
        ctx.beginPath();
        if (s.shape === 'ell') {
          ellipsePath(ctx, x + w / 2, y + h / 2 + 1.2, w / 2, h / 2);
        } else {
          rrPath(ctx, x, y + 1.2, w, h + 4, r);
        }
        ctx.strokeStyle = s.insetTop;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (s.insetBottom) {
        const hh = Math.min(h * 0.5, 6);
        ctx.fillStyle = lin(x, y + h - hh, w, hh, 180, [[0, 'rgba(0,0,0,0)'], [1, s.insetBottom]]);
        ctx.fillRect(x, y + h - hh, w, hh);
      }
      ctx.restore();
    }
    if (s.border) {
      shape();
      ctx.strokeStyle = s.border;
      ctx.lineWidth = s.bw || 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 逆时针椭圆（挖洞）
  function revEll(cx, cy, rx, ry) {
    const k = 0.5522847498;
    ctx.moveTo(cx + rx, cy);
    ctx.bezierCurveTo(cx + rx, cy - ry * k, cx + rx * k, cy - ry, cx, cy - ry);
    ctx.bezierCurveTo(cx - rx * k, cy - ry, cx - rx, cy - ry * k, cx - rx, cy);
    ctx.bezierCurveTo(cx - rx, cy + ry * k, cx - rx * k, cy + ry, cx, cy + ry);
    ctx.bezierCurveTo(cx + rx * k, cy + ry, cx + rx, cy + ry * k, cx + rx, cy);
    ctx.closePath();
  }

  // 逆时针圆角矩形，用来挖洞（非零环绕规则）
  function holeRR(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + r, y);
    ctx.arcTo(x, y, x, y + r, r);
    ctx.lineTo(x, y + h - r);
    ctx.arcTo(x, y + h, x + r, y + h, r);
    ctx.lineTo(x + w - r, y + h);
    ctx.arcTo(x + w, y + h, x + w, y + h - r, r);
    ctx.lineTo(x + w, y + r);
    ctx.arcTo(x + w, y, x + w - r, y, r);
    ctx.closePath();
  }

  function measure(str, size, weight) {
    ctx.font = font(size, weight);
    return ctx.measureText(String(str)).width;
  }

  function ellipsize(str, maxW, size, weight) {
    str = String(str);
    if (!maxW || measure(str, size, weight) <= maxW) return str;
    let lo = 0, hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (measure(str.slice(0, mid) + '…', size, weight) <= maxW) lo = mid; else hi = mid - 1;
    }
    return str.slice(0, lo) + '…';
  }

  /** o: {size, weight, color, align, base, shadow:[dx,dy,blur,color], maxW, alpha} */
  function text(str, x, y, o) {
    o = o || {};
    const size = o.size || 14;
    const s = o.maxW ? ellipsize(str, o.maxW, size, o.weight) : String(str);
    ctx.save();
    if (o.alpha != null) ctx.globalAlpha *= o.alpha;
    ctx.font = font(size, o.weight);
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.base || 'middle';
    if (o.shadow) setShadow(o.shadow[0], o.shadow[1], o.shadow[2], o.shadow[3]);
    ctx.fillStyle = o.color || '#fff';
    ctx.fillText(s, x, y);
    ctx.restore();
    return s;
  }

  // 折行（按字符，中文友好；英文单词不强行保持）
  function wrap(str, maxW, size, weight) {
    const out = [];
    String(str).split('\n').forEach(par => {
      let line = '';
      for (const ch of par) {
        const t = line + ch;
        if (line && measure(t, size, weight) > maxW) {
          // 标点不放行首
          if (/[，。、：；！？）」』,.!?:;)]/.test(ch)) { out.push(t); line = ''; continue; }
          out.push(line);
          line = ch;
        } else line = t;
      }
      out.push(line);
    });
    return out;
  }

  // 富文本：segs = [{t, color, weight, size}]
  function richWidth(segs, size) {
    let w = 0;
    segs.forEach(s => { w += measure(s.t, s.size || size, s.weight); });
    return w;
  }

  function rich(segs, x, y, o) {
    o = o || {};
    const size = o.size || 12;
    const total = richWidth(segs, size);
    let cx = o.align === 'center' ? x - total / 2 : (o.align === 'right' ? x - total : x);
    segs.forEach(s => {
      text(s.t, cx, y, { size: s.size || size, weight: s.weight || o.weight, color: s.color || o.color, shadow: o.shadow });
      cx += measure(s.t, s.size || size, s.weight || o.weight);
    });
    return total;
  }

  // 富文本折行：返回行数组（每行是 segs）
  function wrapRich(segs, maxW, size) {
    const lines = [[]];
    let w = 0;
    segs.forEach(s => {
      for (const ch of s.t) {
        if (ch === '\n') { lines.push([]); w = 0; continue; }
        const cw = measure(ch, s.size || size, s.weight);
        if (w + cw > maxW && w > 0 && !/[，。、：；！？）,.!?:;)]/.test(ch)) { lines.push([]); w = 0; }
        const cur = lines[lines.length - 1];
        const last = cur[cur.length - 1];
        if (last && last.color === s.color && last.weight === s.weight && last.size === s.size) last.t += ch;
        else cur.push({ t: ch, color: s.color, weight: s.weight, size: s.size });
        w += cw;
      }
    });
    return lines;
  }

  return { ctx, setShadow, noShadow, font, rr, ell, lin, fillRadial, fillPaint, box, measure, ellipsize, text, wrap, rich, richWidth, wrapRich };
}

// 网页版按钮样式（.btn-gold / .btn-secondary / .btn-danger / .btn-primary）
const BTN = {
  gold: { bg: { lin: 180, stops: [[0, '#fde68a'], [0.45, '#fbbf24'], [1, '#d97706']] }, border: '#fef08a', drops: [[4, '#92400e']], shadow: [8, 14, 'rgba(0,0,0,0.42)'], insetTop: 'rgba(255,255,255,0.7)', insetBottom: 'rgba(120,53,15,0.3)', color: '#1f1100', tshadow: [0, 1, 0, 'rgba(255,255,255,0.35)'] },
  secondary: { bg: { lin: 180, stops: [[0, '#475569'], [0.45, '#334155'], [1, '#1e293b']] }, border: 'rgba(255,255,255,0.25)', drops: [[4, '#0f172a']], shadow: [8, 14, 'rgba(0,0,0,0.42)'], insetTop: 'rgba(255,255,255,0.35)', insetBottom: 'rgba(0,0,0,0.25)', color: '#f1f5f9', tshadow: [0, 1, 1, 'rgba(0,0,0,0.35)'] },
  danger: { bg: { lin: 180, stops: [[0, '#f87171'], [0.45, '#ef4444'], [1, '#b91c1c']] }, border: '#fca5a5', drops: [[4, '#7f1d1d']], shadow: [8, 14, 'rgba(0,0,0,0.42)'], insetTop: 'rgba(255,255,255,0.45)', insetBottom: 'rgba(0,0,0,0.25)', color: '#ffffff', tshadow: [0, 1, 1, 'rgba(0,0,0,0.35)'] },
  primary: { bg: { lin: 180, stops: [[0, '#4ade80'], [0.42, '#22c55e'], [1, '#15803d']] }, border: '#86efac', drops: [[4, '#14532d']], shadow: [8, 14, 'rgba(0,0,0,0.42)'], insetTop: 'rgba(255,255,255,0.55)', insetBottom: 'rgba(0,0,0,0.25)', color: '#ffffff', tshadow: [0, 1, 1, 'rgba(0,0,0,0.35)'] },
  icon: { bg: { lin: 180, stops: [[0, 'rgba(255,255,255,0.24)'], [1, 'rgba(255,255,255,0.05)']] }, border: 'rgba(255,255,255,0.28)', drops: [[2, 'rgba(0,0,0,0.42)']], shadow: [4, 8, 'rgba(0,0,0,0.35)'], insetTop: 'rgba(255,255,255,0.35)', color: '#ffffff', tshadow: [0, 1, 1, 'rgba(0,0,0,0.4)'] }
};

// .modal-card
const MODAL = {
  bg: { lin: 165, stops: [[0, '#1b5c3b'], [0.52, '#0d3822'], [1, '#05200f']] },
  border: 'rgba(253,224,71,0.42)',
  drops: [[3, '#03190d'], [6, '#02120a']],
  shadow: [26, 50, 'rgba(0,0,0,0.78)'],
  insetTop: 'rgba(255,255,255,0.25)',
  insetBottom: 'rgba(0,0,0,0.45)'
};

module.exports = { createGfx, BTN, MODAL, FONT_FAMILY };
