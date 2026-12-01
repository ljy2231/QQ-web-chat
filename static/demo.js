'use strict';
const $ = id => document.getElementById(id);
const contacts = new Map(), previews = new Map(), rows = new Map(), drafts = new Map(), pending = new Map();
let target = '', session = '', epoch = 0, online = false, busy = false, loaded = false, timer, redraw = 0;
const node = (tag, cls, value) => { const e = document.createElement(tag); if (cls) e.className = cls; if (value != null) e.textContent = value; return e; };
function notice(s) { $('notice').textContent = s; $('notice').hidden = false; clearTimeout(timer); timer = setTimeout(() => $('notice').hidden = true, 6000); }
async function api(path, options = {}) {
  const r = await fetch('api/' + path, {credentials:'same-origin', cache:'no-store', ...options});
  if (!r.ok) throw Object.assign(new Error(({401:'登录已失效',403:'请求被拒绝，请检查 HTTPS 与代理配置',409:'设置已更新，请重新提交',413:'内容过大',429:'尝试过于频繁，请稍后再试',503:'服务繁忙，请稍后重试'})[r.status] || '请求失败（' + r.status + '）'), {status:r.status});
  return r.json();
}
const post = (path, data) => api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const emit = payload => post('bridge/send', {session,payload});
function gates(message) {
  window.dispatchEvent(new Event("qqwc-logout"));
   $('settings').close(); $('settingsBtn').hidden=true; ++epoch; session = target = ''; online = busy = loaded = false;
  [contacts,previews,rows,drafts,pending].forEach(m=>m.clear()); $('password').value = $('text').value = $('filter').value = $('file').value = '';
  $('desk').classList.remove('active'); $('desk').hidden=true; $('gate').hidden=false; $('loginHint').textContent=message; $('access').close(); $('notice').hidden=true; refresh(); list(); thread(true);
}
function problem(e) { if(e.status===401) gates('登录已过期，请重新登录。'); else notice(e.message || '网络连接失败'); }
function refresh() {
  const f = $('file').files[0]; $('remove').hidden=!f; $('remove').textContent=f?'× '+f.name:'';
  $('composer').hidden=!target; $('send').disabled=busy || !session || !online || (!f && !$('text').value.trim()); $('text').disabled=$('file').disabled=$('remove').disabled=busy;
}
function state(text, ok=false) { $('status').textContent=text; $('status').classList.toggle('online',ok); refresh(); }
function empty(title,body,symbol) { const wrap=node('div','empty'); if(symbol) wrap.append(node('div','seal',symbol)); wrap.append(node('strong','',title),node('p','',body)); return wrap; }
function list() {
  const q=$('filter').value.trim().toLowerCase(), frag=document.createDocumentFragment(); $('count').textContent=contacts.size;
  for(const [id,c] of contacts){if(!(id+' '+c.name).toLowerCase().includes(q)) continue;
    const b=node('button','contact'), d=node('div'); b.setAttribute('aria-current',String(id===target)); b.onclick=()=>select(id);
    d.append(node('strong','',c.name||id),node('small','',previews.get(id)||((id.startsWith('group:')?'群聊':'私聊')+' · '+id.split(':')[1]))); b.append(node('span','avatar',Array.from(c.name||id.split(':')[1])[0]),d);frag.append(b);
  } if(!frag.childNodes.length)frag.append(empty(q?'没有匹配会话':'暂无会话',q?'试试昵称或号码':'授权号码后，收到的消息会出现在这里。')); $('contacts').replaceChildren(frag);
}
function scheduleList(){if(!redraw)redraw=requestAnimationFrame(()=>{redraw=0;list();});}
function media(b,s){const m=/^\/?files\/((?:img_)?[a-f0-9]{32}(?:\.[a-z0-9]{1,10})?)$/i.exec(s.url||'');
  if(!m){b.append(node('span','',s.type==='image'?'〔图片尚无本地缓存〕':'〔文件暂不可用：'+(s.name||'附件')+'〕')); return;}
  const a=node('a');a.href='files/'+m[1];a.download=s.name||m[1];if(s.type==='image'){const img=node('img');img.alt='聊天图片（点击下载）';img.loading='lazy';img.src=a.href;a.append(img);}else a.textContent='↓ '+(s.name||'下载文件'); b.append(a);
}
function thread(scroll=false){const box=$('messages'),bottom=scroll||box.scrollHeight-box.scrollTop-box.clientHeight<80, frag=document.createDocumentFragment();
  $('title').textContent=target?(contacts.get(target)?.name||target):'聊天'; $('sub').textContent=target?((target.startsWith('group:')?'群聊':'私聊')+' / '+target.split(':')[1]):'';
  if(!rows.size)frag.append(target?empty(loaded?'还没有聊天记录':'正在同步记录',loaded?'发送第一条消息，开始这次对话。':'请等待消息通道返回历史记录。','◌'):empty('选择一个会话','从会话列表打开对话，查看消息与附件。','✦'));
  for(const m of rows.values()){const mine=m.direction==='outgoing', w=node('article','msg'+(mine?' mine':'')), b=node('div','bubble');w.append(node('div','meta',(mine?'我':m.sender_name||m.sender_id||'对方')+' · '+(m.time||'')),b);
    if(m.is_recalled)b.textContent='消息已撤回';else {let parts=m.segments||[];if(!parts.length)parts=[{type:'text',text:m.content},...(m.media_url?[{type:'image',url:m.media_url}]:[]),...(m.file_url?[{type:'file',url:m.file_url,name:m.file_name}]:[])];for(const s of parts){if(s.type==='text')b.append(document.createTextNode(s.text||''));else if(s.type==='image'||s.type==='file')media(b,s);else if(s.type!=='reply')b.append(document.createTextNode(s.text||'〔'+s.type+'〕'));}if(!b.hasChildNodes())b.textContent=m.content||'〔消息〕';}frag.append(w);
  }box.replaceChildren(frag);if(bottom)box.scrollTop=box.scrollHeight;
}
function select(id){if(busy && id!==target)return notice('请等待当前提交完成');if(id!==target){if(target)drafts.set(target,$('text').value);target=id;rows.clear();loaded=false;$('text').value=drafts.get(id)||'';$('file').value='';} $('desk').classList.add('active');list();thread(true);refresh();if(session)emit({type:'get_history',target_id:id}).catch(problem);}
function event(d){switch(d.type){case 'status':online=!!d.connected;state(online?'QQ 在线':d.napcat_connected?'QQ 未登录':'NapCat 未连接',online);break;
 case 'contact_add':contacts.set(d.contact.id,d.contact);scheduleList();if(d.contact.id===target)$('title').textContent=d.contact.name||target;break;
 case 'history_data':if(target===d.target_id){rows.clear();for(const m of d.messages||[])rows.set(m.message_id,m);loaded=true;thread(true);}break;
 case 'clear_history':previews.delete(d.target_id);scheduleList();if(target===d.target_id){rows.clear();loaded=true;thread();}break;
 case 'message':window.dispatchEvent(new CustomEvent('qqwc-message',{detail:d}));previews.set(d.target_id,d.content||'新消息');scheduleList(); // fall through
 case 'message_updated':case 'message_recalled':if(target===d.target_id){rows.set(d.message_id,{...rows.get(d.message_id),...d});thread();}if(d.type==='message_recalled'){previews.delete(d.target_id);scheduleList();}break;
 case 'send_result':if(d.status!=='pending'){pending.delete(d.request_id);notice((contacts.get(d.target_id)?.name||d.target_id)+'：'+(d.content||d.status));}break;
 case 'toast':notice(d.content);break;}}
async function connect(){window.dispatchEvent(new Event("qqwc-login"));const gen=++epoch;$('settingsBtn').hidden=false;$('gate').hidden=true;$('desk').hidden=false;list();thread();let delay=1000;
 while(gen===epoch){try{state('正在连接消息通道…');const r=await post('bridge/connect',{});if(gen!==epoch)return;session=r.session;state('Web 已连 · 正在同步');if(target)await emit({type:'get_history',target_id:target});for(const [id,t] of pending)await emit({type:'get_send_result',request_id:id,target_id:t});
 while(gen===epoch){const p=await api('bridge/poll?session='+encodeURIComponent(session));if(gen!==epoch)return;for(const msg of p.messages||[])event(JSON.parse(msg));if(p.closed)throw new Error('通道已关闭');delay=1000;}
 }catch(e){if(gen!==epoch)return;session='';online=false;if(e.status===401){problem(e);return;}state('连接中断 · 等待重连');await new Promise(resolve=>setTimeout(resolve,delay));delay=Math.min(delay*2,15000);}}
}
$('login').onsubmit=async e=>{e.preventDefault();$('enter').disabled=true;try{await post('login',{password:$('password').value});$('password').value='';connect();}catch(err){$('loginHint').textContent=err.status===401?'WebToken 不正确，请重试。':err.message;}finally{$('enter').disabled=false;}};
$('logout').onclick=async()=>{try{await post('logout',{});gates('已安全登出。');}catch(e){problem(e);}};
$('add').onclick=()=>{$('peer').value='';$('access').showModal();$('peer').focus();};$('cancel').onclick=()=>$('access').close();
$('allowForm').onsubmit=async e=>{e.preventDefault();const id=$('peer').value;$('allow').disabled=true;try{const cfg=await api('settings');if((cfg.blacklist||[]).includes(id))throw new Error('此号码在黑名单中，未更改授权。');if(!(cfg.whitelist||[]).includes(id))await post('settings',{revision:cfg.revision,whitelist:[...(cfg.whitelist||[]),id]});$('access').close();notice('已授权 '+id+'，等待首条消息。');}catch(err){$('access').close();problem(err);}finally{$('allow').disabled=false;}};
$('filter').oninput=list;$('back').onclick=()=>$('desk').classList.remove('active');$('text').oninput=refresh;$('file').onchange=()=>{if($('file').files[0]?.size>50*1024*1024){$('file').value='';notice('附件不能超过 50 MiB');}refresh();};$('remove').onclick=()=>{$('file').value='';refresh();};
$('text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!$('send').disabled)$('composer').requestSubmit();}};
const uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
$('composer').onsubmit=async e=>{e.preventDefault();if($('send').disabled)return;const gen=epoch,t=target,req=uuid(),f=$('file').files[0],payload={type:'send_message',target_id:t,msg_type:t.split(':')[0],request_id:req,content:$('text').value.trim()};busy=true;refresh();let submitted=false;
 try{if(f){const fd=new FormData(),uid=uuid(),image=/^image\/(png|jpeg|gif|webp|avif)$/i.test(f.type);fd.append('target_id',t);fd.append('upload_id',uid);fd.append(image?'image':'file',f);notice('正在上传附件…');const up=await api('upload',{method:'POST',body:fd});Object.assign(payload,{file_local_path:up.local_path,file_orig_name:up.orig_name,file_upload_id:up.upload_id,file_is_image:image});}
 if(gen!==epoch)return;if(!session||!online)throw new Error('连接已中断，尚未发送');pending.set(req,t);submitted=true;notice('已提交，等待 QQ 确认…');await emit(payload);if(gen!==epoch)return;$('text').value=$('file').value='';drafts.delete(t);
 }catch(err){if(gen===epoch){if(submitted&&!err.status)notice('提交结果未知，请先检查聊天记录，不要重复发送。');else problem(err);}}finally{if(gen===epoch){busy=false;refresh();}}};
(async()=>{$('enter').disabled=true;try{const s=await api('session');if(s.authenticated)connect();else gates('请输入 WebToken。');}catch(e){gates(e.status===401?'请输入 WebToken。':e.message);}finally{$('enter').disabled=false;}})();

// Paths resolve from the parent of the configured panel URL (e.g. /foo/bar → /foo/api/...).
// Same-origin POST fetch sends the browser's Origin and HttpOnly session cookie.
let adminRun=0;
function adminFields(){
 $('adminSlug').disabled=!$('adminCompat').checked;
 $('proxyFields').hidden=!$('adminProxy').checked;
 $('adminPeers').required=$('adminProxy').checked;
 $('wsAddress').textContent='NapCat 连接地址：'+$('adminUrl').value.replace(/^http/,'ws').replace(/\/+$/,'')+$('adminNap').value;
}
function tabs(mode){window.qqwcPrefs.leave();const config=mode==='config';$('configTab').setAttribute('aria-pressed',config);$('diagTab').setAttribute('aria-pressed',!config);$('configForm').hidden=true;$('diagPanel').hidden=config;$('adminMsg').textContent='正在读取…';}
function adminError(e){if(e.status===401)problem(e);else $('adminMsg').textContent=e.message||'请求失败，请重试。';}
async function loadConfig(){const gen=++adminRun;tabs('config');try{
 const c=await api('admin/config');if(gen!==adminRun)return;
 $('adminWeb').value=$('adminKey').value='';$('adminMethod').value=c.connection_method||'ws_server';$('adminPath').value=c.panel_path;$('adminCompat').checked=c.compat_enabled;$('adminSlug').value=c.compat_slug||'nr';$('adminNap').value=c.napcat_path;$('adminUrl').value=c.public_url;$('adminProxy').checked=c.proxy_enabled;$('adminOnly').checked=c.proxy_only;$('adminPeers').value=(c.trusted_proxies||[]).join('\n');adminFields();$('adminMsg').textContent='';$('configForm').hidden=false;
 }catch(e){if(gen===adminRun)adminError(e);}}
async function loadDiagnostics(){const gen=++adminRun;tabs('diagnostics');$('diagList').replaceChildren();try{const d=await api('admin/diagnostics');if(gen!==adminRun)return;
 for(const [key,name,ok,no] of [['web_ready','Web 服务','已就绪','未就绪'],['napcat_connected','NapCat','已连接','未连接'],['qq_online','QQ 账号','在线','离线']]){const wrap=node('div'),value=node('dd','',d[key]===true?ok:d[key]===false?no:'未知');value.dataset.on=String(d[key]===true);wrap.append(node('dt','',name),value);$('diagList').append(wrap);} $('adminMsg').textContent='更新时间：'+new Date().toLocaleTimeString();
 }catch(e){if(gen===adminRun)adminError(e);}}
$('settingsBtn').onclick=()=>{$('settings').showModal();window.qqwcPrefs.open();};$('closeSettings').onclick=()=>$('settings').close();$('settings').onclose=()=>{window.qqwcPrefs.reset();++adminRun;$('adminWeb').value=$('adminKey').value='';};$('configTab').onclick=loadConfig;$('diagTab').onclick=$('diagRefresh').onclick=loadDiagnostics;
$('adminProxy').onchange=$('adminCompat').onchange=$('adminNap').oninput=$('adminUrl').oninput=adminFields;
$('configForm').onsubmit=async e=>{e.preventDefault();$('saveConfig').disabled=true;const proxy=$('adminProxy').checked;const cfg={web_token:$('adminWeb').value,connection_token:$('adminKey').value,connection_method:$('adminMethod').value,panel_path:$('adminPath').value.trim(),compat_enabled:$('adminCompat').checked,compat_slug:$('adminSlug').value.trim()||'nr',public_url:$('adminUrl').value.trim(),proxy_enabled:proxy,proxy_only:proxy&&$('adminOnly').checked,trusted_proxies:proxy?$('adminPeers').value.trim().split(/[\s,，]+/).filter(Boolean):[],napcat_path:$('adminNap').value.trim()};try{const out=await post('admin/config',cfg);const dest=new URL(out.web,location.origin);if(dest.origin!==location.origin)throw Error('无效的面板地址');$('adminWeb').value=$('adminKey').value='';location.replace(dest.href);}catch(err){adminError(err);}finally{$('saveConfig').disabled=false;}};

// Same-origin, locally rendered console controls. Theme selection is not a session credential.
const scheme=matchMedia('(prefers-color-scheme: dark)'),modes=['auto','light','dark'];let pref='auto';try{pref=localStorage.getItem('qqwebchat.theme')||'auto';}catch{}if(!modes.includes(pref))pref='auto';function theme(){document.documentElement.dataset.mode=pref==='auto'?(scheme.matches?'dark':'light'):pref;document.querySelectorAll('.theme').forEach(b=>b.textContent='主题 · '+({auto:'自动',dark:'深色',light:'浅色'}[pref]));}document.querySelectorAll('.theme').forEach(b=>b.onclick=()=>{pref=modes[(modes.indexOf(pref)+1)%3];try{localStorage.setItem('qqwebchat.theme',pref);}catch{}theme();});scheme.addEventListener?.('change',theme);theme();
