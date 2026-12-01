#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${QQWC_PORT:=4500}" "${QQWC_BIND:=0.0.0.0}" "${QQWC_PROJECT:=qqwebchat-wizard-demo}"
case "$QQWC_PORT" in ''|*[!0-9]*) echo '端口必须为数字' >&2; exit 2;; esac
if [ "$QQWC_PORT" -lt 1 ] || [ "$QQWC_PORT" -gt 65535 ]; then echo '端口必须为 1–65535' >&2; exit 2; fi
if [ -z "${QQWC_BUILD_TARGET:-}" ]; then
 case "$(docker info -f '{{.Architecture}}')" in amd64|x86_64) QQWC_ARCH=amd64;; *) QQWC_ARCH=other;; esac
 if [ "$QQWC_ARCH" = amd64 ] && [ -d vendor-amd64 ]; then QQWC_BUILD_TARGET=local; else QQWC_BUILD_TARGET=portable; fi
fi
if [ "$QQWC_BUILD_TARGET" = portable ]; then : "${QQWC_BUILD_NETWORK:=default}"; else : "${QQWC_BUILD_NETWORK:=none}"; fi
export QQWC_BUILD_NETWORK QQWC_BUILD_TARGET QQWC_BIND QQWC_PORT
compose() { docker compose -p "$QQWC_PROJECT" -f compose.yaml "$@"; }
compose up -d --build
n=0
until compose exec -T web python -c "import socket; socket.create_connection(('127.0.0.1',4500),1).close()" >/dev/null 2>&1; do
 n=$((n+1)); if [ "$n" -ge 20 ]; then echo '服务未就绪，请用 docker compose logs web 查看原因' >&2; exit 1; fi; sleep 1
done
printf '\nQQWebchat 2.3.1 已启动。访问 http://%s:%s/\n' "$(if [ "$QQWC_BIND" = 0.0.0.0 ]; then printf '服务器IP'; else printf '%s' "$QQWC_BIND"; fi)" "$QQWC_PORT"
compose exec -T web python -c "from pathlib import Path; print('已完成初始化；沿用原配置。' if Path('/data/gateway.json').exists() else '首次使用：现在打开网页设置你的 WebToken，无需读取日志。公网开放时请及时完成初始化。')"
