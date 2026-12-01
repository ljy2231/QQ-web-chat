"""Package an interactive, network-isolated preview. Never reads instance data."""
from pathlib import Path
from base64 import b64encode
import re
root = Path(__file__).resolve().parent
html = (root/'templates/main.html').read_text()
html = html.replace('<title>QQWebchat · Web 面板</title>', '<title>QQWebchat · 本地样式预览</title>')
html = html.replace('<link rel="stylesheet" href="static/demo.css">', '<style>' + (root/'static/demo.css').read_text() + '</style>')
mock = '''<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'">
<script>(()=>{const prefs={revision:1,whitelist:['10001'],blacklist:[],admin_qq_id:'',chat_background:false,use_image_host:false,theme:'light',theme_auto:false,dark_start:'20:00',dark_end:'07:00',sound_enabled:true};let first=true;const config={connection_method:'ws_server',public_url:'http://example.invalid',napcat_path:'/ws',panel_path:'/web',compat_enabled:false,compat_slug:'nr',proxy_enabled:false,proxy_only:false,trusted_proxies:[]};
const send=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
window.fetch=async(url,opt={})=>{const path=String(url).split('?')[0].replace(/^.*?api\\/,'');if(path==='session')return send({authenticated:true});if(path==='ui_settings')return send({use_image_host:false});if(path==='settings'){if(opt.method==='POST'){const p=JSON.parse(opt.body);if(p.revision!==prefs.revision)return send({},409);Object.assign(prefs,p,{revision:prefs.revision+1});return send({ok:true,settings:prefs,revision:prefs.revision});}return send(prefs);}if(path==='bridge/connect')return send({session:'preview'});if(path==='bridge/poll'){if(!first)return new Promise(()=>{});first=false;return send({messages:[{type:'status',connected:false,napcat_connected:false},{type:'contact_add',contact:{id:'private:10001',name:'示例会话'}}].map(x=>JSON.stringify(x))});}if(path==='bridge/send')return send({});if(path==='admin/config')return opt.method==='POST'?send({error:'静态样张不能部署实例'},403):send(config);if(path==='admin/diagnostics')return send({web_ready:true,napcat_connected:false,qq_online:false});if(path==='logout')return send({});if(path==='wallpaper'){const c=document.createElement('canvas');c.width=c.height=16;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,16,16);g.addColorStop(0,'#dbeafe');g.addColorStop(1,'#fce7f3');x.fillStyle=g;x.fillRect(0,0,16,16);const blob=await new Promise(r=>c.toBlob(r,'image/png'));return new Response(blob,{status:200,headers:{'Content-Type':'image/png'}});}return send({},404);};})();</script>'''
html = html.replace('<head>', '<head>' + mock)
audio = 'data:audio/mpeg;base64,' + b64encode((root/'static/demo.notify.mp3').read_bytes()).decode()
for src in re.findall(r'<script defer src="(static/[^"]+)"[^>]*></script>', html):
    code = (root/src).read_text().replace('static/demo.notify.mp3', audio)
    html = html.replace('<script defer src="' + src + '"></script>', '').replace('</body>', '<script>' + code + '</script></body>')
html = html.replace('<h2>会话 <small', '<h2>预览 · 会话 <small')
(root.parent/'QQWebchat-设置预览.html').write_text(html)
print('ok', len(html))
