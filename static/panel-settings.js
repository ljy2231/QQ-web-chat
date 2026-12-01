/* Independent settings overlay for the original chat page. Never touches main.js state. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('panel-settings');
  if (!dialog) return;
  const body = $('panel-body'), tabs = $('panel-tabs'), saveBtn = $('panel-save');
  const PAGES = [
    ['whitelist','白名单设置'],['blacklist','黑名单设置'],['admin','管理员设置'],
    ['background','背景设置'],['color','颜色设置'],['sound','提示音设置'],
    ['about','关于'],['deploy','部署与连接'],['diag','诊断']
  ];
  let saved = null, tab = 'whitelist', busy = false, error = '';

  async function api(path, opts = {}) {
    const r = await fetch('api/' + path, { credentials:'same-origin', cache:'no-store', ...opts });
    let data = null;
    try { data = await r.json(); } catch (ignore) {}
    if (!r.ok) {
      const fallback = ({401:'登录已失效',403:'请求被拒绝（同源校验未通过，请直连 IP 打开面板再保存）',409:'设置已被其他设备修改'})[r.status] || ('HTTP ' + r.status);
      throw Object.assign(new Error((data && data.error) || fallback), { status:r.status });
    }
    return data;
  }
  const post = (p, d) => api(p, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(d) });
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  function renderTabs() {
    tabs.innerHTML = PAGES.map(([k, n]) => `<button type="button" class="ps-tab w-full mb-1" data-tab="${k}" aria-pressed="${k===tab}">${n}</button>`).join('');
    tabs.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderTabs(); render(); });
  }

  function page(html) { return `<div class="ps-page active">${html}</div>`; }
  function radios(name, yes, noYes = '是', noNo = '否') {
    return `<label class="ps-choice"><input type="radio" name="${name}" value="yes" ${yes?'checked':''}> ${noYes}</label><label class="ps-choice"><input type="radio" name="${name}" value="no" ${!yes?'checked':''}> ${noNo}</label>`;
  }

  function render() {
    if (!saved) { body.innerHTML = `<p>${error || '正在读取设置…'}</p>`; saveBtn.disabled = true; return; }
    const s = saved;
    if (tab === 'whitelist') body.innerHTML = page(`<h3>白名单设置</h3><p>只有这些 QQ 号 / 群号的消息才会被处理，多个用分号（;）分隔。</p><textarea id="ps-white" placeholder="123456;789012">${esc((s.whitelist||[]).join(';'))}</textarea>`);
    else if (tab === 'blacklist') body.innerHTML = page(`<h3>黑名单设置</h3><p>这些号码的消息会被完全忽略，不回复、不转发。多个用分号（;）分隔。</p><textarea id="ps-black">${esc((s.blacklist||[]).join(';'))}</textarea>`);
    else if (tab === 'admin') body.innerHTML = page(`<h3>管理员设置</h3><p>管理员私聊可使用 = ALL ON/OFF、= CLEAR、= REBOOT；留空则禁用这些管理命令。</p><label for="ps-admin">管理员 QQ 号</label><input id="ps-admin" inputmode="numeric" maxlength="20" value="${esc(s.admin_qq_id||'')}" placeholder="管理员 QQ 号">`);
    else if (tab === 'background') body.innerHTML = page(`<h3>背景设置（所有设备共享）</h3><p>登录页背景是否从图床随机加载。</p><label>使用图床</label>${radios('ps-image', s.use_image_host !== false)}<label>聊天背景</label>${radios('ps-chatbg', !!s.chat_background)}<p>聊天背景默认关闭；开启后聊天区域显示图床图片。</p>`);
    else if (tab === 'color') body.innerHTML = page(`<h3>颜色设置（所有设备共享）</h3><label>主题</label>${radios('ps-theme', s.theme === 'dark', '黑', '白')}<label class="ps-choice"><input type="checkbox" id="ps-auto" ${s.theme_auto?'checked':''}> 自定义切换时间段</label><div class="ps-row"><input type="time" id="ps-start" value="${esc(s.dark_start||'20:00')}"><span>至</span><input type="time" id="ps-end" value="${esc(s.dark_end||'07:00')}"></div><p>启用后，在设定时段内使用黑色主题，其余时间使用白色主题。</p>`);
    else if (tab === 'sound') body.innerHTML = page(`<h3>提示音设置</h3><p>收到新消息时播放一次 QQ 提示音。</p><label>消息提示音</label>${radios('ps-sound', s.sound_enabled !== false, '开启', '关闭')}<button type="button" id="ps-listen" class="px-3 py-1.5 text-sm rounded-md border border-gray-300 text-gray-600 mt-3">试听</button>`);
    else if (tab === 'about') body.innerHTML = page(`<h3>关于 QQ Web Chat</h3><p>QQWebchat 2.3.2 · Copyright © 2026 LJY2231 · 保留所有权</p><p>基于 Web + WS 技术架构</p>`);
    else if (tab === 'deploy') body.innerHTML = page(`<h3>部署与连接</h3><p>修改面板路径、WebToken 或 NapCat 连接参数。保存后可能需要重新进入面板。</p><label for="ps-path">面板路径</label><input id="ps-path" value="${esc(s.panel_path||'/web')}"><label class="ps-choice"><input type="checkbox" id="ps-compat" ${s.compat_enabled?'checked':''}> 启用兼容设备路径</label><label for="ps-slug">兼容设备路径名</label><input id="ps-slug" value="${esc(s.compat_slug||'nr')}" ${s.compat_enabled?'':'disabled'}><label for="ps-nap">NapCat 反向 WS 路径</label><input id="ps-nap" value="${esc(s.napcat_path||'/ws')}"><label for="ps-web">更换 WebToken</label><input id="ps-web" type="password" placeholder="留空表示不修改"><label for="ps-key">更换连接密钥</label><input id="ps-key" type="password" placeholder="留空表示不修改"><small id="ps-ws" class="block mt-2 text-xs text-gray-500"></small><details class="mt-4"><summary class="text-sm font-semibold cursor-pointer">高级设置 · 网络与反向代理</summary><label for="ps-url">公开地址</label><input id="ps-url" value="${esc(s.public_url||'')}"><label class="ps-choice"><input type="checkbox" id="ps-proxy" ${s.proxy_enabled?'checked':''}> 启用反向代理</label><div id="ps-proxybox"><label for="ps-peers">受信代理 IP / CIDR</label><textarea id="ps-peers" class="min-h-[70px]">${esc((s.trusted_proxies||[]).join('\\n'))}</textarea><small class="block mt-1 mb-2 text-xs text-gray-500">填写反向代理访问本服务时使用的来源 IP。Docker 端口映射下通常是 172.17.0.1/32 这类网桥地址，填 127.0.0.1 一般无效。</small><label class="ps-choice"><input type="checkbox" id="ps-only" ${s.proxy_only?'checked':''}> Web 面板仅反代可用</label><small class="block mt-1 text-xs text-gray-500">开启后只有受信代理能打开面板，配错会导致无法访问（保存时会校验并拒绝）。</small></div></details>`);
    else if (tab === 'diag') body.innerHTML = page(`<h3>诊断</h3><p>分别检查 Web 后端、NapCat 连接和 QQ 登录状态。</p><div id="ps-diag"><p>正在读取…</p></div><button type="button" id="ps-refresh" class="px-3 py-1.5 text-sm rounded-md border border-gray-300 text-gray-600 mt-3">刷新</button>`);
    bind();
    saveBtn.style.display = (tab === 'about' || tab === 'diag') ? 'none' : '';
    saveBtn.disabled = busy;
  }

  function val(name) { const e = document.querySelector(`#panel-body input[name="${name}"]:checked`); return e && e.value === 'yes'; }
  function bind() {
    const listen = $('ps-listen'); if (listen) listen.onclick = () => { try { const a = new Audio('/static/qq_notify.mp3'); a.play(); } catch {} };
    const auto = $('ps-auto'), start = $('ps-start'), end = $('ps-end');
    if (auto) auto.onchange = () => { start.disabled = end.disabled = !auto.checked; };
    if (auto && !auto.checked) start.disabled = end.disabled = true;
    const compat = $('ps-compat'), slug = $('ps-slug');
    if (compat && slug) compat.onchange = () => { slug.disabled = !compat.checked; };
    const proxy = $('ps-proxy'); if (proxy) proxy.onchange = () => { const box = $('ps-proxybox'); if (box) box.style.display = proxy.checked ? '' : 'none'; };
    if (proxy && !proxy.checked) { const box = $('ps-proxybox'); if (box) box.style.display = 'none'; }
    const url = $('ps-url'), nap = $('ps-nap'), ws = $('ps-ws');
    if (url && nap && ws) { const sync = () => ws.textContent = 'NapCat 连接地址：' + url.value.replace(/^http/, 'ws').replace(/\/+$/, '') + nap.value; url.oninput = nap.oninput = sync; sync(); }
    const refresh = $('ps-refresh'); if (refresh) refresh.onclick = loadDiag;
    if (tab === 'diag') loadDiag();
  }

  async function loadDiag() {
    const box = $('ps-diag'); if (!box) return;
    try {
      const d = await api('admin/diagnostics');
      box.innerHTML = [['web_ready','Web 服务','已就绪','未就绪'],['napcat_connected','NapCat','已连接','未连接'],['qq_online','QQ 账号','在线','离线']]
        .map(([k,n,y,no]) => `<div class="ps-diag"><span>${n}</span><b class="${d[k]?'ps-ok':'ps-off'}">${d[k]===true?y:d[k]===false?no:'未知'}</b></div>`).join('');
    } catch (e) { box.innerHTML = `<p class="ps-err">${esc(e.message)}</p>`; }
  }

  async function load() {
    error = '', saved = null; render();
    try { saved = await api('settings'); }
    catch (e) { if (e.status === 401) { location.reload(); return; } error = '读取设置失败：' + e.message; }
    render();
  }

  function ids(v) { return [...new Set(String(v).split(/[;；\\n]/).map(x => x.trim()).filter(Boolean))]; }

  async function savePrefs() {
    const next = {};
    if (tab === 'whitelist') next.whitelist = ids($('ps-white').value);
    if (tab === 'blacklist') next.blacklist = ids($('ps-black').value);
    if (tab === 'admin') next.admin_qq_id = $('ps-admin').value.trim();
    if (tab === 'background') { next.use_image_host = val('ps-image'); next.chat_background = val('ps-chatbg'); }
    if (tab === 'color') { next.theme = val('ps-theme') ? 'dark' : 'light'; next.theme_auto = $('ps-auto').checked; next.dark_start = $('ps-start').value; next.dark_end = $('ps-end').value; }
    if (tab === 'sound') next.sound_enabled = val('ps-sound');
    if (next.admin_qq_id && !/^[1-9][0-9]{0,19}$/.test(next.admin_qq_id)) throw new Error('管理员 QQ 号格式不正确');
    if (next.whitelist?.some(x => !/^[1-9][0-9]{0,19}$/.test(x)) || next.blacklist?.some(x => !/^[1-9][0-9]{0,19}$/.test(x))) throw new Error('号码格式不正确');
    const patch = { revision: saved.revision };
    for (const [k, v] of Object.entries(next)) if (JSON.stringify(saved[k]) !== JSON.stringify(v)) patch[k] = v;
    if (Object.keys(patch).length === 1) { close(); return; }
    await post('settings', patch);
    location.reload();
  }

  async function saveDeploy() {
    const cfg = {
      web_token: $('ps-web').value, connection_token: $('ps-key').value,
      connection_method: saved.connection_method || 'ws_server',
      panel_path: $('ps-path').value.trim(), compat_enabled: $('ps-compat').checked,
      compat_slug: $('ps-slug').value.trim() || 'nr', napcat_path: $('ps-nap').value.trim(),
      public_url: $('ps-url').value.trim(), proxy_enabled: $('ps-proxy').checked,
      proxy_only: $('ps-only')?.checked || false,
      trusted_proxies: $('ps-proxy').checked ? $('ps-peers').value.split(/[\\s,，]+/).filter(Boolean) : []
    };
    const out = await post('admin/config', cfg);
    location.replace(new URL(out.web, location.origin).href);
  }

  saveBtn.onclick = async () => {
    if (busy || !saved) return; busy = true; saveBtn.disabled = true;
    try { tab === 'deploy' ? await saveDeploy() : await savePrefs(); }
    catch (e) { const p = document.querySelector('#panel-body .ps-page'); if (p) p.insertAdjacentHTML('afterbegin', `<p class="ps-err">${esc(e.message)}</p>`); }
    finally { busy = false; saveBtn.disabled = false; }
  };
  function close() { dialog.classList.remove('open'); }
  function open() { dialog.classList.add('open'); load(); }
  $('panel-close').onclick = $('panel-cancel').onclick = close;
  $('panel-mask').onclick = close;

  document.addEventListener('click', e => {
    if (e.target.closest('#settings-btn')) { e.preventDefault(); e.stopPropagation(); open(); }
  }, true);

  renderTabs(); render();
})();
