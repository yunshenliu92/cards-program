const root = '/workspace/cards-program';
const storage = {};
const requests = [];
global.wx = {
  createCanvas() {
    return { width: 0, height: 0, getContext() {
      const noop = () => ({ addColorStop() {}, width: 50 });
      return new Proxy({ measureText: () => ({ width: 50 }) }, { get: (t, k) => (k in t ? t[k] : noop), set: () => true });
    } };
  },
  getSystemInfoSync() { return { windowWidth: 390, windowHeight: 844, pixelRatio: 2, statusBarHeight: 44, safeArea: { top: 44 } }; },
  getMenuButtonBoundingClientRect() { return { bottom: 80, top: 48 }; },
  getStorageSync(k) { return storage[k] || ''; },
  setStorageSync(k, v) { storage[k] = v; },
  removeStorageSync(k) { delete storage[k]; },
  request(o) { requests.push(o.url + ' ' + (o.method || 'GET')); o.fail && o.fail({ errMsg: 'stub offline' }); },
  login(o) { requests.push('wx.login'); o.success && o.success({ code: 'stub-code' }); },
  onTouchStart(fn) { global.__touch = fn; }, onTouchMove() {}, onTouchEnd() {},
  showModal() {}, showKeyboard() {}, hideKeyboard() {},
  onKeyboardInput() {}, onKeyboardConfirm() {}, offKeyboardInput() {}, offKeyboardConfirm() {}
};
const realTimeout = setTimeout;
global.setTimeout = (fn, ms) => realTimeout(fn, Math.min(ms || 0, 3));

const kbao = require(root + '/js/kbao');
const ddz = require(root + '/js/ddz');
let over = null;
kbao.setHooks({ toast() {}, render() {}, gameOver(p) { over = p; } });
ddz.setHooks({ toast() {}, render() {}, gameOver(p) { over = p; } });

function wait(pred, label, ms) {
  return new Promise((res, rej) => {
    const t0 = Date.now();
    (function tick() {
      if (pred()) return res();
      if (Date.now() - t0 > ms) return rej(new Error('timeout ' + label));
      realTimeout(tick, 5);
    })();
  });
}

async function kbaoRound(count, humanCharge, humanSwap) {
  over = null;
  kbao.state.authName = '测试员';
  kbao.state.playerCount = count;
  kbao.startNewRound(true);
  const iv = setInterval(() => {
    const s = kbao.state;
    if (over) return;
    if (s.phase === 'CHARGE' && kbao.getCurrentCharger().id === 0) kbao.playerCharge(humanCharge);
    else if (s.phase === 'BIDDING' && kbao.getCurrentBidder().id === 0) {
      if (humanSwap) {
        const me = s.players[0];
        const out = me.hand.find(c => c.rank !== 'K' && kbao.getAvailableSwapInCards(me, c).length);
        if (out) { const inn = kbao.getAvailableSwapInCards(me, out)[0]; if (kbao.confirmSwapCard(out.id, inn.card.id)) return; }
      }
      kbao.playerBidPass();
    } else if (s.phase === 'PLAYING' && s.currentTurnId === 0) {
      const target = s.lastPlay ? s.lastPlay.combo : null;
      const moves = kbao.findAllValidMoves(s.players[0].hand, target);
      if (!moves.length) kbao.playerPassPlay();
      else { s.selectedCardIds.clear(); moves[0].cards.forEach(c => s.selectedCardIds.add(c.id)); kbao.playerSubmitPlay(); }
    }
  }, 2);
  await wait(() => !!over, 'kbao' + count, 20000);
  clearInterval(iv);
  const sum = over.lines.map(l => parseInt(l.split(' ').pop(), 10)).reduce((a, b) => a + b, 0);
  console.log('KBAO', count + '人', over.title, '|', over.reason, '| 我', over.delta, '| 合计', sum, over.singleWant ? '(单人要牌直胜)' : '');
  if (sum !== 0) throw new Error('kbao deltas not zero-sum');
}

async function ddzRound() {
  over = null;
  ddz.ddz.authName = '测试员';
  ddz.ddzStartRound(true);
  const iv = setInterval(() => {
    const d = ddz.ddz;
    if (over) return;
    if (d.phase === 'BID' && d.bidTurn === 0) ddz.ddzPlayerBid(d.highBid < 2 ? d.highBid + 1 : 0);
    else if (d.phase === 'PLAYING' && d.currentTurnId === 0) {
      const target = d.lastPlay ? d.lastPlay.combo : null;
      const moves = ddz.ddzSortMoves(ddz.ddzFindMoves(d.players[0].hand, target));
      if (!moves.length) ddz.ddzPlayerPass();
      else { d.selectedCardIds = new Set(moves[0].cards.map(c => c.id)); ddz.ddzPlayerSubmit(); }
    }
  }, 2);
  await wait(() => !!over, 'ddz', 30000);
  clearInterval(iv);
  console.log('DDZ', over.title, '|', over.reason, '| 我', over.delta, '|', over.lines.join(', '));
  ddz.ddzStop();
}

(async () => {
  for (const n of [2, 3, 4, 5, 6, 8, 9]) await kbaoRound(n, false, n % 2 === 0);
  await kbaoRound(4, true, false);
  // 7 players refused
  kbao.state.playerCount = 7; kbao.state.players = []; kbao.startNewRound(true);
  console.log('7人局 players =', kbao.state.players.length);
  for (let i = 0; i < 3; i++) await ddzRound();
  clearTimeout(kbao.state.turnTimer);

  // boot main UI with offline stub: should land on auth screen, no network writes except /api/me
  require(root + '/js/main').boot();
  await new Promise(r => realTimeout(r, 50));
  console.log('requests made by boot:', requests.join(' ; '));
  process.exit(0);
})().catch(e => { console.error('SMOKE_FAIL', e && e.stack || e); process.exit(1); });
