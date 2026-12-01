# QQWebchat 2.0.1 · Docker Demo

Linux VPS 上准备 Docker，一行部署成品镜像（无需在服务器构建）：

```sh
curl -fsSL https://raw.githubusercontent.com/ljy2231/QQ-web-chat/main/deploy.sh | sh
```

镜像由 GitHub Actions 云构建并发布到公开的 GHCR：`ghcr.io/ljy2231/qq-web-chat:2.0.1`。安装时会检测服务器所在地区；位于中国大陆时会提示「您的服务器位于 中国大陆，是否使用加速站加速下载？[Y/n]」，并列出南京大学 GHCR 镜像、DockerProxy、DaoCloud 和直连供选择，拉取失败会自动回退直连。也可以直接运行：

```sh
docker run -d --name qqwebchat --restart unless-stopped \
  -p 4500:4500 -v /opt/qqwebchat:/data \
  ghcr.io/ljy2231/qq-web-chat:2.0.1
```

不想交互或指定镜像源：`QQWC_NO_MIRROR=1`、`QQWC_MIRROR=ghcr.nju.edu.cn/`。改端口用 `QQWC_PORT=4510`，改数据目录用 `QQWC_DATA=/srv/qqwebchat`。

需要改代码时再从源码构建：

```sh
git clone https://github.com/ljy2231/QQ-web-chat.git
cd QQ-web-chat
sh install.sh
```

默认监听 `0.0.0.0:4500`，以独立容器、独立卷运行。不安装 NapCat，不带原服务的密码、账号、附件或数据库。需要其他端口时执行 `QQWC_PORT=4510 sh install.sh`；另开实例请指定不同的 `QQWC_PROJECT` 和端口。

## 使用

1. 打开 `http://服务器IP:4500/`，点击「下一步」，自行设置 WebToken。**无需读取日志，也没有预设的管理员身份；谁先完成向导，谁就掌握此实例。** 公网开放后请立即初始化，正式使用建议通过 HTTPS 访问。
2. 选择「WS 服务端」并填写 NapCat 连接密钥。这与网页登录用的 WebToken 是两个独立凭据。
3. 设置完整面板路径（默认 `/web`）。开启可选的兼容设备路径后，默认 `/web/nr` 提供轻量页面；关闭时不开放这个入口。
4. 在单独的 NapCat 中添加 OneBot 反向 WebSocket 客户端，填写面板设置中对应的地址（默认 `ws://服务器IP:4500/ws`）和相同的连接密钥。Webchat 不主动登录 QQ。按原后端规则，收到授权会话的消息后才会出现会话，私聊默认使用 `=` 前缀。
5. 在主面板的设置内更改上述参数、公开 URL 与可信代理，或打开诊断查看 Web、NapCat 和 QQ 的实际状态。设置沿用原版七项：白名单、黑名单、管理员、背景、颜色、提示音和关于；背景、主题与提示音会实际生效，保存时带版本号，其他设备同时修改会提示冲突。反代应保留 URI 和 Host，覆盖转发头并支持 WebSocket Upgrade；不要将全网设为可信代理。普通公网 HTTP 不加密。

## 界面参考

管理界面参考同作者 [Napcat-Plus](https://github.com/ljy2231/Napcat-Plus) 的蓝灰控制台布局与[机器人品牌图标](https://github.com/ljy2231/Napcat-Plus/blob/main/packages/napcat-webui-frontend/public/console-icon.svg)。本应用是独立的 QQWebchat 实例，不会修改或接管 NapCat 的管理面板。

## 管理

在安装器打印的解包目录执行 `docker compose -p qqwebchat-wizard-demo ps`、`logs`、`stop` 或 `start`。聊天数据和配置在此项目的 `state` 命名卷内，重建容器仍保留。不要用 `down -v` 升级。原 Webchat 业务后端只绑定本容器的 `127.0.0.1:4001`，不占用宿主已有 4001 端口。已有旧 Demo 配置将保留，不强制重跑向导。
