# 把旧版 data/users.json（账号密码用户）导入 MySQL。
# 只读源文件，不会修改它。已存在的同名账号默认跳过，不覆盖数据库里的积分。
# 用法：
#   python import_users.py C:\code\kcode\data\users.json            # 导入
#   python import_users.py C:\code\kcode\data\users.json --dry-run  # 只看会导入什么
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description='导入 users.json 到 MySQL（只读源文件）')
    ap.add_argument('source', help='users.json 路径')
    ap.add_argument('--dry-run', action='store_true', help='只打印，不写数据库')
    args = ap.parse_args()

    with open(args.source, 'r', encoding='utf-8') as fh:
        users = json.load(fh)
    if not isinstance(users, dict):
        raise SystemExit('users.json 格式不对')

    server.load_config()
    if not server.cfg['db_user']:
        raise SystemExit('没有配置数据库账号')
    server.ensure_schema()

    conn = server.db()
    added = skipped = 0
    try:
        with conn.cursor() as cur:
            for name, rec in users.items():
                name = str(name).strip()
                if not name or not isinstance(rec, dict):
                    continue
                cur.execute('SELECT id FROM users WHERE username = %s', (name,))
                if cur.fetchone():
                    print('跳过（数据库已有）：%s' % name)
                    skipped += 1
                    continue
                points = int(rec.get('points', 0) or 0)
                last_round = str(rec.get('lastRound', '') or '')[:80]
                print('%s导入：%s 积分 %d' % ('[dry-run] ' if args.dry_run else '', name, points))
                if not args.dry_run:
                    cur.execute(
                        'INSERT INTO users (username, nickname, password_salt, password_hash, points, last_round) '
                        'VALUES (%s, %s, %s, %s, %s, %s)',
                        (name, name, rec.get('salt'), rec.get('hash'), points, last_round))
                added += 1
        if args.dry_run:
            conn.rollback()
        else:
            conn.commit()
    finally:
        conn.close()
    print('完成：%s %d 个，跳过 %d 个' % ('将导入' if args.dry_run else '导入', added, skipped))


if __name__ == '__main__':
    main()
