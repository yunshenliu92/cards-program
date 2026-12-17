/**
 * Canvas 2D 界面：登录、大厅、人数、牌桌、换牌、结算。
 * 人物用简单卡通圆头+身体，按屏幕缩放。
 */
function createUI(canvas) {
  const ctx = canvas.getContext('2d');
  const sys = wx.getSystemInfoSync();
  const W = sys.windowWidth;
  const H = sys.windowHeight;
  const dpr = sys.pixelRatio || 1;
  let TOP = (sys.safeArea && sys.safeArea.top) || sys.statusBarHeight || 0;
  try {
    const menu = wx.getMenuButtonBoundingClientRect && wx.getMenuButtonBoundingClientRect();
    if (menu && menu.bottom) TOP = Math.max(TOP, menu.bottom + 4);
  } catch (e) { /* ignore */ }
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const ui = {
    screen: 'boot', // boot|auth|lobby|count|table|swap|result|rules
    authMode: 'login',
    authName: '',
    authPass: '',
    authError: '',
    points: 0,
    pendingCount: 4,
    mode: null, // 'kbao'|'ddz'
    toast: '',
    toastUntil: 0,
    banner: '',
    roundText: '',
    deckInfo: '',
    result: null,
    swapOutId: null,
    swapInId: null,
    viewOpen: false,
    buttons: [],
    cardsLayout: [],
    hitZones: [],
    scale: Math.min(1, W / 390)
  };

  function showToast(msg, ms) {
    ui.toast = msg || '';
    ui.toastUntil = Date.now() + (ms || 1600);
  }

  function rrect(x, y, w, h, r, fill, stroke) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }

  function text(str, x, y, opt) {
    opt = opt || {};
    ctx.font = (opt.bold ? 'bold ' : '') + (opt.size || 14) + 'px sans-serif';
    ctx.fillStyle = opt.color || '#fff';
    ctx.textAlign = opt.align || 'left';
    ctx.textBaseline = opt.base || 'middle';
    ctx.fillText(String(str), x, y);
  }

  function btn(id, label, x, y, w, h, style) {
    style = style || {};
    const fill = style.fill || '#2563eb';
    const disabled = !!style.disabled;
    rrect(x, y, w, h, 10, disabled ? '#64748b' : fill, style.stroke || null);
    text(label, x + w / 2, y + h / 2, { size: style.size || 14, align: 'center', bold: true, color: '#fff' });
    ui.buttons.push({ id, x, y, w, h, disabled });
  }

  function drawCard(card, x, y, cw, ch, selected) {
    const lift = selected ? 12 : 0;
    rrect(x, y - lift, cw, ch, 6, '#fff', selected ? '#f59e0b' : '#cbd5e1');
    const color = card.color === 'red' ? '#dc2626' : '#0f172a';
    text(card.rank, x + 6, y - lift + 12, { size: Math.max(10, cw * 0.28), color, bold: true });
    text(card.suitSymbol || '', x + 6, y - lift + 26, { size: Math.max(10, cw * 0.26), color });
    text(card.suitSymbol || (card.rank.indexOf('王') >= 0 ? card.rank[0] : ''), x + cw / 2, y - lift + ch * 0.62, {
      size: Math.max(14, cw * 0.4), color, align: 'center'
    });
  }

  function drawCartoon(cx, cy, s, seatIndex, highlight, role) {
    // head
    ctx.beginPath();
    ctx.arc(cx, cy - 18 * s, 14 * s, 0, Math.PI * 2);
    ctx.fillStyle = '#fde68a';
    ctx.fill();
    // hair
    ctx.beginPath();
    ctx.arc(cx, cy - 24 * s, 12 * s, Math.PI, 0);
    ctx.fillStyle = ['#1e293b', '#7c2d12', '#0f766e', '#4c1d95', '#9f1239'][seatIndex % 5];
    ctx.fill();
    // eyes
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(cx - 4 * s, cy - 18 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 4 * s, cy - 18 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
    // body
    rrect(cx - 12 * s, cy - 4 * s, 24 * s, 28 * s, 8 * s, highlight ? '#f97316' : '#38bdf8');
    if (role) text(role, cx, cy + 32 * s, { size: 10 * s, align: 'center', color: '#fde047', bold: true });
  }

  function clearHits() {
    ui.buttons = [];
    ui.cardsLayout = [];
    ui.hitZones = [];
  }

  function drawBoot() {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);
    text('玩聚拾趣', W / 2, H * 0.42, { size: 32, align: 'center', bold: true, color: '#f8fafc' });
    text('JoyGather', W / 2, H * 0.42 + 36, { size: 16, align: 'center', color: '#94a3b8' });
    text('正在连接…', W / 2, H * 0.62, { size: 14, align: 'center', color: '#64748b' });
  }

  function drawAuth() {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, W, H);
    text('玩聚拾趣 · JoyGather', W / 2, TOP + 40, { size: 22, align: 'center', bold: true });
    text(ui.authMode === 'login' ? '登录' : '注册', W / 2, TOP + 76, { size: 18, align: 'center', color: '#93c5fd' });
    const boxW = Math.min(320, W - 40);
    const bx = (W - boxW) / 2;
    rrect(bx, 150, boxW, 48, 10, '#1e293b', '#334155');
    text(ui.authName || '点这里输入名字（2–12字）', bx + 14, 174, { size: 14, color: ui.authName ? '#fff' : '#64748b' });
    ui.hitZones.push({ id: 'authName', x: bx, y: 150, w: boxW, h: 48 });
    rrect(bx, 214, boxW, 48, 10, '#1e293b', '#334155');
    text(ui.authPass ? '•'.repeat(Math.min(ui.authPass.length, 16)) : '点这里输入密码（至少4位）', bx + 14, 238, { size: 14, color: ui.authPass ? '#fff' : '#64748b' });
    ui.hitZones.push({ id: 'authPass', x: bx, y: 214, w: boxW, h: 48 });
    if (ui.authError) text(ui.authError, W / 2, 280, { size: 13, align: 'center', color: '#f87171' });
    btn('authSubmit', ui.authMode === 'login' ? '登录' : '注册', bx, 300, boxW, 48, { fill: '#2563eb' });
    text('服务器：' + require('./config').API_BASE, W / 2, 420, { size: 11, align: 'center', color: '#64748b' });
    btn('authToggle', ui.authMode === 'login' ? '没有账号？去注册' : '已有账号？去登录', bx, 360, boxW, 40, { fill: '#334155', size: 13 });
  }

  function drawLobby() {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, W, H);
    text('玩聚拾趣', W / 2, TOP + 30, { size: 24, align: 'center', bold: true });
    text((ui.authName || '') + ' · ' + ui.points + '分', W / 2, TOP + 62, { size: 14, align: 'center', color: '#93c5fd' });
    const boxW = Math.min(320, W - 40);
    const bx = (W - boxW) / 2;
    btn('playKbao', '泰和K包', bx, 160, boxW, 64, { fill: '#0ea5e9', size: 18 });
    btn('playDdz', '斗地主', bx, 246, boxW, 64, { fill: '#f59e0b', size: 18 });
    btn('logout', '退出登录', bx, H - 90, boxW, 44, { fill: '#475569' });
  }

  function drawCount() {
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, W, H);
    text('选择人数', W / 2, TOP + 30, { size: 22, align: 'center', bold: true });
    text('2–9 人，7 人不能开', W / 2, TOP + 58, { size: 13, align: 'center', color: '#94a3b8' });
    const cols = 4;
    const gap = 10;
    const bw = (W - 40 - gap * (cols - 1)) / cols;
    const bh = 54;
    let n = 2;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < cols; col++) {
        const x = 20 + col * (bw + gap);
        const y = TOP + 78 + row * (bh + gap);
        const disabled = n === 7;
        const active = ui.pendingCount === n;
        btn('count_' + n, n + '人' + (n === 7 ? '(不可)' : ''), x, y, bw, bh, {
          fill: disabled ? '#475569' : (active ? '#2563eb' : '#1e293b'),
          disabled,
          size: 13
        });
        n++;
      }
    }
    const note = require('./kbao').countSummary(ui.pendingCount);
    text(note, W / 2, TOP + 78 + 2 * (bh + gap) + 22, { size: 12, align: 'center', color: '#cbd5e1' });
    btn('startKbao', '开始', 20, TOP + 78 + 2 * (bh + gap) + 48, W - 40, 50, { fill: '#16a34a', size: 16 });
    btn('backLobby', '回大厅', 20, H - 80, W - 40, 44, { fill: '#475569' });
  }

  function seatPositions(count) {
    // human at bottom; others around ellipse
    const cx = W / 2;
    const areaTop = TOP + 78;
    const areaBottom = H - 230;
    const cy = (areaTop + areaBottom) / 2 + 20;
    const rx = Math.min(W * 0.36, 170);
    const ry = Math.max(60, Math.min((areaBottom - areaTop) / 2 - 30, 130));
    const seats = [];
    seats.push({ id: 0, x: cx, y: areaBottom + 16 });
    const others = count - 1;
    for (let i = 0; i < others; i++) {
      const t = Math.PI + (Math.PI * (i + 1)) / (others + 1);
      seats.push({ id: i + 1, x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry * 0.9 });
    }
    return { cx, cy, rx, ry, seats };
  }

  function drawTable(stateLike, opts) {
    opts = opts || {};
    ctx.fillStyle = '#052e1c';
    ctx.fillRect(0, 0, W, H);
    // top bar
    rrect(0, 0, W, TOP + 72, 0, 'rgba(0,0,0,0.35)');
    text((ui.authName || '') + ' · ' + ui.points + '分', 12, TOP + 14, { size: 13, bold: true });
    text(ui.roundText || '', W - 12, TOP + 14, { size: 12, align: 'right', color: '#fde047' });
    const tools = [{ id: 'lobby', label: '大厅', fill: '#475569' }, { id: 'rules', label: '规则', fill: '#334155' }];
    if (opts.mode === 'kbao') {
      tools.push({ id: 'viewToggle', label: ui.viewOpen ? '明牌' : '张数', fill: '#0f766e' });
      tools.push({ id: 'pickCount', label: '人数', fill: '#7c3aed' });
    }
    tools.forEach((t, i) => btn(t.id, t.label, 12 + i * 58, TOP + 32, 52, 32, { fill: t.fill, size: 12 }));

    const count = stateLike.players.length;
    const geo = seatPositions(count);
    // table ellipse
    ctx.beginPath();
    ctx.ellipse(geo.cx, geo.cy, geo.rx, geo.ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#166534';
    ctx.fill();
    ctx.strokeStyle = '#a3e635';
    ctx.lineWidth = 3;
    ctx.stroke();

    text(ui.banner || '', geo.cx, geo.cy - 8, { size: 12, align: 'center', color: '#ecfccb' });
    if (ui.deckInfo) text(ui.deckInfo, geo.cx, geo.cy + 12, { size: 11, align: 'center', color: '#bbf7d0' });

    // last play cards in center
    const last = opts.lastPlay;
    if (last && last.cards && last.cards.length) {
      const cw = 28 * ui.scale * 1.1;
      const ch = 40 * ui.scale * 1.1;
      const total = last.cards.length * (cw * 0.62) + cw * 0.38;
      let x = geo.cx - total / 2;
      last.cards.forEach(c => {
        drawCard(c, x, geo.cy + 22, cw, ch, false);
        x += cw * 0.62;
      });
      text(last.combo ? last.combo.label : '', geo.cx, geo.cy - 24, { size: 11, align: 'center', color: '#fff' });
    }

    stateLike.players.forEach(p => {
      const seat = geo.seats.find(s => s.id === p.id) || geo.seats[0];
      const turn = opts.turnId === p.id;
      let role = '';
      if (opts.mode === 'kbao' && opts.soloId != null) role = p.id === opts.soloId ? '独打' : '联合';
      if (opts.mode === 'ddz' && opts.landlordId != null) role = p.id === opts.landlordId ? '地主' : '农民';
      const tag = opts.tags && opts.tags[p.id];
      if (p.id === 0) {
        text(opts.selfText || '你', seat.x, seat.y, { size: 12, align: 'center', color: turn ? '#fb923c' : '#fde047', bold: true });
        if (tag) text(tag, seat.x, seat.y - 18, { size: 11, align: 'center', color: '#fca5a5', bold: true });
      } else {
        drawCartoon(seat.x, seat.y, ui.scale, p.id, turn, role);
        text(p.name, seat.x, seat.y + 42 * ui.scale, { size: 11, align: 'center' });
        text((opts.viewOpen ? p.hand.map(c => c.rank).join(' ') : (p.hand.length + '张')), seat.x, seat.y + 56 * ui.scale, {
          size: 10, align: 'center', color: '#cbd5e1'
        });
      }
      if (p.id !== 0 && tag) {
        rrect(seat.x - 22, seat.y - 52 * ui.scale - 10, 44, 18, 9, 'rgba(0,0,0,0.55)');
        text(tag, seat.x, seat.y - 52 * ui.scale - 1, { size: 11, align: 'center', color: '#fde047', bold: true });
      }
    });

    // hand
    const me = stateLike.players[0];
    if (me) {
      const maxW = W - 16;
      const cw = Math.min(52, Math.max(34, (maxW / Math.max(me.hand.length, 1)) * 1.15)) * ui.scale * (W < 360 ? 0.95 : 1);
      const ch = cw * 1.4;
      const overlap = me.hand.length > 1 ? Math.min(cw * 0.72, (maxW - cw) / (me.hand.length - 1)) : 0;
      const total = me.hand.length > 1 ? cw + overlap * (me.hand.length - 1) : cw;
      let x = (W - total) / 2;
      const y = H - 168;
      if (opts.hint) text(opts.hint, W / 2, y - 26, { size: 11, align: 'center', color: opts.hintBad ? '#fca5a5' : '#bbf7d0' });
      const selected = opts.selected || new Set();
      me.hand.forEach((card, idx) => {
        const sel = selected.has(card.id);
        drawCard(card, x, y, cw, ch, sel);
        ui.cardsLayout.push({ id: card.id, x, y: y - (sel ? 12 : 0), w: cw, h: ch });
        x += overlap || cw;
      });
    }

    // action bar
    const barY = H - 70;
    const actions = opts.actions || [];
    if (actions.length) {
      const gap = 8;
      const bw = (W - 24 - gap * (actions.length - 1)) / actions.length;
      actions.forEach((a, i) => {
        btn(a.id, a.label, 12 + i * (bw + gap), barY, bw, 48, {
          fill: a.color || '#2563eb',
          disabled: a.disabled,
          size: 13
        });
      });
    }

  }

  function drawSwap(state) {
    drawTable(state, { mode: 'kbao', selected: new Set(), turnId: 0, soloId: state.soloPlayerId, lastPlay: null, actions: [] });
    rrect(16, 80, W - 32, H - 180, 14, 'rgba(15,23,42,0.96)', '#38bdf8');
    text('换牌要牌', W / 2, 104, { size: 18, align: 'center', bold: true });
    text('先点自己要换出的非K牌，再点对方的牌（不能同点数）', W / 2, 128, { size: 11, align: 'center', color: '#94a3b8' });
    const me = state.players[0];
    const cw = 36, ch = 50;
    let x = 28, y = 150;
    me.hand.forEach(card => {
      const disabled = card.rank === 'K';
      drawCard(card, x, y, cw, ch, ui.swapOutId === card.id);
      if (!disabled) ui.hitZones.push({ id: 'swapOut_' + card.id, x, y, w: cw, h: ch });
      x += cw + 6;
      if (x + cw > W - 28) { x = 28; y += ch + 8; }
    });
    y += ch + 20;
    text('可换入：', 28, y, { size: 13, color: '#93c5fd' });
    y += 14;
    x = 28;
    const kbao = require('./kbao');
    const outCard = me.hand.find(c => c.id === ui.swapOutId);
    const cands = outCard ? kbao.getAvailableSwapInCards(me, outCard) : [];
    if (!outCard) text('请先选择换出的牌', 28, y + 20, { size: 12, color: '#94a3b8' });
    else if (!cands.length) text('没有能换的牌', 28, y + 20, { size: 12, color: '#fca5a5' });
    else {
      cands.forEach(item => {
        drawCard(item.card, x, y, cw, ch, ui.swapInId === item.card.id);
        text(kbao.shortPlayerName(state.players.find(p => p.id === item.ownerId)), x + cw / 2, y + ch + 10, { size: 10, align: 'center', color: '#cbd5e1' });
        ui.hitZones.push({ id: 'swapIn_' + item.card.id, x, y, w: cw, h: ch });
        x += cw + 6;
        if (x + cw > W - 28) { x = 28; y += ch + 22; }
      });
    }
    btn('swapConfirm', '确认换牌要牌', 24, H - 140, W - 48, 46, {
      fill: '#f59e0b',
      disabled: !(ui.swapOutId && ui.swapInId)
    });
    btn('swapCancel', '取消', 24, H - 84, W - 48, 40, { fill: '#475569' });
  }

  function drawResult() {
    const top = TOP + 40;
    const bottom = H - 30;
    rrect(20, top, W - 40, bottom - top, 16, 'rgba(15,23,42,0.97)', '#fbbf24');
    const r = ui.result || {};
    text((r.emoji || '') + ' ' + (r.title || ''), W / 2, top + 30, { size: 20, align: 'center', bold: true });
    let y = wrapText(r.desc || '', 36, top + 66, W - 72, 14, '#e2e8f0');
    if (r.sub) y = wrapText(r.sub, 36, y + 24, W - 72, 12, '#fde047');
    y = wrapText(r.reason || '', 36, y + 26, W - 72, 13, '#93c5fd');
    const ln = r.lines || [];
    const step = ln.length > 6 ? 17 : 21;
    y += 26;
    ln.forEach((line, i) => text(line, W / 2, y + i * step, { size: ln.length > 6 ? 12 : 14, align: 'center' }));
    y += ln.length * step + 8;
    if (r.scoreNote) wrapText(r.scoreNote, 36, y, W - 72, 12, '#86efac');
    btn('again', '再来一局', 40, bottom - 108, W - 80, 44, { fill: '#2563eb' });
    btn('toLobby', '回大厅', 40, bottom - 56, W - 80, 40, { fill: '#475569' });
  }

  function wrapText(str, x, y, maxW, size, color) {
    ctx.font = size + 'px sans-serif';
    const chars = String(str).split('');
    let line = '';
    let yy = y;
    chars.forEach(ch => {
      const test = line + ch;
      if (ctx.measureText(test).width > maxW) {
        text(line, x, yy, { size, color });
        line = ch;
        yy += size + 4;
      } else line = test;
    });
    if (line) text(line, x, yy, { size, color });
    return yy;
  }

  function drawRules(mode) {
    rrect(16, 60, W - 32, H - 140, 14, 'rgba(15,23,42,0.97)', '#38bdf8');
    text(mode === 'ddz' ? '斗地主规则' : '泰和K包规则', W / 2, 90, { size: 18, align: 'center', bold: true });
    const lines = mode === 'ddz'
      ? ['三人，54张含大小王。叫1–3分，高者当地主拿底牌。', '炸弹/王炸翻倍，春天或反春再翻倍。', '地主赢收两份，农民赢地主扣两份。']
      : ['36张（无王A238）。先问冲，有人冲则不再要牌。', '没人冲才能换牌要牌；仅1人要牌则直接胜。', '冲：≤5人每人5分，>5人每人10分；否则按换牌人数。', '7人不能开。3/6/9人抽走1张K，三K最大。'];
    lines.forEach((l, i) => wrapText(l, 32, 120 + i * 48, W - 64, 14, '#e2e8f0'));
    btn('closeRules', '关闭', 40, H - 100, W - 80, 44, { fill: '#2563eb' });
  }

  function render(payload) {
    clearHits();
    payload = payload || {};
    if (ui.screen === 'boot') drawBoot();
    else if (ui.screen === 'auth') drawAuth();
    else if (ui.screen === 'lobby') drawLobby();
    else if (ui.screen === 'count') drawCount();
    else if (ui.screen === 'swap' && payload.state) drawSwap(payload.state);
    else if (ui.screen === 'table' && payload.state) {
      drawTable(payload.state, payload.opts || {});
      if (ui.screen === 'table' && ui.result) { /* no */ }
    } else if (ui.screen === 'result' && payload.state) {
      drawTable(payload.state, payload.opts || {});
      drawResult();
    } else if (ui.screen === 'rules') {
      if (payload.state) drawTable(payload.state, payload.opts || {});
      else { ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, W, H); }
      drawRules(ui.mode);
    } else {
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, W, H);
    }

    if (ui.toast && Date.now() < ui.toastUntil) {
      ctx.font = '13px sans-serif';
      const tw = Math.min(W - 40, ctx.measureText(ui.toast).width + 36);
      rrect((W - tw) / 2, TOP + 80, tw, 34, 17, 'rgba(15,23,42,0.9)', '#fbbf24');
      text(ui.toast, W / 2, TOP + 97, { size: 13, align: 'center', color: '#fef3c7' });
    }
  }

  function hitTest(x, y) {
    for (let i = ui.buttons.length - 1; i >= 0; i--) {
      const b = ui.buttons[i];
      if (!b.disabled && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { type: 'btn', id: b.id };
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

  return { ui, W, H, TOP, showToast, render, hitTest, drawCard };
}

module.exports = { createUI };
