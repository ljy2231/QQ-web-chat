/* QQWebchat display effects. Session and message events are emitted on window. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const defaults = Object.freeze({use_image_host:true, chat_background:false, sound_enabled:true,
    theme:'light', theme_auto:false, dark_start:'20:00', dark_end:'07:00'});
  let cfg = {...defaults}, authenticated = false, haveSettings = false, version = 0;
  let settingsFetch = null, imageFetch = null, current = null, audio = null, clock = null;
  const seen = new Set(), downloadRefs = new Map();
  const sheet = document.createElement('style');
  sheet.textContent = `
    #gate.qqwc-paper, #desk.qqwc-paper{background-image:var(--qqwc-image);background-repeat:no-repeat;background-position:center;background-size:cover;background-attachment:fixed}
    #desk.qqwc-paper{--qqwc-glass:rgba(255,255,255,.55);--qqwc-glass-strong:rgba(255,255,255,.80);--qqwc-glass-soft:rgba(255,255,255,.42)}
    #gate.qqwc-paper{--qqwc-glass:rgba(255,255,255,.62);--qqwc-glass-strong:rgba(255,255,255,.86)}
    :root[data-mode=dark] #desk.qqwc-paper{--qqwc-glass:rgba(23,33,49,.62);--qqwc-glass-strong:rgba(23,33,49,.84);--qqwc-glass-soft:rgba(23,33,49,.48)}
    :root[data-mode=dark] #gate.qqwc-paper{--qqwc-glass:rgba(23,33,49,.68);--qqwc-glass-strong:rgba(23,33,49,.88)}
    #desk.qqwc-paper .contacts{background:var(--qqwc-glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
    #desk.qqwc-paper .thread,#desk.qqwc-paper #messages{background:transparent}
    #desk.qqwc-paper .threadhead,#desk.qqwc-paper #composer{background:var(--qqwc-glass);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
    #desk.qqwc-paper .contacts input,#desk.qqwc-paper .chat-actions button{background:var(--qqwc-glass-soft);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
    #desk.qqwc-paper .contact[aria-current=true]{background:var(--qqwc-glass-soft)}
    #desk.qqwc-paper .bubble{background:var(--qqwc-glass-strong);border-color:rgba(255,255,255,.45)}
    #desk.qqwc-paper .mine .bubble{background:var(--qqwc-glass-strong)}
    #desk.qqwc-paper .meta{background:var(--qqwc-glass-soft);border-radius:5px;padding:1px 5px;width:fit-content}
    #desk.qqwc-paper .mine .meta{margin-left:auto}
    #gate.qqwc-paper .card{background:var(--qqwc-glass);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
    #gate.qqwc-paper .authbar{background:transparent}`;
  document.head.appendChild(sheet);
  function applyOptions(data) {
    if (!data || typeof data !== 'object') return;
    for (const k of Object.keys(defaults)) if (typeof data[k] === typeof defaults[k]) cfg[k] = data[k];
  }
  function minutes(v, fallback) {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)) v = fallback;
    return Number(v.slice(0,2))*60 + Number(v.slice(3));
  }
  function mode() {
    if (!cfg.theme_auto) return cfg.theme === 'dark' ? 'dark' : 'light';
    const d=new Date(), t=d.getHours()*60+d.getMinutes(), a=minutes(cfg.dark_start,'20:00'), b=minutes(cfg.dark_end,'07:00');
    return (a<b ? t>=a && t<b : a>b && (t>=a || t<b)) ? 'dark' : 'light';
  }
  function paintTheme(){if(authenticated && haveSettings && root.dataset.mode!==mode()) root.dataset.mode=mode();}
  const observer=new MutationObserver(paintTheme);
  function syncTheme(){observer.disconnect();clearInterval(clock);clock=null;if(authenticated && haveSettings){paintTheme();observer.observe(root,{attributes:true,attributeFilter:['data-mode']});if(cfg.theme_auto)clock=setInterval(paintTheme,30000);}}
  function restoreGuestTheme(){let m;try{m=localStorage.getItem('qqwebchat.theme');}catch{}root.dataset.mode=m==='dark'||m==='light'?m:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}
  function wantPaper(){return authenticated?cfg.chat_background:cfg.use_image_host;}
  function button(id,show,disabled){const b=$(id);if(b){b.hidden=!show;b.disabled=disabled;}}
  function paintPaper(){
    for(const [id,on] of [['desk',authenticated && cfg.chat_background],['gate',!authenticated && cfg.use_image_host]]){
      const el=$(id);if(!el)continue;el.classList.toggle('qqwc-paper',Boolean(on && current));
      if(on && current)el.style.setProperty('--qqwc-image',`url("${current.url}")`);else el.style.removeProperty('--qqwc-image');
    }
    button('refresh-bg-btn',authenticated && cfg.chat_background,Boolean(imageFetch));
    button('download-bg-btn',authenticated && cfg.chat_background,!current);
    button('save-wallpaper-btn',!authenticated && cfg.use_image_host && Boolean(current),!current);
    const box=$('wallpaperPreview');
    if(box){
      const img=box.querySelector('img'), label=box.querySelector('small'), shown=wantPaper();
      box.hidden=!shown;
      if(shown && current){img.src=current.url;img.hidden=false;label.textContent='图床壁纸已加载 · '+Math.round(current.blob.size/1024)+' KB';}
      else if(shown){img.hidden=true;label.textContent='正在从图床加载壁纸…';}
    }
  }
  function discardPaper(){imageFetch?.abort();imageFetch=null;if(current)URL.revokeObjectURL(current.url);current=null;paintPaper();}
  function revokeDownloads(){for(const [url,t] of downloadRefs){clearTimeout(t);URL.revokeObjectURL(url);}downloadRefs.clear();}
  async function ensurePaper(force=false){
    if(!wantPaper()){discardPaper();return;}
    paintPaper();if(imageFetch || (current && !force))return;
    const ctl=new AbortController();imageFetch=ctl;paintPaper();let url=null;
    try{
      const variant=matchMedia('(max-width: 768px)').matches?'mobile':'desktop';
      const r=await fetch(`api/wallpaper?variant=${variant}`,{cache:'no-store',credentials:'same-origin',signal:ctl.signal});if(!r.ok)throw Error();
      const blob=await r.blob();if(ctl.signal.aborted)return;
      if(!blob.size || !/^image\/(png|jpeg|gif|webp|avif)(;|$)/i.test(blob.type))throw Error();
      url=URL.createObjectURL(blob);const img=new Image();await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;img.src=url;});
      if(ctl.signal.aborted || !wantPaper())return;
      const old=current;current={url,blob};url=null;paintPaper();if(old)URL.revokeObjectURL(old.url);
      $('refresh-bg-btn')?.removeAttribute('title');
    }catch{if(!ctl.signal.aborted){const btn=$('refresh-bg-btn');if(btn)btn.title='壁纸加载失败，点击重试';if(force && typeof notice==='function')notice('壁纸加载失败，请重试');}}
    finally{if(url)URL.revokeObjectURL(url);if(imageFetch===ctl)imageFetch=null;paintPaper();}
  }
  function download(){if(!current || !wantPaper())return;const {blob}=current, link=document.createElement('a');const url=URL.createObjectURL(blob);link.href=url;link.download='QQ-Web-Chat-wallpaper-'+Date.now()+'.'+(({jpeg:'jpg',png:'png',gif:'gif',webp:'webp',avif:'avif'})[blob.type.split('/')[1]]||'img');document.body.appendChild(link);link.click();link.remove();downloadRefs.set(url,setTimeout(()=>{URL.revokeObjectURL(url);downloadRefs.delete(url);},60000));}
  function preload(){if(!audio){audio=new Audio(new URL('static/demo.notify.mp3',location.href));audio.preload='auto';audio.load();}return audio;}
  function play(test=false){if(!authenticated || (!test && (!haveSettings || !cfg.sound_enabled)))return;try{const a=preload();a.currentTime=0;a.play()?.catch(()=>{});}catch{}}
  function stopAudio(){if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio=null;}}
  function received(e){const d=e.detail;if(!authenticated || !d || (d.type && d.type!=='message') || d.direction==='outgoing' || d.is_recalled)return;
    if(d.message_id!=null){const id=JSON.stringify([d.target_id,d.message_id]);if(seen.has(id))return;seen.add(id);if(seen.size>1024)seen.delete(seen.values().next().value);}play();}
  function sync(data){applyOptions(data);haveSettings=authenticated;syncTheme();ensurePaper();if(authenticated && cfg.sound_enabled){try{preload();}catch{}}else stopAudio();}
  async function readOptions(){const v=version, authed=authenticated, ctl=new AbortController();settingsFetch?.abort();settingsFetch=ctl;
    try{const r=await fetch(authed?'api/settings':'api/ui_settings',{credentials:authed?'same-origin':'omit',cache:'no-store',signal:ctl.signal});if(!r.ok)return;const data=await r.json();if(v===version && !ctl.signal.aborted)sync(authed?data:{use_image_host:data.use_image_host===true});}
    catch{} finally{if(settingsFetch===ctl)settingsFetch=null;}}
  function reset(){++version;authenticated=false;haveSettings=false;settingsFetch?.abort();settingsFetch=null;cfg={...defaults};seen.clear();stopAudio();discardPaper();revokeDownloads();syncTheme();restoreGuestTheme();}
  $('refresh-bg-btn')?.addEventListener('click',()=>ensurePaper(true));
  for(const id of ['download-bg-btn','save-wallpaper-btn'])$(id)?.addEventListener('click',download);
  window.addEventListener('qqwc-login',()=>{if(authenticated)return;++version;authenticated=true;cfg={...defaults};discardPaper();readOptions();});
  window.addEventListener('qqwc-settings',e=>{if(authenticated && e.detail){++version;settingsFetch?.abort();sync(e.detail);}});
  window.addEventListener('qqwc-message',received);
  window.addEventListener('qqwc-test-sound',()=>play(true));
  window.addEventListener('qqwc-logout',()=>{reset();readOptions();});
  window.addEventListener('pagehide',reset);
  window.addEventListener('pageshow',e=>{if(e.persisted){authenticated=Boolean($('desk') && !$('desk').hidden);readOptions();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)paintTheme();});
  paintPaper();readOptions();
})();
