// 小游戏端到服务端的联调：node 里模拟 wx API，连本机开发模式后端（DEV_LOGIN=1）。
// 用法：API_BASE=http://127.0.0.1:18771 node server/tests/client_e2e.js
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
const BASE = process.env.API_BASE || 'http://127.0.0.1:18790';
let fails = 0;
function check(c, label) { console.log((c ? 'PASS ' : 'FAIL ') + label); if (!c) fails++; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeDevice(devId) {
  const storage = {};
  if (devId) storage.joygather_dev_id = devId;
  const log = [];
  const wx = {
    createCanvas() { return { width: 0, height: 0, getContext() { const noop = () => ({ addColorStop() {}, width: 50 }); return new Proxy({ measureText: () => ({ width: 50 }) }, { get: (t, k) => (k in t ? t[k] : noop), set: () => true }); } }; },
    getSystemInfoSync() { return { windowWidth: 390, windowHeight: 844, pixelRatio: 2, statusBarHeight: 44, safeArea: { top: 44 }, platform: 'devtools' }; },
    getMenuButtonBoundingClientRect() { return { bottom: 80, top: 48 }; },
    getStorageSync(k) { return storage[k] || ''; },
    setStorageSync(k, v) { storage[k] = v; },
    removeStorageSync(k) { delete storage[k]; },
    login(o) { setTimeout(() => o.success({ code: 'dev-code-' + Math.random() }), 1); },
    request(o) {
      const p = o.url.replace(/^https?:\/\/[^/]+/, '');
      log.push(p);
      fetch(BASE + p, { method: o.method || 'GET', headers: o.header || {}, body: o.data ? JSON.stringify(o.data) : undefined })
        .then(async r => { const data = await r.json(); const h = {}; const sc = r.headers.get('set-cookie'); if (sc) h['Set-Cookie'] = sc; o.success({ statusCode: r.status, data, header: h }); })
        .catch(e => o.fail({ errMsg: 'request:fail ' + e.message }));
    },
    onTouchStart(fn) { wx._touch = fn; }, onTouchMove() {}, onTouchEnd() {},
    showModal() {}, showKeyboard() {}, hideKeyboard() {}, onKeyboardInput() {}, onKeyboardConfirm() {}, offKeyboardInput() {}, offKeyboardConfirm() {}
  };
  return { wx, storage, log };
}

async function bootDevice(dev) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(root)) delete require.cache[k];
  global.wx = dev.wx;
  global.GameGlobal = {};
  require(root + '/js/main').boot();
  const g = global.GameGlobal.__joygather;
  for (let i = 0; i < 100 && g.ui.screen === 'boot'; i++) await sleep(30);
  return g;
}

function tap(dev, g, id) {
  const b = g.ui.buttons.find(x => x.id === id);
  if (!b) throw new Error('no button ' + id);
  dev.wx._touch({ touches: [{ clientX: b.x + b.w / 2, clientY: b.y + b.h / 2 }] });
}

(async () => {
  // 设备 A 第一次打开：没有会话 -> wx.login -> wxlogin -> 大厅
  const A = makeDevice('deviceAAAA');
  let g = await bootDevice(A);
  check(g.ui.screen === 'lobby' && /^玩家\d+$/.test(g.ui.authName), '设备A 首次启动自动微信登录进大厅: ' + g.ui.screen + ' ' + g.ui.authName);
  check(A.log.join(',') === '/api/wxlogin', '首次启动没有本地会话，直接 wxlogin: ' + A.log.join(','));
  const nameA = g.ui.authName;
  check(!!A.storage.joygather_taihe_cookie, '会话 token 已保存到本地');

  // 结算写积分
  const apiMod = require(root + '/js/api');
  const s = await apiMod.api('/api/settle', { delta: 4, roundKey: 'e2e-1' });
  check(s.points === 4, '设备A 结算 +4 -> ' + s.points);

  // 设备 A 重新打开：本地会话 -> /api/me
  A.log.length = 0;
  g = await bootDevice(A);
  check(g.ui.screen === 'lobby' && g.ui.authName === nameA && g.ui.points === 4, '设备A 重开用本地会话 /api/me 自动登录，积分 4: ' + g.ui.authName + ' ' + g.ui.points);
  check(A.log.join(',') === '/api/me', '重开只调了 /api/me: ' + A.log.join(','));

  // 退出登录 -> 微信登录页；再点微信登录 -> 同一账号
  tap(A, g, 'logout');
  await sleep(200);
  check(g.ui.screen === 'auth' && !A.storage.joygather_taihe_cookie, '退出后回到微信登录页，本地会话已清');
  tap(A, g, 'wxLogin');
  for (let i = 0; i < 100 && g.ui.screen !== 'lobby'; i++) await sleep(30);
  check(g.ui.screen === 'lobby' && g.ui.authName === nameA && g.ui.points === 4, '再点微信登录还是同一账号 ' + g.ui.authName + '，积分 ' + g.ui.points);

  // 设备 B（另一个微信号）
  const B = makeDevice('deviceBBBB');
  const gb = await bootDevice(B);
  check(gb.ui.screen === 'lobby' && gb.ui.authName !== nameA && gb.ui.points === 0, '设备B 是另一个账号 ' + gb.ui.authName + '，积分 ' + gb.ui.points);

  console.log(fails ? fails + ' failed' : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
