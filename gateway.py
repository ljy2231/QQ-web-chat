"""Standalone container entrypoint. Never import or contact a host chat service."""
import asyncio
import contextlib
import ipaddress
import json
import os
from pathlib import Path
import re
import unicodedata
import socket
import sys
import tempfile
from urllib.parse import urlsplit

from aiohttp import (ClientError, ClientSession, ClientTimeout, DummyCookieJar,
                     TCPConnector, WSServerHandshakeError, WSMsgType, web)
from multidict import CIMultiDict
from yarl import URL

DATA = Path('/data')
CONFIG = DATA / 'gateway.json'
APP = Path('/app')
UPSTREAM = 'http://127.0.0.1:4001'
VERSION = '2.3.2'
FRAME = 8 * 1024 * 1024
HOP = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
       'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'}
EXACT = {'/client_ws', '/download', '/proxy_img', '/healthz', '/readyz'}
PRIVATE = {'web_token', 'connection_token'}
FIELDS = PRIVATE | {'connection_method','panel_path','compat_enabled','compat_slug','public_url','proxy_enabled','proxy_only','trusted_proxies','napcat_path'}
DEFAULTS = dict(connection_method='ws_server', panel_path='/web', compat_slug='nr', compat_enabled=False, proxy_enabled=False, proxy_only=False, trusted_proxies=[], napcat_path='/ws')
PREFIXES = ('/api/', '/static/', '/files/')


def authority(value):
    if not isinstance(value, str) or not re.fullmatch(r'(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?', value):
        raise ValueError('主机名或端口无效（国际域名请用 Punycode）')
    parsed = urlsplit('http://' + value)
    if not parsed.hostname or parsed.port == 0:
        raise ValueError('主机名或端口无效')
    return value


def path_field(value, name, root=False):
    if root and value in ('', '/'):
        return ''
    if not isinstance(value, str) or len(value) > 240 or not re.fullmatch(r'(?:/[\w.~-]+)+/?', value) or any(seg in ('.','..') for seg in value.split('/')) or unicodedata.normalize('NFC',value) != value:
        raise ValueError(name + ' 须为完整 URL 路径，各段支持文字、数字、点、短横线、下划线和波浪线')
    return value.rstrip('/')


def validate(raw):
    if not isinstance(raw, dict):
        raise ValueError('需要 JSON 对象')
    if raw.keys() - FIELDS:
        raise ValueError('包含不支持的配置字段')
    d = {**DEFAULTS, **raw}
    if d['connection_method'] != 'ws_server':
        raise ValueError('目前仅支持 WS 服务端')
    if type(d['compat_enabled']) is not bool:
        raise ValueError('兼容路径开关须为布尔值')
    if not isinstance(d.get('web_token'), str) or not 8 <= len(d['web_token']) <= 512 or not d['web_token'].strip() or '\x00' in d['web_token'] or any(0xd800 <= ord(ch) <= 0xdfff for ch in d['web_token']):
        raise ValueError('WebToken 须为 8–512 个有效字符')
    if not isinstance(d.get('connection_token'), str) or not re.fullmatch(r'[!-~]{16,256}', d['connection_token']):
        raise ValueError('连接 Token 须为 16–256 个不含空格的 ASCII 可打印字符')
    if any(type(d[k]) is not bool for k in ('proxy_enabled', 'proxy_only')) or (d['proxy_only'] and not d['proxy_enabled']):
        raise ValueError('仅反代模式必须先启用反向代理')
    cidrs = d['trusted_proxies']
    if not isinstance(cidrs, list) or len(cidrs) > 32 or any(not isinstance(x, str) for x in cidrs):
        raise ValueError('受信代理须为 CIDR 列表')
    try:
        networks = [ipaddress.ip_network(x, strict=False) for x in cidrs]
    except ValueError:
        raise ValueError('受信代理 CIDR 格式不正确') from None
    if any(n.prefixlen == 0 for n in networks) or (d['proxy_enabled'] and not networks):
        raise ValueError('请指定实际代理地址，不可使用全网段')
    d['trusted_proxies'] = [str(n) for n in networks]
    val = d.get('public_url')
    if not isinstance(val, str) or len(val) > 512 or not re.fullmatch(r'https?://[^/?#\s]+/?', val):
        raise ValueError('公开 URL 只包含 http(s)://主机[:端口]，不含路径')
    parsed = urlsplit(val)
    authority(parsed.netloc)
    d['public_url'] = val.rstrip('/')
    panel = d['panel_path'] = '/' if d['panel_path']=='/' else path_field(d['panel_path'], 'Web 面板路径')
    slug = d['compat_slug']
    if not isinstance(slug, str) or '/' in slug or not slug or len(slug)>80:
        raise ValueError('兼容路径须为单段名称，如 nr')
    path_field('/'+slug,'兼容路径')
    n = d['napcat_path'] = path_field(d['napcat_path'], 'NapCat 路径')
    p = panel.rsplit('/',1)[0]
    for value in (panel,n):
        if (value.split('/')[1] in ('setup','files') or value in {p+x for x in EXACT} or
            any(value == p+x[:-1] or value.startswith(p+x) for x in PREFIXES)):
            raise ValueError('路径与系统路由冲突')
    compact = panel.rstrip('/')+'/'+slug
    if d['compat_enabled'] and (compact == '/setup' or compact in {p+x for x in EXACT} or any(compact == p+x[:-1] or compact.startswith(p+x) for x in PREFIXES)):
        raise ValueError('兼容路径与系统路由冲突')
    if n in (p,panel,compact):
        raise ValueError('NapCat 路径与面板冲突')
    return d


def load_config():
    raw = json.loads(CONFIG.read_text(encoding='utf8'))
    if isinstance(raw, dict) and 'password' in raw and 'panel_path' not in raw:
        raw['web_token'] = raw.pop('password')
        raw['panel_path'] = raw.pop('web_prefix','').rstrip('/') + '/web'
        # Preserve the old compatibility URL on upgrades.
        raw['compat_enabled'] = True
    return validate(raw)


def save_config(d):
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=DATA, delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(d, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
            os.replace(tmp, CONFIG)
        finally:
            tmp.unlink(missing_ok=True)
    fd = os.open(DATA, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def json_result(value, status=200):
    return web.json_response(value,status=status,headers={'Cache-Control':'no-store'})


def check_change(r,proto,host,required=True):
    try:
        origin = one(r.headers,'Origin')
        # Normalize default ports but never allow paths or userinfo.
        valid = origin is None and not required
        if isinstance(origin,str) and re.fullmatch(r'https?://[^/?#@\s]+',origin):
            valid = URL(origin).origin() == URL(proto+'://'+host).origin()
    except (ValueError,TypeError):
        valid = False
    if not valid or r.headers.get('Sec-Fetch-Site') in ('same-site','cross-site'):
        raise web.HTTPForbidden(text='只接受同源设置操作')
    if r.content_type != 'application/json':
        raise web.HTTPUnsupportedMediaType(text='请发送 JSON 对象')


async def read_json(r):
    try:
        async with asyncio.timeout(10):
            raw = await r.json()
        if not isinstance(raw,dict):
            raise ValueError
        return raw
    except (UnicodeError,ValueError,RecursionError):
        raise web.HTTPBadRequest(text='需要有效 JSON 对象') from None
    except TimeoutError:
        raise web.HTTPRequestTimeout() from None


def one(headers, key, default=None):
    values = headers.getall(key, [])
    if len(values) > 1:
        raise ValueError('重复请求头：' + key)
    return values[0] if values else default


def external(request, cfg):
    """Trust only the actual socket peer; collapse XFF from right to left."""
    try:
        peer = ipaddress.ip_address(request.remote)
        nets = tuple(ipaddress.ip_network(n) for n in cfg['trusted_proxies']) if cfg['proxy_enabled'] else ()
        trusted = any(peer in net for net in nets)
        napcat_endpoint = (request.path == cfg['napcat_path'] and request.headers.get('Upgrade', '').lower() == 'websocket')
        if cfg['proxy_only'] and not napcat_endpoint and (not trusted or 'X-Forwarded-Proto' not in request.headers):
            raise web.HTTPForbidden(text='此入口仅接受来自受信反向代理的请求')
        proto, host = request.scheme, one(request.headers, 'Host')
        if trusted:
            proto = one(request.headers, 'X-Forwarded-Proto', proto).lower()
            host = authority(one(request.headers, 'X-Forwarded-Host', host))
            forwarded_port = one(request.headers, 'X-Forwarded-Port')
            if forwarded_port is not None:
                if not re.fullmatch(r'[0-9]{1,5}', forwarded_port) or not 1 <= int(forwarded_port) <= 65535:
                    raise ValueError
                port = int(forwarded_port)
                host_port = urlsplit('http://' + host).port
                if host_port is not None and host_port != port:
                    raise ValueError
                if host_port is None and port != (443 if proto == 'https' else 80):
                    host += ':' + str(port)
            chain = one(request.headers, 'X-Forwarded-For', '')
            if chain:
                items = chain.split(',')
                if len(items) > 32:
                    raise ValueError
                ips = [ipaddress.ip_address(x.strip()) for x in items]
                for addr in reversed(ips):
                    if not any(peer in net for net in nets):
                        break
                    peer = addr
        if proto not in ('http', 'https'):
            raise ValueError
        # A reverse proxy often forgets X-Forwarded-Proto. If the request already
        # carries the configured public host, keep the public scheme instead of
        # silently downgrading an HTTPS site to HTTP (which breaks Origin checks).
        try:
            public = urlsplit(cfg['public_url'])
            if authority(host) == authority(public.netloc) and proto != public.scheme:
                proto = public.scheme
        except ValueError:
            pass
        return str(peer), proto, authority(host)
    except (TypeError, ValueError):
        raise web.HTTPBadRequest(text='无效的主机或代理请求头') from None


def filtered(headers, incoming=False):
    drop = HOP | {x.strip().lower() for v in headers.getall('Connection', []) for x in v.split(',')}
    # Connection cannot nominate origin, cookie, or other end-to-end security fields.
    if incoming and (drop - HOP) - {'close', 'upgrade', 'keep-alive', 'http2-settings'}:
        raise web.HTTPBadRequest(text='不支持的 Connection 请求头')
    return CIMultiDict((k,v) for k,v in headers.items() if k.lower() not in drop and not (
        incoming and (k.lower() in ('forwarded','x-real-ip','host','expect') or
                      k.lower().startswith(('x-forwarded-', 'sec-websocket-')))))


async def pump(src, dst):
    while True:
        msg = await src.receive()
        if msg.type == WSMsgType.TEXT:
            await dst.send_str(msg.data)
        elif msg.type == WSMsgType.BINARY:
            await dst.send_bytes(msg.data)
        elif msg.type == WSMsgType.PING:
            await dst.ping(msg.data)
        elif msg.type == WSMsgType.PONG:
            await dst.pong(msg.data)
        else:
            return (msg.data, msg.extra.encode('utf8')) if msg.type == WSMsgType.CLOSE else (1011, b'connection lost')


async def websocket(request, client, url, headers):
    offered = tuple(x.strip() for x in request.headers.get('Sec-WebSocket-Protocol','').split(',') if x.strip())
    front = web.WebSocketResponse(protocols=offered, autoping=False, autoclose=False, max_msg_size=FRAME)
    if not front.can_prepare(request).ok:
        raise web.HTTPBadRequest(text='WebSocket 握手无效')
    try:
        backend = await client.ws_connect(url, headers=headers, protocols=offered, autoping=False, autoclose=False, max_msg_size=FRAME)
    except WSServerHandshakeError as e:
        return web.Response(status=e.status if 400 <= e.status < 600 else 502, text='上游未接受 WebSocket 握手')
    async with backend:
        front = web.WebSocketResponse(protocols=[backend.protocol] if backend.protocol else (), autoping=False, autoclose=False, max_msg_size=FRAME)
        await front.prepare(request)
        pumps = [asyncio.create_task(pump(src,dst)) for src,dst in ((front,backend),(backend,front))]
        code, reason = 1011, b'connection lost'
        try:
            done, _ = await asyncio.wait(pumps, return_when=asyncio.FIRST_COMPLETED)
            code, reason = next(iter(done)).result()
            if not code or code in (1005,1006,1015):
                code = 1000
        except (OSError, ClientError, RuntimeError):
            pass
        finally:
            for task in pumps:
                task.cancel()
            await asyncio.gather(*pumps, return_exceptions=True)
            await asyncio.gather(front.close(code=code,message=reason), backend.close(code=code,message=reason), return_exceptions=True)
        return front


class Gateway:
    def __init__(self):
        self.cfg = self.supervisor = self.child = None
        self.reloading = None
        self.lock = asyncio.Lock()

    async def lifecycle(self, app):
        DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
        if CONFIG.exists():
            self.cfg = load_config()
        async with ClientSession(cookie_jar=DummyCookieJar(), auto_decompress=False, trust_env=False,
                connector=TCPConnector(limit=512), timeout=ClientTimeout(total=None, sock_connect=5),
                skip_auto_headers={'Accept-Encoding','User-Agent','Content-Type'}) as self.client:
            if self.cfg:
                self.start()
            try:
                yield
            finally:
                if self.reloading:
                    await asyncio.gather(self.reloading, return_exceptions=True)
                if self.supervisor:
                    self.supervisor.cancel()
                    await asyncio.gather(self.supervisor, return_exceptions=True)

    def start(self):
        self.supervisor = asyncio.create_task(self.run_child(), name='standalone-chat')

    async def run_child(self):
        c = self.cfg
        (DATA/'chat').mkdir(mode=0o700, exist_ok=True)
        env = dict(os.environ, CHAT_HOST='127.0.0.1', CHAT_PORT='4001', CHAT_DATA_DIR=str(DATA/'chat'),
                   WEB_PASSWORD=c['web_token'], NAPCAT_ACCESS_TOKEN=c['connection_token'], PUBLIC_BASE_URL=c['public_url'],
                   CHAT_GATEWAY_MODE='1', TRUSTED_PROXIES='127.0.0.1/32')
        delay = 1
        while True:
            try:
                # Refuse an occupied port rather than forward traffic to another app.
                with socket.socket() as probe:
                    probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    probe.bind(('127.0.0.1', 4001))
                proc = await asyncio.create_subprocess_exec(sys.executable, '-u', '/app/server.py', cwd=APP, env=env)
                self.child = proc
                try:
                    await proc.wait()
                finally:
                    self.child = None
                    if proc.returncode is None:
                        with contextlib.suppress(ProcessLookupError):
                            proc.terminate()
                        try:
                            await asyncio.wait_for(proc.wait(), 20)
                        except TimeoutError:
                            with contextlib.suppress(ProcessLookupError):
                                proc.kill()
                            await proc.wait()
            except OSError as exc:
                print(f'独立聊天子进程无法启动：{type(exc).__name__}', flush=True)
            print(f'后端不可用，{delay} 秒后重试', flush=True)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)

    async def setup(self, r):
        if self.cfg:
            raise web.HTTPNotFound()
        if r.method in ('GET','HEAD'):
            return web.FileResponse(APP/'setup.html', headers={'Cache-Control':'no-store', 'X-Frame-Options':'DENY',
                'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"})
        if r.method != 'POST':
            raise web.HTTPMethodNotAllowed(r.method,['GET','HEAD','POST'])
        try:
            host = authority(r.host)
        except ValueError:
            raise web.HTTPBadRequest(text='无效的主机名或端口') from None
        # Before initializing trust settings, accept same-host HTTPS termination but
        # don't trust client-supplied forwarded host/proto. POST JSON from a different
        # site is forbidden and we supply no CORS opt-in.
        proto = 'https' if (r.scheme == 'https' or r.headers.get('Origin','').startswith('https://')) else 'http'
        check_change(r,proto,host,required=False)
        async with self.lock:
            if self.cfg:
                raise web.HTTPConflict(text='已完成设置')
            try:
                raw = await read_json(r)
                if raw.keys() - {'web_token','connection_method','connection_token','panel_path','compat_enabled','compat_slug'}:
                    raise ValueError('不支持的首次设置字段')
                c = validate({**raw, 'public_url':proto+'://'+host})
            except ValueError as e:
                return json_result({'error':str(e)},400)
            save_config(c)
            self.cfg = c
            self.start()
            await self.wait_ready()
            return json_result({'web':c['panel_path']})

    async def restart_child(self):
        old = self.supervisor
        if old:
            old.cancel()
            await asyncio.gather(old, return_exceptions=True)
        self.start()
        await self.wait_ready()

    async def wait_ready(self):
        # Don't send the browser to a login page until the replacement is listening.
        for _ in range(80):
            if self.child:
                try:
                    async with self.client.get(UPSTREAM+'/readyz',timeout=ClientTimeout(total=0.5)) as resp:
                        if resp.status == 200: return
                except (OSError,TimeoutError,ClientError):
                    pass
            await asyncio.sleep(0.05)
        raise web.HTTPServiceUnavailable(text='配置已保存，后端尚未就绪，请稍后重新访问根地址',headers={'Retry-After':'2'})

    async def admin(self,r,target,headers,c,proto,host):
        config = target == '/api/admin/config'
        methods = ('GET','POST') if config else ('GET',)
        if r.method not in methods:
            raise web.HTTPMethodNotAllowed(r.method,methods)
        if r.method == 'POST': check_change(r,proto,host)
        # Do not forward POST content length/body into the upstream GET.
        auth_headers = {k:v for k,v in headers.items() if k.lower() in ('origin','sec-fetch-site','cookie','authorization','host','x-forwarded-for','x-forwarded-proto')}
        # Reject a stale old session if another request rotated credentials while we waited.
        async with self.lock:
            if self.cfg is not c or (self.reloading and not self.reloading.done()):
                raise web.HTTPConflict(text='配置正在刷新，请重新登录')
            async with self.client.get(UPSTREAM+'/api/session',headers=auth_headers,allow_redirects=False,timeout=ClientTimeout(total=3)) as resp:
                if resp.status != 200 or not (await resp.json()).get('authenticated'):
                    raise web.HTTPForbidden() if resp.status == 403 else web.HTTPUnauthorized()
            if not config:
                status = dict(web_ready=False,napcat_connected=False,qq_online=False)
                for endpoint in ('/readyz','/healthz'):
                    try:
                        async with self.client.get(UPSTREAM+endpoint,timeout=ClientTimeout(total=2)) as resp:
                            data = await resp.json()
                            if resp.status == 200 and endpoint == '/readyz': status['web_ready'] = data.get('ready') is True
                            elif resp.status == 200:
                                for k in ('napcat_connected','qq_online'): status[k] = data.get(k) is True
                    except (OSError,ValueError,TimeoutError,ClientError):
                        pass
                return json_result(status)
            if r.method == 'GET': return json_result({k:v for k,v in c.items() if k not in PRIVATE})
            raw = await read_json(r)
            try:
                updated = validate({**c, **{k:v for k,v in raw.items() if k not in PRIVATE or v != ''}})
            except ValueError as e:
                return json_result({'error':str(e)},400)
            if updated != c:
                # Never persist a configuration that would lock this very request out.
                # external() re-checks the current peer against the new rules, so a wrong
                # trusted_proxies / proxy_only combination is rejected instead of applied.
                try:
                    external(r, updated)
                except web.HTTPException:
                    me = r.remote or '未知地址'
                    return json_result({'error': f'保存被拒绝：新配置会拒绝你当前的访问（来源 {me}）。请把 {me} 加入受信代理，或关闭“Web 面板仅反代可用”。'}, 400)
                save_config(updated)
                self.cfg = updated
                if any(c[k]!=updated[k] for k in (*PRIVATE,'public_url')):
                    self.reloading = asyncio.create_task(self.restart_child())
                    await asyncio.shield(self.reloading)
            return json_result({'web':updated['panel_path']})

    async def handle(self, r):
        if re.search(r'%(?:2f|5c|00)',r.rel_url.raw_path,re.I): raise web.HTTPBadRequest()
        path = r.path
        if not self.cfg:
            if path == '/':
                raise web.HTTPFound('/setup')
            if path == '/setup':
                return await self.setup(r)
            raise web.HTTPNotFound()
        c = self.cfg
        ip, proto, host = external(r, c)
        panel = c['panel_path']
        p = panel.rsplit('/',1)[0]
        if path == '/setup':
            raise web.HTTPNotFound()
        if path != panel and path in ('/',p,p+'/',panel+'/'):
            raise web.HTTPFound(panel)
        is_ws = r.headers.get('Upgrade','').lower() == 'websocket'
        if path == c['napcat_path']:
            if not is_ws:
                raise web.HTTPNotFound()
            target = '/ws'
        elif path == panel:
            target = '/web'
        elif c['compat_enabled'] and path == panel.rstrip('/')+'/'+c['compat_slug']:
            target = '/web/nr'
        elif p and path.startswith('/files/'): 
            target = path   # server.py builds external delivery links from the public origin
        elif path.startswith(p+'/'):
            target = path[len(p):]
            if target not in EXACT and not target.startswith(PREFIXES):
                raise web.HTTPNotFound()
        elif path == '/client_ws' or path.startswith(('/api/','/files/','/static/')):
            target = path  # original pages keep absolute asset/API URLs
        else:
            raise web.HTTPNotFound()
        if is_ws != (target in ('/ws','/client_ws')):
            raise web.HTTPBadRequest(text='此请求的协议不正确')
        if not self.child or self.child.returncode is not None or (self.reloading and not self.reloading.done()):
            raise web.HTTPServiceUnavailable(text='独立聊天服务正在启动，请稍后重试',headers={'Retry-After':'2'})
        query = r.rel_url.raw_query_string
        encoded_path = URL.build(path=target).raw_path
        url = URL(UPSTREAM + encoded_path + ('?'+query if query else ''), encoded=True)
        headers = filtered(r.headers, True)
        headers.update({'Host':host, 'X-Forwarded-Host':host, 'X-Forwarded-Proto':proto, 'X-Forwarded-For':ip,
                        'X-Forwarded-Port':str(urlsplit(proto+'://'+host).port or (443 if proto=='https' else 80))})
        try:
            if target in ('/api/admin/config','/api/admin/diagnostics'):
                return await self.admin(r,target,headers,c,proto,host)
            if is_ws:
                return await websocket(r, self.client, url, headers)
            body = r.content.iter_chunked(65536) if r.can_read_body else None
            async with self.client.request(r.method,url,headers=headers,data=body,allow_redirects=False) as upstream:
                out = web.StreamResponse(status=upstream.status,headers=filtered(upstream.headers))
                await out.prepare(r)
                try:
                    async for chunk in upstream.content.iter_chunked(65536):
                        await out.write(chunk)
                    await out.write_eof()
                except (ClientError,OSError,TimeoutError):
                    # Headers have been committed; never turn a truncated file into a successful body.
                    if r.transport:
                        r.transport.close()
                return out
        except (ClientError, OSError, TimeoutError):
            raise web.HTTPBadGateway(text='独立聊天服务暂不可用，请稍后重试',headers={'Retry-After':'2'}) from None


def build_app():
    gateway = Gateway()
    app = web.Application(client_max_size=16384,handler_args={'auto_decompress':False})
    app.cleanup_ctx.append(gateway.lifecycle)
    app.router.add_route('*','/{rest:.*}',gateway.handle)
    return app


if __name__ == '__main__':
    os.umask(0o077)
    web.run_app(build_app(), host='0.0.0.0', port=4500, access_log=None, shutdown_timeout=10, handler_cancellation=True)
