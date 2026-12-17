const { API_BASE } = require('./config');
const { api, clearCookie } = require('./api');
const kbao = require('./kbao');
const ddzMod = require('./ddz');
const { createUI } = require('./ui');

function boot() {
  const canvas = wx.createCanvas();
  const view = createUI(canvas);
  const { ui, showToast, render, hitTest } = view;

  let scorePosted = false;

  function paint() {
    const activeDdz = ddzMod.ddz.active;
    const state = activeDdz ? ddzMod.ddz : kbao.state;
    if (activeDdz) {
      ui.banner = ddzMod.ddz.banner || '';
      ui.roundText = '斗地主 · 第 ' + ddzMod.ddz.roundNumber + ' 局';
      ui.deckInfo = ddzMod.ddz.landlordId == null
        ? '54 张 · 三人 · 叫分定地主'
        : ('地主【' + ddzMod.ddzName(ddzMod.ddz.landlordId) + '】 · 叫分 ' + ddzMod.ddz.highBid + ' · 炸弹 ' + ddzMod.ddz.bombs);
    } else {
      ui.banner = kbao.state.banner || '';
      ui.roundText = kbao.state.players.length ? ('泰和K包 · 第 ' + kbao.state.roundNumber + ' 局') : '';
      ui.deckInfo = kbao.state.removedK
        ? ('已剔除 ' + kbao.state.removedK.suitSymbol + 'K · 三K最大')
        : (kbao.state.players.length ? '保留 4 张 K · 四K最大' : '');
    }

    const opts = {
      mode: activeDdz ? 'ddz' : 'kbao',
      selected: activeDdz ? ddzMod.ddz.selectedCardIds : kbao.state.selectedCardIds,
      turnId: activeDdz
        ? (ddzMod.ddz.phase === 'BID' ? ddzMod.ddz.bidTurn : ddzMod.ddz.currentTurnId)
        : (kbao.state.phase === 'CHARGE'
          ? (kbao.getCurrentCharger() && kbao.getCurrentCharger().id)
          : (kbao.state.phase === 'BIDDING'
            ? (kbao.getCurrentBidder() && kbao.getCurrentBidder().id)
            : kbao.state.currentTurnId)),
      soloId: kbao.state.soloPlayerId,
      landlordId: ddzMod.ddz.landlordId,
      lastPlay: activeDdz ? ddzMod.ddz.lastPlay : kbao.state.lastPlay,
      viewOpen: ui.viewOpen,
      actions: buildActions(),
      tags: buildTags(activeDdz),
      selfText: buildSelfText(activeDdz)
    };
    const h = buildHint(activeDdz);
    opts.hint = h.text;
    opts.hintBad = h.bad;

    if (ui.screen === 'result') render({ state: activeDdz ? ddzMod.ddz : kbao.state, opts });
    else if (ui.screen === 'swap') render({ state: kbao.state });
    else if (ui.screen === 'table' || ui.screen === 'rules') render({ state: activeDdz ? ddzMod.ddz : kbao.state, opts });
    else render();
  }

  function buildTags(activeDdz) {
    const tags = {};
    if (activeDdz) {
      const d = ddzMod.ddz;
      d.players.forEach(p => {
        if (d.phase === 'BID') tags[p.id] = ddzMod.ddzBidLabel(p);
        else if (p.lastAction && p.lastAction.type === 'PASS') tags[p.id] = '不出';
        else if (p.lastAction && p.lastAction.type === 'PLAY') tags[p.id] = p.lastAction.combo.label;
      });
      return tags;
    }
    const s = kbao.state;
    s.players.forEach(p => {
      if (s.phase === 'CHARGE') { if (p.charged === true) tags[p.id] = '冲'; else if (p.charged === false) tags[p.id] = '不冲'; }
      else if (s.phase === 'BIDDING') { if (p.bidStatus === 'WANT') tags[p.id] = '换牌要'; else if (p.bidStatus === 'PASS') tags[p.id] = '不要'; }
      else if (p.lastAction && p.lastAction.type === 'PASS') tags[p.id] = '不出';
      else if (p.lastAction && p.lastAction.type === 'PLAY') tags[p.id] = p.lastAction.combo.label;
    });
    return tags;
  }

  function buildSelfText(activeDdz) {
    if (activeDdz) {
      const d = ddzMod.ddz;
      const me = d.players[0];
      if (!me) return '你';
      const role = d.landlordId == null ? '' : (d.landlordId === 0 ? ' · 地主' : ' · 农民');
      return '你 · 剩 ' + me.hand.length + ' 张' + role;
    }
    const s = kbao.state;
    const me = s.players[0];
    if (!me) return '你';
    let role = '';
    if (s.soloPlayerId !== null && s.soloPlayerId !== undefined) role = s.soloPlayerId === 0 ? ' · 独打' : ' · 联合方';
    const first = s.firstCallerId === 0 ? ' · 本局先叫' : '';
    return '你 · 剩 ' + me.hand.length + ' 张' + role + first;
  }

  function buildHint(activeDdz) {
    if (ui.screen !== 'table') return { text: '', bad: false };
    if (activeDdz) {
      const d = ddzMod.ddz;
      const me = d.players[0];
      if (!me) return { text: '', bad: false };
      const cards = me.hand.filter(c => d.selectedCardIds.has(c.id));
      if (!cards.length) return { text: d.phase === 'PLAYING' && d.currentTurnId === 0 ? '点牌选中，或点「提示」' : '', bad: false };
      const combo = ddzMod.analyzeDdz(cards);
      if (!combo) return { text: '已选 ' + cards.length + ' 张 · 不是合法牌型', bad: true };
      const ok = ddzMod.ddzCanBeat(combo, d.lastPlay ? d.lastPlay.combo : null);
      return { text: '已选：' + combo.label + (ok ? ' · 可出牌' : ' · 压不住桌面牌'), bad: !ok };
    }
    const s = kbao.state;
    const me = s.players[0];
    if (!me) return { text: '', bad: false };
    const cards = me.hand.filter(c => s.selectedCardIds.has(c.id));
    if (!cards.length) {
      return { text: (s.phase === 'PLAYING' && s.currentTurnId === 0) ? '点「提示」切换。连对每个点数两张，如 99-1010-JJ' : '', bad: false };
    }
    const combo = kbao.analyzeCards(cards);
    if (!combo) return { text: kbao.describeBadSelection(cards), bad: true };
    const playable = s.phase === 'PLAYING' && kbao.canBeat(combo, s.lastPlay ? s.lastPlay.combo : null);
    const cycle = s.hintShown && s.hintTotal > 1 ? ' · ' + (s.hintCursor + 1) + '/' + s.hintTotal + ' 再点提示切换' : '';
    return { text: '已选：' + combo.label + (s.phase === 'PLAYING' ? (playable ? ' · 可出牌' : ' · 压不住桌面牌') : '') + cycle, bad: s.phase === 'PLAYING' && !playable };
  }

  function buildActions() {
    if (ui.screen !== 'table') return [];
    if (ddzMod.ddz.active) {
      const d = ddzMod.ddz;
      if (d.phase === 'BID' && d.bidTurn === 0) {
        const acts = [{ id: 'ddzPassBid', label: '不叫', color: '#64748b' }];
        [1, 2, 3].forEach(s => {
          acts.push({ id: 'ddzBid_' + s, label: s + '分', color: '#f59e0b', disabled: s <= d.highBid });
        });
        return acts;
      }
      if (d.phase === 'PLAYING' && d.currentTurnId === 0) {
        const canPass = !!(d.lastPlay && d.lastPlay.playerId !== 0);
        return [
          { id: 'pass', label: '不出', color: '#64748b', disabled: !canPass },
          { id: 'clear', label: '重选', color: '#475569' },
          { id: 'hint', label: '提示', color: '#ca8a04' },
          { id: 'play', label: '出牌', color: '#2563eb' }
        ];
      }
      return [{ id: 'wait', label: '等待中…', color: '#334155', disabled: true }];
    }
    const s = kbao.state;
    if (s.phase === 'CHARGE' && kbao.getCurrentCharger() && kbao.getCurrentCharger().id === 0) {
      return [
        { id: 'chargeYes', label: '冲', color: '#dc2626' },
        { id: 'chargeNo', label: '不冲', color: '#64748b' }
      ];
    }
    if (s.phase === 'BIDDING' && kbao.getCurrentBidder() && kbao.getCurrentBidder().id === 0) {
      return [
        { id: 'bidPass', label: '不要', color: '#64748b' },
        { id: 'bidSwap', label: '换牌要牌', color: '#f59e0b' }
      ];
    }
    if (s.phase === 'PLAYING' && s.currentTurnId === 0) {
      const canPass = !!(s.lastPlay && s.lastPlay.playerId !== 0);
      return [
        { id: 'pass', label: '不出', color: '#64748b', disabled: !canPass },
        { id: 'clear', label: '重选', color: '#475569' },
        { id: 'hint', label: '提示', color: '#ca8a04' },
        { id: 'play', label: '出牌', color: '#2563eb' }
      ];
    }
    return [{ id: 'wait', label: '等待中…', color: '#334155', disabled: true }];
  }


  function onGameOver(payload) {
    ui.result = Object.assign({}, payload, { scoreNote: '正在记下积分…' });
    ui.screen = 'result';
    scorePosted = false;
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

  kbao.setHooks({ toast: showToast, render: paint, gameOver: onGameOver });
  ddzMod.setHooks({ toast: showToast, render: paint, gameOver: onGameOver });

  function askText(title, placeholder, password) {
    return new Promise(resolve => {
      // 优先 editable modal；部分基础库不支持则退回 showKeyboard
      try {
        wx.showModal({
          title: title,
          editable: true,
          placeholderText: placeholder || '',
          success(res) {
            if (res.confirm) resolve(res.content || '');
            else resolve(null);
          },
          fail() {
            // fallback keyboard
            let buf = '';
            const onInput = function (e) { buf = (e && e.value) || ''; };
            const onConfirm = function (e) {
              wx.offKeyboardInput(onInput);
              wx.offKeyboardConfirm(onConfirm);
              wx.hideKeyboard();
              resolve((e && e.value) || buf || '');
            };
            wx.onKeyboardInput(onInput);
            wx.onKeyboardConfirm(onConfirm);
            wx.showKeyboard({
              defaultValue: '',
              maxLength: password ? 32 : 12,
              multiple: false,
              confirmHold: false,
              confirmType: 'done'
            });
          }
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function doAuth() {
    ui.authError = '';
    const name = (ui.authName || '').trim();
    const pass = ui.authPass || '';
    if (name.length < 2 || name.length > 12) { ui.authError = '名字用 2 到 12 个字'; paint(); return; }
    if (pass.length < 4) { ui.authError = '密码至少 4 位'; paint(); return; }
    try {
      const path = ui.authMode === 'register' ? '/api/register' : '/api/login';
      const data = await api(path, { name: name, password: pass });
      ui.authName = data.name;
      ui.points = data.points;
      kbao.state.authName = data.name;
      kbao.state.points = data.points;
      ddzMod.ddz.authName = data.name;
      ui.screen = 'lobby';
      paint();
    } catch (err) {
      ui.authError = err.message || '登录失败';
      paint();
    }
  }

  function startKbao() {
    ddzMod.ddzStop();
    kbao.state.playerCount = ui.pendingCount;
    ui.mode = 'kbao';
    ui.screen = 'table';
    ui.result = null;
    kbao.startNewRound(true);
    paint();
  }

  function startDdz() {
    ddzMod.ddzStop();
    ddzMod.ddz.authName = ui.authName;
    ddzMod.ddz.selectedCardIds = new Set();
    ui.mode = 'ddz';
    ui.screen = 'table';
    ui.result = null;
    ddzMod.ddzStartRound(true);
    paint();
  }

  function backLobby() {
    ddzMod.ddzStop();
    clearTimeout(kbao.state.turnTimer);
    kbao.state.phase = 'CHARGE';
    kbao.state.players = [];
    ui.screen = 'lobby';
    ui.result = null;
    paint();
  }

  async function onTap(hit) {
    if (!hit) return;
    if (hit.type === 'zone') {
      if (hit.id === 'authName') {
        const v = await askText('名字', '2 到 12 个字');
        if (v != null) { ui.authName = v.trim(); paint(); }
        return;
      }
      if (hit.id === 'authPass') {
        const v = await askText('密码', '至少 4 位');
        if (v != null) { ui.authPass = v; paint(); }
        return;
      }
      if (hit.id.indexOf('swapOut_') === 0) {
        ui.swapOutId = hit.id.slice(8);
        ui.swapInId = null;
        paint();
        return;
      }
      if (hit.id.indexOf('swapIn_') === 0) {
        ui.swapInId = hit.id.slice(7);
        paint();
        return;
      }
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

    if (id === 'authSubmit') return doAuth();
    if (id === 'authToggle') {
      ui.authMode = ui.authMode === 'login' ? 'register' : 'login';
      ui.authError = '';
      paint();
      return;
    }
    if (id === 'logout') {
      api('/api/logout', {}).catch(function () {});
      clearCookie();
      ui.authName = '';
      ui.points = 0;
      ui.authPass = '';
      ui.screen = 'auth';
      paint();
      return;
    }
    if (id === 'playKbao') { ui.screen = 'count'; paint(); return; }
    if (id === 'playDdz') { startDdz(); return; }
    if (id.indexOf('count_') === 0) {
      const n = parseInt(id.slice(6), 10);
      if (n !== 7) { ui.pendingCount = n; paint(); }
      return;
    }
    if (id === 'startKbao') return startKbao();
    if (id === 'backLobby' || id === 'lobby' || id === 'toLobby') return backLobby();
    if (id === 'pickCount') { clearTimeout(kbao.state.turnTimer); kbao.state.players = []; ui.screen = 'count'; paint(); return; }
    if (id === 'rules') { ui.screen = 'rules'; paint(); return; }
    if (id === 'closeRules') { ui.screen = ui.result ? 'result' : 'table'; paint(); return; }
    if (id === 'viewToggle') { ui.viewOpen = !ui.viewOpen; paint(); return; }
    if (id === 'again') {
      if (ddzMod.ddz.active) ddzMod.ddzStartRound(false);
      else kbao.startNewRound(false);
      ui.result = null;
      ui.screen = 'table';
      paint();
      return;
    }

    // table actions
    if (id === 'chargeYes') { kbao.playerCharge(true); return; }
    if (id === 'chargeNo') { kbao.playerCharge(false); return; }
    if (id === 'bidPass') { kbao.playerBidPass(); return; }
    if (id === 'bidSwap') {
      ui.swapOutId = null;
      ui.swapInId = null;
      ui.screen = 'swap';
      paint();
      return;
    }
    if (id === 'swapCancel') { ui.screen = 'table'; paint(); return; }
    if (id === 'swapConfirm') {
      const ok = kbao.confirmSwapCard(ui.swapOutId, ui.swapInId);
      if (ok) { ui.screen = 'table'; paint(); }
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
    if (id === 'pass') {
      if (ddzMod.ddz.active) ddzMod.ddzPlayerPass();
      else { kbao.playerPassPlay(); }
      return;
    }
    if (id === 'play') {
      if (ddzMod.ddz.active) ddzMod.ddzPlayerSubmit();
      else { kbao.playerSubmitPlay(); }
      return;
    }
    if (id === 'ddzPassBid') { ddzMod.ddzPlayerBid(0); return; }
    if (id.indexOf('ddzBid_') === 0) {
      ddzMod.ddzPlayerBid(parseInt(id.slice(7), 10));
      return;
    }
  }

  // 按住从左往右滑可连续选牌（同原网页）
  let slideVisited = null;
  wx.onTouchStart(function (e) {
    const t = e.touches && e.touches[0];
    if (!t) return;
    const hit = hitTest(t.clientX, t.clientY);
    slideVisited = (hit && hit.type === 'card' && ui.screen === 'table') ? new Set([hit.id]) : null;
    onTap(hit);
  });
  wx.onTouchMove(function (e) {
    if (!slideVisited) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const hit = hitTest(t.clientX, t.clientY);
    if (hit && hit.type === 'card' && !slideVisited.has(hit.id)) {
      slideVisited.add(hit.id);
      onTap(hit);
    }
  });
  wx.onTouchEnd(function () { slideVisited = null; });

  // auto login
  ui.screen = 'boot';
  paint();
  api('/api/me').then(data => {
    ui.authName = data.name;
    ui.points = data.points;
    kbao.state.authName = data.name;
    kbao.state.points = data.points;
    ddzMod.ddz.authName = data.name;
    ui.screen = 'lobby';
    paint();
  }).catch(() => {
    ui.screen = 'auth';
    paint();
  });

  // keep toast alive
  setInterval(function () {
    if (ui.toast && Date.now() >= ui.toastUntil) {
      ui.toast = '';
      paint();
    }
  }, 400);

  console.log('[JoyGather] API_BASE =', API_BASE);
}

module.exports = { boot };
