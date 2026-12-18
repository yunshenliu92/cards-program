/**
 * 玩聚拾趣 小游戏 Canvas 界面 —— 按网页版 cards.html 一比一还原：
 * 登录 / 玩法大厅 / 选人数 / 圆桌牌桌（三维卡通人物坐在圆桌外侧）/ 换牌 / 规则 / 结算 / 飘字。
 * 支持竖屏、原生横屏（窗口宽>高）和 Canvas 内 90° 旋转的软横屏，触摸坐标同步映射。
 */
const { createGfx, BTN, MODAL } = require('./gfx');
const { getAvatar } = require('./avatars');

const BODY_BG = 'radial';

function createUI(canvas) {
  const ctx = canvas.getContext('2d');
  const G = createGfx(ctx, () => ({ k: S.dpr, rot: !!(ui.lastL && ui.lastL.rot) }));
  const S = { W: 375, H: 667, dpr: 2, sys: {}, menu: null };

  const ui = {
    screen: 'boot', // boot|auth|lobby|count|table|swap|result|rules
    authBusy: false,
    authName: '',
    authError: '',
    points: 0,
    pendingCount: 4,
    countFromTable: false,
    mode: null,
    toast: '',
    toastUntil: 0,
    banner: '',
    roundText: '',
    deckInfo: '',
    deckPill: null,
    result: null,
    swapOutId: null,
    swapInId: null,
    softLand: false,
    rulesScroll: 0,
    rulesMax: 0,
    buttons: [],
    cardsLayout: [],
    hitZones: [],
    lastL: null
  };

  function measureScreen() {
    let sys = {};
    try { sys = wx.getSystemInfoSync() || {}; } catch (e) { sys = {}; }
    S.sys = sys;
    S.W = sys.windowWidth || 375;
    S.H = sys.windowHeight || 667;
    S.dpr = Math.min(3, sys.pixelRatio || 2);
    let menu = null;
    try { menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect(); } catch (e) { menu = null; }
    S.menu = (menu && menu.width > 0 && menu.height > 0) ? menu : null;
    canvas.width = Math.round(S.W * S.dpr);
    canvas.height = Math.round(S.H * S.dpr);
  }
  measureScreen();

  function nativeLandscape() { return S.W > S.H; }

  // ---------------- 逻辑布局（竖屏 / 原生横屏 / 软横屏） ----------------
  function layout() {
    const W = S.W, H = S.H;
    const sys = S.sys || {};
    const sa = sys.safeArea || { left: 0, top: sys.statusBarHeight || 0, right: W, bottom: H };
    const nativeLand = W > H;
    const rot = ui.softLand && !nativeLand;
    const m = S.menu;
    let L;
    if (!rot) {
      L = {
        w: W, h: H, rot: false,
        ins: {
          l: Math.max(0, sa.left || 0),
          t: nativeLand ? 0 : Math.max(0, sa.top || 0),
          r: Math.max(0, W - (sa.right || W)),
          b: Math.max(0, Math.min(34, H - (sa.bottom || H)))
        },
        cap: m ? { x: m.left, y: m.top, w: m.width, h: m.height } : null
      };
    } else {
      // 逻辑坐标 (lx, ly) 画到屏幕 (W - ly, lx)：物理顶部（刘海/状态栏）→ 逻辑左侧，物理底部（横条）→ 逻辑右侧
      L = {
        w: H, h: W, rot: true,
        ins: {
          l: Math.max(0, sa.top || sys.statusBarHeight || 0),
          t: 0,
          r: Math.max(0, Math.min(34, H - (sa.bottom || H))),
          b: 0
        },
        cap: m ? { x: m.top, y: W - m.right, w: m.height, h: m.width } : null
      };
    }
    L.land = L.w > L.h;
    L.landShort = L.land && L.h <= 520 && L.w <= 1100;
    let seat;
    if (!L.land) seat = L.w / 760;
    else if (L.landShort) seat = L.h / 600;
    else seat = Math.min(L.w / 1100, L.h / 720);
    L.seat = Math.max(0.46, Math.min(1, seat));
    let card = 1, mini = 1;
    if (L.landShort) {
      card = Math.max(0.56, Math.min(0.8, L.h / 500));
      if (L.h <= 370) card = Math.min(card, 0.64);
      mini = Math.max(0.5, Math.min(0.72, L.h / 600));
    } else if (L.w <= 480) {
      card = Math.max(0.82, Math.min(1, L.w / 430));
      mini = Math.max(0.78, Math.min(1, L.w / 420));
    }
    L.card = card;
    L.mini = mini;
    L.narrow = L.w <= 720 || L.landShort;
    L.capBottom = L.cap ? L.cap.y + L.cap.h : L.ins.t;
    return L;
  }

  // 一条水平带里可用的 x 范围（避开胶囊）
  function band(L, y0, y1) {
    let x0 = L.ins.l + 8, x1 = L.w - L.ins.r - 8;
    const c = L.cap;
    if (c && y1 > c.y - 4 && y0 < c.y + c.h + 4) {
      if (c.x + c.w / 2 > L.w / 2) x1 = Math.min(x1, c.x - 8);
      else x0 = Math.max(x0, c.x + c.w + 8);
    }
    return { x0, x1 };
  }

  function showToast(msg, ms) {
    ui.toast = msg || '';
    ui.toastUntil = Date.now() + (ms || 1600);
  }

  function clearHits() {
    ui.buttons = [];
    ui.cardsLayout = [];
    ui.hitZones = [];
  }

  // ---------------- 基础部件 ----------------
  function button(id, label, x, y, w, h, style, o) {
    o = o || {};
    const st = BTN[style] || BTN.secondary;
    const alpha = o.disabled ? 0.42 : 1;
    const r = o.radius != null ? o.radius : Math.min(20, h / 2);
    G.box(x, y, w, h, r, Object.assign({}, st, { alpha, drops: o.flat ? null : st.drops, shadow: o.flat ? null : st.shadow }));
    G.text(label, x + w / 2, y + h / 2 + 0.5, { size: o.size || 13, weight: 700, color: st.color, align: 'center', shadow: st.tshadow, alpha, maxW: w - 6 });
    ui.buttons.push({ id, x, y, w, h, disabled: !!o.disabled });
  }

  function btnWidth(label, size, padX, minW) {
    return Math.max(minW || 0, G.measure(label, size, 700) + padX * 2);
  }

  function drawBody(L) {
    ctx.fillStyle = '#010a05';
    ctx.fillRect(0, 0, L.w, L.h);
    ctx.beginPath(); ctx.rect(0, 0, L.w, L.h);
    G.fillRadial(L.w * 0.5, L.h * 0.4, L.w * 1.3, L.h * 0.95, [[0, '#1e7047'], [0.4, '#0d4228'], [0.72, '#052013'], [1, '#010a05']]);
    ctx.beginPath(); ctx.rect(0, 0, L.w, L.h);
    G.fillRadial(L.w * 0.5, -L.h * 0.08, L.w * 0.95, L.h * 0.55, [[0, 'rgba(255,226,140,0.18)'], [0.62, 'rgba(255,226,140,0)'], [1, 'rgba(255,226,140,0)']]);
  }

  function backdrop(L) {
    ctx.beginPath(); ctx.rect(0, 0, L.w, L.h);
    G.fillRadial(L.w * 0.5, L.h * 0.4, Math.max(L.w, L.h) * 0.75, Math.max(L.w, L.h) * 0.75, [[0, 'rgba(0,0,0,0.45)'], [0.7, 'rgba(0,0,0,0.8)'], [1, 'rgba(0,0,0,0.8)']]);
  }

  function modalCard(x, y, w, h) {
    G.box(x, y, w, h, 16, MODAL);
  }

  function modalTitle(str, x, y, o) {
    o = o || {};
    G.text(str, x, y, { size: o.size || 17, weight: 800, color: '#fde047', align: o.align || 'center', shadow: [0, 1, 0, 'rgba(0,0,0,0.6)'], maxW: o.maxW });
  }

  // ---------------- 扑克牌 ----------------
  function isJoker(c) { return c && (c.suit === 'JOKER' || /王/.test(c.rank)); }

  function cardColor(c) { return c.color === 'red' ? '#dc2626' : '#111827'; }

  function drawHandCard(card, x, y, cw, ch, selected, L) {
    const lift = selected ? (L.landShort ? 12 : 22) : 0;
    const yy = y - lift;
    const s = cw / 56;
    if (selected) {
      G.box(x, yy, cw, ch, 9 * s + 1, {
        bg: { lin: 155, stops: [[0, '#fffef2'], [0.58, '#fef3c7'], [1, '#fde68a']] },
        border: '#facc15', bw: 1.5,
        drops: [[1, '#eab308'], [2.5, '#b45309']],
        glow: [20, 'rgba(250,204,21,0.55)'],
        shadow: [16, 30, 'rgba(0,0,0,0.45)'],
        insetTop: '#ffffff'
      });
    } else {
      G.box(x, yy, cw, ch, 9 * s + 1, {
        bg: { lin: 152, stops: [[0, '#ffffff'], [0.52, '#f6f8fb'], [1, '#e2e8f0']] },
        border: '#b9c5d3',
        drops: [[1, '#cbd5e1'], [2.5, '#aebbc9'], [4, '#8c9aad']],
        shadow: [10, 14, 'rgba(0,0,0,0.5)'],
        insetTop: '#ffffff',
        insetBottom: 'rgba(148,163,184,0.4)'
      });
    }
    const col = cardColor(card);
    const px = x + 6 * s, py = yy + 5 * s;
    if (isJoker(card)) {
      const chs = String(card.rank).split('');
      chs.forEach((c1, i) => G.text(c1, px + 1, py + 8 * s + i * 15 * s, { size: Math.round(14 * s), weight: 900, color: col, base: 'middle' }));
      G.text('🃏', x + cw - 5 * s, yy + ch - 5 * s, { size: Math.round(22 * s), color: col, align: 'right', base: 'bottom' });
      return;
    }
    G.text(card.rank, px, py + 8 * s, { size: Math.round(17 * s), weight: 900, color: col, shadow: [0, 1, 0, 'rgba(255,255,255,0.8)'] });
    G.text(card.suitSymbol || '', px + 0.5, py + 23 * s, { size: Math.round(13 * s), color: col });
    G.text(card.suitSymbol || '', x + cw - 6 * s, yy + ch - 4 * s, { size: Math.round(24 * s), color: col, align: 'right', base: 'bottom', alpha: 0.9 });
  }

  function drawMiniCard(card, x, y, w, h, tiltDeg, highlight) {
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate((tiltDeg || 0) * Math.PI / 180);
    ctx.translate(-w / 2, -h / 2);
    const s = w / 44;
    G.box(0, 0, w, h, 7 * s, {
      bg: highlight ? { lin: 155, stops: [[0, '#fffef2'], [0.58, '#fef3c7'], [1, '#fde68a']] } : { lin: 148, stops: [[0, '#ffffff'], [0.55, '#f4f7fb'], [1, '#dfe7f0']] },
      border: highlight ? '#facc15' : 'rgba(148,163,184,0.7)', bw: highlight ? 2 : 1,
      drops: [[1, '#cbd5e1'], [2, '#b3c0cf'], [3, '#94a3b8']],
      shadow: [8 * s, 14 * s, 'rgba(0,0,0,0.5)'],
      insetTop: '#ffffff',
      insetBottom: 'rgba(148,163,184,0.35)'
    });
    const col = card.color === 'red' ? '#dc2626' : '#0f172a';
    if (isJoker(card)) {
      G.text(card.rank, 4 * s, 10 * s, { size: Math.round(12 * s), weight: 800, color: col });
      G.text('🃏', w / 2, h - 5 * s, { size: Math.round(16 * s), color: col, align: 'center', base: 'bottom' });
    } else {
      G.text(card.rank, 5 * s, 10 * s, { size: Math.round(14 * s), weight: 800, color: col, shadow: [0, 1, 0, 'rgba(255,255,255,0.8)'] });
      G.text(card.suitSymbol || '', w / 2, h - 4 * s, { size: Math.round(16 * s), color: col, align: 'center', base: 'bottom' });
    }
    ctx.restore();
  }

  // ---------------- 圆桌 ----------------
  function drawRoundTable(g, watermark) {
    const { cx, cy, rx, ry, thick } = g;
    const x = cx - rx, y = cy - ry, w = rx * 2, h = ry * 2;
    // 投影
    const shw = w * 1.12, shh = h * 1.12, scx = cx, scy = cy + ry * 0.72;
    G.ell(scx, scy, shw / 2, shh / 2);
    G.fillRadial(scx, scy - shh * 0.05 + shh * 0.05, shw / 2 * 1.2, shh / 2 * 1.2, [[0, 'rgba(0,0,0,0.62)'], [0.45, 'rgba(0,0,0,0.38)'], [0.85, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']]);
    // 桌腿
    const fw = rx * 0.24, ft = cy + ry * 0.4, fh = ry * 1.2 + thick;
    ctx.save();
    G.setShadow(0, 10, 18, 'rgba(0,0,0,0.55)');
    ctx.beginPath();
    ctx.moveTo(cx - fw / 2, ft);
    ctx.lineTo(cx + fw / 2, ft);
    ctx.lineTo(cx + fw / 2, ft + fh - fw * 0.4);
    ctx.quadraticCurveTo(cx + fw / 2, ft + fh, cx, ft + fh);
    ctx.quadraticCurveTo(cx - fw / 2, ft + fh, cx - fw / 2, ft + fh - fw * 0.4);
    ctx.closePath();
    ctx.fillStyle = G.lin(cx - fw / 2, ft, fw, fh, 90, [[0, '#2a1608'], [0.4, '#6b3d18'], [0.7, '#4a2a10'], [1, '#1f0f05']]);
    ctx.fill();
    ctx.restore();
    // 木质侧边（厚度）
    const sx = x - 3, sy = y + thick * 0.56, sw = w + 6, sh = h + thick * 0.47;
    G.box(sx, sy, sw, sh, 0, {
      shape: 'ell',
      bg: { lin: 180, stops: [[0, '#7a4519'], [0.45, '#5a3011'], [0.8, '#3a1d09'], [1, '#241105']] },
      shadow: [14, 26, 'rgba(0,0,0,0.55)'],
      insetShadow: [-4, 6, 'rgba(0,0,0,0.55)']
    });
    // 木纹竖条
    ctx.save();
    G.ell(sx + sw / 2, sy + sh / 2, sw / 2, sh / 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.1)';
    for (let xx = sx; xx < sx + sw; xx += 7) ctx.fillRect(xx, sy, 3, sh);
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let xx = sx + 3; xx < sx + sw; xx += 7) ctx.fillRect(xx, sy, 4, sh);
    ctx.restore();
    // 金色木边
    G.box(x, y, w, h, 0, {
      shape: 'ell',
      bg: { lin: 180, stops: [[0, '#f6d58a'], [0.22, '#d9a24a'], [0.55, '#a86a26'], [0.82, '#6e3f14'], [1, '#4a280c']] },
      drops: [[2, '#3a1f0a']],
      shadow: [6, 14, 'rgba(0,0,0,0.45)'],
      insetShadow: [-5, 8, 'rgba(40,18,4,0.7)'],
      insetTop: 'rgba(255,244,210,0.65)'
    });
    // 绿绒桌面
    const fx = x + rx * 0.066, fy = y + ry * 0.155, fW = w - rx * 0.132, fH = h - ry * 0.34;
    G.ell(fx + fW / 2, fy + fH / 2, fW / 2, fH / 2);
    G.fillRadial(fx + fW / 2, fy + fH * 0.42, fW * 0.6, fH * 0.75, [[0, '#36a06c'], [0.34, '#228055'], [0.64, '#135c39'], [0.86, '#0a3f26'], [1, '#062c1a']]);
    G.ell(fx + fW / 2, fy + fH / 2, fW / 2, fH / 2);
    G.fillRadial(fx + fW / 2, fy + fH * 0.3, fW * 0.45, fH * 0.5, [[0, 'rgba(255,255,255,0.16)'], [1, 'rgba(255,255,255,0)']]);
    G.box(fx, fy, fW, fH, 0, { shape: 'ell', insetShadow: [8, 18, 'rgba(0,0,0,0.55)'] });
    G.ell(fx + fW / 2, fy + fH / 2, fW / 2 - 1, fH / 2 - 1);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.stroke();
    G.ell(fx + fW / 2, fy + fH / 2 - 0.5, fW / 2 + 0.5, fH / 2 + 0.5);
    ctx.strokeStyle = 'rgba(255,230,170,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    g.felt = { cx: fx + fW / 2, cy: fy + fH / 2, rx: fW / 2, ry: fH / 2 };
    // 桌下水印（网页 rotateX 压扁的字）
    if (watermark) {
      ctx.save();
      ctx.translate(cx, cy + ry + thick + 10);
      ctx.scale(1, 0.74);
      G.text(watermark, 0, 0, { size: 20, weight: 800, color: 'rgba(255,255,255,0.09)', align: 'center', shadow: [0, 1, 0, 'rgba(0,0,0,0.45)'] });
      ctx.restore();
    }
  }

  // 网页 tableGeom：按区域尺寸算圆桌大小与中心
  function tableGeom(L, area, playerCount) {
    const areaW = area.w, areaH = area.h, bottomTop = area.h;
    const compact = areaH < 600 || L.landShort;
    const narrow = areaW <= 720;
    const portraitPhone = narrow && areaH > areaW * 0.9 && !L.land;
    const thick = compact ? 12 : 20;
    let tw, ryRatio;
    if (L.landShort) { ryRatio = 0.4; tw = Math.min(areaW * 0.54, 540); }
    else if (!L.land) { tw = Math.min(areaW * 0.72, 520); ryRatio = 0.46; }
    else { tw = Math.min(areaW * (narrow ? 0.6 : 0.54), compact ? 560 : 720); ryRatio = narrow ? 0.5 : 0.4; }
    let rx = tw / 2, ry = rx * ryRatio;
    const margin = thick + (compact ? 12 : 26);
    let cy = bottomTop - margin - ry;
    const headroom = ry + (compact ? 60 : 96) * Math.max(0.7, L.seat);
    cy = Math.max(headroom, cy);
    if (!L.land) cy = headroom + (cy - headroom) * 0.42;
    if (L.landShort) {
      cy = Math.min(cy, bottomTop - margin - ry);
      cy = Math.max(ry + 34, cy);
    }
    const pc = playerCount || 3;
    if (pc >= 6 && (L.landShort || narrow)) {
      const figH = (pc >= 8 ? 90 : 102) * L.seat;
      const reserve = figH * 0.3 + (L.landShort ? 4 : 24);
      const limit = bottomTop - reserve;
      const ratio = ry / rx;
      const minRx = rx * 0.78;
      for (let k = 0; k < 40 && cy + ry + thick * 0.9 + figH * 0.2 > limit; k++) {
        const over = cy + ry + thick * 0.9 + figH * 0.2 - limit;
        if (rx > minRx + 0.5) { rx = Math.max(minRx, rx - Math.max(2, over)); ry = rx * ratio; continue; }
        break;
      }
    }
    // 横屏桌子不能顶出区域
    if (L.land && ry * 2 + thick + 20 > areaH) {
      const k = (areaH - thick - 20) / (ry * 2);
      rx *= Math.max(0.6, k); ry *= Math.max(0.6, k);
      cy = Math.max(ry + 6, Math.min(cy, areaH - ry - thick - 6));
    }
    return { cx: area.x + areaW / 2, cy: area.y + cy, rx, ry, thick, compact, narrow, area };
  }

  // ---------------- 顶部栏 + 信息条 ----------------
  function drawTopBar(L, opts) {
    const portrait = !L.land;
    let row1Y, row2Y, barBottom;
    if (portrait) {
      row1Y = L.cap ? L.cap.y + L.cap.h / 2 : L.ins.t + 16;
      row2Y = (L.cap ? L.cap.y + L.cap.h : L.ins.t + 30) + 4;
      barBottom = row2Y + 25 + 6;
    } else {
      row1Y = L.ins.t + 4 + 13;
      row2Y = L.ins.t + 4;
      barBottom = L.ins.t + 35;
    }
    G.box(-2, -40, L.w + 4, barBottom + 40, 0, {
      bg: { lin: 180, stops: [[0, 'rgba(30,41,59,0.92)'], [1, 'rgba(2,6,23,0.82)']] },
      drops: [[2, 'rgba(0,0,0,0.45)']],
      shadow: [8, 20, 'rgba(0,0,0,0.4)']
    });
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    // 标题 + 徽章
    const titleBand = portrait ? band(L, row1Y - 10, row1Y + 10) : band(L, L.ins.t, barBottom);
    let x = titleBand.x0;
    const gold = '#ffd700';
    const tshadow = [0, 1, 0, 'rgba(0,0,0,0.8)'];
    const title = opts.mode === 'ddz' ? '斗地主' : '泰和K包';
    G.text(title, x, row1Y, { size: 13, weight: 700, color: gold, shadow: tshadow });
    x += G.measure(title, 13, 700) + 6;
    const badges = [ui.roundBadge || '第 1 局', (ui.authName || '') + ' · ' + ui.points + '分'];
    const titleRight = portrait ? titleBand.x1 : L.w;
    badges.forEach(b => {
      const bw = G.measure(b, 11, 700) + 14;
      if (x + bw > titleRight) return;
      G.box(x, row1Y - 10, bw, 20, 10, {
        bg: { lin: 180, stops: [[0, 'rgba(255,215,0,0.32)'], [1, 'rgba(255,215,0,0.1)']] },
        border: 'rgba(255,215,0,0.5)', shadow: [1, 2, 'rgba(0,0,0,0.5)'], insetTop: 'rgba(255,255,255,0.35)'
      });
      G.text(b, x + bw / 2, row1Y + 0.5, { size: 11, weight: 700, color: '#ffe875', align: 'center', shadow: tshadow });
      x += bw + 6;
    });
    const titleEnd = x;

    // 控制按钮
    const isLand = L.land;
    const items = [];
    if (opts.mode === 'kbao') items.push({ id: 'pickCount', e: '👥 ', t: '人数' });
    items.push({ id: '__switch' });
    items.push({ id: 'lobby', e: '', t: '大厅' });
    items.push({ id: 'logout', e: '', t: '退出' });
    items.push({ id: 'orient', e: '📱 ', t: isLand ? '竖屏' : '横屏' });
    items.push({ id: 'rules', e: '📜 ', t: '规则' });
    items.push({ id: 'restart', e: '🔄 ', t: '重开' });
    const open = opts.viewMode === 'OPEN';
    const rowY = portrait ? row2Y : L.ins.t + 4;
    const rowH = portrait ? 23 : 26;
    const rb = portrait ? band(L, rowY, rowY + rowH) : band(L, rowY, rowY + rowH);
    let x0 = portrait ? rb.x0 : Math.max(titleEnd + 8, rb.x0);
    const avail = rb.x1 - x0;
    const variants = isLand
      ? [{ f: 11, p: 8, e: true, g: 6 }, { f: 11, p: 6, e: true, g: 4 }, { f: 10, p: 5, e: false, g: 4 }, { f: 10, p: 3, e: false, g: 3 }]
      : [{ f: 10, p: 4, e: true, g: 3 }, { f: 10, p: 3, e: true, g: 3 }, { f: 10, p: 3, e: false, g: 3 }, { f: 9, p: 2, e: false, g: 2 }];
    let v = variants[variants.length - 1];
    const widthOf = (vv) => {
      let tot = 0;
      items.forEach(it => {
        if (it.id === '__switch') tot += 4 + G.measure((vv.e ? '🔢 ' : '') + '看张数', vv.f, 600) + G.measure((vv.e ? '👁️ ' : '') + '明牌', vv.f, 600) + vv.p * 4 + 2;
        else tot += G.measure((vv.e && (it.id !== 'orient' || isLand) ? it.e : '') + it.t, vv.f, 400) + vv.p * 2 + 2;
      });
      return tot + vv.g * (items.length - 1);
    };
    for (const vv of variants) { if (widthOf(vv) <= avail) { v = vv; break; } }
    const total = widthOf(v);
    let bx = isLand ? Math.max(x0, rb.x1 - total) : x0;
    items.forEach(it => {
      if (it.id === '__switch') {
        const l1 = (v.e ? '🔢 ' : '') + '看张数', l2 = (v.e ? '👁️ ' : '') + '明牌';
        const w1 = G.measure(l1, v.f, 600) + v.p * 2, w2 = G.measure(l2, v.f, 600) + v.p * 2;
        const sw = w1 + w2 + 6;
        G.box(bx, rowY - 1, sw, rowH + 2, 14, {
          bg: { lin: 180, stops: [[0, 'rgba(0,0,0,0.55)'], [1, 'rgba(15,23,42,0.55)']] },
          border: 'rgba(255,255,255,0.15)', insetShadow: [2, 4, 'rgba(0,0,0,0.55)']
        });
        const segs = [[l1, w1, 'viewCount', !open], [l2, w2, 'viewOpen', open]];
        let sx = bx + 3;
        segs.forEach(sg => {
          if (sg[3]) {
            G.box(sx, rowY + 2, sg[1], rowH - 4, 12, {
              bg: { lin: 180, stops: [[0, '#fde68a'], [0.55, '#f6c453'], [1, '#d97706']] },
              shadow: [2, 6, 'rgba(0,0,0,0.4)'], drops: [[1, 'rgba(0,0,0,0.35)']], insetTop: 'rgba(255,255,255,0.65)'
            });
          }
          G.text(sg[0], sx + sg[1] / 2, rowY + rowH / 2 + 0.5, { size: v.f, weight: 600, color: sg[3] ? '#2b1800' : 'rgba(255,255,255,0.7)', align: 'center' });
          ui.buttons.push({ id: sg[2], x: sx, y: rowY - 4, w: sg[1], h: rowH + 8 });
          sx += sg[1];
        });
        bx += sw + v.g;
        return;
      }
      const label = (v.e && (it.id !== 'orient' || isLand) ? it.e : '') + it.t;
      const w = G.measure(label, v.f, 400) + v.p * 2 + 2;
      G.box(bx, rowY, w, rowH, 12, BTN.icon);
      G.text(label, bx + w / 2, rowY + rowH / 2 + 0.5, { size: v.f, color: '#fff', align: 'center', shadow: [0, 1, 1, 'rgba(0,0,0,0.4)'] });
      ui.buttons.push({ id: it.id, x: bx, y: rowY - 4, w, h: rowH + 8 });
      bx += w + v.g;
    });

    // 信息条
    const iy = barBottom;
    const ih = portrait ? 32 : 26;
    G.box(-2, iy, L.w + 4, ih, 0, {
      bg: { lin: 180, stops: [[0, 'rgba(0,0,0,0.38)'], [1, 'rgba(0,0,0,0.15)']] },
      shadow: [4, 10, 'rgba(0,0,0,0.25)']
    });
    const ib = band(L, iy, iy + ih);
    const fs = portrait ? 12 : 11;
    let lx = ib.x0 + 6;
    const deck = ui.deckInfo || '';
    const bannerW = Math.min(G.measure(ui.banner || '', fs, 600), (ib.x1 - ib.x0) * 0.55);
    const deckMax = ib.x1 - lx - bannerW - 14;
    if (deck) {
      if (ui.deckPill) {
        const red = ui.deckPill === 'red';
        const txt = G.ellipsize(deck, deckMax - 16, fs, 400);
        const pw = G.measure(txt, fs, 400) + 16;
        G.box(lx, iy + (ih - 22) / 2, pw, 22, 6, {
          bg: red ? 'rgba(239,68,68,0.22)' : 'rgba(14,165,233,0.25)',
          border: red ? 'rgba(252,165,165,0.55)' : '#7dd3fc'
        });
        G.text(txt, lx + 8, iy + ih / 2 + 0.5, { size: fs, color: red ? '#fecaca' : '#bae6fd', shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'] });
        lx += pw + 8;
      } else {
        G.text(deck, lx, iy + ih / 2 + 0.5, { size: fs, color: '#d8f3dc', shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'], maxW: deckMax });
        lx += Math.min(deckMax, G.measure(deck, fs, 400)) + 8;
      }
    }
    if (ui.banner) {
      G.text(ui.banner, ib.x1 - 4, iy + ih / 2 + 0.5, { size: fs, weight: 600, color: '#fde047', align: 'right', shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'], maxW: ib.x1 - 4 - lx });
    }
    return iy + ih;
  }

  // ---------------- 座位名牌 ----------------
  function plateMetrics(L, info) {
    const s = L.seat;
    const nameSize = L.narrow ? 10 : 11;
    const badgeH = Math.round((L.narrow ? 16 : 18) * Math.max(0.8, s));
    const badgeF = Math.max(8, Math.round(11 * Math.max(0.82, s)));
    const padX = Math.max(4, 7 * s);
    let line1W = 0;
    const parts = [];
    if (info.role) { const w = G.measure(info.role.t, 10, 800) + 8; parts.push({ k: 'role', w }); line1W += w + 3; }
    const nw = G.measure(info.name, nameSize, 600); parts.push({ k: 'name', w: nw }); line1W += nw;
    if (info.first) { const w = G.measure('先叫', 9, 400) + 6; parts.push({ k: 'first', w }); line1W += w + 3; }
    if (info.count != null) { const w = Math.max(badgeH, G.measure(String(info.count), badgeF, 800) + 8); parts.push({ k: 'count', w }); line1W += w + 3; }
    const inlineStatus = !!(info.status && L.landShort);
    if (inlineStatus) { const w = G.measure(info.status.t, nameSize, 400) + 10; parts.push({ k: 'status', w }); line1W += w + 3; }
    const line1H = Math.max(badgeH, nameSize + 4);
    let w = line1W + padX * 2 - 3;
    let h = line1H + 4;
    let statusW = 0;
    if (info.status && !inlineStatus) { statusW = G.measure(info.status.t, nameSize, 400) + 12; w = Math.max(w, statusW + padX * 2); h += nameSize + 5; }
    // 明牌小牌条
    let strip = null;
    if (info.open) {
      const maxW = info.crowded ? 112 : 150;
      const tf = L.narrow ? 8 : 10;
      const th = tf + 4;
      const rows = [[]];
      let rw = 0;
      const items = info.open.length ? info.open.map(c => ({ t: (c.suitSymbol || '') + c.rank, red: c.color === 'red', w: G.measure((c.suitSymbol || '') + c.rank, tf, 800) + 4 })) : [{ t: '已出完', none: true, w: G.measure('已出完', tf, 400) + 4 }];
      items.forEach(it => {
        if (rw + it.w > maxW - 8 && rw > 0) { rows.push([]); rw = 0; }
        rows[rows.length - 1].push(it); rw += it.w + 2;
      });
      const sw = Math.min(maxW, Math.max.apply(null, rows.map(r => r.reduce((a, b) => a + b.w + 2, 0) - 2)) + 8);
      strip = { rows, w: sw, h: rows.length * (th + 2) + 4, th, tf };
    }
    const totalW = Math.max(w, strip ? strip.w : 0);
    const totalH = h + (strip ? strip.h + 2 : 0);
    return { w, h, parts, line1H, padX, nameSize, badgeH, badgeF, statusW, strip, totalW, totalH, inlineStatus };
  }

  function drawPlate(L, info, m, x, y) {
    // x,y = 整块左上角
    let py = y;
    if (m.strip) {
      const st = m.strip;
      const sx = x + (m.totalW - st.w) / 2;
      G.box(sx, py, st.w, st.h, 6, {
        bg: { lin: 180, stops: [[0, 'rgba(0,0,0,0.4)'], [1, 'rgba(0,0,0,0.22)']] },
        border: 'rgba(255,255,255,0.12)', insetShadow: [2, 5, 'rgba(0,0,0,0.5)']
      });
      st.rows.forEach((row, ri) => {
        const rw = row.reduce((a, b) => a + b.w + 2, 0) - 2;
        let cx = sx + (st.w - rw) / 2;
        const ry = py + 3 + ri * (st.th + 2);
        row.forEach(it => {
          if (it.none) { G.text(it.t, cx + it.w / 2, ry + st.th / 2, { size: st.tf, color: '#94a3b8', align: 'center' }); }
          else {
            G.box(cx, ry, it.w, st.th, 3, { bg: { lin: 160, stops: [[0, '#ffffff'], [1, '#e8eef5']] }, drops: [[1, '#cbd5e1']], shadow: [3, 4, 'rgba(0,0,0,0.45)'] });
            G.text(it.t, cx + it.w / 2, ry + st.th / 2 + 0.5, { size: st.tf, weight: 800, color: it.red ? '#dc2626' : '#111827', align: 'center' });
          }
          cx += it.w + 2;
        });
      });
      py += st.h + 2;
    }
    const px = x + (m.totalW - m.w) / 2;
    const turn = info.turn;
    G.box(px, py, m.w, m.h, Math.max(6, 10 * L.seat), {
      bg: { lin: 180, stops: [[0, 'rgba(15,23,42,0.82)'], [1, 'rgba(2,6,23,0.72)']] },
      border: turn ? '#facc15' : 'rgba(253,224,71,0.35)',
      glow: turn ? [12, 'rgba(250,204,21,0.65)'] : null,
      shadow: [3, 8, 'rgba(0,0,0,0.5)'],
      insetTop: 'rgba(255,255,255,0.14)'
    });
    const ly = py + 2 + m.line1H / 2;
    let lx = px + m.padX;
    m.parts.forEach(pt => {
      if (pt.k === 'role') {
        const r = info.role;
        G.box(lx, ly - 8, pt.w, 16, 6, {
          bg: { lin: 135, stops: r.solo ? [[0, '#ef4444'], [1, '#b91c1c']] : [[0, '#0ea5e9'], [1, '#0369a1']] },
          border: r.solo ? '#fca5a5' : '#bae6fd', shadow: [2, 4, 'rgba(0,0,0,0.5)'], insetTop: 'rgba(255,255,255,0.4)'
        });
        G.text(r.t, lx + pt.w / 2, ly + 0.5, { size: 10, weight: 800, color: '#fff', align: 'center' });
        lx += pt.w + 3;
      } else if (pt.k === 'name') {
        G.text(info.name, lx, ly + 0.5, { size: m.nameSize, weight: 600, color: '#e2e8f0', shadow: [0, 1, 2, 'rgba(0,0,0,0.75)'] });
        lx += pt.w + 3;
      } else if (pt.k === 'first') {
        G.box(lx, ly - 6.5, pt.w, 13, 4, { bg: '#dc2626', shadow: [1, 2, 'rgba(0,0,0,0.5)'], insetTop: 'rgba(255,255,255,0.35)' });
        G.text('先叫', lx + pt.w / 2, ly + 0.5, { size: 9, color: '#fff', align: 'center' });
        lx += pt.w + 3;
      } else if (pt.k === 'status') {
        G.box(lx, ly - (m.nameSize + 3) / 2, pt.w, m.nameSize + 3, 8, { bg: 'rgba(0,0,0,0.35)' });
        G.text(info.status.t, lx + pt.w / 2, ly + 0.5, { size: m.nameSize, color: info.status.color || '#fde047', align: 'center' });
        lx += pt.w + 3;
      } else if (pt.k === 'count') {
        const bh = m.badgeH;
        G.box(lx, ly - bh / 2, pt.w, bh, bh / 2, {
          bg: { lin: 180, stops: [[0, '#1f2937'], [1, '#0b1220']] },
          border: '#fbbf24', bw: 1.5, shadow: [2, 4, 'rgba(0,0,0,0.55)'], insetTop: 'rgba(255,255,255,0.25)'
        });
        G.text(String(info.count), lx + pt.w / 2, ly + 0.5, { size: m.badgeF, weight: 800, color: '#fbbf24', align: 'center', shadow: [0, 1, 1, 'rgba(0,0,0,0.6)'] });
        lx += pt.w + 3;
      }
    });
    if (info.status && !m.inlineStatus) {
      const sy = py + 2 + m.line1H + 1;
      const sh = m.nameSize + 3;
      const sw = m.statusW;
      G.box(px + (m.w - sw) / 2, sy, sw, sh, 8, { bg: 'rgba(0,0,0,0.35)' });
      G.text(info.status.t, px + m.w / 2, sy + sh / 2 + 0.5, { size: m.nameSize, color: info.status.color || '#fde047', align: 'center' });
    }
  }

  // ---------------- 牌桌 ----------------
  function rectsOverlap(a, b, pad) {
    pad = pad || 0;
    return a.x < b.x + b.w + pad && a.x + a.w > b.x - pad && a.y < b.y + b.h + pad && a.y + a.h > b.y - pad;
  }

  function centerLayout(L, g, items) {
    // items: [{meta: segs} | {cards: [...]}]
    const maxW = Math.min(g.rx * 2 * 0.86, L.w - 40);
    const mw = 44 * L.mini, mh = 62 * L.mini;
    const blocks = [];
    let total = 0;
    (items || []).forEach(it => {
      if (it.meta) {
        const lines = G.wrapRich(it.meta, maxW - 20, 11);
        const w = Math.min(maxW, Math.max.apply(null, lines.map(l => G.richWidth(l, 11))) + 20);
        const h = lines.length * 15 + 6;
        blocks.push({ type: 'meta', lines, w, h, src: it.meta });
        total += h + 6;
      } else if (it.cards && it.cards.length) {
        const n = it.cards.length;
        const rowMax = Math.min(L.w - 30, Math.max(maxW, g.rx * 2 + 20));
        let step = mw - 14 * L.mini;
        if (n > 1 && mw + step * (n - 1) > rowMax) step = (rowMax - mw) / (n - 1);
        const w = mw + step * Math.max(0, n - 1);
        blocks.push({ type: 'cards', cards: it.cards, w, h: mh, step, mw, mh, hl: it.highlight });
        total += mh + 8;
      }
    });
    total -= 6;
    let y = g.cy - total / 2 - (L.land ? 4 : 0);
    const rects = [];
    blocks.forEach(b => {
      b.x = g.cx - b.w / 2;
      b.y = y;
      rects.push({ x: b.x, y: b.y, w: b.w, h: b.h });
      y += b.h + (b.type === 'meta' ? 6 : 8);
    });
    return { blocks, rects };
  }

  function drawCenter(L, cl) {
    cl.blocks.forEach(b => {
      if (b.type === 'meta') {
        G.box(b.x, b.y, b.w, b.h, 12, {
          bg: { lin: 180, stops: [[0, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0.38)']] },
          border: 'rgba(251,191,36,0.35)', shadow: [3, 8, 'rgba(0,0,0,0.45)'], insetTop: 'rgba(255,255,255,0.12)'
        });
        b.lines.forEach((ln, i) => {
          G.rich(ln, b.x + b.w / 2, b.y + 3 + 7.5 + i * 15, { size: 11, color: '#fde68a', align: 'center', shadow: [0, 1, 2, 'rgba(0,0,0,0.7)'] });
        });
      } else {
        b.cards.forEach((c, i) => drawMiniCard(c, b.x + i * b.step, b.y, b.mw, b.mh, i % 2 === 0 ? -3 : 3, b.hl));
      }
    });
  }

  function seatAngles(mode, count) {
    if (mode === 'ddz') return [{ id: 2, a: 205 }, { id: 1, a: 335 }];
    const order = [];
    for (let i = count - 1; i >= 1; i--) order.push(i);
    const m = order.length;
    const spans = [0, 0, 150, 170, 200, 220, 236, 250, 262];
    const span = m <= 1 ? 0 : (spans[m] || 262);
    return order.map((id, idx) => ({ id, a: 270 - span / 2 + (m > 1 ? idx * span / (m - 1) : 0) }));
  }

  function placeSeats(L, g, seats, center, hintTop, topLimit) {
    const ell = { cx: g.cx, cy: g.cy, rx: g.rx + g.thick * 0.45, ry: g.ry + g.thick * 0.45 };
    const outside = (x, y) => { const dx = (x - ell.cx) / ell.rx, dy = (y - ell.cy) / ell.ry; return dx * dx + dy * dy >= 1; };
    const areaL = L.ins.l + 2, areaR = L.w - L.ins.r - 2;
    seats.forEach(st => {
      const a = st.a * Math.PI / 180;
      const c = Math.cos(a), sn = Math.sin(a);
      const fw = st.fw, fh = st.fh;
      let d = 0;
      for (let step = 0; step < 900; step++) {
        d = step * 1.5;
        const x = g.cx + c * d, y = g.cy + sn * d;
        const sink = fh * 0.07;
        const samples = [[x - fw * 0.36, y - fh * 0.30 + sink], [x + fw * 0.36, y - fh * 0.30 + sink], [x - fw * 0.30, y - fh * 0.02 + sink], [x + fw * 0.30, y - fh * 0.02 + sink], [x, y - fh * 0.02 + sink]];
        if (samples.every(p => outside(p[0], p[1]))) break;
      }
      let x = g.cx + c * d;
      let y = g.cy + sn * d;
      x = Math.max(areaL + fw / 2 + 1, Math.min(areaR - fw / 2 - 1, x));
      // 不让人物压到底部提示条
      y = Math.min(y, hintTop - fh * 0.2 - 2);
      st.x = x; st.y = y; st.c = c; st.sn = sn;
      st.fig = { x: x - fw / 2, y: y - fh * 0.8, w: fw, h: fh };
    });
    // 名牌位置：按网页的候选顺序挑一个不遮挡的
    const obstacles = center.slice();
    if (L.cap) obstacles.push({ x: L.cap.x - 4, y: L.cap.y - 4, w: L.cap.w + 8, h: L.cap.h + 8, hard: true });
    const chosen = [];
    const hitsEll = (r) => {
      const nx = Math.max(r.x, Math.min(ell.cx, r.x + r.w));
      const ny = Math.max(r.y, Math.min(ell.cy, r.y + r.h));
      const dx = (nx - ell.cx) / ell.rx, dy = (ny - ell.cy) / ell.ry;
      return dx * dx + dy * dy < 1;
    };
    const posOf = (F, cls, bw, bh) => {
      const fcx = F.x + F.w / 2;
      switch (cls) {
        case 'below': return { x: fcx - bw / 2, y: F.y + F.h + 1 };
        case 'below-far': return { x: fcx - bw / 2, y: F.y + F.h + 12 };
        case 'high': return { x: fcx - bw / 2, y: F.y - bh - 10 };
        case 'higher': return { x: fcx - bw / 2, y: F.y - bh - 22 };
        case 'left': return { x: F.x - bw - 2, y: F.y + F.h * 0.35 - bh / 2 };
        case 'right': return { x: F.x + F.w + 2, y: F.y + F.h * 0.35 - bh / 2 };
        case 'left-low': return { x: F.x - bw - 2, y: F.y + F.h * 0.72 - bh / 2 };
        case 'right-low': return { x: F.x + F.w + 2, y: F.y + F.h * 0.72 - bh / 2 };
        case 'left-high': return { x: F.x - bw + F.w * 0.2, y: F.y - bh * 0.9 };
        case 'right-high': return { x: F.x + F.w * 0.8, y: F.y - bh * 0.9 };
        case 'above-left': return { x: fcx - bw * 0.85, y: F.y - bh - 1 };
        case 'above-right': return { x: fcx - bw * 0.15, y: F.y - bh - 1 };
        default: return { x: fcx - bw / 2, y: F.y - bh - 1 };
      }
    };
    seats.forEach(st => {
      const m = st.pm;
      const out = st.c < -0.05 ? 'left' : 'right';
      const inw = out === 'left' ? 'right' : 'left';
      const prefs = st.sn > 0.3
        ? ['below', out + '-low', inw + '-low', out, inw, 'above', 'below-far', out + '-high', inw + '-high', 'high']
        : ['above', 'high', out, inw, 'above-' + out, 'above-' + inw, out + '-low', inw + '-low', 'below', out + '-high', inw + '-high', 'higher', 'below-far'];
      let best = null, bestScore = Infinity;
      prefs.forEach((cls, pi) => {
        const p = posOf(st.fig, cls, m.totalW, m.totalH);
        const r = { x: p.x, y: p.y, w: m.totalW, h: m.totalH };
        let score = pi * 5;
        if (r.x < areaL) score += 4000 + (areaL - r.x) * 50;
        if (r.x + r.w > areaR) score += 4000 + (r.x + r.w - areaR) * 50;
        if (r.y < topLimit + 2) score += 4000 + (topLimit + 2 - r.y) * 50;
        if (r.y + r.h > hintTop - 2) score += 3000 + (r.y + r.h - hintTop + 2) * 40;
        if (hitsEll(r)) score += r.w * r.h * 0.15;
        obstacles.forEach(o => { if (rectsOverlap(r, o, 3)) score += (o.hard ? 3000 : 500) + ov(r, o) * (o.hard ? 2 : 0.3); });
        seats.forEach(o => {
          if (o === st || !o.fig) return;
          const head = { x: o.fig.x, y: o.fig.y, w: o.fig.w, h: o.fig.h * 0.62 };
          if (rectsOverlap(r, o.fig, 1)) score += 1200 + ov(r, o.fig) * 1.2 + ov(r, head) * 3;
        });
        chosen.forEach(o => { if (rectsOverlap(r, o, 2)) score += 2000 + ov(r, o) * 2; });
        if (score < bestScore) { bestScore = score; best = r; }
      });
      st.plate = best;
      chosen.push(best);
    });
  }

  function ov(a, b) {
    return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  }

  function drawFigure(L, st) {
    const av = getAvatar(st.id, st.landlord, st.fw, S.dpr);
    const f = st.fig;
    ctx.save();
    if (st.turn) G.setShadow(0, 0, 16, 'rgba(250,204,21,0.85)');
    else if (st.landlord) G.setShadow(0, 0, 6, 'rgba(248,113,113,0.75)');
    else G.setShadow(0, 10, 8, 'rgba(0,0,0,0.45)');
    const lift = st.turn ? 2 : 0;
    const k = st.turn ? 1.03 : 1;
    const w = f.w * k, h = f.h * k;
    if (av) ctx.drawImage(av.img, f.x - (w - f.w) / 2, f.y - (h - f.h) - lift, w, h);
    if (st.turn && av) {
      G.setShadow(0, 0, 6, 'rgba(253,224,71,0.95)');
      ctx.globalAlpha = 0.5;
      ctx.drawImage(av.img, f.x - (w - f.w) / 2, f.y - (h - f.h) - lift, w, h);
    }
    ctx.restore();
  }

  function computeBottom(L, opts) {
    const zx = L.ins.l + (L.land ? 8 : 10);
    const zw = L.w - L.ins.l - L.ins.r - (L.land ? 16 : 20);
    const cw = 56 * L.card, ch = cw * 1.5;
    if (!L.land) {
      const zoneBottom = L.h - L.ins.b - 4;
      const cardY = zoneBottom - 8 - ch;
      const statusH = 25;
      const statusY = cardY - 26 - statusH;
      const actionH = 38;
      const actionY = statusY - 6 - actionH;
      const hintMaxH = 16 * 2 + 10;
      const hintBottom = actionY - 6;
      const top = hintBottom - hintMaxH - 8;
      return { x: zx, w: zw, top, bottom: zoneBottom, cw, ch, cardY, statusY, statusH, actionY, actionH, hintBottom, hintMaxH, hintTop: hintBottom - hintMaxH, handX: zx, handW: zw };
    }
    const zoneBottom = L.h - L.ins.b - 2;
    const handH = 12 + ch + 6;
    const hintH = 18;
    const top = zoneBottom - (4 + hintH + 4 + handH);
    const hintTop = top + 3;
    const contentTop = hintTop + hintH + 4;
    return { x: zx, w: zw, top, bottom: zoneBottom, cw, ch, hintTop, hintH, contentTop, cardY: zoneBottom - 5 - ch, land: true };
  }

  function drawTable(stateLike, opts, L) {
    opts = opts || {};
    drawBody(L);
    const players = stateLike.players || [];
    const areaTop = (() => {
      // 先占位算顶部栏高度（不画），用同样规则
      if (!L.land) return (L.cap ? L.cap.y + L.cap.h : L.ins.t + 30) + 4 + 25 + 6 + 32;
      return L.ins.t + 35 + 26;
    })();
    const B = computeBottom(L, opts);
    const area = { x: L.ins.l, y: areaTop, w: L.w - L.ins.l - L.ins.r, h: B.top - areaTop };
    // 桌区底部暗角
    ctx.beginPath(); ctx.rect(0, areaTop, L.w, L.h - areaTop);
    G.fillRadial(L.w / 2, L.h, L.w * 0.7, (L.h - areaTop) * 0.4 / 0.7, [[0, 'rgba(0,0,0,0.35)'], [1, 'rgba(0,0,0,0)']]);

    const g = tableGeom(L, area, opts.mode === 'ddz' ? 3 : players.length);
    drawRoundTable(g, (g.cy + g.ry + g.thick + 20 < B.hintTop) ? opts.watermark : '');

    // 中央出牌区
    const cl = centerLayout(L, g, opts.center);

    // 对手座位
    const s = L.seat;
    const count = players.length;
    const m = opts.mode === 'ddz' ? 2 : count - 1;
    const base = opts.mode === 'ddz' ? 124 : (m >= 5 ? 92 : (count >= 6 ? 104 : 124));
    const fw = base * s, fh = fw * 121 / 124;
    const seats = seatAngles(opts.mode, count).map(sa => {
      const p = players.find(pp => pp.id === sa.id);
      if (!p) return null;
      const info = {
        name: p.name,
        role: opts.roles && opts.roles[p.id],
        first: opts.firstId === p.id,
        count: opts.viewMode === 'OPEN' ? null : p.hand.length,
        status: opts.tags && opts.tags[p.id],
        open: opts.viewMode === 'OPEN' ? p.hand : null,
        turn: opts.turnId === p.id,
        crowded: m >= 5
      };
      return { id: p.id, a: sa.a, fw, fh, info, pm: plateMetrics(L, info), turn: info.turn, landlord: opts.mode === 'ddz' && opts.landlordId === p.id };
    }).filter(Boolean);
    const hintTop = B.land ? B.hintTop : B.hintTop;
    placeSeats(L, g, seats, cl.rects, hintTop, areaTop);
    // 名牌压到中央出牌区时，把出牌区整体往下挪（不超过底部提示条）
    if (cl.blocks.length) {
      const top = Math.min.apply(null, cl.blocks.map(b => b.y));
      const bottom = Math.max.apply(null, cl.blocks.map(b => b.y + b.h));
      let push = 0;
      seats.forEach(st => {
        const pr = st.plate;
        cl.blocks.forEach(b => {
          if (pr.x < b.x + b.w && pr.x + pr.w > b.x && pr.y < top && pr.y + pr.h + 4 > b.y) push = Math.max(push, pr.y + pr.h + 4 - top);
        });
      });
      let room = hintTop - 6 - bottom;
      seats.forEach(st => {
        const fr = st.fig;
        if (!fr || fr.y + fr.h * 0.2 < bottom) return;
        cl.blocks.forEach(b => {
          if (fr.x < b.x + b.w && fr.x + fr.w > b.x) room = Math.min(room, fr.y + fr.h * 0.12 - 4 - bottom);
        });
      });
      push = Math.min(push, Math.max(0, room));
      if (push > 0) cl.blocks.forEach(b => { b.y += push; });
      // 仍被侧边名牌压住的文字框：收窄重排，避开名牌
      let shift = 0;
      cl.blocks.forEach(b => {
        b.y += shift;
        if (b.type !== 'meta') return;
        const cx = b.x + b.w / 2;
        let half = b.w / 2;
        seats.forEach(st => {
          const pr = st.plate;
          if (!(pr.x < b.x + b.w && pr.x + pr.w > b.x && pr.y < b.y + b.h && pr.y + pr.h > b.y)) return;
          if (pr.x + pr.w < cx) half = Math.min(half, cx - (pr.x + pr.w) - 4);
          else if (pr.x > cx) half = Math.min(half, pr.x - cx - 4);
        });
        if (half < b.w / 2 - 1 && half * 2 >= 120) {
          const lines = G.wrapRich(b.src, half * 2 - 20, 11);
          const nh = lines.length * 15 + 6;
          b.lines = lines;
          b.w = Math.min(half * 2, Math.max.apply(null, lines.map(l => G.richWidth(l, 11))) + 20);
          b.x = cx - b.w / 2;
          shift += nh - b.h;
          b.h = nh;
        }
      });
    }

    // 先画后排人物，再画中央牌，再画前排人物，最后名牌
    seats.filter(st => st.sn <= 0.45).forEach(st => drawFigure(L, st));
    // 换牌动画期间不画中央提示，免得压住中间对换的两张牌
    if (!(ui.swapAnim && opts.mode !== 'ddz')) drawCenter(L, cl);
    seats.filter(st => st.sn > 0.45).forEach(st => drawFigure(L, st));
    seats.forEach(st => drawPlate(L, st.info, st.pm, st.plate.x, st.plate.y));

    ui._seatAnchors = {};
    seats.forEach(st => { ui._seatAnchors[st.id] = { x: st.fig.x + st.fig.w / 2, y: st.fig.y + st.fig.h * 0.45 }; });

    // 底部玩家区
    drawBottom(L, B, stateLike, opts);
    // 自己的位置：手牌中间
    const mine = ui.cardsLayout;
    if (mine.length) {
      const x0 = Math.min.apply(null, mine.map(c => c.x)), x1 = Math.max.apply(null, mine.map(c => c.x + c.w));
      ui._seatAnchors[0] = { x: (x0 + x1) / 2, y: mine[0].y + mine[0].h / 2 };
      ui._handCards = mine.map(c => ({ id: c.id, x: c.x + c.w / 2, y: c.y + c.h / 2 }));
    } else {
      ui._seatAnchors[0] = { x: B.x + B.w / 2, y: B.cardY + B.ch / 2 };
      ui._handCards = [];
    }
    ui.tableGeomInfo = { cx: g.cx, cy: g.felt ? g.felt.cy : g.cy, feltBottom: g.felt ? g.felt.cy + g.felt.ry : g.cy + g.ry, ry: g.ry, anchors: ui._seatAnchors, areaTop, plates: seats.map(st => st.plate).concat(seats.map(st => st.fig)), hintTop: B.hintTop, viewMode: opts.viewMode };
    if (ui.swapAnim && opts.mode !== 'ddz') drawSwapAnim(L);
    // 顶部栏最后画，保证在最上层
    drawTopBar(L, opts);
  }

  function drawBottom(L, B, stateLike, opts) {
    G.box(B.x, B.top, B.w, L.h - B.top + 40, 26, {
      bg: { lin: 180, stops: [[0, 'rgba(3,18,10,0)'], [0.14, 'rgba(3,18,10,0.42)'], [0.58, 'rgba(2,12,7,0.82)'], [1, 'rgba(1,7,4,0.95)']] },
      insetTop: 'rgba(255,255,255,0.06)'
    });
    const me = stateLike.players && stateLike.players[0];
    const hintCls = opts.hintClass || '';
    const hintStyle = (x, y, w, h) => G.box(x, y, w, h, 12, {
      bg: hintCls === 'valid' ? 'rgba(22,163,74,0.35)' : (hintCls === 'invalid' ? 'rgba(220,38,38,0.35)' : { lin: 180, stops: [[0, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0.34)']] }),
      border: hintCls === 'valid' ? 'rgba(74,222,128,0.6)' : (hintCls === 'invalid' ? 'rgba(248,113,113,0.6)' : 'rgba(255,255,255,0.12)'),
      glow: hintCls === 'valid' ? [14, 'rgba(34,197,94,0.3)'] : (hintCls === 'invalid' ? [14, 'rgba(220,38,38,0.25)'] : null),
      shadow: [3, 8, 'rgba(0,0,0,0.4)'],
      insetTop: 'rgba(255,255,255,0.14)'
    });
    const hintColor = hintCls === 'valid' ? '#bbf7d0' : (hintCls === 'invalid' ? '#fecaca' : '#e2e8f0');
    const actions = opts.actions || [];

    if (!B.land) {
      // 提示条
      const hw = B.w - 4;
      const lines = G.wrap(opts.hint || '', hw - 24, 12, 600).slice(0, 2);
      const hh = lines.length * 16 + 10;
      const hy = B.hintBottom - hh;
      hintStyle(B.x + 2, hy, hw, hh);
      lines.forEach((ln, i) => G.text(ln, B.x + 2 + hw / 2, hy + 5 + 8 + i * 16, { size: 12, weight: 600, color: hintColor, align: 'center', shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'] }));
      // 操作按钮
      drawActions(L, actions, opts.waitText, B.x + B.w / 2, B.actionY, B.actionH, B.w - 8, { size: 14, padX: 18, minW: 64, gap: 10, radius: 20 });
      // 自己状态
      drawSelfStatus(opts.selfSegs, B.x + B.w / 2, B.statusY, B.statusH, 12, B.w - 20);
      // 手牌
      drawHand(L, me, opts, B.x + 12, B.w - 24, B.cardY, B.cw, B.ch);
      return;
    }
    // 横屏：提示条整行，左侧按钮+状态，右侧手牌
    const hx = B.x + 8, hw = B.w - 16;
    hintStyle(hx, B.hintTop, hw, B.hintH);
    G.text(opts.hint || '', hx + hw / 2, B.hintTop + B.hintH / 2 + 0.5, { size: 10, weight: 600, color: hintColor, align: 'center', maxW: hw - 16, shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'] });
    const btnCfg = { size: 12, padX: 10, minW: 44, gap: 6, radius: 14 };
    const btnH = 30;
    let actW = actions.length ? actions.reduce((a, b) => a + btnWidth(b.label, btnCfg.size, btnCfg.padX, btnCfg.minW), 0) + btnCfg.gap * (actions.length - 1) : G.measure(opts.waitText || '', 12, 400);
    const selfW = G.richWidth(opts.selfSegs || [], 10) + 14;
    const n = me ? me.hand.length : 0;
    const handNeed = B.cw + Math.max(0, n - 1) * Math.min(36 * L.card / 0.8, B.cw * 0.62) + 24;
    const leftNeed = Math.max(actW, selfW) + 20;
    let handW = Math.max(B.w * 0.5, Math.min(handNeed, B.w - leftNeed - 8));
    handW = Math.min(handW, B.w - 150);
    const handX = B.x + B.w - handW;
    const leftW = handX - B.x - 8;
    const contentH = B.bottom - B.contentTop;
    const sideBySide = actW + selfW + 10 <= leftW;
    if (sideBySide) {
      const cy = B.contentTop + contentH / 2 - 2;
      const totalW = actW + 10 + selfW;
      const sx = B.x + 8 + (leftW - totalW) / 2;
      drawActions(L, actions, opts.waitText, sx + actW / 2, cy - btnH / 2, btnH, actW + 2, btnCfg);
      drawSelfStatus(opts.selfSegs, sx + actW + 10 + selfW / 2, cy - 10, 20, 10, selfW + 2);
    } else {
      const cy = B.contentTop + contentH / 2 - 2;
      const totalH = btnH + 8 + 20;
      const top = cy - totalH / 2;
      drawActions(L, actions, opts.waitText, B.x + 8 + leftW / 2, top, btnH, leftW, btnCfg);
      drawSelfStatus(opts.selfSegs, B.x + 8 + leftW / 2, top + btnH + 8, 20, 10, leftW);
    }
    drawHand(L, me, opts, handX + 6, handW - 12, B.cardY, B.cw, B.ch);
  }

  function drawActions(L, actions, waitText, cx, y, h, maxW, cfg) {
    if (!actions.length) {
      if (waitText) G.text(waitText, cx, y + h / 2, { size: 12, color: '#cbd5e1', align: 'center', maxW });
      return;
    }
    let size = cfg.size, padX = cfg.padX, gap = cfg.gap;
    let widths = actions.map(a => btnWidth(a.label, size, padX, cfg.minW));
    let total = widths.reduce((a, b) => a + b, 0) + gap * (actions.length - 1);
    if (total > maxW) {
      size = Math.max(11, size - 2); padX = Math.max(6, padX - 6); gap = Math.max(4, gap - 4);
      widths = actions.map(a => btnWidth(a.label, size, padX, 40));
      total = widths.reduce((a, b) => a + b, 0) + gap * (actions.length - 1);
      if (total > maxW) { const k = maxW / total; widths = widths.map(w => w * k); total = maxW; }
    }
    let x = cx - total / 2;
    actions.forEach((a, i) => {
      button(a.id, a.label, x, y, widths[i], h - 4, a.style || 'secondary', { size, disabled: a.disabled, radius: cfg.radius });
      x += widths[i] + gap;
    });
  }

  function drawSelfStatus(segs, cx, y, h, size, maxW) {
    if (!segs || !segs.length) return;
    let w = G.richWidth(segs, size) + 24;
    w = Math.min(w, maxW);
    G.box(cx - w / 2, y, w, h, 14, {
      bg: { lin: 180, stops: [[0, 'rgba(0,0,0,0.48)'], [1, 'rgba(0,0,0,0.3)']] },
      border: 'rgba(255,255,255,0.1)', shadow: [3, 8, 'rgba(0,0,0,0.4)'], insetTop: 'rgba(255,255,255,0.12)'
    });
    ctx.save();
    G.rr(cx - w / 2 + 4, y, w - 8, h, 10);
    ctx.clip();
    G.rich(segs, cx, y + h / 2 + 0.5, { size, color: '#fff', align: 'center', shadow: [0, 1, 2, 'rgba(0,0,0,0.6)'] });
    ctx.restore();
  }

  function drawHand(L, me, opts, x0, maxW, cardY, cw, ch) {
    if (!me) return;
    const n = me.hand.length;
    if (!n) return;
    let step = n > 1 ? Math.min(36 * (cw / 56) / 0.8 * 0.8 + (cw > 50 ? 0 : 0), Math.max(16 * cw / 56, (maxW - cw) / (n - 1))) : 0;
    step = Math.min(step, cw * 0.72);
    const total = cw + step * (n - 1);
    let x = x0 + (maxW - total) / 2;
    const selected = opts.selected || new Set();
    me.hand.forEach(card => {
      const sel = selected.has(card.id);
      drawHandCard(card, x, cardY, cw, ch, sel, L);
      ui.cardsLayout.push({ id: card.id, x, y: cardY - (sel ? (L.landShort ? 12 : 22) : 0), w: cw, h: ch + (sel ? 22 : 0) });
      x += step;
    });
  }

  // ---------------- 登录 ----------------
  function drawBackdropTable(L) {
    drawBody(L);
    const area = { x: L.ins.l, y: L.h * 0.12, w: L.w - L.ins.l - L.ins.r, h: L.h * 0.6 };
    const g = tableGeom(L, area, 3);
    drawRoundTable(g, '');
    backdrop(L);
  }

  function modalFrame(L, w, h, o) {
    o = o || {};
    const top0 = L.land ? Math.max(L.ins.t + 8, 8) : Math.max(L.capBottom + 8, L.ins.t + 8);
    const bottom0 = L.h - L.ins.b - 8;
    const left0 = L.ins.l + 12, right0 = L.w - L.ins.r - 12;
    w = Math.min(w, right0 - left0);
    h = Math.min(h, bottom0 - top0);
    let x = left0 + (right0 - left0 - w) / 2;
    let y = o.top ? top0 : top0 + Math.max(0, (bottom0 - top0 - h) / 2);
    // 横屏软旋转时胶囊在左上：卡片别压住
    if (L.cap && rectsOverlap({ x, y, w, h }, { x: L.cap.x, y: L.cap.y, w: L.cap.w, h: L.cap.h }, 4)) {
      if (L.cap.x + L.cap.w / 2 < L.w / 2) {
        const nx = L.cap.x + L.cap.w + 8;
        if (nx + w <= right0) x = Math.max(x, nx);
        else { y = Math.max(y, L.cap.y + L.cap.h + 6); h = Math.min(h, bottom0 - y); }
      } else {
        y = Math.max(y, L.cap.y + L.cap.h + 6);
        h = Math.min(h, bottom0 - y);
      }
    }
    return { x, y, w, h };
  }

  function drawAuth(L) {
    drawBackdropTable(L);
    const tight = L.h < 560;
    const btnH = tight ? 44 : 48;
    const pad = 18;
    const cw = Math.min(L.land ? 440 : 400, L.w - 32);
    const subLines = G.wrap('用微信登录，每个微信号自动对应一个游戏账号，积分会一直保存。', cw - pad * 2, 13);
    const errLines = ui.authError ? G.wrap(ui.authError, cw - pad * 2, 12).slice(0, 3) : [];
    const errH = Math.max(1, errLines.length) * 18 + 6;
    const h = pad + 25 + 10 + subLines.length * 20 + 26 + btnH + 6 + errH + 22 + pad;
    const f = modalFrame(L, cw, h, { top: !L.land });
    modalCard(f.x, f.y, f.w, f.h);
    let y = f.y + pad;
    const ix = f.x + pad, iw = f.w - pad * 2;
    modalTitle('泰和K包', f.x + f.w / 2, y + 12);
    y += 25 + 10;
    subLines.forEach((ln, i) => G.text(ln, f.x + f.w / 2, y + 10 + i * 20, { size: 13, color: '#d1fae5', align: 'center' }));
    y += subLines.length * 20 + 26;
    const label = ui.authBusy ? '正在登录…' : (ui.authError ? '重新微信登录' : '微信登录');
    button('wxLogin', label, ix, y, iw, btnH - 4, 'gold', { size: 16, disabled: !!ui.authBusy });
    y += btnH + 6;
    errLines.forEach((ln, i) => G.text(ln, f.x + f.w / 2, y + 9 + i * 18, { size: 12, color: '#fecaca', align: 'center', maxW: iw }));
    y += errH;
    G.text('无需输入账号密码', f.x + f.w / 2, y + 8, { size: 12, color: 'rgba(209,250,229,0.6)', align: 'center' });
  }

  // ---------------- 大厅 ----------------
  function drawFaceCard(cx, cy, w, h, rank, suit, red, rot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot * Math.PI / 180);
    G.box(-w / 2, -h / 2, w, h, 8, {
      bg: { lin: 150, stops: [[0, '#ffffff'], [0.6, '#f1f5f9'], [1, '#dbe3ec']] },
      border: '#cbd5e1',
      drops: [[1, '#cbd5e1'], [2, '#aab7c6'], [3, '#8896a8']],
      shadow: [12, 18, 'rgba(0,0,0,0.4)'],
      insetTop: '#ffffff'
    });
    const col = red ? '#b91c1c' : '#111827';
    const s = w / 69;
    G.text(rank, -w / 2 + 8 * s, -h / 2 + 15 * s, { size: Math.round(20 * s), weight: 900, color: col });
    G.text(suit, w / 2 - 8 * s, h / 2 - 6 * s, { size: Math.round(18 * s), color: col, align: 'right', base: 'bottom' });
    ctx.restore();
  }

  function drawGameCard(id, x, y, w, h, kind) {
    const kb = kind === 'kbao';
    G.box(x, y, w, h, 20, {
      bg: kb
        ? [{ rad: [0.85, 0.12, 0.5, 0.5], stops: [[0, 'rgba(253,224,71,0.45)'], [0.72, 'rgba(253,224,71,0)'], [1, 'rgba(253,224,71,0)']] }, { lin: 165, stops: [[0, '#239656'], [0.55, '#0d4a2b'], [1, '#08331d']] }]
        : [{ rad: [0.15, 0.85, 0.55, 0.55], stops: [[0, 'rgba(251,146,60,0.4)'], [0.72, 'rgba(251,146,60,0)'], [1, 'rgba(251,146,60,0)']] }, { lin: 165, stops: [[0, '#b91c1c'], [0.48, '#7f1d1d'], [1, '#3b0764']] }],
      border: kb ? 'rgba(253,224,71,0.45)' : 'rgba(254,202,202,0.35)',
      drops: [[2, 'rgba(0,0,0,0.4)'], [7, '#071d11']],
      shadow: [22, 34, 'rgba(0,0,0,0.55)'],
      insetTop: 'rgba(255,255,255,0.28)',
      insetBottom: 'rgba(0,0,0,0.35)'
    });
    const k = Math.min(1, h / 269, w / 212);
    const textH = 32 + 6 + 18;
    const artH = h - 16 * 2 - textH - 8;
    const acx = x + w / 2, acy = y + 16 + artH / 2;
    if (kb) {
      const cw = 69 * Math.min(k, artH / 132), chh = 92 * Math.min(k, artH / 132);
      drawFaceCard(acx - cw * 0.38, acy - 2, cw, chh, 'K', '♥', true, -7);
      drawFaceCard(acx + cw * 0.42, acy + chh * 0.12, cw, chh, 'K', '♠', false, 8);
    } else {
      const d = Math.min(110 * k, artH * 0.9, w * 0.6);
      // 紫色厚度 + 投影
      ctx.save();
      G.setShadow(0, 14, 22, 'rgba(0,0,0,0.55)');
      G.ell(acx, acy + 6, d / 2, d / 2 * 0.99);
      ctx.fillStyle = '#3b0764'; ctx.fill();
      ctx.restore();
      G.ell(acx, acy, d / 2, d / 2 * 0.99);
      G.fillRadial(acx - d * 0.15, acy - d * 0.22, d * 0.85, d * 0.85, [[0, '#fca5a5'], [0.45, '#b91c1c'], [1, '#450a0a']]);
      G.box(acx - d / 2, acy - d / 2 * 0.99, d, d * 0.99, 0, { shape: 'ell', insetShadow: [-8, 12, 'rgba(0,0,0,0.5)'], insetTop: 'rgba(255,255,255,0.35)' });
      G.ell(acx, acy, d / 2, d / 2 * 0.99);
      ctx.strokeStyle = 'rgba(254,240,138,0.75)'; ctx.lineWidth = 2; ctx.stroke();
      G.text('斗', acx, acy + 2, { size: Math.round(42 * d / 110), weight: 900, color: '#fef3c7', align: 'center', shadow: [0, 2, 0, 'rgba(0,0,0,0.4)'] });
    }
    const tx = x + 17;
    G.text(kb ? '泰和K包' : '斗地主', tx, y + h - 16 - 18 - 6 - 16, { size: 22, weight: 900, color: '#fff', shadow: [0, 2, 3, 'rgba(0,0,0,0.45)'] });
    G.text(kb ? '独打、连对、三 K 或四 K' : '经典三人斗地主', tx, y + h - 16 - 9, { size: 12, color: 'rgba(255,255,255,0.82)', maxW: w - 30 });
    ui.buttons.push({ id, x, y, w, h });
  }

  function drawLobby(L) {
    drawBackdropTable(L);
    const pad = 18;
    const land = L.land;
    const cw = Math.min(560, L.w - 32);
    const f = modalFrame(L, cw, land ? 1000 : 760, { top: true });
    // 横屏时高度不超出
    const avail = (L.h - L.ins.b - 8) - f.y;
    const fh = Math.min(f.h, avail);
    const headH = 20 + 4 + 25 + 10;
    const actH = land ? 40 : 48;
    let gcW, gcH;
    if (land) {
      gcH = Math.min(269, fh - pad * 2 - headH - actH - 14);
      gcW = Math.min(212, (f.w - pad * 2 - 16) / 2);
    } else {
      gcW = Math.min(212, f.w - pad * 2 - 40);
      gcH = Math.min(269, (fh - pad * 2 - headH - actH - 14 - 14) / 2);
    }
    const totalH = pad + headH + (land ? gcH : gcH * 2 + 14) + 14 + actH + pad;
    const cardH = Math.min(fh, totalH);
    const cy0 = land ? f.y + Math.max(0, (avail - cardH) / 2) : f.y;
    modalCard(f.x, cy0, f.w, cardH);
    let y = cy0 + pad;
    G.rich([{ t: '你好，' }, { t: ui.authName || '', weight: 700 }, { t: ' · ' + ui.points + '分', weight: 700 }], f.x + f.w / 2, y + 10, { size: 14, color: '#d1fae5', align: 'center' });
    y += 24;
    modalTitle('选一个玩法', f.x + f.w / 2, y + 12);
    y += 25 + 10;
    if (land) {
      const gx = f.x + (f.w - gcW * 2 - 16) / 2;
      drawGameCard('playKbao', gx, y, gcW, gcH, 'kbao');
      drawGameCard('playDdz', gx + gcW + 16, y, gcW, gcH, 'ddz');
      y += gcH + 14;
    } else {
      const gx = f.x + (f.w - gcW) / 2;
      drawGameCard('playKbao', gx, y, gcW, gcH, 'kbao');
      y += gcH + 14;
      drawGameCard('playDdz', gx, y, gcW, gcH, 'ddz');
      y += gcH + 14;
    }
    const bw = (f.w - pad * 2 - 8) / 2;
    button('logout', '退出登录', f.x + pad, y, bw, actH - 4, 'secondary', { size: 15 });
    button('orient', land ? '📱 竖屏' : '📱 横屏', f.x + pad + bw + 8, y, bw, actH - 4, 'secondary', { size: 15 });
  }

  // ---------------- 选人数 ----------------
  function drawCount(L) {
    const pad = 18;
    const tight = L.h < 560;
    const cw = Math.min(L.land ? 460 : 420, L.w - 32);
    const note = require('./kbao').countSummary(ui.pendingCount);
    const noteLines = G.wrap(note, cw - pad * 2, 13);
    const subLines = G.wrap('7 人不能开。3、6、9 人抽走一张 K，三个 K 最大。', cw - pad * 2, 13);
    const bh = tight ? 46 : 54;
    const h = pad + 25 + 10 + subLines.length * 20 + 12 + bh * 2 + 8 + 12 + noteLines.length * 20 + 12 + 37 + pad;
    const f = modalFrame(L, cw, h);
    modalCard(f.x, f.y, f.w, f.h);
    let y = f.y + pad;
    modalTitle('泰和K包 · 几个人', f.x + f.w / 2, y + 12);
    y += 35;
    subLines.forEach((ln, i) => G.text(ln, f.x + f.w / 2, y + 10 + i * 20, { size: 13, color: '#d1fae5', align: 'center' }));
    y += subLines.length * 20 + 12;
    const gap = 8;
    const bw = (f.w - pad * 2 - gap * 3) / 4;
    const kbao = require('./kbao');
    let n = 2;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const bx = f.x + pad + col * (bw + gap);
        const by = y + row * (bh + gap);
        const dis = n === 7;
        const act = ui.pendingCount === n;
        G.box(bx, by, bw, bh, 12, act ? {
          bg: { lin: 180, stops: [[0, '#fde68a'], [0.48, '#fbbf24'], [1, '#d97706']] },
          border: '#fef08a', drops: [[4, '#92400e']], shadow: [8, 14, 'rgba(0,0,0,0.4)'], insetTop: 'rgba(255,255,255,0.7)'
        } : {
          bg: { lin: 180, stops: [[0, 'rgba(255,255,255,0.16)'], [1, 'rgba(0,0,0,0.32)']] },
          border: 'rgba(255,255,255,0.2)', drops: [[4, 'rgba(0,0,0,0.42)']], shadow: [7, 10, 'rgba(0,0,0,0.35)'],
          insetTop: 'rgba(255,255,255,0.28)', insetBottom: 'rgba(0,0,0,0.35)', alpha: dis ? 0.38 : 1
        });
        const sub = dis ? '不可' : (kbao.usesTripleK(n) ? '三K最大' : '四K最大');
        const al = dis ? 0.38 : 1;
        G.text(n + '人', bx + bw / 2, by + bh * 0.4, { size: 16, weight: 800, color: act ? '#1f1100' : '#fff', align: 'center', alpha: al, shadow: act ? [0, 1, 0, 'rgba(255,255,255,0.35)'] : [0, 1, 2, 'rgba(0,0,0,0.5)'] });
        G.text(sub, bx + bw / 2, by + bh * 0.74, { size: 10, weight: 700, color: act ? '#78350f' : '#a7f3d0', align: 'center', alpha: al });
        ui.buttons.push({ id: 'count_' + n, x: bx, y: by, w: bw, h: bh, disabled: dis });
        n++;
      }
    }
    y += bh * 2 + gap + 12;
    noteLines.forEach((ln, i) => G.text(ln, f.x + f.w / 2, y + 10 + i * 20, { size: 13, color: '#fde68a', align: 'center' }));
    y += noteLines.length * 20 + 12;
    const backLabel = ui.countFromTable ? '返回牌桌' : '返回';
    const w1 = btnWidth(backLabel, 13, 16), w2 = btnWidth('开始游戏', 13, 16);
    const sx = f.x + (f.w - w1 - w2 - 10) / 2;
    button('countBack', backLabel, sx, y, w1, 37, 'secondary', { size: 13 });
    button('startKbao', '开始游戏', sx + w1 + 10, y, w2, 37, 'gold', { size: 13, disabled: ui.pendingCount === 7 });
  }

  // ---------------- 换牌 ----------------
  function drawSwap(L, state) {
    backdrop(L);
    const kbao = require('./kbao');
    const me = state.players[0];
    const pad = L.land ? 12 : 18;
    const cw = Math.min(L.land ? 760 : 560, L.w - 32);
    const f = modalFrame(L, cw, 2000, { top: true });
    const maxH = (L.h - L.ins.b - 8) - f.y;
    const iw = f.w - pad * 2;
    const para = [
      { t: '规则：不可换任何 ' }, { t: 'K', weight: 700, color: '#fff' }, { t: '；选出 1 张手中牌后，只能换' }, { t: '其他玩家手里', weight: 700, color: '#fff' },
      { t: '、你手上没有、且' }, { t: '不同点数', weight: 700, color: '#fff' }, { t: '的牌。换到谁的牌，谁就少掉这张，并多拿到你给出的那张。本局别人已经要过的那张牌不能再要，同点数不同花色可以要。' }
    ];
    const outCard = me.hand.find(c => c.id === ui.swapOutId);
    const cands = outCard ? kbao.getAvailableSwapInCards(me, outCard) : [];
    // 按可用高度挑卡片尺寸
    let k = L.land ? 0.78 : 1;
    let lay = null;
    for (let tries = 0; tries < 8; tries++) {
      const mw = 44 * k, mh = 62 * k;
      const paraLines = G.wrapRich(para, iw, 12);
      const perRow = Math.max(1, Math.floor((iw - 20 + 6) / (mw + 6)));
      const outRows = Math.ceil(me.hand.length / perRow);
      const inRows = Math.max(1, Math.ceil(Math.max(1, cands.length) / perRow));
      const nameH = 13;
      const h = pad + 28 + paraLines.length * 18 + 6 + 22 + 17 + (outRows * (mh + 6) + 14) + 8 + 22 + (inRows * (mh + nameH + 6) + 14) + 14 + 38 + pad;
      lay = { mw, mh, paraLines, perRow, h, nameH };
      if (h <= maxH || k < 0.55) break;
      k -= 0.08;
    }
    const fh = Math.min(maxH, lay.h);
    modalCard(f.x, f.y, f.w, fh);
    let y = f.y + pad;
    modalTitle('🔄 定向换牌（要牌并抢独打）', f.x + pad, y + 12, { align: 'left', maxW: iw - 80 });
    const cbw = btnWidth('✕ 关闭', 11, 8);
    G.box(f.x + f.w - pad - cbw, y, cbw, 26, 12, BTN.icon);
    G.text('✕ 关闭', f.x + f.w - pad - cbw / 2, y + 13.5, { size: 11, color: '#fff', align: 'center' });
    ui.buttons.push({ id: 'swapCancel', x: f.x + f.w - pad - cbw, y: y - 4, w: cbw, h: 34 });
    y += 28;
    lay.paraLines.forEach((ln, i) => G.rich(ln, f.x + pad, y + 9 + i * 18, { size: 12, color: '#cbd5e1' }));
    y += lay.paraLines.length * 18 + 6;
    const label = (t) => {
      let ls = G.wrap(t, iw, 12, 700).slice(0, 2);
      if (ls.length > 1 && ls[1].length <= 2) ls = [t];
      ls.forEach((l, i) => G.text(l, f.x + pad, y + 10 + i * 17, { size: 12, weight: 700, color: '#fde68a' }));
      y += 22 + (ls.length - 1) * 17;
    };
    const grid = (cards, rows, withName) => {
      const gh = rows * (lay.mh + (withName ? lay.nameH : 0) + 6) - 6 + 14;
      G.box(f.x + pad, y, iw, gh, 10, { bg: 'rgba(0,0,0,0.28)' });
      return gh;
    };
    label('① 选择你手牌中要换出的 1 张牌（K 不可换）：');
    const outRows = Math.ceil(me.hand.length / lay.perRow);
    const gh1 = grid(me.hand, outRows, false);
    me.hand.forEach((card, i) => {
      const cx = f.x + pad + 10 + (i % lay.perRow) * (lay.mw + 6);
      const cy = y + 7 + Math.floor(i / lay.perRow) * (lay.mh + 6);
      const dis = card.rank === 'K';
      ctx.save();
      if (dis) ctx.globalAlpha = 0.35;
      drawMiniCard(card, cx, cy, lay.mw, lay.mh, 0, ui.swapOutId === card.id);
      ctx.restore();
      if (!dis) ui.hitZones.push({ id: 'swapOut_' + card.id, x: cx, y: cy, w: lay.mw, h: lay.mh });
    });
    y += gh1 + 8;
    label('② 选择其他玩家手中的 1 张牌（不含 K，不能与换出牌同点）：');
    const inRows = Math.max(1, Math.ceil(Math.max(1, cands.length) / lay.perRow));
    const gh2 = grid(cands, inRows, true);
    if (!outCard) G.text('先在上面选一张要换出的牌', f.x + pad + 12, y + gh2 / 2, { size: 12, color: '#94a3b8' });
    else if (!cands.length) G.text('没有能换的牌', f.x + pad + 12, y + gh2 / 2, { size: 12, color: '#fca5a5' });
    cands.forEach((item, i) => {
      const cx = f.x + pad + 10 + (i % lay.perRow) * (lay.mw + 6);
      const cy = y + 7 + Math.floor(i / lay.perRow) * (lay.mh + lay.nameH + 6);
      drawMiniCard(item.card, cx, cy, lay.mw, lay.mh, 0, ui.swapInId === item.card.id);
      const owner = state.players.find(p => p.id === item.ownerId);
      G.text(kbao.shortPlayerName(owner), cx + lay.mw / 2, cy + lay.mh + 7, { size: lay.mw < 40 ? 8 : 9, color: '#cbd5e1', align: 'center', maxW: lay.mw + 6 });
      ui.hitZones.push({ id: 'swapIn_' + item.card.id, x: cx, y: cy, w: lay.mw, h: lay.mh + lay.nameH });
    });
    y += gh2 + 14;
    const by = Math.min(y, f.y + fh - pad - 38);
    const w2 = btnWidth('确认换牌并要牌', 13, 16), w1 = btnWidth('取消', 13, 16);
    button('swapConfirm', '确认换牌并要牌', f.x + f.w - pad - w2, by, w2, 36, 'gold', { size: 13, disabled: !(ui.swapOutId && ui.swapInId) });
    button('swapCancel', '取消', f.x + f.w - pad - w2 - 10 - w1, by, w1, 36, 'secondary', { size: 13 });
  }

  // ---------------- 规则 ----------------
  const KBAO_RULES = [
    [{ h: '定制牌组' }, '：54张牌去掉大小王、A、2、3、8，剩余 36 张牌（4~7、9~10、J、Q、K）。'],
    [{ h: '开局选人数' }, '：2 到 9 人，', { b: '7 人不能开' }, '。', { b: '3、6、9 人' }, '抽走 1 张 K，只剩 3 张 K，', { b: '三 K 最大，可吃任意四张炸' }, '。其他人数保留 4 张 K，', { b: '四 K 最大，三 K 不能吃四张炸' }, '。牌数不能整除时，有人会多 1 张。'],
    [{ h: '先问冲' }, '：第 1 局由抓到 ', { h: '红心4 (♥4)' }, ' 的人先表态，之后由上一局独打方先表态。发牌后按顺序轮流问冲或不冲。', { b: '前面有人冲，后面就不能再冲了，问冲到此为止' }, '；', { b: '只要有人冲，就不再要牌' }, '，由这个冲的人独打开局。有人冲时，', { b: '5 人及以内每人 5 分，超过 5 人每人 10 分' }, '。'],
    [{ h: '没人冲才要牌' }, '：全场都不冲，才进入要牌。只能「不要」或「换牌并要牌」，没有直接要牌。换牌时与其他玩家互换 1 张非 K、不同点数的牌：', { b: '对方少掉被换走的牌，并多拿到你给出的那张' }, '。本局别人已经要过的那张牌，后面的人不能再要，但可以要同点数、不同花色的牌。没人冲时，换牌几人就每人几分。', { b: '只有 1 人换牌要牌、其他人都不要时，要牌方直接获胜，不用出牌' }, '（此时 1 人换牌，每人 1 分：要牌方从其余每人收 1 分）。2 人或以上换牌要牌时，', { b: '最后一个换牌要牌的人独打' }, '；全场都不要时，由先叫的人独打。'],
    [{ h: '积分' }, '：独打赢了，其余每人扣本局分数，独打把这些分收齐。独打输了，独打扣掉这么多份，其余每人得一份。5 人又有人冲时，独打赢收 20、输扣 20，其他人各扣或各得 5。分数记在登录账号上。'],
    [{ h: '出牌、顺子、连对、炸弹' }, '：单吃单、双吃双；', { b: '3张及以上连续点数算顺子' }, '（如 4-5-6、10-J-Q-K，K到顶，因无8故7与9不连）。', { b: '连对' }, '：每个点数正好 2 张，2 对起。可以出 ', { b: '99-1010-JJ' }, '、', { b: 'JJ-QQ' }, '、', { b: 'JJ-QQ-KK' }, '，也可以出 44-55、44-55-66、QQ-KK。9 与 10、10 与 J、J 与 Q、Q 与 K 都相连，只有 7 与 9 不连。同张数才互压。炸弹可压连对。', { b: '3张及以上同点数为炸弹' }, '，可炸任意更小炸弹、所有顺子、连对、单张与对子。'],
    [{ h: '提示' }, '：点一次选当前最小的可出牌，再点按从小到大切换下一手。手里有多门顺子时会在顺子之间轮换（先 4-5-6，再点到 J-Q-K）。跟牌时只提示压得过桌面的牌，同样从小到大。']
  ];
  const DDZ_RULES = [
    [{ h: '牌组' }, '：一副 54 张，含大小王，三人各 17 张，留 3 张底牌。'],
    [{ h: '叫分' }, '：轮流叫 1、2、3 分或不叫，叫分最高的人当', { b: '地主' }, '，拿走 3 张底牌并公开。都不叫则重新发牌。'],
    [{ h: '出牌' }, '：地主先出。单张、对子、三张、三带一、三带二、顺子（至少 5 张）、连对（至少 3 对）、飞机、四带二，同牌型大的压小的。'],
    [{ h: '炸弹' }, '：四张同点为炸弹，', { b: '王炸最大' }, '；炸弹可压任何非炸弹牌型，每出一次炸弹或王炸翻倍。'],
    [{ h: '积分' }, '：每份 = 叫分 × 倍数，春天或反春再翻倍。地主赢收两份，农民赢地主扣两份、农民各得一份。分数记在登录账号上。']
  ];

  function ruleSegs(item) {
    return item.map(p => {
      if (typeof p === 'string') return { t: p, color: '#e2e8f0' };
      if (p.h) return { t: p.h, color: '#fde047', weight: 700 };
      return { t: p.b, color: '#ffffff', weight: 700 };
    });
  }

  function drawRules(L, mode) {
    backdrop(L);
    const pad = 18;
    const cw = Math.min(L.land ? 720 : 560, L.w - 32);
    const f = modalFrame(L, cw, 2000, { top: true });
    const fh = (L.h - L.ins.b - 8) - f.y;
    modalCard(f.x, f.y, f.w, fh);
    const iw = f.w - pad * 2;
    let y = f.y + pad;
    modalTitle(mode === 'ddz' ? '📜 斗地主规则说明' : '📜 游戏规则说明', f.x + pad, y + 12, { align: 'left' });
    const cbw = btnWidth('✕ 关闭', 11, 8);
    G.box(f.x + f.w - pad - cbw, y, cbw, 26, 12, BTN.icon);
    G.text('✕ 关闭', f.x + f.w - pad - cbw / 2, y + 13.5, { size: 11, color: '#fff', align: 'center' });
    ui.buttons.push({ id: 'closeRules', x: f.x + f.w - pad - cbw - 6, y: y - 6, w: cbw + 12, h: 38 });
    y += 34;
    const listTop = y, listBottom = f.y + fh - pad;
    const lh = 13 * 1.65;
    const items = (mode === 'ddz' ? DDZ_RULES : KBAO_RULES).map(it => G.wrapRich(ruleSegs(it), iw - 18, 13));
    const contentH = items.reduce((a, ls) => a + ls.length * lh + 6, 0);
    ui.rulesMax = Math.max(0, contentH - (listBottom - listTop));
    ui.rulesScroll = Math.max(0, Math.min(ui.rulesScroll, ui.rulesMax));
    ctx.save();
    ctx.beginPath(); ctx.rect(f.x + 4, listTop, f.w - 8, listBottom - listTop); ctx.clip();
    let yy = listTop - ui.rulesScroll;
    items.forEach(ls => {
      G.text('•', f.x + pad + 4, yy + lh / 2, { size: 13, color: '#e2e8f0' });
      ls.forEach((ln, i) => G.rich(ln, f.x + pad + 18, yy + lh / 2 + i * lh, { size: 13 }));
      yy += ls.length * lh + 6;
    });
    ctx.restore();
    if (ui.rulesMax > 0) {
      const trackH = listBottom - listTop;
      const th = Math.max(30, trackH * trackH / contentH);
      const ty = listTop + (trackH - th) * (ui.rulesScroll / ui.rulesMax);
      G.box(f.x + f.w - 8, ty, 3, th, 2, { bg: 'rgba(253,224,71,0.45)' });
      if (ui.rulesScroll < ui.rulesMax - 2) {
        ctx.beginPath(); ctx.rect(f.x + 2, listBottom - 22, f.w - 4, 22);
        ctx.fillStyle = G.lin(f.x, listBottom - 22, f.w, 22, 180, [[0, 'rgba(5,32,15,0)'], [1, 'rgba(5,32,15,0.95)']]);
        ctx.fill();
      }
    }
    ui.hitZones.push({ id: 'rulesBody', x: f.x, y: listTop, w: f.w, h: listBottom - listTop });
  }

  // ---------------- 结算 ----------------
  function drawResult(L) {
    backdrop(L);
    const r = ui.result || {};
    const pad = 18;
    const cw = Math.min(L.land ? 560 : 420, L.w - 32);
    const iw = cw - pad * 2;
    const descLines = G.wrap(r.desc || '', iw, 14);
    const subLines = r.sub ? G.wrap(r.sub, iw, 12) : [];
    const reasonLines = r.reason ? G.wrap(r.reason, iw, 12) : [];
    const ln = r.lines || [];
    const cols = ln.length > 4 ? 2 : 1;
    const rows = Math.ceil(ln.length / cols);
    const noteLines = r.scoreNote ? G.wrap(r.scoreNote, iw, 12) : [];
    const compact = L.h < 560;
    const emojiH = compact ? 34 : 50;
    const h = pad + emojiH + 28 + 8 + descLines.length * 20 + (subLines.length ? 4 + subLines.length * 17 : 0) + (reasonLines.length ? 4 + reasonLines.length * 17 : 0) + 10 + rows * 20 + 8 + noteLines.length * 17 + 16 + 40 + pad;
    const f = modalFrame(L, cw, h);
    modalCard(f.x, f.y, f.w, f.h);
    let y = f.y + pad;
    G.text(r.emoji || '🏆', f.x + f.w / 2, y + emojiH / 2, { size: compact ? 30 : 42, align: 'center' });
    y += emojiH;
    modalTitle(r.title || '本局结束', f.x + f.w / 2, y + 14, { size: 20 });
    y += 28 + 8;
    descLines.forEach((t, i) => G.text(t, f.x + f.w / 2, y + 10 + i * 20, { size: 14, color: '#e2e8f0', align: 'center' }));
    y += descLines.length * 20;
    if (subLines.length) { y += 4; subLines.forEach((t, i) => G.text(t, f.x + f.w / 2, y + 8 + i * 17, { size: 12, color: '#fde68a', align: 'center' })); y += subLines.length * 17; }
    if (reasonLines.length) { y += 4; reasonLines.forEach((t, i) => G.text(t, f.x + f.w / 2, y + 8 + i * 17, { size: 12, color: '#93c5fd', align: 'center' })); y += reasonLines.length * 17; }
    y += 10;
    if (ln.length) {
      const boxH = rows * 20 + 6;
      G.box(f.x + pad, y - 3, iw, boxH, 10, { bg: 'rgba(0,0,0,0.28)', border: 'rgba(255,255,255,0.08)' });
      const colW = iw / cols;
      ln.forEach((t, i) => {
        const c = cols === 2 ? i % 2 : 0;
        const rr = cols === 2 ? Math.floor(i / 2) : i;
        const parts = String(t).split(' ');
        const delta = parts.pop();
        const name = parts.join(' ');
        const pos = /^\+/.test(delta), neg = /^-/.test(delta);
        const cx = f.x + pad + c * colW;
        G.text(name, cx + 12, y + 10 + rr * 20, { size: 13, color: '#e2e8f0', maxW: colW - 60 });
        G.text(delta, cx + colW - 12, y + 10 + rr * 20, { size: 13, weight: 700, color: pos ? '#86efac' : (neg ? '#fca5a5' : '#cbd5e1'), align: 'right' });
      });
      y += boxH + 2;
    }
    y += 6;
    noteLines.forEach((t, i) => G.text(t, f.x + f.w / 2, y + 8 + i * 17, { size: 12, color: '#86efac', align: 'center' }));
    y += noteLines.length * 17 + 16;
    const by = Math.min(y, f.y + f.h - pad - 40);
    const w2 = btnWidth('继续下一局 ➔', 15, 26), w1 = btnWidth('回大厅', 13, 18);
    const sx = f.x + (f.w - w1 - w2 - 12) / 2;
    button('toLobby', '回大厅', sx, by, w1, 38, 'secondary', { size: 13 });
    button('again', '继续下一局 ➔', sx + w1 + 12, by, w2, 38, 'gold', { size: 15 });
  }

  function drawBoot(L) {
    drawBackdropTable(L);
    G.text('玩聚拾趣', L.w / 2, L.h * 0.42, { size: 32, weight: 800, color: '#fde047', align: 'center', shadow: [0, 2, 0, 'rgba(0,0,0,0.6)'] });
    G.text('JoyGather', L.w / 2, L.h * 0.42 + 36, { size: 16, color: '#d1fae5', align: 'center' });
    G.text('正在连接…', L.w / 2, L.h * 0.62, { size: 14, color: '#a7f3d0', align: 'center' });
  }

  function drawToast(L) {
    if (!ui.toast || Date.now() >= ui.toastUntil) return;
    if (ui.swapAnim && ui.screen === 'table') return; // 换牌动画期间飘字会盖住桌面中间的牌
    const size = 15;
    const lines = G.wrap(ui.toast, Math.min(L.w * 0.8, 520) - 44, size, 800);
    const tw = Math.max.apply(null, lines.map(l => G.measure(l, size, 800))) + 44;
    const th = lines.length * 22 + 18;
    const x = (L.w - tw) / 2, y = L.h / 2 - th / 2;
    G.box(x, y, tw, th, 24, {
      bg: { lin: 180, stops: [[0, 'rgba(30,41,59,0.95)'], [1, 'rgba(0,0,0,0.9)']] },
      border: '#facc15', bw: 1.5,
      drops: [[4, 'rgba(0,0,0,0.5)']],
      shadow: [12, 26, 'rgba(0,0,0,0.65)'],
      glow: [24, 'rgba(250,204,21,0.25)'],
      insetTop: 'rgba(255,255,255,0.25)'
    });
    lines.forEach((ln, i) => G.text(ln, L.w / 2, y + 9 + 11 + i * 22, { size, weight: 800, color: '#fde047', align: 'center', shadow: [0, 1, 2, 'rgba(0,0,0,0.7)'] }));
  }

  // ---------------- 入口 ----------------

  // ---------------- 换牌动画：换出的牌背面朝上，要的牌正面朝上，两排对换后各自拿牌 ----------------
  function drawCardBack(x, y, w, h, scaleX) {
    const sx = scaleX == null ? 1 : Math.max(0.04, Math.abs(scaleX));
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(sx, 1);
    ctx.translate(-w / 2, -h / 2);
    const s = w / 44;
    G.box(0, 0, w, h, 7 * s, {
      bg: { lin: 148, stops: [[0, '#ffffff'], [0.55, '#f4f7fb'], [1, '#dfe7f0']] },
      border: 'rgba(148,163,184,0.7)', bw: 1,
      drops: [[1, '#cbd5e1'], [2, '#b3c0cf'], [3, '#94a3b8']],
      shadow: [8 * s, 14 * s, 'rgba(0,0,0,0.5)'],
      insetTop: '#ffffff'
    });
    const m = 3.5 * s;
    G.box(m, m, w - m * 2, h - m * 2, 5 * s, {
      bg: { lin: 150, stops: [[0, '#1e4f9a'], [0.5, '#1b3f80'], [1, '#122a5c']] },
      border: 'rgba(253,224,71,0.75)', bw: Math.max(0.8, 1 * s)
    });
    // 斜纹
    ctx.save();
    G.rr(m + 1, m + 1, w - m * 2 - 2, h - m * 2 - 2, 4 * s);
    ctx.clip();
    ctx.strokeStyle = 'rgba(147,197,253,0.28)';
    ctx.lineWidth = Math.max(0.6, 1 * s);
    const step = 6 * s;
    for (let d = -h; d < w + h; d += step) {
      ctx.beginPath(); ctx.moveTo(d, 0); ctx.lineTo(d + h, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(d, h); ctx.lineTo(d + h, 0); ctx.stroke();
    }
    ctx.restore();
    // 中间菱形
    const cx = w / 2, cy = h / 2, dw = w * 0.2, dh = h * 0.17;
    ctx.beginPath();
    ctx.moveTo(cx, cy - dh); ctx.lineTo(cx + dw, cy); ctx.lineTo(cx, cy + dh); ctx.lineTo(cx - dw, cy); ctx.closePath();
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = Math.max(0.6, 0.8 * s); ctx.stroke();
    ctx.restore();
  }

  function swapLabel(text, cx, y, gold) {
    const size = 10;
    const w = G.measure(text, size, 700) + 12, h = 15;
    G.box(cx - w / 2, y, w, h, 7, {
      bg: gold ? 'rgba(120,53,15,0.85)' : 'rgba(15,23,42,0.82)',
      border: gold ? 'rgba(253,224,71,0.8)' : 'rgba(147,197,253,0.7)',
      shadow: [2, 4, 'rgba(0,0,0,0.45)']
    });
    G.text(text, cx, y + h / 2 + 0.5, { size, weight: 700, color: gold ? '#fde68a' : '#dbeafe', align: 'center' });
    return h;
  }

  const easeIO = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const lerp = (a, b, t) => a + (b - a) * t;

  // 飞行路线：带一点弧度
  function flyPos(a, b, t, bend) {
    const e = easeIO(t);
    const x = lerp(a.x, b.x, e), y = lerp(a.y, b.y, e);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const arc = Math.sin(Math.PI * e) * (bend || 0);
    return { x: x - dy / len * arc, y: y + dx / len * arc };
  }

  function drawSwapAnim(L) {
    const A = ui.swapAnim, G0 = ui.tableGeomInfo;
    if (!A || !G0) return;
    let t = Date.now() - A.start;
    const T = A.T;
    const mw = 44 * L.mini * 1.08, mh = 62 * L.mini * 1.08;
    const cx = G0.cx, cy = G0.cy;
    const gap = 8;
    const labH = 15;
    // 两排：上排给「换出」（背面），下排给「要的牌」（正面）；对换后上下互换
    const rowTop = cy - mh - gap / 2 - 2;
    const rowBot = cy + gap / 2 + 2;
    const anchors = G0.anchors || {};
    const takerAt = anchors[A.takerId] || { x: cx, y: cy + G0.ry };
    const ownerAt = anchors[A.ownerId] || { x: cx, y: cy - G0.ry };
    // 起点：人自己的牌从手牌里那张出发
    let outStart = takerAt, inStart = ownerAt;
    if (A.takerId === 0 && A.outStart) outStart = A.outStart;
    if (A.ownerId === 0 && A.inStart) inStart = A.inStart;

    const clamp01 = v => Math.max(0, Math.min(1, v));
    // 每张牌的位置、横向缩放（翻面）、是否背面
    function cardState(kind) {
      // kind 'out'：背面牌，从换牌者 -> 上排 -> 下排 -> 被换走牌的人
      // kind 'in'：正面牌，从原主人 -> 下排 -> 上排 -> 换牌者
      const isOut = kind === 'out';
      const start = isOut ? outStart : inStart;
      const slotA = { x: cx, y: isOut ? rowTop : rowBot };
      const slotB = { x: cx, y: isOut ? rowBot : rowTop };
      const destId = isOut ? A.ownerId : A.takerId;
      let dest = anchors[destId] || { x: cx, y: cy };
      if (destId === 0 && A.recvStart && A.recvStart[kind]) dest = A.recvStart[kind];
      let p, back = isOut, flip = 1, scale = 1;
      if (t < T.flyIn) {
        p = flyPos(start, slotA, clamp01(t / T.flyIn), isOut ? 14 : -14);
        scale = lerp(0.8, 1, clamp01(t / T.flyIn));
      } else if (t < T.swapStart) {
        p = slotA;
      } else if (t < T.swapEnd) {
        const k = clamp01((t - T.swapStart) / (T.swapEnd - T.swapStart));
        const e = easeIO(k);
        // 两排交错：一排往左绕，一排往右绕
        const side = isOut ? -1 : 1;
        p = { x: cx + side * Math.sin(Math.PI * e) * (mw * 0.95), y: lerp(slotA.y, slotB.y, e) };
        scale = 1 + Math.sin(Math.PI * e) * 0.08;
      } else if (t < T.flyOut) {
        p = slotB;
      } else {
        const k = clamp01((t - T.flyOut) / (T.end - T.flyOut));
        p = flyPos(slotB, dest, k, isOut ? -12 : 12);
        scale = lerp(1, destId === 0 ? 1.15 : 0.8, k);
        // 背面牌飞进自己手里时，快到手上翻成正面（自己看得到）
        if (isOut && destId === 0 && k > 0.7) {
          const f = (k - 0.7) / 0.3;
          flip = Math.abs(1 - 2 * f);
          back = f < 0.5;
        }
        // 正面的要的牌飞向 AI（只显示张数）时，落到对方那里前翻成背面，不额外亮牌
        if (!isOut && destId !== 0 && G0.viewMode !== 'OPEN' && k > 0.7) {
          const f = (k - 0.7) / 0.3;
          flip = Math.abs(1 - 2 * f);
          back = f >= 0.5;
        }
      }
      return { p, back, flip, scale, card: isOut ? A.outCard : A.inCard };
    }

    // 标题
    let title = '';
    const takerName = A.takerName, ownerName = A.ownerName;
    if (t < T.swapStart) title = '🔄 ' + takerName + ' 换牌：换出的牌背面朝上，要的牌正面亮出';
    else if (t < T.flyOut) title = '🔄 两张牌对换';
    else title = '🔄 ' + ownerName + ' 拿到背面的牌，' + takerName + ' 拿到要的牌';

    // 两张牌在整段动画里经过的范围：标题和排位标签都不能压到这里
    const swept = [];
    {
      const savedT = t;
      for (let tt = 0; tt <= T.end; tt += 40) {
        t = tt;
        ['out', 'in'].forEach(kind => {
          const st = cardState(kind);
          const w = mw * st.scale * 1.02 + 6, h = mh * st.scale + 6;
          swept.push({ x: st.p.x - w / 2, y: st.p.y - h / 2, w, h });
        });
      }
      t = savedT;
    }
    const blockers = swept.concat((G0.plates || []).map(r => ({ x: r.x - 2, y: r.y - 2, w: r.w + 4, h: r.h + 4 })));
    const hits = (r) => blockers.some(o => rectsOverlap(r, o, 1));
    const hitsSwept = (r) => swept.some(o => rectsOverlap(r, o, 1));
    const labelW = (text) => G.measure(text, 10, 700) + 12;

    const so = cardState('out'), si = cardState('in');
    // 排位标签：只在两张牌停在中间两排时显示（飞入、对换、飞出时都不显示）
    const resting = (t >= T.flyIn && t < T.swapStart) || (t >= T.swapEnd && t < T.flyOut);
    if (resting) {
      const swappedRows = t >= T.swapEnd;
      const outY = swappedRows ? rowBot : rowTop;
      const inY = swappedRows ? rowTop : rowBot;
      const lw1 = labelW('换出（背面）'), lw2 = labelW('要的牌');
      const lw = Math.max(lw1, lw2);
      // 先放左边，左边会碰到牌或名牌就放右边；再不行就不显示
      const sides = [-1, 1];
      let side = 0;
      for (const sd of sides) {
        const x = sd < 0 ? cx - mw / 2 - 6 - lw : cx + mw / 2 + 6;
        const r1 = { x, y: outY + mh / 2 - labH / 2, w: lw, h: labH };
        const r2 = { x, y: inY + mh / 2 - labH / 2, w: lw, h: labH };
        // 标签只在牌停着时显示，只看此刻的牌和名牌
        const now = [so, si].map(st => ({ x: st.p.x - mw * st.scale / 2 - 3, y: st.p.y - mh * st.scale / 2 - 3, w: mw * st.scale + 6, h: mh * st.scale + 6 }));
        const plates = (G0.plates || []).map(q => ({ x: q.x - 2, y: q.y - 2, w: q.w + 4, h: q.h + 4 }));
        const bad = (r) => now.concat(plates).some(o => rectsOverlap(r, o, 1));
        if (!bad(r1) && !bad(r2) && x >= L.ins.l + 2 && x + lw <= L.w - L.ins.r - 2) { side = sd; break; }
      }
      if (side) {
        const lx = (w) => side < 0 ? cx - mw / 2 - 6 - lw + (lw - w) / 2 : cx + mw / 2 + 6 + (lw - w) / 2;
        swapLabel('换出（背面）', lx(lw1) + lw1 / 2, outY + mh / 2 - labH / 2, false);
        swapLabel('要的牌', lx(lw2) + lw2 / 2, inY + mh / 2 - labH / 2, true);
      }
    }

    // 标题：放在牌不会经过、也不压名牌的位置。优先紧贴顶部信息条下方，其次桌面下方两侧
    {
      const tw = labelW(title);
      const top0 = G0.areaTop + 3;
      const feltB = G0.feltBottom || (cy + G0.ry);
      const hintTop = G0.hintTop || L.h;
      const cands = [];
      for (let y = top0; y <= top0 + 60; y += 3) cands.push({ x: cx - tw / 2, y });
      const lowY0 = feltB + 4;
      for (let y = lowY0; y + labH <= hintTop - 2 && y <= lowY0 + 40; y += 3) {
        cands.push({ x: cx - tw / 2, y });
        cands.push({ x: L.ins.l + 6, y });
        cands.push({ x: L.w - L.ins.r - 6 - tw, y });
      }
      for (let y = top0; y <= top0 + 60; y += 3) {
        cands.push({ x: L.ins.l + 6, y });
        cands.push({ x: L.w - L.ins.r - 6 - tw, y });
      }
      let placed = null;
      for (const c of cands) {
        const r = { x: c.x, y: c.y, w: tw, h: labH };
        if (r.x < L.ins.l + 2 || r.x + r.w > L.w - L.ins.r - 2) continue;
        if (!hits(r)) { placed = c; break; }
      }
      if (placed) swapLabel(title, placed.x + tw / 2, placed.y, true);
      // 找不到不压牌的位置就不画标题，宁可不显示也不盖住牌
    }

    const draw = (st) => {
      const w = mw * st.scale, h = mh * st.scale;
      const x = st.p.x - w / 2, y = st.p.y - h / 2;
      if (st.back) drawCardBack(x, y, w, h, st.flip);
      else {
        ctx.save();
        ctx.translate(st.p.x, st.p.y);
        ctx.scale(Math.max(0.04, st.flip) * st.scale, st.scale);
        drawMiniCard(st.card, -mw / 2, -mh / 2, mw, mh, 0, true);
        ctx.restore();
      }
    };
    // 对换时，往下走的那张画在上面
    if (t >= T.swapStart && t < T.swapEnd) { draw(si); draw(so); }
    else { draw(so); draw(si); }
  }

  function render(payload) {
    clearHits();
    payload = payload || {};
    const L = layout();
    ui.lastL = L;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    if (L.rot) {
      ctx.translate(S.W, 0);
      ctx.rotate(Math.PI / 2);
    }
    const st = payload.state;
    const opts = payload.opts || {};
    const hasTable = st && st.players && st.players.length;
    const sc = ui.screen;
    if (sc === 'boot') drawBoot(L);
    else if (sc === 'auth') drawAuth(L);
    else if (sc === 'lobby') drawLobby(L);
    else if (sc === 'count') {
      if (hasTable && ui.countFromTable) { drawTable(st, opts, L); backdrop(L); }
      else drawBackdropTable(L);
      drawCount(L);
    } else if (hasTable) {
      drawTable(st, opts, L);
      if (sc === 'swap') drawSwap(L, st);
      else if (sc === 'result') drawResult(L);
      else if (sc === 'rules') drawRules(L, ui.mode);
    } else {
      drawBackdropTable(L);
      if (sc === 'rules') drawRules(L, ui.mode);
    }
    drawToast(L);
  }

  function toLogical(sx, sy) {
    const L = ui.lastL;
    if (L && L.rot) return { x: sy, y: S.W - sx };
    return { x: sx, y: sy };
  }

  function hitTest(sx, sy) {
    const p = toLogical(sx, sy);
    const x = p.x, y = p.y;
    for (let i = ui.buttons.length - 1; i >= 0; i--) {
      const b = ui.buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.disabled ? { type: 'disabled', id: b.id } : { type: 'btn', id: b.id };
    }
    for (let i = ui.hitZones.length - 1; i >= 0; i--) {
      const z = ui.hitZones[i];
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return { type: 'zone', id: z.id };
    }
    for (let i = ui.cardsLayout.length - 1; i >= 0; i--) {
      const c = ui.cardsLayout[i];
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return { type: 'card', id: c.id };
    }
    return null;
  }

  function resize() { measureScreen(); }

  function isLandscapeView() { const L = layout(); return L.land; }

  return { ui, showToast, render, hitTest, toLogical, resize, isLandscapeView, nativeLandscape, screen: S };
}

module.exports = { createUI };
