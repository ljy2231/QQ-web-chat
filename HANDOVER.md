# QQWebchat 交接文档

> 版本：2.3.2 · 更新日期：2026-12-02 · 维护者：ljy2231

## 1. 项目是什么

QQWebchat 是一个连接 NapCat 的单账户 QQ 网页终端，支持私聊/群聊、图片、文件、引用、撤回，以及网页端设置。当前版本在原版聊天后端之上增加了：

- 独立的首次使用向导（浏览器内完成，无需看日志）
- 蓝灰登录页（保留原版登录逻辑）
- 原版聊天主界面
- 叠加式设置弹层：原版七项设置 + 部署与连接 + 诊断

## 2. 仓库与镜像

| 项目 | 地址 |
| --- | --- |
| 源码仓库 | https://github.com/ljy2231/QQ-web-chat |
| 最新标签 | `v2.3.2` |
| Release | https://github.com/ljy2231/QQ-web-chat/releases/tag/v2.3.2 |
| 成品镜像 | `ghcr.io/ljy2231/qq-web-chat:2.3.2`（公开，可匿名拉取） |

镜像由 GitHub Actions（`.github/workflows/docker-image.yml`）在推送 `v*` 标签时自动构建并发布，同时打 `2.3.2`、`v2.3.2`、`latest` 三个标签。

## 3. 部署

### 3.1 一行部署（推荐）

```sh
curl -fsSL https://raw.githubusercontent.com/ljy2231/QQ-web-chat/main/deploy.sh | sh
```

- 自动检测服务器地区；中国大陆会提示是否使用加速站，可选南京大学 GHCR 镜像、DockerProxy、DaoCloud 或直连。
- 拉取成品镜像，不要求服务器本地构建。
- 默认容器名 `qqwebchat`，端口 `4500`，数据目录 `/opt/qqwebchat`。

常用环境变量：

```sh
QQWC_PORT=4510 sh deploy.sh          # 换端口
QQWC_DATA=/srv/qqwebchat sh deploy.sh # 换数据目录
QQWC_NO_MIRROR=1 sh deploy.sh         # 强制直连
QQWC_MIRROR=ghcr.nju.edu.cn/ sh deploy.sh
QQWC_UPGRADE=1 sh deploy.sh           # 非交互覆盖更新
```

### 3.2 覆盖更新

- 镜像部署：再执行一次 `deploy.sh`，确认「是否覆盖更新（保留数据）」；只重建容器，`/opt/qqwebchat` 数据保留。
- Compose/源码部署：进入安装目录执行 `sh install.sh`，命名卷 `state` 保留。

### 3.3 源码构建

```sh
git clone https://github.com/ljy2231/QQ-web-chat.git
cd QQ-web-chat
sh install.sh
```

首次构建会联网安装 `aiohttp` 并拉取 `python:3.12-slim`。

## 4. 运行架构

```
浏览器 ──> gateway.py (:4500) ──> server.py (:4001, 仅容器回环)
                │
                ├─ /setup     首次使用向导（未初始化时）
                ├─ <panel>    聊天页面
                ├─ <panel>/<compat>  原版轻量 nr 页面（可选）
                ├─ <parent>/api/...  登录、会话、消息、设置
                ├─ /ws        NapCat 反向 WebSocket
                └─ /data      持久数据卷
```

- `gateway.py`：独立入口，负责首次向导、配置持久化、反向代理、WebSocket 双向转发、部署/诊断 API。
- `server.py`：原版聊天后端（aiohttp + SQLite + OneBot 反向 WS），由网关作为子进程拉起，只监听 `127.0.0.1:4001`。
- 数据目录固定 `/data`：`gateway.json`（部署配置）、`chat/chat_storage.sqlite3`（聊天与设置）、`chat/files`（附件）。

## 5. 文件结构

| 文件 | 作用 |
| --- | --- |
| `gateway.py` | 网关入口、向导、反向代理、管理 API |
| `server.py` | 原版聊天后端 |
| `setup.html` | 首次使用向导（四屏） |
| `templates/main.html` | 登录页 + 原版聊天界面 + 设置弹层 |
| `templates/compat.html` | 原版轻量 nr 页面 |
| `static/main.js` | 原版聊天逻辑 |
| `static/panel-settings.js` | 设置弹层逻辑（七项 + 部署 + 诊断） |
| `static/chat-core.js` | 原版前端公共库 |
| `static/tailwind.css` | 原版样式 |
| `static/qq_notify.mp3` | 提示音 |
| `webchat/*.py` | 原版后端模块（认证、存储、消息、资源） |
| `deploy.sh` | 一行部署脚本 |
| `install.sh` | Compose 安装脚本 |
| `compose.yaml` / `Dockerfile` | 容器构建 |
| `smoke.py` | 隔离容器端到端自测 |
| `check_ui.py` | 模板与脚本静态检查 |

## 6. 配置说明

首次向导填写：

1. **WebToken**：网页登录凭据，至少 8 个字符。
2. **连接方式**：目前仅「WS 服务端」；填写连接密钥（16–256 位 ASCII 可打印字符），供 NapCat 使用。
3. **面板路径**：默认 `/web`，可自定义；兼容设备路径默认关闭，开启后默认 `/web/nr`。

面板设置中可修改：

- 白名单 / 黑名单 / 管理员 QQ
- 背景（使用图床、聊天背景）
- 颜色（白/黑、自动时间段）
- 提示音
- 部署与连接（WebToken、连接密钥、面板路径、NapCat 路径、公开地址、反向代理）
- 诊断（Web 服务、NapCat 连接、QQ 在线状态）

`gateway.json` 与 `setup.token` 仅存在于数据卷内，权限 `0600`，不要提交或外传。

## 7. 当前服务器实例（4500）

| 项 | 值 |
| --- | --- |
| 容器 | `qqwebchat-wizard-demo-web-1`（Compose 项目 `qqwebchat-wizard-demo`） |
| 数据 | 命名卷 `qqwebchat-wizard-demo_state` → `/data` |
| 端口 | `0.0.0.0:4500` |
| 状态 | 已初始化（WebToken 由管理员设置），`/setup` 已关闭 |
| 首次向导 | 仅未初始化时开放 |

> 该实例是独立 Demo；生产 Webchat 仍在 `/opt/chat`，由 `napcat-webchat.service` 监听 4001，两者互不影响。

## 8. 测试

```sh
# 静态检查（模板 id、脚本语法、本地资源引用）
python3 check_ui.py

# 隔离容器端到端（不会读写线上数据）
docker build --network none --target local -t qqwebchat-test .
docker run --rm -i --network none --tmpfs /data:rw,uid=10001,gid=10001 \
  qqwebchat-test python - < smoke.py
```

`smoke.py` 覆盖：首次初始化、登录会话、设置读写与冲突保护、诊断、模拟 NapCat 反向 WS、自定义路径、轻量页、轮换 WebToken。

## 9. 已知限制与注意事项

1. **首次初始化没有预设凭据**：公网开放时谁先完成向导谁掌握实例，部署后应尽快设置 WebToken。
2. **HTTP 明文**：默认 `http://IP:4500`，密码和消息不加密；正式使用建议前面加 HTTPS 反向代理。
3. **加速站是第三方**：只用于下载镜像/源码，不保证长期可用；失败会自动回退直连。
4. **nr 页面保持原版**：仅通过网关做路径兼容，不修改页面本身。
5. **提示音/图床依赖浏览器与外网**：图床来自 `t.alcy.cc`，需要服务器可出网。
6. **聊天数据在容器卷内**：不要执行 `docker compose ... down -v`，会删除数据。

### 9.1 反向代理后无法登录

现象：用域名能打开登录页，但提交 WebToken 后提示「登录失败」，或直接 403。

按顺序排查：

1. **公开地址与访问域名不一致**。登录会校验 `Origin`，不一致即返回 403 `origin denied`。先直连 `http://服务器IP:4500/web` 打开面板，把「部署与连接 → 公开地址」改成 `https://你的域名`。
2. **公开地址已经正确，但反向代理设置过度**。只要「公开地址」填的是 `https://你的域名`，新版本就会按 Host 命中公开地址来判定 HTTPS，反代不传 `X-Forwarded-Proto` 也能登录，无需开启「反向代理」或填受信代理。只有要用「仅反代可用」时才需要：受信代理填反向代理到本服务的真实来源 IP（Docker 映射常见 `172.17.0.1/32`，**填 `127.0.0.1` 无效**）。
3. **反向代理没传 `X-Forwarded-Proto`**。nginx 需要：

   ```nginx
   proxy_set_header Host $host;
   proxy_set_header X-Forwarded-Proto $scheme;
   ```

自锁保护：保存配置前，网关会拿当前请求按新配置重新校验一遍；若新配置会拒绝当前来源，直接返回 400 并提示应该填哪个 IP，不会写入。

若已被旧版本锁死（`proxy_only=true` 且受信代理不含当前来源），在宿主机执行：

```sh
C=$(docker ps --format '{{.Names}}' | grep -i qqwebchat | head -1)
docker exec -i "$C" python -c "import json;p='/data/gateway.json';d=json.load(open(p));d['proxy_only']=False;json.dump(d,open(p,'w'));print('proxy_only -> false')"
docker restart "$C"
```

## 10. 常见维护命令

```sh
# 查看状态与日志
docker ps --filter name=qqwebchat
docker logs qqwebchat --tail 100
docker compose -p qqwebchat-wizard-demo logs --tail 100 web

# 重启
docker restart qqwebchat

# 备份数据目录（镜像部署）
tar czf qqwebchat-backup-$(date +%F).tar.gz -C /opt qqwebchat

# 查看版本
curl -s http://127.0.0.1:4500/api/ui_settings
```

## 11. 版本历史

| 版本 | 内容 |
| --- | --- |
| 2.0.1 | 首次向导、独立聊天界面、原版七项设置 |
| 2.1.x | 逐屏向导、蓝灰控制台、诊断、图床毛玻璃 |
| 2.2.1 | 恢复原版主界面 |
| 2.2.2 | 版本号更新 |
| 2.2.3 | 蓝灰登录页 |
| 2.2.4 | 设置弹层（七项 + 部署 + 诊断）、登录图床、修复弹层尺寸与登录层透出 |
| 2.2.5 | 移除登录页粉色粒子连线、粉色光斑与残留粉色样式 |
| 2.3.0 | 登录页进场动画与微交互（错峰浮现、按钮扫光、错误抖动、弹层过渡、toast 滑入） |
| 2.3.1 | 修复反向代理登录：保存前校验可达性防止锁死、登录失败显示具体原因、受信代理填写提示 |
| 2.3.2 | 反向代理登录再修复：Host 匹配公开地址即按 HTTPS 判定，无需 X-Forwarded-Proto 与受信代理；设置保存失败显示服务端原因 |
