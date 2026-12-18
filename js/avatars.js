/**
 * 三维卡通人物：与网页版 cards.html 的 char3dSvg 完全同源（同一份 SVG 分层体积光影），
 * 由 svgdraw.js 解析后画到离屏 Canvas 并缓存，牌桌上直接 drawImage。
 */
const { parseSvg, drawSvg } = require('./svgdraw');

// ---- 以下 CHAR3D_LOOKS / char3dHairBack / char3dHairFront / char3dSvg 原样取自 cards.html ----
const CHAR3D_LOOKS = [
  { skin: ['#ffe3cc', '#f6c6a4', '#d99a74'], hair: ['#4b5563', '#1f2937', '#0b0f19'], style: 'short', shirt: ['#38bdf8', '#0e7490', '#0a4a63'], accent: '#e0f2fe', glasses: false },
  { skin: ['#f9d3b4', '#e9b48a', '#c4865c'], hair: ['#7a4a30', '#4a2c1d', '#2a160c'], style: 'bob', shirt: ['#fb7185', '#be123c', '#7f0d29'], accent: '#ffe4e6', glasses: false },
  { skin: ['#fff0e0', '#f8d7b9', '#dcae86'], hair: ['#374151', '#111827', '#030712'], style: 'bun', shirt: ['#818cf8', '#4338ca', '#2a2386'], accent: '#e0e7ff', glasses: true },
  { skin: ['#e6b48c', '#c98e63', '#9c6440'], hair: ['#334155', '#0f172a', '#020617'], style: 'curly', shirt: ['#34d399', '#047857', '#03412f'], accent: '#d1fae5', glasses: false },
  { skin: ['#fbe0bd', '#f1c27d', '#c7924f'], hair: ['#b4532a', '#7c2d12', '#451a09'], style: 'side', shirt: ['#fbbf24', '#b45309', '#7a3706'], accent: '#fef3c7', glasses: false },
  { skin: ['#f8d6ba', '#e7b98f', '#bd8a62'], hair: ['#64748b', '#334155', '#1e293b'], style: 'pony', shirt: ['#a78bfa', '#7c3aed', '#4c1d95'], accent: '#ede9fe', glasses: false },
  { skin: ['#ffe3cc', '#f6cfae', '#d6a07c'], hair: ['#71717a', '#3f3f46', '#18181b'], style: 'bun', shirt: ['#64748b', '#334155', '#1b2433'], accent: '#f1f5f9', glasses: false },
  { skin: ['#f0c39c', '#d9a273', '#a8724a'], hair: ['#3f3f46', '#18181b', '#09090b'], style: 'spike', shirt: ['#2dd4bf', '#0f766e', '#084540'], accent: '#ccfbf1', glasses: true }
];
let char3dSeq = 0;

function char3dHairBack(style, u) {
  const H = `url(#${u}h)`;
  if (style === 'bob') return `<path d="M58 66c0-26 13-42 32-42s32 16 32 42v30c0 8-4 13-9 14l-3-22c-6 4-13 5-20 5s-14-1-20-5l-3 22c-5-1-9-6-9-14z" fill="${H}"/>`;
  if (style === 'pony') return `<path d="M116 44c14 2 20 14 17 30-2 12-8 20-14 24 3-10 3-20 0-28z" fill="${H}"/><ellipse cx="124" cy="40" rx="7" ry="6" fill="${H}"/>`;
  if (style === 'bun') return `<circle cx="90" cy="24" r="11" fill="${H}"/><ellipse cx="86" cy="20" rx="4" ry="2.5" fill="#fff" opacity=".25"/>`;
  if (style === 'curly') return `<g fill="${H}"><circle cx="64" cy="44" r="12"/><circle cx="76" cy="31" r="13"/><circle cx="92" cy="27" r="13"/><circle cx="107" cy="32" r="13"/><circle cx="117" cy="45" r="12"/><circle cx="60" cy="60" r="10"/><circle cx="121" cy="61" r="10"/></g>`;
  return '';
}

function char3dHairFront(style, u) {
  const H = `url(#${u}h)`;
  const shine = `<path d="M70 40c6-8 16-11 26-9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".28"/>`;
  let p = '';
  if (style === 'bob') p = `<path d="M59 64c0-22 13-37 31-37s31 15 31 37c-3-9-8-14-15-16-4 7-12 11-22 11-7 0-12-2-15-5-5 2-8 5-10 10z" fill="${H}"/>`;
  else if (style === 'bun') p = `<path d="M60 62c-1-21 12-36 30-36s31 15 30 36c-4-12-11-19-22-20-3 5-8 8-15 8-9 0-17 4-23 12z" fill="${H}"/>`;
  else if (style === 'side') p = `<path d="M59 64c-2-22 12-38 31-38 15 0 27 8 30 22-9-6-19-7-29-3-9 4-15 10-18 18-3-3-8-3-14 1z" fill="${H}"/><path d="M86 30c8 4 12 10 12 18" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="2"/>`;
  else if (style === 'pony') p = `<path d="M59 63c-1-22 12-37 31-37s32 15 31 37c-4-11-10-16-18-17-8 6-22 9-34 6-5 2-8 6-10 11z" fill="${H}"/>`;
  else if (style === 'curly') p = `<g fill="${H}"><circle cx="66" cy="50" r="10"/><circle cx="78" cy="40" r="11"/><circle cx="92" cy="37" r="11"/><circle cx="106" cy="41" r="11"/><circle cx="116" cy="51" r="9"/></g>`;
  else if (style === 'spike') p = `<path d="M59 63c-2-16 4-27 10-31l1-9 8 7 6-10 6 9 8-9 3 10 9-5-1 9c7 4 12 12 12 29-5-10-12-15-22-15-12 0-22 4-30 8-4 2-7 4-10 7z" fill="${H}"/>`;
  else p = `<path d="M59 63c-1-21 12-37 31-37s32 16 31 37c-3-10-8-16-15-18-6 4-14 6-23 5-9 0-17 5-24 13z" fill="${H}"/><path d="M108 34c-4 6-10 9-18 10" fill="none" stroke="#000" stroke-opacity=".15" stroke-width="2"/>`;
  return p + shine;
}

function char3dSvg(seatIndex, isLandlord) {
  const v = CHAR3D_LOOKS[(Math.max(1, seatIndex) - 1) % CHAR3D_LOOKS.length];
  const u = `k${seatIndex}_${++char3dSeq}_`;
  const glasses = v.glasses
    ? `<g fill="rgba(255,255,255,.12)" stroke="#1f2937" stroke-width="1.8"><circle cx="77" cy="66" r="8.2"/><circle cx="103" cy="66" r="8.2"/><path d="M85.2 66h9.6" fill="none"/><path d="M68.8 64l-6-2M111.2 64l6-2" fill="none"/></g>`
    : '';
  const hat = isLandlord ? `
    <g>
      <ellipse cx="90" cy="33" rx="36" ry="8" fill="#6b3d05"/>
      <ellipse cx="90" cy="31.5" rx="36" ry="7.5" fill="url(#${u}gold)"/>
      <path d="M63 31c0-17 11-27 27-27s27 10 27 27c-8 4-17 5.5-27 5.5S71 35 63 31z" fill="url(#${u}crown)"/>
      <path d="M70 25c1-9 7-15 15-17" fill="none" stroke="#fff7cc" stroke-width="3" stroke-linecap="round" opacity=".55"/>
      <path d="M63 30c8 3.5 17 5 27 5s19-1.5 27-5v3.5c-8 3.5-17 5-27 5s-19-1.5-27-5z" fill="#b91c1c"/>
      <circle cx="90" cy="33.5" r="3.2" fill="#fde047" stroke="#92400e" stroke-width="1"/>
    </g>` : '';
  return `<svg class="char3d" viewBox="0 0 180 176" aria-hidden="true">
    <defs>
      <radialGradient id="${u}s" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="${v.skin[0]}"/><stop offset=".55" stop-color="${v.skin[1]}"/><stop offset="1" stop-color="${v.skin[2]}"/></radialGradient>
      <radialGradient id="${u}h" cx="36%" cy="22%" r="85%"><stop offset="0" stop-color="${v.hair[0]}"/><stop offset=".55" stop-color="${v.hair[1]}"/><stop offset="1" stop-color="${v.hair[2]}"/></radialGradient>
      <linearGradient id="${u}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${v.shirt[0]}"/><stop offset=".5" stop-color="${v.shirt[1]}"/><stop offset="1" stop-color="${v.shirt[2]}"/></linearGradient>
      <linearGradient id="${u}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a5426"/><stop offset=".5" stop-color="#5e3616"/><stop offset="1" stop-color="#3a200c"/></linearGradient>
      <linearGradient id="${u}gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fef3c7"/><stop offset=".5" stop-color="#f5c542"/><stop offset="1" stop-color="#b7791f"/></linearGradient>
      <radialGradient id="${u}crown" cx="35%" cy="25%" r="80%"><stop offset="0" stop-color="#fde68a"/><stop offset=".55" stop-color="#e0a526"/><stop offset="1" stop-color="#8a5a0a"/></radialGradient>
      <radialGradient id="${u}eye" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#475569"/><stop offset="1" stop-color="#0b1120"/></radialGradient>
    </defs>
    <ellipse cx="90" cy="170" rx="62" ry="7" fill="#000" opacity=".32"/>
    <!-- 椅背 -->
    <rect x="36" y="92" width="108" height="80" rx="18" fill="url(#${u}w)"/>
    <rect x="43" y="98" width="94" height="66" rx="13" fill="#7a4520" opacity=".55"/>
    <path d="M40 106c0-8 6-12 14-12h72c8 0 14 4 14 12" fill="none" stroke="#c98a4b" stroke-width="2.5" opacity=".55"/>
    ${char3dHairBack(v.style, u)}
    <!-- 手臂与手 -->
    <path d="M52 118c-10 8-14 24-12 44" fill="none" stroke="${v.shirt[2]}" stroke-width="19" stroke-linecap="round"/>
    <path d="M128 118c10 8 14 24 12 44" fill="none" stroke="${v.shirt[2]}" stroke-width="19" stroke-linecap="round"/>
    <path d="M52 118c-10 8-14 24-12 44" fill="none" stroke="url(#${u}b)" stroke-width="15" stroke-linecap="round"/>
    <path d="M128 118c10 8 14 24 12 44" fill="none" stroke="url(#${u}b)" stroke-width="15" stroke-linecap="round"/>
    <!-- 身体 -->
    <path d="M40 176c0-30 8-50 26-60 8-4 15-6 24-6s16 2 24 6c18 10 26 30 26 60z" fill="url(#${u}b)"/>
    <path d="M116 112c14 10 22 30 22 64h-14c0-26-3-46-8-64z" fill="#000" opacity=".18"/>
    <path d="M52 128c4-8 10-13 16-16" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".28"/>
    <!-- 衣领 -->
    <path d="M74 111l16 17 16-17-6-3-10 6-10-6z" fill="${v.accent}"/>
    <path d="M86 124h8v16h-8z" fill="${v.shirt[2]}" opacity=".6"/>
    <!-- 脖子 -->
    <path d="M80 92h20v20c0 5-4 8-10 8s-10-3-10-8z" fill="url(#${u}s)"/>
    <path d="M80 94c3 7 7 10 10 10s7-3 10-10v-4H80z" fill="#000" opacity=".2"/>
    <!-- 耳朵 -->
    <ellipse cx="59" cy="68" rx="6" ry="8" fill="${v.skin[1]}"/>
    <ellipse cx="121" cy="68" rx="6" ry="8" fill="${v.skin[2]}"/>
    <ellipse cx="59.5" cy="68" rx="3" ry="4.5" fill="${v.skin[2]}" opacity=".55"/>
    <!-- 头 -->
    <ellipse cx="90" cy="64" rx="31" ry="33" fill="url(#${u}s)"/>
    <ellipse cx="77" cy="45" rx="11" ry="6" fill="#fff" opacity=".22" transform="rotate(-25 77 45)"/>
    ${char3dHairFront(v.style, u)}
    <!-- 眉毛 -->
    <path d="M70 57c3-2.5 8-2.5 11 0" fill="none" stroke="${v.hair[1]}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M99 57c3-2.5 8-2.5 11 0" fill="none" stroke="${v.hair[1]}" stroke-width="2.2" stroke-linecap="round"/>
    <!-- 眼睛 -->
    <ellipse cx="77" cy="66" rx="5.4" ry="6.4" fill="#fff"/>
    <ellipse cx="103" cy="66" rx="5.4" ry="6.4" fill="#fff"/>
    <circle cx="78" cy="67" r="3.8" fill="url(#${u}eye)"/>
    <circle cx="104" cy="67" r="3.8" fill="url(#${u}eye)"/>
    <circle cx="79.4" cy="65.4" r="1.5" fill="#fff"/>
    <circle cx="105.4" cy="65.4" r="1.5" fill="#fff"/>
    <circle cx="76.8" cy="68.6" r=".7" fill="#fff" opacity=".8"/>
    <circle cx="102.8" cy="68.6" r=".7" fill="#fff" opacity=".8"/>
    <!-- 腮红与鼻子 -->
    <ellipse cx="69" cy="76" rx="5.5" ry="3" fill="#f47272" opacity=".38"/>
    <ellipse cx="111" cy="76" rx="5.5" ry="3" fill="#f47272" opacity=".38"/>
    <path d="M90 70c-1 3-2 5-1 6.5 1 1 2.5 1 3.5 0" fill="none" stroke="${v.skin[2]}" stroke-width="1.6" stroke-linecap="round"/>
    <!-- 嘴 -->
    <path d="M82 82.5c4.5 5 11.5 5 16 0" fill="#9f3a3a" stroke="#7f2d2d" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M85.5 86c2.5 1.6 6.5 1.6 9 0" fill="none" stroke="#fda4a4" stroke-width="1.4" stroke-linecap="round"/>
    ${glasses}
    <!-- 放在桌上的手 -->
    <ellipse cx="45" cy="166" rx="10" ry="7.5" fill="url(#${u}s)"/>
    <ellipse cx="135" cy="166" rx="10" ry="7.5" fill="url(#${u}s)"/>
    <path d="M40 163c2-2 6-2 8 0" fill="none" stroke="#fff" stroke-width="1.5" opacity=".35" stroke-linecap="round"/>
    ${hat}
  </svg>`;
}

// ---- 渲染缓存 ----
const parsedCache = {};
const imgCache = {};
let imgCount = 0;

function makeOffscreen(w, h) {
  let c = null;
  try { c = wx.createCanvas(); } catch (e) { c = null; }
  if (!c) return null;
  c.width = w;
  c.height = h;
  return c;
}

/**
 * 取人物图像。w 为逻辑像素宽度，dpr 为像素比。
 * 返回 { img, w, h }（img 为离屏 canvas；h = w * 176 / 180）。
 */
function getAvatar(seatIndex, isLandlord, w, dpr) {
  const pw = Math.max(8, Math.round(w * (dpr || 1)));
  const key = seatIndex + '_' + (isLandlord ? 1 : 0) + '_' + pw;
  if (imgCache[key]) return imgCache[key];
  const pkey = seatIndex + '_' + (isLandlord ? 1 : 0);
  if (!parsedCache[pkey]) parsedCache[pkey] = parseSvg(char3dSvg(seatIndex, isLandlord));
  const ph = Math.round(pw * 176 / 180);
  // 留出一点外边距给帽子/投影
  const c = makeOffscreen(pw, ph);
  if (!c) return null;
  const cx = c.getContext('2d');
  cx.clearRect(0, 0, pw, ph);
  cx.save();
  cx.scale(pw / 180, ph / 176);
  drawSvg(cx, parsedCache[pkey]);
  cx.restore();
  if (imgCount > 60) { Object.keys(imgCache).forEach(k => delete imgCache[k]); imgCount = 0; }
  imgCache[key] = { img: c, w: w, h: w * 176 / 180 };
  imgCount++;
  return imgCache[key];
}

module.exports = { getAvatar, char3dSvg, CHAR3D_LOOKS };
