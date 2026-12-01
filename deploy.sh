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

MIRRORS='https://ghfast.top/ https://gh-proxy.com/ https://ghproxy.cfd/ https://gh-proxy.net/ https://ghproxy.link/'

country() {
  if [ -n "${QQWC_FORCE_COUNTRY:-}" ]; then printf '%s\n' "$QQWC_FORCE_COUNTRY"; return; fi
  c=$(curl -fsS -m 6 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null | sed -n 's/^loc=//p' | head -n1) || c=
  if [ -z "$c" ]; then
    c=$(curl -fsS -m 6 'http://ip-api.com/json/?fields=countryCode' 2>/dev/null | sed -n 's/.*"countryCode":"\([A-Z][A-Z]\)".*/\1/p') || c=
  fi
  if [ -z "$c" ]; then
    c=$(curl -fsS -m 6 https://api.country.is/ 2>/dev/null | sed -n 's/.*"country":"\([A-Z][A-Z]\)".*/\1/p') || c=
  fi
  printf '%s\n' "$c"
}

url="https://github.com/ljy2231/QQ-web-chat/archive/refs/tags/v${QQWC_VERSION}.tar.gz"
mirror=''
if [ -n "${QQWC_GITHUB_MIRROR:-}" ]; then
  mirror=${QQWC_GITHUB_MIRROR%/}/
elif [ "${QQWC_NO_MIRROR:-0}" != 1 ]; then
  if [ "$(country)" = CN ]; then
    printf '\n您的服务器位于 中国大陆。\n'
    printf '是否使用 加速站加速下载？[Y/n] '
    if [ -r /dev/tty ]; then
      read -r answer < /dev/tty || answer=Y
    else
      printf '\n未检测到交互终端，默认尝试加速下载。\n'
      answer=Y
    fi
    case "$answer" in
      n|N|no|NO) ;;
      *) mirror=auto ;;
    esac
  fi
fi

pick_mirror() {
  for m in $MIRRORS; do
    if [ "$(curl -sL -o /dev/null -w '%{http_code}' -m 8 -r 0-0 "${m}${url}" 2>/dev/null || true)" = 200 ]; then
      printf '%s\n' "$m"
      return 0
    fi
  done
  return 1
}

if [ "$mirror" = auto ]; then
  if mirror=$(pick_mirror); then
    echo "使用加速站：$mirror"
  else
    echo '加速站暂时都不可用，改用 GitHub 直连。' >&2
    mirror=''
  fi
fi

mkdir -p "$QQWC_DIR"
if [ -n "$mirror" ]; then
  download="${mirror}${url}"
else
  download="$url"
fi
echo "下载 QQWebchat ${QQWC_VERSION} 到 $QQWC_DIR"
if ! curl -fsSL "$download" | tar xz -C "$QQWC_DIR" --strip-components=1; then
  echo '下载或解压失败；可重试，或设置 QQWC_GITHUB_MIRROR 指定加速站。' >&2
  exit 1
fi
[ -f "$QQWC_DIR/install.sh" ] && [ -f "$QQWC_DIR/VERSION" ] || { echo '安装包不完整。' >&2; exit 1; }
if [ "${QQWC_DOWNLOAD_ONLY:-0}" = 1 ]; then
  echo "仅下载模式：源码已就绪于 $QQWC_DIR"
  exit 0
fi
cd "$QQWC_DIR"
exec sh install.sh
