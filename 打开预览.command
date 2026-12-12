#!/bin/bash
# 深渊下潜 · 本地预览启动器
# 双击运行：自动起一个本地 HTTP 服务并打开浏览器。
# 关掉这个终端窗口即停止预览，不会在系统里留下常驻进程。

set -u
cd "$(dirname "$0")" || exit 1

# 找一个没人占用的端口
PORT=8800
while lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do
  PORT=$((PORT + 1))
  if [ "$PORT" -gt 8899 ]; then
    echo "8800-8899 都被占用了，先关掉一些再说。"
    read -r -p "按回车退出"
    exit 1
  fi
done

# 挑一个可用的 python3
PY=""
for c in \
  /Users/zxy/.workbuddy/binaries/python/versions/3.13.12/bin/python3 \
  /opt/homebrew/bin/python3 \
  /usr/local/bin/python3 \
  /usr/bin/python3 ; do
  if [ -x "$c" ]; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  if command -v python3 >/dev/null 2>&1; then
    PY="$(command -v python3)"
  else
    echo "没找到 python3，装一个或者改用微信开发者工具打开也可以。"
    read -r -p "按回车退出"
    exit 1
  fi
fi

URL="http://127.0.0.1:$PORT/"

cat <<EOF
────────────────────────────────────────────
  深渊下潜 · 本地预览
  地址：$URL
  保持这个窗口开着；关掉它就会停止预览。
────────────────────────────────────────────

EOF

# 服务起来后自动开浏览器
( sleep 1.2; open "$URL" ) &

exec "$PY" -m http.server "$PORT" --bind 127.0.0.1
