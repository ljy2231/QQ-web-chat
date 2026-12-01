#!/bin/sh
# One-line deploy: curl -fsSL https://raw.githubusercontent.com/ljy2231/QQ-web-chat/main/deploy.sh | sh
set -eu
: "${QQWC_TAG:=2.3.1}"
: "${QQWC_PORT:=4500}"
: "${QQWC_DATA:=/opt/qqwebchat}"
: "${QQWC_NAME:=qqwebchat}"
command -v docker >/dev/null 2>&1 || { echo '需要 Docker' >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo '需要 curl' >&2; exit 2; }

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

prefix=''
if [ -n "${QQWC_MIRROR:-}" ]; then
  prefix=${QQWC_MIRROR%/}/
elif [ "${QQWC_NO_MIRROR:-0}" != 1 ] && [ "$(country)" = CN ]; then
  printf '\n您的服务器位于 中国大陆，是否使用加速站加速下载？[Y/n] '
  if [ -r /dev/tty ]; then
    read -r answer < /dev/tty || answer=Y
  else
    printf '\n未检测到交互终端，默认使用加速站。\n'
    answer=Y
  fi
  case "$answer" in
    n|N|no|NO) ;;
    *)
      printf '\n请选择加速站（第三方镜像，仅用于本次镜像下载）：\n'
      printf '  1) 南京大学 GHCR 镜像  ghcr.nju.edu.cn\n'
      printf '  2) DockerProxy         ghcr.dockerproxy.net\n'
      printf '  3) DaoCloud            docker.m.daocloud.io\n'
      printf '  4) 直连 GHCR，不加速\n'
      printf '请输入编号 [1]: '
      if [ -r /dev/tty ]; then
        read -r choice < /dev/tty || choice=1
      else
        choice=1
      fi
      case "$choice" in
        2) prefix='ghcr.dockerproxy.net/' ;;
        3) prefix='docker.m.daocloud.io/ghcr.io/' ;;
        4) prefix='' ;;
        *) prefix='ghcr.nju.edu.cn/' ;;
      esac
      ;;
  esac
fi

image="${prefix}ljy2231/qq-web-chat:${QQWC_TAG}"
echo "拉取镜像 ${image} ..."
if ! docker pull "$image"; then
  echo '加速镜像拉取失败，改用直连 GHCR。' >&2
  image="ghcr.io/ljy2231/qq-web-chat:${QQWC_TAG}"
  docker pull "$image"
fi

if docker container inspect "$QQWC_NAME" >/dev/null 2>&1; then
  if [ "${QQWC_UPGRADE:-0}" = 1 ]; then
    replace=Y
  elif [ -r /dev/tty ]; then
    printf '检测到已安装的 %s，是否覆盖更新（保留数据）？[y/N] ' "$QQWC_NAME"
    read -r replace < /dev/tty || replace=N
  else
    replace=N
  fi
  case "$replace" in
    y|Y|yes|YES) docker rm -f "$QQWC_NAME" >/dev/null ;;
    *) echo "已取消；如需覆盖更新，设置 QQWC_UPGRADE=1 后重试。" >&2; exit 1 ;;
  esac
fi
mkdir -p "$QQWC_DATA"
if [ "$(id -u)" = 0 ]; then chown 10001:10001 "$QQWC_DATA"; fi

if docker ps -q --filter "publish=${QQWC_PORT}" | grep -q .; then
  echo "端口 ${QQWC_PORT} 已被其他容器占用；可用 QQWC_PORT=4510 换端口。" >&2
  exit 1
fi
docker run -d --name "$QQWC_NAME" --restart unless-stopped \
  -p "${QQWC_PORT}:4500" -v "${QQWC_DATA}:/data" "$image" >/dev/null

echo '等待服务就绪 ...'
n=0
until curl -fsS -o /dev/null "http://127.0.0.1:${QQWC_PORT}/" 2>/dev/null; do
  n=$((n+1))
  if [ "$n" -ge 30 ]; then
    echo "服务未就绪，请查看 docker logs ${QQWC_NAME}" >&2
    exit 1
  fi
  sleep 1
done

ip=$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')
printf '\n✅ QQWebchat %s 已启动\n   访问地址：http://%s:%s/\n   数据目录：%s\n' "$QQWC_TAG" "$ip" "$QQWC_PORT" "$QQWC_DATA"
printf '   首次打开请完成初始化并设置 WebToken。\n'
