FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py import_users.py ./
# 数据库、微信 AppSecret 等配置通过环境变量或挂载的 config.json 提供，不打包进镜像

EXPOSE 18770

CMD ["python", "server.py"]
