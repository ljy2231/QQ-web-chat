"""Only run inside a disposable container with a fresh /data tmpfs and no host networking."""
import asyncio, json, subprocess, sys
from pathlib import Path
from aiohttp import ClientSession, CookieJar

async def main():
    assert not Path('/data/gateway.json').exists()
    proc = subprocess.Popen([sys.executable, 'gateway.py'])
    base = 'http://127.0.0.1:4500'
    try:
        async with ClientSession(cookie_jar=CookieJar(unsafe=True), headers={'Origin': base}) as s:
            async def request(method, path, want, **kw):
                async with s.request(method, base+path, allow_redirects=False, **kw) as r:
                    body = await r.text()
                    assert r.status in want, (method, path, r.status, body[:160]); return body
            async def wait(path, expect=200):
                for _ in range(150):
                    try:
                        async with s.get(base+path, allow_redirects=False) as r:
                            if r.status == expect: return
                    except OSError: pass
                    await asyncio.sleep(.1)
                raise TimeoutError(path)
            await wait('/setup'); await request('GET','/',[302,303,307]);
            initial=dict(web_token='sample-web-secret',connection_method='ws_server',connection_token='sample-connection-secret',panel_path='/desk/chat',compat_enabled=False,compat_slug='nr')
            assert json.loads(await request('POST','/setup',[200,201],json=initial))['web']=='/desk/chat'
            await wait('/desk/readyz'); await request('GET','/desk/chat',[200]); await request('GET','/desk/chat/nr',[404]); await request('GET','/setup',[404]);
            await request('GET','/desk/api/admin/config',[401,403]);
            await request('POST','/desk/api/login',[200],json={'password':initial['web_token']})
            prefs=json.loads(await request('GET','/desk/api/settings',[200])); revised=dict(whitelist=['10101'],blacklist=['20202'],admin_qq_id='30303',chat_background=True,use_image_host=False,theme='dark',theme_auto=True,dark_start='22:10',dark_end='07:15',sound_enabled=False)
            await request('POST','/desk/api/settings',[200],json={**revised,'revision':prefs['revision']}); await request('POST','/desk/api/settings',[409],json={**revised,'revision':prefs['revision']}); actual=json.loads(await request('GET','/desk/api/settings',[200])); assert all(actual[k]==v for k,v in revised.items()); print('PASS: original settings round-trip and concurrent-edit protection')
            cfg=json.loads(await request('GET','/desk/api/admin/config',[200])); assert 'connection_token' not in cfg and 'web_token' not in cfg
            lock={**cfg,'proxy_enabled':True,'proxy_only':True,'trusted_proxies':['127.0.0.1/32']}
            await request('POST','/desk/api/admin/config',[400],json=lock); print('PASS: lockout guard rejects proxy_only without forwarded proto')
            diag=json.loads(await request('GET','/desk/api/admin/diagnostics',[200])); assert diag['web_ready'] and not diag['napcat_connected'] and not diag['qq_online']
            async with s.ws_connect(base+'/ws',headers={'Authorization':'Bearer '+initial['connection_token']}) as ws:
                await ws.send_json({'post_type':'meta_event','status':{'online':True}})
                for _ in range(20):
                    diag=json.loads(await request('GET','/desk/api/admin/diagnostics',[200]));
                    if diag['qq_online']: break
                    await asyncio.sleep(.05)
                assert diag['napcat_connected'] and diag['qq_online']
            change=dict(initial,panel_path='/room',compat_enabled=True,compat_slug='lite',web_token='sample-new-web-token',connection_token='');
            await request('POST','/desk/api/admin/config',[403],json=change,headers={'Origin':'http://other.test'})
            assert json.loads(await request('POST','/desk/api/admin/config',[200],json=change))['web']=='/room'
            await wait('/room'); await request('GET','/desk/chat',[404]); assert 'NR v8' in await request('GET','/room/lite',[200]); await request('GET','/api/admin/config',[401,403]);
            await request('POST','/api/login',[401],json={'password':initial['web_token']}); await request('POST','/api/login',[200],json={'password':change['web_token']});
            await request('GET','/api/admin/config',[200]); print('PASS: setup, session, diagnostics, simulated WS, custom paths, lightweight page, rotate WebToken')
    finally:
        proc.terminate(); proc.wait(45)

asyncio.run(main())
