# 玩聚拾趣 JoyGather 账号服务（MySQL 版）
# 基于 C:\code\kcode\server.py 改写：账号、积分、lastRound、登录会话都存 MySQL，
# 新增微信登录 POST /api/wxlogin。原 kcode 目录不做任何修改。
import datetime
import hashlib
import json
import os
import re
import secrets
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import pymysql
from pymysql.cursors import DictCursor

ROOT = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.environ.get('CARDS_CONFIG') or os.path.join(ROOT, 'config.json')

DEFAULTS = {
    'host': '0.0.0.0',
    'port': 18770,
    'db_host': '127.0.0.1',
    'db_port': 3306,
    'db_user': '',
    'db_password': '',
    'db_name': 'joygather',
    'wx_appid': '',
    'wx_secret': '',
    'dev_login': False,
    'session_days': 30,
    'static_dir': '',
}

ENV_MAP = {
    'host': 'CARDS_HOST',
    'port': 'CARDS_PORT',
    'db_host': 'DB_HOST',
    'db_port': 'DB_PORT',
    'db_user': 'DB_USER',
    'db_password': 'DB_PASSWORD',
    'db_name': 'DB_NAME',
    'wx_appid': 'WX_APPID',
    'wx_secret': 'WX_SECRET',
    'dev_login': 'DEV_LOGIN',
    'session_days': 'SESSION_DAYS',
    'static_dir': 'STATIC_DIR',
}

WX_SESSION_URL = os.environ.get('WX_JSCODE2SESSION_URL') or 'https://api.weixin.qq.com/sns/jscode2session'

cfg = dict(DEFAULTS)
db_name_in_use = ''


def _truthy(v):
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ('1', 'true', 'yes', 'on')


def load_config():
    global cfg
    cfg = dict(DEFAULTS)
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, 'r', encoding='utf-8') as fh:
            data = json.load(fh)
        for key in DEFAULTS:
            if key in data and data[key] is not None:
                cfg[key] = data[key]
    for key, env in ENV_MAP.items():
        if env in os.environ and os.environ[env] != '':
            cfg[key] = os.environ[env]
    cfg['port'] = int(cfg['port'])
    cfg['db_port'] = int(cfg['db_port'])
    cfg['session_days'] = max(1, int(cfg['session_days']))
    cfg['dev_login'] = _truthy(cfg['dev_login'])
    if not re.match(r'^[A-Za-z0-9_]{1,64}$', str(cfg['db_name'])):
        raise SystemExit('db_name 只能用字母、数字、下划线')


def connect(database=None):
    return pymysql.connect(
        host=cfg['db_host'],
        port=cfg['db_port'],
        user=cfg['db_user'],
        password=cfg['db_password'],
        database=database,
        charset='utf8mb4',
        autocommit=False,
        cursorclass=DictCursor,
        connect_timeout=8,
        read_timeout=20,
        write_timeout=20,
    )


def db():
    return connect(db_name_in_use)


SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      openid VARCHAR(64) NULL,
      unionid VARCHAR(64) NULL,
      username VARCHAR(64) NULL,
      nickname VARCHAR(64) NOT NULL DEFAULT '',
      password_salt VARCHAR(64) NULL,
      password_hash VARCHAR(128) NULL,
      points INT NOT NULL DEFAULT 0,
      last_round VARCHAR(80) NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uk_users_openid (openid),
      UNIQUE KEY uk_users_username (username),
      KEY idx_users_unionid (unionid)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
    """
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash CHAR(64) NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      PRIMARY KEY (token_hash),
      KEY idx_sessions_user (user_id),
      KEY idx_sessions_expires (expires_at),
      CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """,
]


def ensure_schema():
    """能建库就建 db_name；不能建库就用已存在的 db_name；db_name 也不存在时，若只有一个可用的库就用它。"""
    global db_name_in_use
    wanted = cfg['db_name']
    conn = connect(None)
    try:
        with conn.cursor() as cur:
            try:
                cur.execute('CREATE DATABASE IF NOT EXISTS ' + wanted + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
                conn.commit()
            except pymysql.MySQLError as e:
                conn.rollback()
                print('没有建库权限或建库失败（%s），改用已有的库' % (e.args[0] if e.args else e), flush=True)
            cur.execute('SHOW DATABASES')
            names = [list(r.values())[0] for r in cur.fetchall()]
    finally:
        conn.close()
    if wanted in names:
        db_name_in_use = wanted
    else:
        usable = [n for n in names if n not in ('information_schema', 'mysql', 'performance_schema', 'sys')]
        if len(usable) == 1:
            db_name_in_use = usable[0]
            print('库 %s 不存在，改用唯一可用的库 %s' % (wanted, usable[0]), flush=True)
        else:
            raise SystemExit('库 %s 不存在且当前账号不能建库，请把 db_name 设成已有的库（可用：%s）' % (wanted, ', '.join(usable) or '无'))
    conn = db()
    try:
        with conn.cursor() as cur:
            for sql in SCHEMA:
                cur.execute(sql)
        conn.commit()
    finally:
        conn.close()
    print('数据库已就绪：%s:%s/%s' % (cfg['db_host'], cfg['db_port'], db_name_in_use), flush=True)


def utcnow():
    return datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)


def token_hash(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def new_session(cur, user_id):
    token = secrets.token_hex(24)
    expires = utcnow() + datetime.timedelta(days=cfg['session_days'])
    cur.execute('DELETE FROM sessions WHERE expires_at < %s', (utcnow(),))
    cur.execute('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, %s)',
                (token_hash(token), user_id, expires))
    return token


def valid_name(name):
    if not isinstance(name, str):
        return False
    name = name.strip()
    if len(name) < 2 or len(name) > 12:
        return False
    return not any(ord(ch) < 32 or ch in '<>&' for ch in name)


def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), bytes.fromhex(salt), 120000)
    return salt, digest.hex()


def public_user(row, token=None):
    out = {'name': row['nickname'] or row.get('username') or ('玩家%d' % row['id']), 'points': int(row['points'] or 0)}
    if token:
        out['token'] = token
    return out


class WxError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def wx_code_to_openid(code):
    if not cfg['wx_appid'] or not cfg['wx_secret']:
        raise WxError(503, '服务端还没配置微信 AppID / AppSecret')
    query = urllib.parse.urlencode({
        'appid': cfg['wx_appid'],
        'secret': cfg['wx_secret'],
        'js_code': code,
        'grant_type': 'authorization_code',
    })
    try:
        with urllib.request.urlopen(WX_SESSION_URL + '?' + query, timeout=8) as resp:
            data = json.loads(resp.read().decode('utf-8') or '{}')
    except (urllib.error.URLError, OSError, ValueError):
        raise WxError(502, '连不上微信登录服务，请稍后再试')
    if data.get('errcode'):
        code_num = int(data.get('errcode') or 0)
        if code_num in (40029, 40163):
            raise WxError(401, '微信登录码无效或已使用，请重试')
        if code_num in (40013, 40125, 41004, 40164):
            raise WxError(503, '服务端微信 AppID / AppSecret 配置不对')
        if code_num == 45011:
            raise WxError(429, '登录太频繁，请稍后再试')
        raise WxError(502, '微信登录失败（%d）' % code_num)
    openid = data.get('openid')
    if not openid:
        raise WxError(502, '微信没有返回 openid')
    return str(openid)[:64], (str(data['unionid'])[:64] if data.get('unionid') else None)


DEV_ID_RE = re.compile(r'^[A-Za-z0-9_-]{4,56}$')


def dev_openid(data):
    """仅本地开发：dev_login 打开且没配 AppSecret 时，用客户端保存的随机 devId 当身份。生产必须关闭。"""
    if not cfg['dev_login'] or cfg['wx_secret']:
        return None
    dev_id = str(data.get('devId', '') or '')
    if not DEV_ID_RE.match(dev_id):
        raise WxError(400, '开发模式登录缺少 devId')
    return 'dev:' + dev_id


def read_json(handler):
    length = int(handler.headers.get('Content-Length', '0') or 0)
    if length < 0 or length > 4096:
        raise ValueError('请求太大')
    raw = handler.rfile.read(length) if length else b'{}'
    data = json.loads(raw.decode('utf-8') or '{}')
    if not isinstance(data, dict):
        raise ValueError('请求格式不对')
    return data


def request_token(handler):
    auth = handler.headers.get('Authorization', '') or ''
    if auth[:7].lower() == 'bearer ' and auth[7:].strip():
        return auth[7:].strip()
    header_token = (handler.headers.get('X-Taihe-Token', '') or '').strip()
    if header_token:
        return header_token
    raw = handler.headers.get('Cookie', '') or ''
    for part in raw.split(';'):
        part = part.strip()
        if part.startswith('taihe='):
            return part[6:]
    return ''


def find_session_user(cur, token):
    if not token or len(token) > 128:
        return None
    cur.execute(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id '
        'WHERE s.token_hash = %s AND s.expires_at > %s',
        (token_hash(token), utcnow()))
    return cur.fetchone()


class Handler(BaseHTTPRequestHandler):
    server_version = 'JoyGather/2'

    def log_message(self, fmt, *args):
        print('[%s] %s' % (self.log_date_time_string(), fmt % args), flush=True)

    def send_json(self, code, payload, cookie=None, clear_cookie=False):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        max_age = cfg['session_days'] * 86400
        if cookie:
            self.send_header('Set-Cookie', 'taihe=%s; HttpOnly; Path=/; SameSite=Lax; Max-Age=%d' % (cookie, max_age))
        if clear_cookie:
            self.send_header('Set-Cookie', 'taihe=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0')
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        with open(path, 'rb') as fh:
            body = fh.read()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def run_db(self, fn):
        conn = None
        try:
            conn = db()
            with conn.cursor() as cur:
                fn(conn, cur)
        except pymysql.MySQLError as e:
            if conn:
                try:
                    conn.rollback()
                except Exception:
                    pass
            print('数据库错误：%r' % (e,), flush=True)
            self.send_json(503, {'error': '数据库暂时不可用，请稍后再试'})
        finally:
            if conn:
                conn.close()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/api/me':
            self.run_db(self.handle_me)
            return
        if path == '/api/health':
            def check(conn, cur):
                cur.execute('SELECT 1')
                self.send_json(200, {'ok': True})
            self.run_db(check)
            return
        static_dir = cfg.get('static_dir') or ''
        if static_dir and path in ('/', '/cards.html'):
            page = os.path.join(static_dir, 'cards.html')
            if os.path.exists(page):
                self.send_file(page)
                return
        self.send_json(404, {'error': '没有这个页面'})

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            data = read_json(self)
        except (ValueError, json.JSONDecodeError):
            self.send_json(400, {'error': '请求格式不对'})
            return
        routes = {
            '/api/nickname': self.handle_nickname,
            '/api/wxlogin': self.handle_wxlogin,
            '/api/register': self.handle_register,
            '/api/login': self.handle_login,
            '/api/logout': self.handle_logout,
            '/api/settle': self.handle_settle,
        }
        fn = routes.get(path)
        if not fn:
            self.send_json(404, {'error': '没有这个接口'})
            return
        self.run_db(lambda conn, cur: fn(conn, cur, data))

    def handle_me(self, conn, cur):
        row = find_session_user(cur, request_token(self))
        if not row:
            self.send_json(401, {'error': '还没登录'})
            return
        self.send_json(200, public_user(row))

    def login_wx_user(self, conn, cur, openid, unionid):
        cur.execute('SELECT * FROM users WHERE openid = %s FOR UPDATE', (openid,))
        row = cur.fetchone()
        is_new = False
        if not row:
            try:
                cur.execute('INSERT INTO users (openid, unionid, nickname) VALUES (%s, %s, %s)', (openid, unionid, ''))
                uid = cur.lastrowid
                cur.execute('UPDATE users SET nickname = %s WHERE id = %s', ('玩家%d' % uid, uid))
                is_new = True
            except pymysql.err.IntegrityError:
                conn.rollback()
            cur.execute('SELECT * FROM users WHERE openid = %s FOR UPDATE', (openid,))
            row = cur.fetchone()
        elif unionid and row.get('unionid') != unionid:
            cur.execute('UPDATE users SET unionid = %s WHERE id = %s', (unionid, row['id']))
        token = new_session(cur, row['id'])
        conn.commit()
        payload = public_user(row, token)
        payload['isNew'] = is_new
        self.send_json(200, payload, cookie=token)

    def handle_wxlogin(self, conn, cur, data):
        code = str(data.get('code', '') or '')
        try:
            dev = dev_openid(data)
            if dev:
                openid, unionid = dev, None
            else:
                if not code or len(code) > 256:
                    self.send_json(400, {'error': '缺少微信登录码'})
                    return
                openid, unionid = wx_code_to_openid(code)
        except WxError as e:
            self.send_json(e.status, {'error': e.message})
            return
        self.login_wx_user(conn, cur, openid, unionid)

    def handle_register(self, conn, cur, data):
        name = str(data.get('name', '')).strip()
        password = str(data.get('password', ''))
        if not valid_name(name):
            self.send_json(400, {'error': '名字用 2 到 12 个字'})
            return
        if len(password) < 4 or len(password) > 32:
            self.send_json(400, {'error': '密码至少 4 位'})
            return
        salt, digest = hash_password(password)
        try:
            cur.execute(
                'INSERT INTO users (username, nickname, password_salt, password_hash) VALUES (%s, %s, %s, %s)',
                (name, name, salt, digest))
        except pymysql.err.IntegrityError:
            conn.rollback()
            self.send_json(400, {'error': '这个名字已经注册过了'})
            return
        uid = cur.lastrowid
        token = new_session(cur, uid)
        conn.commit()
        cur.execute('SELECT * FROM users WHERE id = %s', (uid,))
        self.send_json(200, public_user(cur.fetchone(), token), cookie=token)

    def handle_login(self, conn, cur, data):
        name = str(data.get('name', '')).strip()
        password = str(data.get('password', ''))
        cur.execute('SELECT * FROM users WHERE username = %s', (name,))
        row = cur.fetchone()
        if not row or not row.get('password_salt') or not row.get('password_hash'):
            self.send_json(400, {'error': '名字或密码不对'})
            return
        _, digest = hash_password(password, row['password_salt'])
        if not secrets.compare_digest(digest, row['password_hash']):
            self.send_json(400, {'error': '名字或密码不对'})
            return
        token = new_session(cur, row['id'])
        conn.commit()
        self.send_json(200, public_user(row, token), cookie=token)

    def handle_nickname(self, conn, cur, data):
        row = find_session_user(cur, request_token(self))
        if not row:
            self.send_json(401, {'error': '还没登录'})
            return
        name = data.get('name', '')
        if not isinstance(name, str):
            name = ''
        name = ''.join(ch for ch in name.strip() if ord(ch) >= 32 and ch not in '<>&')
        source = str(data.get('source', '') or '')
        if source == 'wechat':
            # 微信昵称长度不受 2 到 12 个字限制，过长截断；拿不到时保留原来的名字
            name = name[:16]
            if not name or name == '微信用户':
                self.send_json(200, public_user(row))
                return
        elif not valid_name(name):
            self.send_json(400, {'error': '名字用 2 到 12 个字'})
            return
        cur.execute('UPDATE users SET nickname = %s WHERE id = %s', (name, row['id']))
        conn.commit()
        cur.execute('SELECT * FROM users WHERE id = %s', (row['id'],))
        self.send_json(200, public_user(cur.fetchone()))

    def handle_logout(self, conn, cur, data):
        token = request_token(self)
        if token:
            cur.execute('DELETE FROM sessions WHERE token_hash = %s', (token_hash(token),))
            conn.commit()
        self.send_json(200, {'ok': True}, clear_cookie=True)

    def handle_settle(self, conn, cur, data):
        token = request_token(self)
        row = find_session_user(cur, token)
        if not row:
            self.send_json(401, {'error': '还没登录'})
            return
        try:
            delta = int(data.get('delta', 0))
        except (TypeError, ValueError):
            self.send_json(400, {'error': '分数不对'})
            return
        if abs(delta) > 10000:
            self.send_json(400, {'error': '分数超出范围'})
            return
        round_key = str(data.get('roundKey', '') or '')[:80]
        cur.execute('SELECT * FROM users WHERE id = %s FOR UPDATE', (row['id'],))
        record = cur.fetchone()
        if round_key and record.get('last_round') == round_key:
            conn.commit()
            self.send_json(200, public_user(record))
            return
        points = int(record.get('points') or 0) + delta
        if round_key:
            cur.execute('UPDATE users SET points = %s, last_round = %s WHERE id = %s', (points, round_key, record['id']))
        else:
            cur.execute('UPDATE users SET points = %s WHERE id = %s', (points, record['id']))
        conn.commit()
        record['points'] = points
        self.send_json(200, public_user(record))


def lan_ips():
    found = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith('127.') and ip not in found:
                found.append(ip)
    except OSError:
        pass
    return found


def main():
    load_config()
    if not cfg['db_user']:
        raise SystemExit('没有配置数据库账号：请复制 config.example.json 为 config.json 并填写，或设置 DB_USER 等环境变量')
    ensure_schema()
    if cfg['wx_secret']:
        print('微信登录：已配置 AppSecret', flush=True)
    elif cfg['dev_login']:
        print('警告：微信登录处于【开发模式】，仅限本地调试，生产环境必须关闭 dev_login 并配置 WX_SECRET', flush=True)
    else:
        print('提示：还没配置 WX_SECRET，/api/wxlogin 会返回“服务端还没配置微信 AppID / AppSecret”', flush=True)
    httpd = ThreadingHTTPServer((cfg['host'], cfg['port']), Handler)
    print('玩聚拾趣账号服务已开，端口 %d' % cfg['port'], flush=True)
    for ip in lan_ips():
        print('局域网地址 http://%s:%d/api/health' % (ip, cfg['port']), flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    sys.exit(main())
