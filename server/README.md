# 玩聚拾趣 JoyGather 账号服务（MySQL + 微信登录）

基于 `C:\code\kcode\server.py` 改写，放在小游戏目录 `server/` 下。`C:\code\kcode` 没有改动。

- 账号、积分、lastRound、登录会话都存在 MySQL，服务重启后登录不丢。
- 新增微信登录 `POST /api/wxlogin`：服务端用 AppID + AppSecret 调微信 `jscode2session` 换 openid，按 openid 找账号，没有就自动新建（昵称「玩家」+ 编号）。AppSecret 只放服务端。
- 仍然只用 Python 标准库 + PyMySQL（MySQL 8 的 caching_sha2_password 认证需要 cryptography）。

## 文件

```
server/
  server.py              服务主程序
  import_users.py        把旧 users.json 导入 MySQL（只读源文件）
  requirements.txt
  config.example.json    配置示例，复制成 config.json 再填写（config.json 已在 .gitignore）
  .env.example           docker-compose 用的环境变量示例，复制成 .env 再填写
  Dockerfile / docker-compose.yaml / .dockerignore
  tests/
    integration_test.py  后端集成测试（需要本机 MySQL/MariaDB，微信接口用 mock）
    client_e2e.js        小游戏端 <-> 后端联调（开发模式）
    sample_users.json    导入测试用的样例
```

## 配置

优先级：环境变量 > `config.json`（或 `CARDS_CONFIG` 指定的文件）> 默认值。

| 配置项 | 环境变量 | 说明 |
| --- | --- | --- |
| host / port | CARDS_HOST / CARDS_PORT | 默认 0.0.0.0:18770 |
| db_host / db_port | DB_HOST / DB_PORT | 数据库地址 |
| db_user / db_password | DB_USER / DB_PASSWORD | 数据库账号。亿速云 RDS 外网地址要用控制台「账号管理」里显示的**外网连接账号**（形如 `实例前缀:用户名`） |
| db_name | DB_NAME | 默认 joygather。账号能建库就自动建；不能建库就用已有的这个库；这个库也不存在且只有一个可用库时用那个库 |
| wx_appid / wx_secret | WX_APPID / WX_SECRET | 小游戏 AppID 和 AppSecret |
| dev_login | DEV_LOGIN | 默认 false。仅本地调试：为 true 且没配 wx_secret 时，用客户端保存的随机 devId 当身份。**生产必须为 false** |
| session_days | SESSION_DAYS | 会话有效天数，默认 30 |
| static_dir | STATIC_DIR | 可选，填网页版目录时 `/` 和 `/cards.html` 返回其中的 cards.html |

## 本地运行

```
pip install -r requirements.txt
copy config.example.json config.json   （填写数据库和 AppSecret）
python server.py
```

没配 AppSecret 时 `/api/wxlogin` 返回 503「服务端还没配置微信 AppID / AppSecret」，小游戏登录页会显示这句。
本地想先联调，可以临时设 `DEV_LOGIN=1`（不配 AppSecret），这时每个开发者工具/设备按本地随机 devId 区分账号，和真实微信号无关。

## 接口

| 接口 | 说明 |
| --- | --- |
| POST /api/wxlogin `{code}` | 微信登录。返回 `{name, points, token, isNew}`，并 Set-Cookie `taihe=token` |
| GET /api/me | 当前账号 `{name, points}`，未登录 401 |
| POST /api/settle `{delta, roundKey}` | 记分，同一 roundKey 连续提交只记一次 |
| POST /api/logout | 删除会话 |
| POST /api/register、POST /api/login | 网页版账号密码，账号也存数据库 |
| GET /api/health | 数据库连通检查 |

会话 token 可以放在：请求头 `X-Taihe-Token`、`Authorization: Bearer <token>`、或 Cookie `taihe`。数据库里只存 token 的 sha256。

## 导入旧账号

```
python import_users.py C:\code\kcode\data\users.json --dry-run
python import_users.py C:\code\kcode\data\users.json
```

只读源文件。数据库里已有的同名账号会跳过，不覆盖积分。

## 表结构

```sql
users(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  openid VARCHAR(64) NULL UNIQUE,      -- 微信 openid；开发模式为 dev:<devId>
  unionid VARCHAR(64) NULL,            -- 有开放平台绑定时才有
  username VARCHAR(64) NULL UNIQUE,    -- 网页版账号密码用户的名字
  nickname VARCHAR(64) NOT NULL,       -- 显示名，微信用户默认「玩家<id>」
  password_salt VARCHAR(64) NULL,
  password_hash VARCHAR(128) NULL,
  points INT NOT NULL DEFAULT 0,
  last_round VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATETIME, updated_at DATETIME
)
sessions(
  token_hash CHAR(64) PRIMARY KEY,     -- sha256(token)
  user_id BIGINT UNSIGNED -> users.id ON DELETE CASCADE,
  created_at DATETIME, expires_at DATETIME
)
```

## 部署到阿里云 ECS（/data/cards-game/）

1. 把 `server/` 上传到 `/data/cards-game/server/`。
2. `cp .env.example .env`，填写 DB_USER（RDS 账号）、DB_PASSWORD、WX_SECRET，确认 DEV_LOGIN=0。
3. RDS 白名单加上 ECS；ECS 和 RDS 在同一地域时优先用 RDS **内网地址**。
4. `docker compose up -d --build`，或 `pip install -r requirements.txt && python server.py`（建议用 systemd 守护）。
5. 小游戏正式版只能请求 https 且域名要在「request 合法域名」里：用 nginx 给已备案域名配 HTTPS 反向代理到 127.0.0.1:18770，再改小游戏 `js/config.js` 的 API_BASE。
6. 服务器要能访问外网 `https://api.weixin.qq.com`。
