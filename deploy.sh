#!/bin/sh
# One-line deploy: curl -fsSL https://raw.githubusercontent.com/ljy2231/QQ-web-chat/main/deploy.sh | sh
set -eu
: "${QQWC_DIR:=$PWD/qqwebchat}"
: "${QQWC_VERSION:=2.0.1}"
if [ -e "$QQWC_DIR" ]; then
  echo "目录已存在：$QQWC_DIR" >&2
  echo "如需升级或重启，请进入该目录执行 sh install.sh" >&2
  exit 1
fi
command -v curl >/dev/null 2>&1 || { echo '需要 curl' >&2; exit 2; }
command -v docker >/dev/null 2>&1 || { echo '需要 Docker' >&2; exit 2; }
mkdir -p "$QQWC_DIR"
url="https://github.com/ljy2231/QQ-web-chat/archive/refs/tags/v${QQWC_VERSION}.tar.gz"
echo "下载 QQWebchat ${QQWC_VERSION} 到 $QQWC_DIR"
curl -fsSL "$url" | tar xz -C "$QQWC_DIR" --strip-components=1
cd "$QQWC_DIR"
exec sh install.sh
