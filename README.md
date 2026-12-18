# 玩聚拾趣 JoyGather · 微信小游戏

把 `C:\code\kcode` 浏览器版（泰和K包 + 斗地主）移植成**微信小游戏**（`compileType: game`，纯 Canvas 2D，不是小程序 web-view）。

`C:\code\kcode` **没有改动**。后端改用本目录 `server/`（MySQL + 微信登录，端口仍是 18770），见 `server/README.md`。

## 目录

```
cards-program/
  game.js                 入口
  game.json               竖屏、隐藏状态栏
  project.config.json     compileType=game，appid 先用 touristappid
  README.md
  js/
    config.js             API_BASE（只改这一处）
    api.js                wx.request + 手动带 Cookie（taihe=…）
    kbao.js               泰和K包规则 / AI（从 cards.html 原样搬过来）
    ddz.js                斗地主规则 / AI（从 cards.html 原样搬过来）
    ui.js                 Canvas 绘制（牌桌、卡通人物、按钮、弹窗）
    main.js               界面流程、触摸、登录、结算
  smoke_test.js           本地 node 冒烟测试（不发网络请求，可删）
  server/                 账号服务：MySQL 存储 + 微信登录（/api/wxlogin）
```

## 后端地址

`js/config.js`：

```js
const API_BASE = 'http://192.168.0.139:18770';
```

这是本机 `ipconfig` 里**以太网**的 IPv4。同网段还有 WLAN `192.168.0.168`，拔网线或 IP 变了就改成新的 IP。`server.py` 监听 `0.0.0.0:18770`，局域网能访问，不用改服务端。

## 用微信开发者工具打开

1. 打开微信开发者工具 → 左侧选「小游戏」→ 导入 → 目录选 `C:\code\cards-program`。
2. AppID：先用「测试号」或保持 `touristappid`；拿到正式小游戏 AppID 后，改 `project.config.json` 的 `appid` 再重新打开。
3. 右上「详情」→「本地设置」→ 勾选 **不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书**。
4. 在 `C:\code\cards-program\server` 配置好 `config.json`（数据库、AppSecret），运行 `python server.py`（保持窗口开着）。
5. 模拟器里会自动微信登录并进入大厅；失败时显示「微信登录」页和失败原因，可点「重新微信登录」。

## 真机调试

1. 手机和电脑连**同一个 WiFi / 局域网**（192.168.0.x）。
2. 开发者工具点「真机调试」或「预览」扫码。
3. 手机上打开小游戏后，点右上角「…」→「开发调试」→ 打开调试（这样才不校验域名、允许 http）。
4. 若一直「连不上服务」：
   - 电脑上浏览器打开 `http://192.168.0.139:18770/cards.html` 看服务是否正常；
   - 用手机浏览器打开同一地址，打不开多半是 Windows 防火墙挡了。当前两个网卡都是「公用网络」，需要放行 `python.exe` 或入站 TCP 18770（本项目没有改防火墙）。

## 微信登录与会话

- 启动时先用本地保存的会话调 `/api/me`；没有会话或已失效，就 `wx.login` 拿 code 调 `/api/wxlogin`，成功后自动进入大厅。
- 同一个微信号（openid）始终对应同一个游戏账号；不同微信号是不同账号。昵称默认「玩家」+ 编号，不弹头像昵称授权。
- 会话 token 由服务端下发（JSON 里的 `token`，同时 Set-Cookie `taihe`），`js/api.js` 存在本地，之后每次请求同时带 `Cookie`、`X-Taihe-Token` 和 `Authorization: Bearer`。会话存在数据库里，服务重启后仍有效。
- 退出登录会删除服务端会话并清掉本地 token，回到「微信登录」页；再点微信登录仍是同一个账号。
- 登录页不再有账号密码输入。

## 已移植

- 微信登录（`/api/wxlogin`）、自动登录（`/api/me`）、退出（`/api/logout`）
- 结算 `/api/settle`：参数和网页版一样 `{ delta, roundKey }`，同一 roundKey 不会重复记分
- 大厅：泰和K包 / 斗地主
- 泰和K包：选人数 2–9（7 人不能开）、3/6/9 人抽 1 张 K；♥4 先问冲，之后上局独打方先问；按顺序问冲，有人冲就停、冲的人独打；没人冲才换牌要牌（不能换 K、不能换同点数，对方拿到你给的牌）；只有 1 人换牌要牌时直接获胜；积分：冲且≤5人每人5、冲且>5人每人10、没冲按换牌人数、都没换 0
- 斗地主：三人、叫 1–3 分、三家不叫重发；全部牌型；炸弹 / 王炸翻倍，春天 / 反春翻倍
- 牌桌：圆桌 + 卡通人物（按屏幕缩放）、轮到谁高亮、冲 / 要牌 / 出牌状态标签、明牌 / 张数切换
- 手牌点选、按住滑动连选；按钮：冲 / 不冲、不要 / 换牌要牌、叫分、提示（循环切换）、出牌、不出、重选、规则、大厅、人数
- 结算弹窗：各家加减分，写入账号后显示当前积分

## 还没做 / 和网页版的差别

- 人物是简化的卡通形象，不是网页版那套分层 SVG。
- 没有音效。
- 只做了竖屏（`game.json` 的 `deviceOrientation` 是 portrait），没做横屏切换。
- 规则弹窗是精简版，完整规则看 `C:\code\kcode\README.md`。
- 9 人局时座位比较挤，后续可以再细调。

## 备案前后

- 备案没过：可以在开发者工具、真机调试、体验版（开调试）里测，后端用局域网 http 地址。
- 要提审上线：需要正式 AppID、ICP 备案的 HTTPS 域名，并在微信公众平台配置「request 合法域名」，再把 `API_BASE` 改成 `https://你的域名`。
