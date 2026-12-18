const { API_BASE } = require('./config');

// 登录会话：服务端下发 token（JSON 里的 token，或 Set-Cookie: taihe=...），本地保存。
// 请求时同时带 Cookie 和请求头 X-Taihe-Token / Authorization，cookie 取不到也能认。
const COOKIE_KEY = 'joygather_taihe_cookie';
// 仅本地开发模式用：服务端打开 dev_login 且没配 AppSecret 时，用这个随机 id 区分“开发账号”。
const DEV_ID_KEY = 'joygather_dev_id';
let sessionToken = '';
try { sessionToken = wx.getStorageSync(COOKIE_KEY) || ''; } catch (e) { sessionToken = ''; }

function saveToken() {
  try {
    if (sessionToken) wx.setStorageSync(COOKIE_KEY, sessionToken);
    else wx.removeStorageSync(COOKIE_KEY);
  } catch (e) { /* ignore */ }
}

function setToken(token) {
  sessionToken = token || '';
  saveToken();
}

function setCookieFromHeader(header) {
  if (!header) return;
  const raw = Array.isArray(header) ? header.join(',') : String(header);
  const m = raw.match(/taihe=([^;\s]+)/i);
  if (m) setToken(m[1]);
  else if (/taihe=;/i.test(raw)) setToken('');
}

function clearCookie() {
  setToken('');
}

function api(path, body) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (sessionToken) {
      headers.Cookie = 'taihe=' + sessionToken;
      headers['X-Taihe-Token'] = sessionToken;
      headers.Authorization = 'Bearer ' + sessionToken;
    }
    wx.request({
      url: API_BASE + path,
      method: body ? 'POST' : 'GET',
      data: body || undefined,
      header: headers,
      success(res) {
        const h = (res.header && (res.header['Set-Cookie'] || res.header['set-cookie'])) || '';
        setCookieFromHeader(h);
        const data = res.data || {};
        if (data && typeof data.token === 'string' && data.token) setToken(data.token);
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else {
          const err = new Error(data.error || ('请求失败 ' + res.statusCode));
          err.statusCode = res.statusCode;
          reject(err);
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '连不上服务，请确认后端已启动，手机与电脑同一 WiFi，并打开「不校验合法域名」'));
      }
    });
  });
}

function getDevId() {
  let id = '';
  try { id = wx.getStorageSync(DEV_ID_KEY) || ''; } catch (e) { id = ''; }
  if (!id) {
    id = 'dev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    try { wx.setStorageSync(DEV_ID_KEY, id); } catch (e) { /* ignore */ }
  }
  return id;
}

function wxLoginCode() {
  return new Promise((resolve, reject) => {
    if (typeof wx.login !== 'function') { reject(new Error('当前环境不支持微信登录')); return; }
    wx.login({
      success(res) {
        if (res && res.code) resolve(res.code);
        else reject(new Error('微信没有返回登录码'));
      },
      fail(err) { reject(new Error('微信登录失败：' + ((err && err.errMsg) || '未知原因'))); }
    });
  });
}

// wx.login 拿 code -> 服务端换 openid -> 返回 {name, points, token, isNew}
function wxLogin() {
  return wxLoginCode().then(code => api('/api/wxlogin', { code: code, devId: getDevId() }));
}

module.exports = { api, wxLogin, clearCookie, getCookie: () => sessionToken, hasSession: () => !!sessionToken };
