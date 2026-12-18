const { API_BASE } = require('./config');
const { api, wxLogin, clearCookie, hasSession } = require('./api');
const kbao = require('./kbao');
const ddzMod = require('./ddz');
const { createUI } = require('./ui');

function boot() {
  const canvas = wx.createCanvas();
  const view = createUI(canvas);
  const { ui, showToast, render, hitTest } = view;

  let scorePosted = false;

  // ---------------- 组装牌桌数据（文案与网页版 cards.html 一致） ----------------
  function paint() {
    const activeDdz = ddzMod.ddz.active;
    const hasKbao = kbao.state.players.length > 0;
    if (activeDdz) {
      const d = ddzMod.ddz;
      ui.banner = d.banner || '';
      ui.roundBadge = '第 ' + d.roundNumber + ' 局';
      ui.deckInfo = d.landlordId == null
        ? '54 张 · 三人 · 叫分定地主'
        : ('地主【' + ddzMod.ddzName(d.landlordId) + '】 · 叫分 ' + d.highBid + ' · 炸弹 ' + d.bombs);
      ui.deckPill = null;
    } else {
      const s = kbao.state;
      ui.banner = s.banner || '';
      ui.roundBadge = '第 ' + s.roundNumber + ' 局';
      if (!hasKbao) { ui.deckInfo = ''; ui.deckPill = null; }
      else if (s.removedK) { ui.deckInfo = '已剔除 ' + s.removedK.suitSymbol + s.removedK.rank + ' · 全场 3 张 K · 三K最大可吃四炸'; ui.deckPill = 'red'; }
      else { ui.deckInfo = '保留 4 张 K · 四K最大 · 三K不能吃四炸'; ui.deckPill = 'blue'; }
    }

    let state = activeDdz ? ddzMod.ddz : kbao.state;
    if (!state.players || !state.players.length) { render(); return; }
    // 换牌动画期间：按动画进度显示换牌前 / 换牌中 / 换牌后的手牌（规则状态不变）
    if (!activeDdz && swapAnim) state = swapViewState(state);

    const opts = {
      mode: activeDdz ? 'ddz' : 'kbao',
      viewMode: kbao.state.viewMode || 'COUNT',
      selected: activeDdz ? ddzMod.ddz.selectedCardIds : kbao.state.selectedCardIds,
      turnId: currentTurnId(activeDdz),
      landlordId: activeDdz ? ddzMod.ddz.landlordId : null,
      firstId: activeDdz ? null : kbao.state.firstCallerId,
      roles: buildRoles(activeDdz),
      tags: buildTags(activeDdz),
      center: buildCenter(activeDdz),
      selfSegs: buildSelfSegs(activeDdz),
      watermark: activeDdz ? '斗地主 · 三人局' : '泰和K包 · 末位要牌独打'
    };
    const acts = buildActions(activeDdz);
    opts.actions = acts.actions;
    opts.waitText = acts.waitText;
    const h = buildHint(activeDdz);
    opts.hint = h.text;
    opts.hintClass = h.cls;
    render({ state, opts });
  }

  function currentTurnId(activeDdz) {
    if (activeDdz) {
      const d = ddzMod.ddz;
      if (d.phase === 'BID') return d.bidTurn;
      if (d.phase === 'PLAYING') return d.currentTurnId;
      return null;
    }
    const s = kbao.state;
    if (s.phase === 'CHARGE') { const c = kbao.getCurrentCharger(); return c ? c.id : null; }
    if (s.phase === 'BIDDING') { const b = kbao.getCurrentBidder(); return b ? b.id : null; }
    if (s.phase === 'PLAYING') return s.currentTurnId;
    return null;
  }

  function buildRoles(activeDdz) {
    const roles = {};
    if (activeDdz) {
      const d = ddzMod.ddz;
      if (d.landlordId == null) return roles;
      d.players.forEach(p => { roles[p.id] = p.id === d.landlordId ? { t: '地主', solo: true } : { t: '农民', solo: false }; });
      return roles;
    }
    const s = kbao.state;
    if (s.soloPlayerId === null || s.soloPlayerId === undefined) return roles;
    s.players.forEach(p => { roles[p.id] = p.id === s.soloPlayerId ? { t: '独打', solo: true } : { t: '联合', solo: false }; });
    return roles;
  }

  function buildTags(activeDdz) {
    const tags = {};
    if (activeDdz) {
      const d = ddzMod.ddz;
      d.players.forEach(p => {
        if (d.phase === 'BID') { const l = ddzMod.ddzBidLabel(p); if (l) tags[p.id] = { t: l, color: '#fde047' }; }
        else if (p.lastAction && p.lastAction.type === 'PASS') tags[p.id] = { t: '不出', color: '#fca5a5' };
      });
      return tags;
    }
    const s = kbao.state;
    s.players.forEach(p => {
      if (s.phase === 'CHARGE') {
        if (p.charged === true) tags[p.id] = { t: '冲', color: '#fde047' };
        else if (p.charged === false) tags[p.id] = { t: '不冲', color: '#94a3b8' };
      } else if (s.phase === 'BIDDING') {
        if (p.bidStatus === 'WANT') tags[p.id] = { t: '🔥 要牌' + (p.hasSwapped ? '(已换)' : ''), color: '#fde047' };
        else if (p.bidStatus === 'PASS') tags[p.id] = { t: '不要', color: '#94a3b8' };
      } else if (p.lastAction && p.lastAction.type === 'PASS') {
        tags[p.id] = { t: '不出', color: '#fca5a5' };
      }
    });
    return tags;
  }

  function B(t) { return { t: t, color: '#ffffff', weight: 700 }; }
  function T(t) { return { t: t }; }

  function buildCenter(activeDdz) {
    if (activeDdz) {
      const d = ddzMod.ddz;
      const items = [];
      if (d.bottom && d.bottom.length) {
        if (!d.bottomShown) items.push({ meta: [T('底牌 3 张，定地主后公开')] });
        else { items.push({ meta: [T('底牌')] }); items.push({ cards: d.bottom }); }
      }
      if (d.phase === 'BID') {
        const high = d.highBidder == null ? '还没有人叫分' : (ddzMod.ddzName(d.highBidder) + ' ' + d.highBid + ' 分');
        items.push({ meta: [T('当前最高：'), B(high)] });
        return items;
      }
      if (!d.lastPlay) {
        items.push({ meta: [T('新一轮领出 · 等待【' + ddzMod.ddzName(d.currentTurnId) + '】出牌')] });
        return items;
      }
      items.push({ meta: [T('【' + ddzMod.ddzName(d.lastPlay.playerId) + '】打出：'), { t: d.lastPlay.combo.label, weight: 700 }] });
      items.push({ cards: d.lastPlay.cards });
      return items;
    }
    const s = kbao.state;
    if (s.phase === 'CHARGE') {
      const chargers = s.players.filter(p => p.charged).map(p => p.name);
      return [{ meta: [T('先问冲，轮着来。有人冲就到此为止，后面的人不再冲，由冲的人独打，不再要牌。已冲：'), B(chargers.length ? chargers.join('、') : '还没有')] }];
    }
    if (s.phase === 'BIDDING') {
      const lastWant = s.lastBidderId !== null && s.lastBidderId !== undefined ? s.players[s.lastBidderId].name : '暂无';
      return [{ meta: [T('当前最后要牌者：'), B(lastWant), T('（末位要牌者将独打）')] }];
    }
    if (!s.lastPlay) {
      const p = s.players[s.currentTurnId];
      if (s.currentTurnId === 0) return [{ meta: [T('轮到你领出 · 点选手牌，再点「出牌」')] }];
      return [{ meta: [T('新一轮领出 · 等待【' + (p ? p.name : '') + '】出牌')] }];
    }
    const lp = s.players[s.lastPlay.playerId];
    return [
      { meta: [T('【' + (lp ? lp.name : '') + '】打出：'), { t: s.lastPlay.combo.label, weight: 700 }] },
      { cards: s.lastPlay.cards }
    ];
  }

  function buildSelfSegs(activeDdz) {
    if (activeDdz) {
      const d = ddzMod.ddz;
      const me = d.players[0];
      if (!me) return [];
      const segs = [T('😎 ' + me.name + ' · 剩 '), { t: String(me.hand.length), weight: 700 }, T(' 张 · ')];
      if (d.landlordId == null) segs.push(T('身份待定'));
      else if (d.landlordId === 0) segs.push({ t: '地主', color: '#f87171', weight: 800 });
      else segs.push({ t: '农民', color: '#38bdf8', weight: 800 });
      const bid = ddzMod.ddzBidLabel(me);
      if (bid) segs.push(T(' · ' + bid));
      return segs;
    }
    const s = kbao.state;
    const me = s.players[0];
    if (!me) return [];
    const segs = [T('😎 ' + me.name + ' · 剩 '), { t: String(me.hand.length), weight: 700 }, T(' 张 · ')];
    if (s.soloPlayerId === null || s.soloPlayerId === undefined) segs.push(T('身份待定'));
    else if (s.soloPlayerId === 0) segs.push({ t: '🔥 独打方 (1打多)', color: '#f87171', weight: 800 });
    else segs.push({ t: '🛡️ 联合方队友', color: '#38bdf8', weight: 800 });
    if (s.firstCallerId === 0) { segs.push(T(' · ')); segs.push({ t: '本局先叫', color: '#fde047' }); }
    return segs;
  }

  function buildHint(activeDdz) {
    if (activeDdz) {
      const d = ddzMod.ddz;
      const me = d.players[0];
      if (!me) return { text: '', cls: '' };
      const cards = me.hand.filter(c => d.selectedCardIds.has(c.id));
      if (!cards.length) return { text: '点选或滑动选牌。顺子至少 5 张，连对至少 3 对。', cls: '' };
      const combo = ddzMod.analyzeDdz(cards);
      if (!combo) return { text: '已选 ' + cards.length + ' 张 · 不是合法牌型', cls: 'invalid' };
      const ok = d.phase === 'PLAYING' && ddzMod.ddzCanBeat(combo, d.lastPlay && d.lastPlay.playerId !== 0 ? d.lastPlay.combo : null);
      return { text: '已选：' + combo.label + (d.phase === 'PLAYING' ? (ok ? ' · 可出牌' : ' · 压不住桌面牌') : ''), cls: ok || d.phase !== 'PLAYING' ? 'valid' : 'invalid' };
    }
    const s = kbao.state;
    const me = s.players[0];
    if (!me) return { text: '', cls: '' };
    const cards = me.hand.filter(c => s.selectedCardIds.has(c.id));
    if (!cards.length) {
      return {
        text: (s.phase === 'PLAYING' && s.currentTurnId === 0)
          ? '点「提示」切换。连对每个点数两张，如 99-1010-JJ、JJ-QQ、JJ-QQ-KK'
          : '连对要每个点数正好两张，如 99-1010-JJ、JJ-QQ、JJ-QQ-KK',
        cls: ''
      };
    }
    const combo = kbao.analyzeCards(cards);
    if (!combo) return { text: kbao.describeBadSelection(cards), cls: 'invalid' };
    const playable = s.phase === 'PLAYING' && kbao.canBeat(combo, s.lastPlay ? s.lastPlay.combo : null);
    const cycle = s.hintShown && s.hintTotal > 1 ? ' · ' + (s.hintCursor + 1) + '/' + s.hintTotal + ' 再点提示切换' : '';
    return {
      text: '已选：' + combo.label + (s.phase === 'PLAYING' ? (playable ? ' · 可出牌' : ' · 压不住桌面牌') : '') + cycle,
      cls: (playable || s.phase === 'BIDDING') ? 'valid' : 'invalid'
    };
  }

  function buildActions(activeDdz) {
    if (!activeDdz && swapAnim && (ui.screen === 'table' || ui.screen === 'rules')) return { actions: [], waitText: '换牌动画中…' };
    if (ui.screen !== 'table' && ui.screen !== 'swap' && ui.screen !== 'rules' && ui.screen !== 'count') return { actions: [], waitText: '' };
    if (activeDdz) {
      const d = ddzMod.ddz;
      if (d.phase === 'BID') {
        if (d.bidTurn === 0) {
          const acts = [{ id: 'ddzPassBid', label: '不叫', style: 'secondary' }];
          [1, 2, 3].forEach(n => acts.push({ id: 'ddzBid_' + n, label: n + '分', style: n === 3 ? 'primary' : 'gold', disabled: n <= d.highBid }));
          return { actions: acts };
        }
        return { actions: [], waitText: '等待【' + ddzMod.ddzName(d.bidTurn) + '】叫分...' };
      }
      if (d.phase === 'PLAYING') {
        if (d.currentTurnId !== 0) return { actions: [], waitText: '等待【' + ddzMod.ddzName(d.currentTurnId) + '】出牌...' };
        const me = d.players[0];
        const canPass = !!(d.lastPlay && d.lastPlay.playerId !== 0);
        const sel = me.hand.filter(c => d.selectedCardIds.has(c.id));
        const combo = sel.length ? ddzMod.analyzeDdz(sel) : null;
        const canSubmit = !!(combo && ddzMod.ddzCanBeat(combo, d.lastPlay && d.lastPlay.playerId !== 0 ? d.lastPlay.combo : null));
        return {
          actions: [
            { id: 'pass', label: '不出', style: 'secondary', disabled: !canPass },
            { id: 'clear', label: '重选', style: 'secondary' },
            { id: 'hint', label: '💡 提示', style: 'gold' },
            { id: 'play', label: '出牌', style: 'primary', disabled: !canSubmit }
          ]
        };
      }
      return { actions: [], waitText: '' };
    }
    const s = kbao.state;
    if (s.phase === 'CHARGE') {
      const c = kbao.getCurrentCharger();
      if (c && c.id === 0) return { actions: [{ id: 'chargeYes', label: '冲', style: 'danger' }, { id: 'chargeNo', label: '不冲', style: 'secondary' }] };
      return { actions: [], waitText: '等待【' + (c ? c.name : '') + '】决定是否冲...' };
    }
    if (s.phase === 'BIDDING') {
      const b = kbao.getCurrentBidder();
      if (b && b.id === 0) return { actions: [{ id: 'bidPass', label: '不要 / 跳过', style: 'secondary' }, { id: 'bidSwap', label: '🔄 换牌并要牌', style: 'gold' }] };
      return { actions: [], waitText: '等待其他玩家叫牌中...' };
    }
    if (s.phase === 'PLAYING') {
      if (s.currentTurnId !== 0) {
        const p = s.players[s.currentTurnId];
        return { actions: [], waitText: '等待【' + (p ? p.name : '') + '】出牌...' };
      }
      const me = s.players[0];
      const canPass = !!(s.lastPlay && s.lastPlay.playerId !== 0);
      const sel = me.hand.filter(c => s.selectedCardIds.has(c.id));
      const combo = sel.length ? kbao.analyzeCards(sel) : null;
      const canSubmit = !!(combo && kbao.canBeat(combo, s.lastPlay ? s.lastPlay.combo : null));
      return {
        actions: [
          { id: 'pass', label: '不出', style: 'secondary', disabled: !canPass },
          { id: 'clear', label: '重选', style: 'secondary' },
          { id: 'hint', label: '💡 提示', style: 'gold' },
          { id: 'play', label: '出牌', style: 'primary', disabled: !canSubmit }
        ]
      };
    }
    return { actions: [], waitText: '' };
  }

  // ---------------- 结算与积分 ----------------
  function onGameOver(payload) {
    const shown = Object.assign({}, payload, { scoreNote: '正在记下积分…' });
    scorePosted = false;
    if (payload.mode === 'kbao' && swapAnim) {
      // 换牌动画还在播：先留在牌桌，动画结束后再弹出结算
      pendingResult = { payload: shown, delta: payload.delta, roundKey: payload.roundKey };
      ui.screen = 'table';
      paint();
      return;
    }
    ui.result = shown;
    ui.screen = 'result';
    paint();
    postScore(payload.delta, payload.roundKey);
  }

  function postScore(delta, roundKey) {
    if (!delta) {
      ui.result.scoreNote = '你的积分不变，当前 ' + ui.points + ' 分';
      paint();
      return;
    }
    if (scorePosted) return;
    scorePosted = true;
    api('/api/settle', { delta: delta, roundKey: roundKey }).then(data => {
      ui.points = data.points;
      kbao.state.points = data.points;
      ui.result.scoreNote = '已记入账号：你 ' + kbao.formatDelta(delta) + '，当前 ' + ui.points + ' 分';
      paint();
    }).catch(err => {
      scorePosted = false;
      ui.result.scoreNote = err.message || '积分没记上';
      paint();
    });
  }

  // ---------------- 换牌动画 ----------------
  // 时间轴（毫秒）：飞到中间 -> 停一下 -> 两排对换 -> 停一下 -> 各自拿牌
  const SWAP_T = { flyIn: 750, swapStart: 1250, swapEnd: 2050, flyOut: 2500, end: 3300 };
  let swapAnim = null;
  let swapAnimSeq = 0;
  const raf = (typeof requestAnimationFrame === 'function') ? requestAnimationFrame : (cb => setTimeout(() => cb(Date.now()), 16));

  function swapViewState(state) {
    const A = swapAnim;
    if (!A || A.roundKey !== state.roundKey) return state;
    const t = Date.now() - A.start;
    const players = state.players.map(p => {
      let hand;
      if (t >= SWAP_T.end) hand = A.after[p.id];
      else if (t < 60) hand = A.before[p.id];
      else {
        hand = (A.before[p.id] || p.hand).slice();
        // 飞出去的牌先从手里拿走
        if (p.id === A.takerId) hand = hand.filter(c => c.id !== A.outCard.id);
        if (p.id === A.ownerId) hand = hand.filter(c => c.id !== A.inCard.id);
        // 牌飞到手后，换成换牌后的手牌
        if (t >= SWAP_T.end - 60) {
          if (p.id === A.ownerId || p.id === A.takerId) hand = A.after[p.id];
        }
      }
      return Object.assign({}, p, { hand: hand || p.hand });
    });
    return Object.assign({}, state, { players });
  }

  function cancelSwapAnim() {
    swapAnimSeq++;
    if (swapAnim) { swapAnim = null; ui.swapAnim = null; }
  }

  function startSwapAnim(info, done) {
    cancelSwapAnim();
    const seq = swapAnimSeq;
    const s = kbao.state;
    const nameOf = id => id === 0 ? '你' : (s.players[id] ? s.players[id].name : '');
    // 起点：确认换牌时牌桌（换牌弹窗底下）还画着换牌前的手牌
    const handCards = ui._handCards || [];
    const findCard = id => { const c = handCards.find(h => h.id === id); return c ? { x: c.x, y: c.y } : null; };
    const A = {
      takerId: info.takerId, ownerId: info.ownerId,
      outCard: info.outCard, inCard: info.inCard,
      before: info.before, after: info.after,
      takerName: nameOf(info.takerId), ownerName: nameOf(info.ownerId),
      outStart: info.takerId === 0 ? findCard(info.outCard.id) : null,
      inStart: info.ownerId === 0 ? findCard(info.inCard.id) : null,
      recvStart: null,
      roundKey: s.roundKey,
      start: Date.now(),
      T: SWAP_T
    };
    swapAnim = A;
    ui.swapAnim = A;
    // 关掉换牌弹窗，动画期间显示牌桌；若这一换直接结算，也先看完动画再出结算
    if (ui.screen === 'swap' || ui.screen === 'result') ui.screen = 'table';
    ui.result = ui.screen === 'table' ? null : ui.result;
    paint();
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (seq !== swapAnimSeq) return;
      swapAnim = null;
      ui.swapAnim = null;
      done();
      // 动画结束后若这一局已结算，再显示结算页
      if (pendingResult && s.phase === 'GAMEOVER' && s.players.length) {
        ui.result = pendingResult.payload;
        ui.screen = 'result';
        const pr = pendingResult; pendingResult = null;
        paint();
        postScore(pr.delta, pr.roundKey);
        return;
      }
      pendingResult = null;
      paint();
    };
    (function frame() {
      if (seq !== swapAnimSeq || swapAnim !== A) return;
      if (!s.players.length || s.roundKey !== A.roundKey) { swapAnim = null; ui.swapAnim = null; return; }
      // 记录自己收到的牌落点：飞到自己手牌区
      paint();
      if (Date.now() - A.start >= SWAP_T.end) { finish(); return; }
      raf(frame);
    })();
    // 兜底：动画帧不跑时也要结束，避免牌桌一直停住
    setTimeout(finish, SWAP_T.end + 1500);
  }

  let pendingResult = null;

  kbao.setHooks({ toast: showToast, render: paint, gameOver: onGameOver, swapAnim: startSwapAnim });
  ddzMod.setHooks({ toast: showToast, render: paint, gameOver: onGameOver });

  // ---------------- 横屏 / 竖屏 ----------------
  function windowIsLandscape() { return view.nativeLandscape(); }

  function setOrientation(value) {
    return new Promise(resolve => {
      if (typeof wx.setDeviceOrientation !== 'function') { resolve(false); return; }
      let done = false;
      const finish = ok => { if (!done) { done = true; resolve(ok); } };
      try {
        wx.setDeviceOrientation({ value: value, success() { finish(true); }, fail() { finish(false); } });
      } catch (e) { finish(false); }
      setTimeout(() => finish(false), 1500);
    });
  }

  function waitForWindow(land, ms) {
    return new Promise(resolve => {
      const t0 = Date.now();
      (function tick() {
        if (windowIsLandscape() === land) { resolve(true); return; }
        if (Date.now() - t0 > ms) { resolve(false); return; }
        setTimeout(tick, 80);
      })();
    });
  }

  async function toggleOrientation() {
    if (!view.isLandscapeView()) {
      const ok = await setOrientation('landscape');
      const native = ok ? await waitForWindow(true, 900) : false;
      if (!native && !windowIsLandscape()) {
        // 窗口仍是竖的（开发者工具竖屏模拟器 / 手机锁定竖屏）：Canvas 内旋转 90° 软横屏
        ui.softLand = true;
        showToast('已切到横屏显示，把手机横过来玩', 2200);
      }
    } else if (ui.softLand) {
      ui.softLand = false;
    } else {
      const ok = await setOrientation('portrait');
      const native = ok ? await waitForWindow(false, 900) : false;
      if (!native && windowIsLandscape()) showToast('已取消横屏，手机仍横着时请把手机竖过来', 2200);
    }
    paint();
  }

  function isPhone() {
    try { const p = wx.getSystemInfoSync().platform; return p === 'ios' || p === 'android' || p === 'ohos'; } catch (e) { return false; }
  }

  // 手动登录后：手机还是竖屏时试着切横屏（同网页版 afterLoginOrientation）
  async function afterLoginOrientation() {
    if (!isPhone() || view.isLandscapeView()) return;
    const ok = await setOrientation('landscape');
    const native = ok ? await waitForWindow(true, 900) : false;
    if (native) { paint(); return; }
    setTimeout(() => {
      if (!view.isLandscapeView()) { showToast('手机竖屏：可点「📱 横屏」，或直接把手机横过来', 3200); paint(); }
    }, 400);
  }

  if (typeof wx.onWindowResize === 'function') {
    wx.onWindowResize(function () {
      view.resize();
      if (windowIsLandscape()) ui.softLand = false; // 窗口真的变宽了，用原生横屏布局
      paint();
    });
  }

  // ---------------- 微信登录 ----------------
  // 微信登录：wx.login 拿 code，交给服务端换成 openid，同一个微信号永远是同一个账号
  let wxLogging = false;
  async function doWxLogin(manual) {
    if (wxLogging) return;
    wxLogging = true;
    ui.authBusy = true;
    ui.authError = '';
    if (manual) paint();
    try {
      const data = await wxLogin();
      onLoggedIn(data);
      if (manual) afterLoginOrientation();
    } catch (err) {
      ui.authError = err.message || '微信登录失败';
      ui.screen = 'auth';
      paint();
    } finally {
      wxLogging = false;
      ui.authBusy = false;
      if (ui.screen === 'auth') paint();
    }
  }

  function applyName(name) {
    ui.authName = name;
    kbao.state.authName = name;
    ddzMod.ddz.authName = name;
    paint();
  }

  function saveName(name, source) {
    return api('/api/nickname', { name: name, source: source || 'custom' }).then(function (res) {
      if (res && res.name) applyName(res.name);
      return res;
    });
  }

  function cleanWxNick(nick) {
    nick = String(nick || '').trim();
    if (!nick || nick === '微信用户') return '';
    return nick;
  }

  // 已授权过就直接取微信昵称；没授权过时，小游戏只能靠用户点一次授权按钮
  function readWxNickIfAuthorized() {
    return new Promise(function (resolve) {
      if (typeof wx.getSetting !== 'function' || typeof wx.getUserInfo !== 'function') { resolve(''); return; }
      wx.getSetting({
        success(res) {
          if (!(res.authSetting && res.authSetting['scope.userInfo'])) { resolve(''); return; }
          wx.getUserInfo({
            success(r) { resolve(cleanWxNick(r.userInfo && r.userInfo.nickName)); },
            fail() { resolve(''); }
          });
        },
        fail() { resolve(''); }
      });
    });
  }

  let wxNickButton = null;
  function destroyWxNickButton() {
    if (wxNickButton) { try { wxNickButton.destroy(); } catch (e) {} wxNickButton = null; }
  }

  function askWxNickByButton() {
    return new Promise(function (resolve) {
      if (typeof wx.createUserInfoButton !== 'function') { resolve(''); return; }
      let sys = {};
      try { sys = wx.getSystemInfoSync() || {}; } catch (e) { sys = {}; }
      const W = sys.windowWidth || 375, H = sys.windowHeight || 667;
      const w = 200, h = 44;
      destroyWxNickButton();
      try {
        wxNickButton = wx.createUserInfoButton({
          type: 'text',
          text: '授权使用微信名',
          style: {
            left: Math.round((W - w) / 2),
            top: Math.round(H * 0.62),
            width: w,
            height: h,
            lineHeight: h,
            backgroundColor: '#f5c542',
            color: '#3b2a05',
            textAlign: 'center',
            fontSize: 16,
            borderRadius: 8
          }
        });
      } catch (e) { wxNickButton = null; resolve(''); return; }
      showToast('点「授权使用微信名」，或稍后再说', 2600);
      const timer = setTimeout(function () { destroyWxNickButton(); resolve(''); }, 20000);
      wxNickButton.onTap(function (res) {
        clearTimeout(timer);
        destroyWxNickButton();
        resolve(cleanWxNick(res && res.userInfo && res.userInfo.nickName));
      });
    });
  }

  async function useWxNick() {
    let nick = await readWxNickIfAuthorized();
    if (!nick) nick = await askWxNickByButton();
    if (!nick) {
      showToast('没拿到微信名，先用「' + (ui.authName || '玩家') + '」', 2200);
      return;
    }
    try {
      await saveName(nick, 'wechat');
      showToast('已使用微信名「' + nick + '」', 1800);
    } catch (err) {
      showToast((err && err.message) || '名字没保存上', 1800);
    }
  }

  function askName() {
    if (typeof wx.showModal !== 'function') return;
    wx.showModal({
      title: '给自己起个名字',
      editable: true,
      placeholderText: '2 到 12 个字，不填就用微信名',
      confirmText: '保存',
      cancelText: '用微信名',
      success(res) {
        const typed = String((res && res.content) || '').trim();
        if (res && res.confirm && typed) {
          if (typed.length < 2 || typed.length > 12) {
            showToast('名字用 2 到 12 个字', 1600);
            setTimeout(askName, 400);
            return;
          }
          saveName(typed, 'custom').then(function () {
            showToast('名字已保存：' + typed, 1600);
          }).catch(function (err) {
            showToast((err && err.message) || '名字没保存上', 1800);
          });
          return;
        }
        useWxNick();
      },
      fail() {}
    });
  }

  function maybeAskName(data) {
    const name = (data && data.name) || '';
    if (!/^玩家\d+$/.test(name)) return;
    let asked = '';
    try { asked = wx.getStorageSync('joygather_name_asked') || ''; } catch (e) { asked = ''; }
    if (asked === name) return;
    try { wx.setStorageSync('joygather_name_asked', name); } catch (e) {}
    setTimeout(askName, 350);
  }

  function onLoggedIn(data) {
    ui.authName = data.name;
    ui.points = data.points;
    kbao.state.authName = data.name;
    kbao.state.points = data.points;
    ddzMod.ddz.authName = data.name;
    ui.screen = 'lobby';
    paint();
    maybeAskName(data);
  }

  function startKbao() {
    cancelSwapAnim();
    pendingResult = null;
    ddzMod.ddzStop();
    clearTimeout(kbao.state.turnTimer);
    kbao.state.playerCount = ui.pendingCount;
    ui.mode = 'kbao';
    ui.screen = 'table';
    ui.countFromTable = false;
    ui.result = null;
    kbao.startNewRound(true);
    paint();
  }

  function startDdz() {
    ddzMod.ddzStop();
    clearTimeout(kbao.state.turnTimer);
    kbao.state.players = [];
    ddzMod.ddz.authName = ui.authName;
    ddzMod.ddz.selectedCardIds = new Set();
    ui.mode = 'ddz';
    ui.screen = 'table';
    ui.result = null;
    ddzMod.ddzStartRound(true);
    paint();
  }

  function backLobby() {
    cancelSwapAnim();
    pendingResult = null;
    ddzMod.ddzStop();
    clearTimeout(kbao.state.turnTimer);
    kbao.state.phase = 'CHARGE';
    kbao.state.players = [];
    ui.screen = 'lobby';
    ui.countFromTable = false;
    ui.result = null;
    paint();
  }

  async function onTap(hit) {
    if (!hit) return;
    if (hit.type === 'disabled') {
      if (hit.id === 'play') {
        const activeDdz = ddzMod.ddz.active;
        const me = activeDdz ? ddzMod.ddz.players[0] : kbao.state.players[0];
        const set = activeDdz ? ddzMod.ddz.selectedCardIds : kbao.state.selectedCardIds;
        const chosen = me ? me.hand.filter(c => set.has(c.id)) : [];
        if (!chosen.length) showToast('先点一下手牌，选中后再点「出牌」', 1600);
        else if (!activeDdz) showToast(kbao.describeBadSelection(chosen), 1800);
        else showToast('这组牌现在出不了', 1600);
      }
      return;
    }
    if (hit.type === 'zone') {
      if (hit.id.indexOf('swapOut_') === 0) { ui.swapOutId = hit.id.slice(8); ui.swapInId = null; paint(); return; }
      if (hit.id.indexOf('swapIn_') === 0) { ui.swapInId = hit.id.slice(7); paint(); return; }
      return;
    }

    if (hit.type === 'card' && ui.screen === 'table') {
      const set = ddzMod.ddz.active ? ddzMod.ddz.selectedCardIds : kbao.state.selectedCardIds;
      if (set.has(hit.id)) set.delete(hit.id); else set.add(hit.id);
      kbao.state.hintShown = false;
      ddzMod.ddz.hintShown = false;
      paint();
      return;
    }

    if (hit.type !== 'btn') return;
    const id = hit.id;

    if (id === 'wxLogin') return doWxLogin(true);
    if (id === 'logout') {
      cancelSwapAnim();
      pendingResult = null;
      api('/api/logout', {}).catch(function () {});
      clearCookie();
      ddzMod.ddzStop();
      clearTimeout(kbao.state.turnTimer);
      kbao.state.players = [];
      ui.authName = '';
      ui.points = 0;
      ui.authError = '';
      ui.result = null;
      ui.screen = 'auth';
      paint();
      return;
    }
    if (id === 'orient') { toggleOrientation(); return; }
    if (id === 'viewCount' || id === 'viewOpen') { kbao.state.viewMode = id === 'viewOpen' ? 'OPEN' : 'COUNT'; paint(); return; }
    if (id === 'playKbao') { ui.countFromTable = false; ui.screen = 'count'; paint(); return; }
    if (id === 'playDdz') { cancelSwapAnim(); pendingResult = null; startDdz(); return; }
    if (id.indexOf('count_') === 0) {
      const n = parseInt(id.slice(6), 10);
      if (n !== 7) { ui.pendingCount = n; paint(); }
      return;
    }
    if (id === 'startKbao') return startKbao();
    if (id === 'countBack') {
      if (ui.countFromTable && kbao.state.players.length) { ui.countFromTable = false; ui.screen = 'table'; }
      else { ui.countFromTable = false; ui.screen = 'lobby'; }
      paint();
      return;
    }
    if (id === 'backLobby' || id === 'lobby' || id === 'toLobby') return backLobby();
    if (id === 'pickCount') { ui.countFromTable = true; ui.pendingCount = kbao.state.playerCount || ui.pendingCount; ui.screen = 'count'; paint(); return; }
    if (id === 'restart') {
      cancelSwapAnim();
      pendingResult = null;
      ui.result = null;
      ui.screen = 'table';
      if (ddzMod.ddz.active) ddzMod.ddzStartRound(true);
      else if (kbao.state.players.length) kbao.startNewRound(true);
      else { ui.screen = 'count'; }
      paint();
      return;
    }
    if (id === 'rules') { ui.rulesScroll = 0; ui.rulesFrom = ui.screen; ui.screen = 'rules'; paint(); return; }
    if (id === 'closeRules') { ui.screen = ui.result ? 'result' : 'table'; paint(); return; }
    if (id === 'again') {
      cancelSwapAnim();
      pendingResult = null;
      if (ddzMod.ddz.active) ddzMod.ddzStartRound(false);
      else kbao.startNewRound(false);
      ui.result = null;
      ui.screen = 'table';
      paint();
      return;
    }

    if (ui.screen !== 'table' && ui.screen !== 'swap') return;
    if (id === 'chargeYes') { kbao.playerCharge(true); return; }
    if (id === 'chargeNo') { kbao.playerCharge(false); return; }
    if (id === 'bidPass') { kbao.playerBidPass(); return; }
    if (id === 'bidSwap') { ui.swapOutId = null; ui.swapInId = null; ui.screen = 'swap'; paint(); return; }
    if (id === 'swapCancel') { ui.screen = 'table'; paint(); return; }
    if (id === 'swapConfirm') {
      const ok = kbao.confirmSwapCard(ui.swapOutId, ui.swapInId);
      if (ok) {
        // 确认后先在牌桌上播换牌动画（startSwapAnim 会关掉换牌弹窗）。
        // 你是最后一个叫牌的人且只有你换牌要牌时，这一换会直接结算；结算页等动画播完再弹出，
        // 不能在动画之后再切回牌桌，否则结算被盖掉，看起来像卡住、出不了牌。
        if (ui.screen === 'swap') ui.screen = 'table';
        paint();
      }
      else showToast('换牌无效', 1200);
      return;
    }
    if (id === 'clear') {
      if (ddzMod.ddz.active) ddzMod.ddz.selectedCardIds.clear();
      else { kbao.state.selectedCardIds.clear(); kbao.state.hintShown = false; }
      paint();
      return;
    }
    if (id === 'hint') {
      if (ddzMod.ddz.active) ddzMod.ddzHint();
      else kbao.playerHintMove();
      paint();
      return;
    }
    if (id === 'pass') { if (ddzMod.ddz.active) ddzMod.ddzPlayerPass(); else kbao.playerPassPlay(); return; }
    if (id === 'play') { if (ddzMod.ddz.active) ddzMod.ddzPlayerSubmit(); else kbao.playerSubmitPlay(); return; }
    if (id === 'ddzPassBid') { ddzMod.ddzPlayerBid(0); return; }
    if (id.indexOf('ddzBid_') === 0) { ddzMod.ddzPlayerBid(parseInt(id.slice(7), 10)); return; }
  }

  // 按住从左往右滑可连续选牌（同网页）；规则弹窗可上下拖动
  let slideVisited = null;
  let rulesDrag = null;
  let lastTouchAt = 0;
  let lastTouchX = 0;
  let lastTouchY = 0;
  wx.onTouchStart(function (e) {
    const t = e.touches && e.touches[0];
    if (!t) return;
    // 同一次点击如果被重复派发，会把刚选中的牌又取消掉，看起来就像点不中
    const now = Date.now();
    if (now - lastTouchAt < 80 && Math.abs(t.clientX - lastTouchX) < 6 && Math.abs(t.clientY - lastTouchY) < 6) return;
    lastTouchAt = now;
    lastTouchX = t.clientX;
    lastTouchY = t.clientY;
    const hit = hitTest(t.clientX, t.clientY);
    if (ui.screen === 'rules' && hit && hit.type === 'zone' && hit.id === 'rulesBody') {
      rulesDrag = { y: view.toLogical(t.clientX, t.clientY).y, s: ui.rulesScroll };
      return;
    }
    slideVisited = (hit && hit.type === 'card' && ui.screen === 'table') ? new Set([hit.id]) : null;
    onTap(hit);
  });
  wx.onTouchMove(function (e) {
    const t = e.touches && e.touches[0];
    if (!t) return;
    if (rulesDrag) {
      const y = view.toLogical(t.clientX, t.clientY).y;
      ui.rulesScroll = Math.max(0, Math.min(ui.rulesMax || 0, rulesDrag.s - (y - rulesDrag.y)));
      paint();
      return;
    }
    if (!slideVisited) return;
    const hit = hitTest(t.clientX, t.clientY);
    if (hit && hit.type === 'card' && !slideVisited.has(hit.id)) {
      slideVisited.add(hit.id);
      onTap(hit);
    }
  });
  wx.onTouchEnd(function () { slideVisited = null; rulesDrag = null; });

  // 自动登录：先用本地会话问 /api/me；没有或失效就直接微信登录，成功自动进大厅，失败停在微信登录页
  ui.screen = 'boot';
  paint();
  (async function autoLogin() {
    if (hasSession()) {
      try {
        const me = await api('/api/me');
        onLoggedIn(me);
        return;
      } catch (err) {
        if (err.statusCode !== 401) {
          // 连不上服务 / 服务出错：不急着重新登录，显示原因让用户重试
          ui.authError = err.message || '连不上服务';
          ui.screen = 'auth';
          paint();
          return;
        }
        clearCookie();
      }
    }
    await doWxLogin(false);
  })();

  // 飘字到时自动消失
  setInterval(function () {
    if (ui.toast && Date.now() >= ui.toastUntil) {
      ui.toast = '';
      paint();
    }
  }, 400);

  // 仅供本地预览脚本读取状态（不影响游戏）
  if (typeof GameGlobal !== 'undefined') GameGlobal.__joygather = { ui, kbao, ddzMod, paint, view };

  console.log('[JoyGather] API_BASE =', API_BASE);
}

module.exports = { boot };
