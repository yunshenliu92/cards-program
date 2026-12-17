const { API_BASE } = require('./config');

const COOKIE_KEY = 'joygather_taihe_cookie';
let sessionCookie = '';
try { sessionCookie = wx.getStorageSync(COOKIE_KEY) || ''; } catch (e) { sessionCookie = ''; }

function saveCookie() {
  try {
    if (sessionCookie) wx.setStorageSync(COOKIE_KEY, sessionCookie);
    else wx.removeStorageSync(COOKIE_KEY);
  } catch (e) { /* ignore */ }
}

function setCookieFromHeader(header) {
  if (!header) return;
  const raw = Array.isArray(header) ? header.join(',') : String(header);
  const m = raw.match(/taihe=([^;\s]+)/i);
  if (m) { sessionCookie = m[1]; saveCookie(); }
  else if (/taihe=;/i.test(raw)) { sessionCookie = ''; saveCookie(); }
}

function clearCookie() {
  sessionCookie = '';
  saveCookie();
}

function api(path, body) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (sessionCookie) headers.Cookie = 'taihe=' + sessionCookie;
    wx.request({
      url: API_BASE + path,
      method: body ? 'POST' : 'GET',
      data: body || undefined,
      header: headers,
      success(res) {
        const h = (res.header && (res.header['Set-Cookie'] || res.header['set-cookie'])) || '';
        setCookieFromHeader(h);
        const data = res.data || {};
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else reject(new Error(data.error || ('请求失败 ' + res.statusCode)));
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '连不上服务，请确认本机已运行 python server.py，手机与电脑同一 WiFi，并打开「不校验合法域名」'));
      }
    });
  });
}

module.exports = { api, clearCookie, getCookie: () => sessionCookie };
