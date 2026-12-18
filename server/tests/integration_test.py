# 后端集成测试：临时 MariaDB/MySQL + mock 微信 jscode2session。
# 用法：python3 tests/integration_test.py
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER_DIR = os.path.dirname(HERE)
sys.path.insert(0, SERVER_DIR)

DB_HOST = os.environ.get('TEST_DB_HOST', '127.0.0.1')
DB_USER = os.environ.get('TEST_DB_USER', 'cardstest')
DB_PASS = os.environ.get('TEST_DB_PASS', 'testpw')
LIMITED_USER = os.environ.get('TEST_LIMITED_USER', 'limited')
LIMITED_PASS = os.environ.get('TEST_LIMITED_PASS', 'limpw')

results = []


def check(cond, label):
    results.append((bool(cond), label))
    print(('PASS ' if cond else 'FAIL ') + label, flush=True)


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    p = s.getsockname()[1]
    s.close()
    return p


# ---------------- mock 微信 ----------------
WX_CODES = {
    'code_alice_1': {'openid': 'oAlice0001', 'session_key': 'sk', 'unionid': 'uAlice'},
    'code_alice_2': {'openid': 'oAlice0001', 'session_key': 'sk2'},
    'code_bob_1': {'openid': 'oBob0002', 'session_key': 'sk'},
}
wx_calls = []


class WxMock(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        from urllib.parse import urlparse, parse_qs
        q = parse_qs(urlparse(self.path).query)
        wx_calls.append({k: v[0] for k, v in q.items()})
        code = q.get('js_code', [''])[0]
        if q.get('secret', [''])[0] != 'mocksecret':
            body = {'errcode': 40125, 'errmsg': 'invalid appsecret'}
        elif code in WX_CODES:
            body = WX_CODES[code]
        else:
            body = {'errcode': 40029, 'errmsg': 'invalid code'}
        data = json.dumps(body).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def http(method, url, body=None, headers=None):
    data = None if body is None and method == 'GET' else json.dumps(body or {}).encode()
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode() or '{}'), r.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or '{}'), e.headers


class Server:
    def __init__(self, env):
        self.env = env
        self.port = int(env['CARDS_PORT'])
        self.proc = None

    def start(self):
        self.proc = subprocess.Popen([sys.executable, os.path.join(SERVER_DIR, 'server.py')], env=self.env,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        base = 'http://127.0.0.1:%d' % self.port
        for _ in range(100):
            if self.proc.poll() is not None:
                raise RuntimeError('server exited: ' + self.proc.stdout.read())
            try:
                s, _, _ = http('GET', base + '/api/health')
                if s == 200:
                    return
            except Exception:
                pass
            time.sleep(0.1)
        raise RuntimeError('server did not start')

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()


def base_env(port, dbname, wx_url, **extra):
    env = dict(os.environ)
    env.update({
        'CARDS_CONFIG': os.path.join(tempfile.gettempdir(), 'no-such-config-cb9.json'),
        'CARDS_HOST': '127.0.0.1',
        'CARDS_PORT': str(port),
        'DB_HOST': DB_HOST,
        'DB_PORT': '3306',
        'DB_USER': DB_USER,
        'DB_PASSWORD': DB_PASS,
        'DB_NAME': dbname,
        'WX_APPID': 'wxmockappid',
        'WX_SECRET': 'mocksecret',
        'DEV_LOGIN': '0',
        'WX_JSCODE2SESSION_URL': wx_url,
    })
    env.update({k: str(v) for k, v in extra.items()})
    return env


def main():
    import pymysql
    wx_port = free_port()
    wx = ThreadingHTTPServer(('127.0.0.1', wx_port), WxMock)
    threading.Thread(target=wx.serve_forever, daemon=True).start()
    wx_url = 'http://127.0.0.1:%d/sns/jscode2session' % wx_port

    admin = pymysql.connect(host=DB_HOST, user=DB_USER, password=DB_PASS, autocommit=True)
    with admin.cursor() as c:
        c.execute('DROP DATABASE IF EXISTS joygather_test')
        c.execute('DROP DATABASE IF EXISTS joygather_nosecret')
    admin.close()

    port = free_port()
    env = base_env(port, 'joygather_test', wx_url)
    srv = Server(env)
    srv.start()
    base = 'http://127.0.0.1:%d' % port

    admin = pymysql.connect(host=DB_HOST, user=DB_USER, password=DB_PASS, database='joygather_test', autocommit=True)
    with admin.cursor() as c:
        c.execute('SHOW TABLES')
        tables = sorted(r[0] for r in c.fetchall())
    check(tables == ['sessions', 'users'], '自动建库 joygather_test 并建表 users/sessions: %s' % tables)
    with admin.cursor() as c:
        c.execute('SHOW COLUMNS FROM users')
        cols = [r[0] for r in c.fetchall()]
    check(all(x in cols for x in ['id', 'openid', 'unionid', 'nickname', 'points', 'last_round', 'created_at', 'updated_at']),
          'users 表字段: %s' % cols)

    # 新用户
    s, a1, h = http('POST', base + '/api/wxlogin', {'code': 'code_alice_1'})
    check(s == 200 and a1.get('isNew') is True and a1.get('token') and a1['name'].startswith('玩家'),
          'wxlogin 新用户 alice: %s %s' % (s, {k: v for k, v in a1.items() if k != 'token'}))
    check('taihe=' in (h.get('Set-Cookie') or ''), 'wxlogin 下发 cookie taihe')
    check(wx_calls and wx_calls[-1].get('appid') == 'wxmockappid' and wx_calls[-1].get('js_code') == 'code_alice_1',
          '服务端用 AppID+AppSecret 调 jscode2session')

    s, b1, _ = http('POST', base + '/api/wxlogin', {'code': 'code_bob_1'})
    check(s == 200 and b1.get('isNew') is True and b1['name'] != a1['name'], 'wxlogin 另一个微信号 bob 是另一个账号: %s' % b1.get('name'))

    # 老用户
    s, a2, _ = http('POST', base + '/api/wxlogin', {'code': 'code_alice_2'})
    check(s == 200 and a2.get('isNew') is False and a2['name'] == a1['name'], 'wxlogin 老用户 alice 回到同一账号 %s' % a2.get('name'))
    with admin.cursor() as c:
        c.execute('SELECT COUNT(*) FROM users')
        n = c.fetchone()[0]
        c.execute('SELECT unionid FROM users WHERE openid=%s', ('oAlice0001',))
        u = c.fetchone()[0]
    check(n == 2, '数据库里只有 2 个微信用户 (实际 %d)' % n)
    check(u == 'uAlice', 'unionid 已保存')

    tok = a2['token']
    s, me, _ = http('GET', base + '/api/me', headers={'X-Taihe-Token': tok})
    check(s == 200 and me['name'] == a1['name'] and me['points'] == 0, '/api/me 用请求头 X-Taihe-Token: %s' % me)
    s, me, _ = http('GET', base + '/api/me', headers={'Authorization': 'Bearer ' + tok})
    check(s == 200 and me['name'] == a1['name'], '/api/me 用 Authorization: Bearer')
    s, me, _ = http('GET', base + '/api/me', headers={'Cookie': 'foo=1; taihe=' + tok})
    check(s == 200 and me['name'] == a1['name'], '/api/me 用 Cookie taihe')
    s, me, _ = http('GET', base + '/api/me')
    check(s == 401, '/api/me 未登录返回 401')
    s, me, _ = http('GET', base + '/api/me', headers={'X-Taihe-Token': 'deadbeef'})
    check(s == 401, '/api/me 伪造 token 返回 401')

    # settle
    hd = {'X-Taihe-Token': tok}
    s, r, _ = http('POST', base + '/api/settle', {'delta': 5, 'roundKey': 'r1'}, hd)
    check(s == 200 and r['points'] == 5, 'settle +5 -> %s' % r)
    s, r, _ = http('POST', base + '/api/settle', {'delta': 5, 'roundKey': 'r1'}, hd)
    check(s == 200 and r['points'] == 5, 'settle 同一 roundKey 不重复计分 -> %s' % r)
    s, r, _ = http('POST', base + '/api/settle', {'delta': -2, 'roundKey': 'r2'}, hd)
    check(s == 200 and r['points'] == 3, 'settle -2 -> %s' % r)
    s, r, _ = http('POST', base + '/api/settle', {'delta': 20000, 'roundKey': 'r3'}, hd)
    check(s == 400, 'settle 超出范围 400')
    s, r, _ = http('POST', base + '/api/settle', {'delta': 1}, {})
    check(s == 401, 'settle 未登录 401')
    s, r, _ = http('POST', base + '/api/settle', {'delta': 7, 'roundKey': 'b1'}, {'X-Taihe-Token': b1['token']})
    check(s == 200 and r['points'] == 7, 'bob settle +7 -> %s' % r)

    # 错误 code
    s, r, _ = http('POST', base + '/api/wxlogin', {'code': 'bad'})
    check(s == 401 and '无效' in r.get('error', ''), '无效 code 返回 401: %s' % r)
    s, r, _ = http('POST', base + '/api/wxlogin', {})
    check(s == 400, '缺少 code 返回 400')
    s, r, _ = http('POST', base + '/api/wxlogin', {'openid': 'oAlice0001', 'devId': 'hacker123'})
    check(s == 400, '客户端直接传 openid 不能登录: %s %s' % (s, r))

    # 账号密码（网页版保留）
    s, r, h = http('POST', base + '/api/register', {'name': '网页用户', 'password': 'abcd'})
    check(s == 200 and r['name'] == '网页用户' and r.get('token'), 'register 存数据库: %s' % s)
    web_tok = r.get('token')
    s, r, _ = http('POST', base + '/api/register', {'name': '网页用户', 'password': 'abcd'})
    check(s == 400, '重复注册 400')
    s, r, _ = http('POST', base + '/api/login', {'name': '网页用户', 'password': 'wrong'})
    check(s == 400, '密码错误 400')
    s, r, _ = http('POST', base + '/api/login', {'name': '网页用户', 'password': 'abcd'})
    check(s == 200 and r['name'] == '网页用户', 'login 成功')

    # 重启后会话仍有效
    srv.stop()
    srv.start()
    s, me, _ = http('GET', base + '/api/me', headers=hd)
    check(s == 200 and me['name'] == a1['name'] and me['points'] == 3, '服务重启后会话仍有效，积分保留: %s' % me)
    s, me, _ = http('GET', base + '/api/me', headers={'X-Taihe-Token': web_tok})
    check(s == 200, '重启后网页账号会话仍有效')
    s, a3, _ = http('POST', base + '/api/wxlogin', {'code': 'code_alice_1'})
    check(s == 200 and a3['name'] == a1['name'] and a3['points'] == 3 and a3['isNew'] is False,
          '重启后 alice 微信登录仍是同一账号、积分 %s' % a3.get('points'))

    # 导入 users.json（用临时副本，不碰真实文件）
    tmpd = tempfile.mkdtemp()
    src = os.path.join(tmpd, 'users.json')
    shutil.copy(os.path.join(HERE, 'sample_users.json'), src)
    before = open(src, 'rb').read()
    ienv = dict(env)
    p = subprocess.run([sys.executable, os.path.join(SERVER_DIR, 'import_users.py'), src], env=ienv, capture_output=True, text=True)
    check(p.returncode == 0 and open(src, 'rb').read() == before, 'import_users.py 导入成功且源文件未改: %s' % p.stdout.strip().replace('\n', ' | '))
    s, r, _ = http('POST', base + '/api/login', {'name': 'admin', 'password': 'admin123'})
    check(s == 200 and r['points'] == 57, '导入的 admin 能用原密码登录，积分 57: %s %s' % (s, r))
    p = subprocess.run([sys.executable, os.path.join(SERVER_DIR, 'import_users.py'), src], env=ienv, capture_output=True, text=True)
    check(p.returncode == 0 and '跳过' in p.stdout, '重复导入会跳过已有账号')

    # 退出
    s, r, h = http('POST', base + '/api/logout', {}, hd)
    check(s == 200 and 'Max-Age=0' in (h.get('Set-Cookie') or ''), 'logout 成功并清 cookie')
    s, me, _ = http('GET', base + '/api/me', headers=hd)
    check(s == 401, 'logout 后旧 token 失效')
    s, a4, _ = http('POST', base + '/api/wxlogin', {'code': 'code_alice_2'})
    check(s == 200 and a4['name'] == a1['name'] and a4['points'] == 3, '退出后再微信登录还是同一账号')
    srv.stop()

    # 没有 AppSecret、开发模式关闭：拒绝
    port2 = free_port()
    env2 = base_env(port2, 'joygather_nosecret', wx_url, WX_SECRET='', DEV_LOGIN='0')
    srv2 = Server(env2)
    srv2.start()
    base2 = 'http://127.0.0.1:%d' % port2
    s, r, _ = http('POST', base2 + '/api/wxlogin', {'code': 'x', 'devId': 'devid0001'})
    check(s == 503 and 'AppSecret' in r.get('error', ''), '没配 AppSecret 且开发模式关闭时拒绝登录: %s %s' % (s, r))
    srv2.stop()

    # 开发模式打开
    env3 = base_env(port2, 'joygather_nosecret', wx_url, WX_SECRET='', DEV_LOGIN='1')
    srv3 = Server(env3)
    srv3.start()
    s, d1, _ = http('POST', base2 + '/api/wxlogin', {'code': 'x', 'devId': 'devid0001'})
    s2, d2, _ = http('POST', base2 + '/api/wxlogin', {'code': 'y', 'devId': 'devid0001'})
    s3, d3, _ = http('POST', base2 + '/api/wxlogin', {'code': 'y', 'devId': 'devid0002'})
    check(s == 200 and d1.get('isNew') is True and s2 == 200 and d2['name'] == d1['name'] and d3['name'] != d1['name'],
          '开发模式：同一 devId 同一账号，不同 devId 不同账号')
    srv3.stop()
    # 开发模式打开但配置了 AppSecret：devId 不起作用
    env4 = base_env(port2, 'joygather_nosecret', wx_url, WX_SECRET='mocksecret', DEV_LOGIN='1')
    srv4 = Server(env4)
    srv4.start()
    s, r, _ = http('POST', base2 + '/api/wxlogin', {'devId': 'devid0001'})
    check(s == 400, '配置了 AppSecret 时开发模式无效，必须走微信 code: %s' % s)
    srv4.stop()

    # 没有建库权限的账号：用已有库
    admin = pymysql.connect(host=DB_HOST, user=DB_USER, password=DB_PASS, autocommit=True)
    with admin.cursor() as c:
        c.execute('DROP TABLE IF EXISTS limited_db.sessions')
        c.execute('DROP TABLE IF EXISTS limited_db.users')
    admin.close()
    port3 = free_port()
    env5 = base_env(port3, 'joygather', wx_url, DB_USER=LIMITED_USER, DB_PASSWORD=LIMITED_PASS)
    srv5 = Server(env5)
    try:
        srv5.start()
        lim = pymysql.connect(host=DB_HOST, user=LIMITED_USER, password=LIMITED_PASS, database='limited_db')
        with lim.cursor() as c:
            c.execute('SHOW TABLES')
            t = sorted(r[0] for r in c.fetchall())
        lim.close()
        s, r, _ = http('POST', 'http://127.0.0.1:%d/api/wxlogin' % port3, {'code': 'code_bob_1'})
        check(t == ['sessions', 'users'] and s == 200, '无建库权限时在唯一可用的已有库 limited_db 里建表: %s' % t)
    except Exception as e:
        check(False, '无建库权限场景失败: %s' % e)
    srv5.stop()
    wx.shutdown()

    admin = pymysql.connect(host=DB_HOST, user=DB_USER, password=DB_PASS, database='joygather_test', autocommit=True)
    with admin.cursor() as c:
        c.execute('SELECT token_hash FROM sessions LIMIT 1')
        row = c.fetchone()
    admin.close()
    check(row is None or (len(row[0]) == 64 and row[0] != tok), 'sessions 表只存 token 的 sha256，不存明文')

    failed = [l for ok, l in results if not ok]
    print('\n%d/%d passed' % (len(results) - len(failed), len(results)))
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
