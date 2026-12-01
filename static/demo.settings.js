/* Chat preferences: one snapshot and revision per dialog. No changes on tab switch/cancel. */
(()=>{
'use strict';
const el=id=>document.getElementById(id), dialog=el('settings'), form=el('prefsForm'), msg=el('adminMsg');
const tabs=[...dialog.querySelectorAll('[data-pref]')], pages=[...form.querySelectorAll('[data-page]')];
let saved=null, tab='', generation=0, loading=false, saving=false, conflict=false, error='';
function radio(name,on){form.elements[name].value=on?'yes':'no';}
function checked(name){return form.elements[name].value==='yes';}
function range(){el('prefStart').disabled=el('prefEnd').disabled=!el('prefAuto').checked;}
function populate(c){
 el('prefWhite').value=(c.whitelist||[]).join(';'); el('prefBlack').value=(c.blacklist||[]).join(';'); el('prefAdmin').value=c.admin_qq_id||'';
 radio('prefImageHost',c.use_image_host!==false);radio('prefChatBg',!!c.chat_background);radio('prefSound',c.sound_enabled!==false);radio('prefDark',c.theme==='dark');
 el('prefAuto').checked=!!c.theme_auto;el('prefStart').value=c.dark_start||'20:00';el('prefEnd').value=c.dark_end||'07:00';range();
}
function sync(){if(!tab)return;for(const p of pages)p.hidden=p.dataset.page!==tab;for(const b of tabs)b.setAttribute('aria-pressed',String(b.dataset.pref===tab));form.hidden=!saved;el('prefSave').disabled=!saved||saving||conflict;msg.textContent=error||(loading?'正在读取设置…':saving?'正在保存…':'');}
async function load(){const g=generation;loading=true;error='';sync();try{const r=await api('settings');if(g!==generation)return;const data={...(r.settings||r),revision:r.revision??r.settings?.revision};if(!Number.isInteger(data.revision))throw Error('缺少设置版本，无法安全编辑。');saved=data;populate(saved);}catch(e){if(g!==generation)return;if(e.status===401){problem(e);return;}error='读取失败：'+e.message+'。点击分类名称重试。';}finally{if(g===generation){loading=false;sync();}}}
function select(key){++adminRun;el('configForm').hidden=el('diagPanel').hidden=true;el('configTab').setAttribute('aria-pressed','false');el('diagTab').setAttribute('aria-pressed','false');tab=key;if(!saved&&!loading)load();else sync();}
function leave(){tab='';form.hidden=true;for(const b of tabs)b.setAttribute('aria-pressed','false');}
function reset(){generation++;leave();saved=null;loading=saving=conflict=false;error='';form.reset();}
window.qqwcPrefs={open(){reset();select('whitelist');},leave,reset};
for(const b of tabs)b.onclick=()=>select(b.dataset.pref);el('prefAuto').onchange=range;el('prefCancel').onclick=()=>dialog.close();el('prefListen').onclick=()=>window.dispatchEvent(new CustomEvent('qqwc-test-sound'));
function list(id,key){const arr=[...new Set(el(id).value.split(/[;；\n]/).map(x=>x.trim()).filter(Boolean))];if(arr.length>10000||arr.some(x=>! /^[1-9][0-9]{0,19}$/.test(x))){select(key);el(id).focus();throw Error('请输入有效的 QQ 号或群号，多个号码用分号分隔。');}return arr;}
form.onsubmit=async e=>{e.preventDefault();if(!saved||saving||conflict)return;const gen=generation;error='';try{
 const next={whitelist:list('prefWhite','whitelist'),blacklist:list('prefBlack','blacklist'),admin_qq_id:el('prefAdmin').value.trim(),use_image_host:checked('prefImageHost'),chat_background:checked('prefChatBg'),sound_enabled:checked('prefSound'),theme:checked('prefDark')?'dark':'light',theme_auto:el('prefAuto').checked,dark_start:el('prefStart').value,dark_end:el('prefEnd').value};
 if(next.admin_qq_id&&!/^[1-9][0-9]{0,19}$/.test(next.admin_qq_id)){select('admin');el('prefAdmin').focus();throw Error('管理员 QQ 号格式不正确。');}
 if(!next.dark_start||!next.dark_end){select('color');throw Error('请填写完整的黑色时间段。');}
 const patch={revision:saved.revision};for(const [key,val] of Object.entries(next))if(JSON.stringify(saved[key])!==JSON.stringify(val))patch[key]=val;
 if(Object.keys(patch).length===1){dialog.close();return;}
 saving=true;sync();const r=await post('settings',patch);if(!r.ok||!r.settings)throw Error('响应无效，请重新打开设置核实是否已保存。');const cfg={...r.settings,revision:r.revision??r.settings.revision};
 if(gen!==generation)return;window.dispatchEvent(new CustomEvent('qqwc-settings',{detail:cfg}));notice('设置已保存');dialog.close();
 }catch(e){if(gen!==generation)return;if(e.status===401){problem(e);return;}if(e.status===409){conflict=true;error='其他设备已更新设置，草稿未覆盖。请取消并重新打开，核对最新设置。';}else error=e.message||'保存失败，请核实后再试。';}finally{if(gen===generation){saving=false;sync();}}};
})();
