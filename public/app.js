/* BotForge / بات‌ساز frontend */
(() => {
  const state = {
    page: 'dashboard',
    bots: [],
    templates: [],
    currentBot: null,
    currentCommands: [],
    currentRules: [],
    currentMessages: [],
    selectedTemplateId: 'personal',
    filter: 'all',
    search: '',
  };

  const $ = (id) => document.getElementById(id);
  const q = (sel, ctx=document) => ctx.querySelector(sel);
  const qa = (sel, ctx=document) => Array.from(ctx.querySelectorAll(sel));

  const catLabels = { personal: 'شخصی', support: 'پشتیبانی', shop: 'فروشگاه', feedback: 'دریافت پیام', community: 'گروه/کانال', custom: 'سفارشی' };

  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function fmtDate(s) {
    if (!s) return '—';
    const d = new Date(String(s).replace(' ', 'T') + 'Z');
    if (isNaN(d)) return String(s).slice(0,16);
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  }
  function toFa(n) { return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]); }
  function toast(msg, type='') {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (type||'');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.remove(); }, 3400);
  }

  async function api(path, opts={}) {
    const res = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(opts.headers||{}) }, ...opts });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || ('خطا (' + res.status + ')'));
      err.data = data;
      throw err;
    }
    return data;
  }

  function confirmDialog({ title, text, okText = 'حذف', danger = true }) {
    return new Promise((resolve) => {
      const modal = $('confirmModal');
      $('confirmTitle').textContent = title;
      $('confirmText').textContent = text;
      const okBtn = $('confirmOkBtn');
      const cancelBtn = $('confirmCancelBtn');
      okBtn.textContent = okText;
      okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      modal.classList.add('show');
      const cleanup = (val) => { modal.classList.remove('show'); okBtn.onclick = null; cancelBtn.onclick = null; modal.onclick = null; resolve(val); };
      okBtn.onclick = () => cleanup(true);
      cancelBtn.onclick = () => cleanup(false);
      modal.onclick = (e) => { if (e.target === modal) cleanup(false); };
    });
  }

  /* ---------- Navigation ---------- */
  function showPage(name) {
    state.page = name;
    qa('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
    qa('.nav-item[data-page]').forEach(btn => btn.classList.toggle('active', btn.dataset.page === name));
    $('sidebar').classList.remove('open');
    const ov = $('sidebarOverlay'); if (ov) ov.classList.remove('show');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'dashboard') renderDashboard();
    if (name === 'bots') renderBotsPage();
    if (name === 'create') renderCreatePage();
  }
  function openBot(id) { loadBot(id).catch(e => toast(e.message, 'error')); }

  /* ---------- Data ---------- */
  async function loadAll() {
    const [botsRes, tplRes] = await Promise.all([api('/api/bots'), api('/api/templates')]);
    state.bots = botsRes.bots || [];
    state.templates = tplRes.templates || [];
    renderSidebarRecents(); renderStats(); renderDashboard(); renderCreatePage();
  }
  async function refreshBotsSilently() {
    try {
      const res = await api('/api/bots');
      state.bots = res.bots || [];
      renderSidebarRecents(); renderStats();
      if (state.page === 'dashboard') renderDashboard();
      if (state.page === 'bots') renderBotsPage();
      if (state.currentBot) {
        const b = state.bots.find(x => x.id === state.currentBot.id);
        if (b) { state.currentBot = { ...state.currentBot, ...b }; syncEditorHeader(); }
      }
    } catch {}
  }
  async function loadBot(id) {
    const data = await api('/api/bots/' + id);
    state.currentBot = data.bot;
    state.currentCommands = (data.commands || []).map(normalizeCommand);
    state.currentRules = (data.rules || []).map(normalizeRule);
    state.currentMessages = [];
    renderEditor();
    showPage('editor');
    loadMessages(id).catch(() => {});
  }
  async function loadMessages(id) {
    const data = await api('/api/bots/' + id + '/messages?limit=100');
    state.currentMessages = data.messages || [];
    if (state.currentBot && state.currentBot.id === id) renderMessages();
  }

  /* ---------- Sidebar / stats ---------- */
  function renderSidebarRecents() {
    $('navBotCount').textContent = String(state.bots.length);
    const wrap = $('recentList');
    if (!state.bots.length) { wrap.innerHTML = '<div class="recent-empty">هنوز رباتی نساخته‌اید.</div>'; return; }
    wrap.innerHTML = state.bots.slice(0, 5).map(b => `
      <button class="recent-item" data-open-bot="${b.id}">
        <span class="recent-dot ${b.status === 'running' ? 'on' : ''}"></span>
        <span class="recent-name">${esc(b.name)}</span>
        <span class="recent-meta">${esc(catLabels[b.category] || 'سفارشی')}</span>
      </button>`).join('');
    qa('[data-open-bot]', wrap).forEach(btn => btn.addEventListener('click', () => openBot(Number(btn.dataset.openBot))));
  }
  function renderStats() {
    $('statTotalBots').textContent = toFa(state.bots.length);
    $('statRunningBots').textContent = toFa(state.bots.filter(b => b.status === 'running').length);
    $('statMessages').textContent = toFa(state.bots.reduce((a,b) => a + (Number(b.messages_count)||0), 0));
    $('statRules').textContent = toFa(state.bots.reduce((a,b) => a + (Number(b.rules_count)||0), 0));
  }
  function statusLabel(s) { return s === 'running' ? 'فعال' : s === 'error' ? 'خطا' : 'متوقف'; }
  function statusClass(s) { return s === 'running' ? 'running' : s === 'error' ? 'error' : 'stopped'; }

  /* ---------- Dashboard ---------- */
  function renderDashboard() { renderDashboardBots(); renderQuickTemplates(); }
  function renderDashboardBots() {
    const wrap = $('dashboardBotList');
    if (!state.bots.length) {
      wrap.innerHTML = `<div class="empty-state"><div class="empty-icon">🤖</div><div class="empty-title">هنوز رباتی ندارید</div><div class="empty-text">اولین ربات تلگرام خود را در چند دقیقه بسازید. بدون نیاز به کدنویسی.</div><button class="btn btn-primary" id="emptyCreateBtn">ساخت اولین ربات</button></div>`;
      $('emptyCreateBtn')?.addEventListener('click', () => showPage('create'));
      return;
    }
    wrap.innerHTML = state.bots.slice(0, 5).map(botRowHTML).join('');
    bindBotRowActions(wrap);
  }
  function botRowHTML(b) {
    const initial = esc((b.name || 'ر').trim()[0] || 'ر');
    const meta = esc(catLabels[b.category] || 'سفارشی');
    const username = b.username ? '@' + esc(b.username) : 'بدون یوزرنیم';
    return `
      <div class="bot-row" data-open-bot="${b.id}">
        <div class="bot-avatar" style="background:${esc(b.avatar_color || '#6C5CE7')}">${initial}</div>
        <div class="bot-row-info">
          <div class="bot-row-name">${esc(b.name)}</div>
          <div class="bot-row-meta"><span>${meta}</span><span class="meta-dot"></span><span class="mono" style="font-size:11px;color:#7A868C;">${username}</span></div>
        </div>
        <div class="bot-row-actions">
          <span class="status-pill ${statusClass(b.status)}">${statusLabel(b.status)}</span>
          <button class="icon-btn" data-toggle-bot="${b.id}" title="${b.status==='running'?'توقف':'اجرا'}">
            ${b.status === 'running'
              ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><rect x="7" y="6" width="3" height="12" rx="1" fill="currentColor"/><rect x="14" y="6" width="3" height="12" rx="1" fill="currentColor"/></svg>'
              : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M8 6.5v11l9-5.5L8 6.5Z" fill="currentColor"/></svg>'}
          </button>
        </div>
      </div>`;
  }
  function bindBotRowActions(wrap) {
    qa('[data-open-bot]', wrap).forEach(el => el.addEventListener('click', (e) => { if (e.target.closest('[data-toggle-bot]')) return; openBot(Number(el.dataset.openBot)); }));
    qa('[data-toggle-bot]', wrap).forEach(btn => btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.toggleBot);
      const bot = state.bots.find(x => x.id === id);
      if (!bot) return;
      btn.disabled = true;
      try {
        if (bot.status === 'running') await api('/api/bots/'+id+'/stop', { method: 'POST' });
        else await api('/api/bots/'+id+'/start', { method: 'POST' });
        toast(bot.status === 'running' ? 'ربات متوقف شد.' : 'ربات اجرا شد.', 'success');
        await refreshBotsSilently();
      } catch (err) { toast(err.message, 'error'); await refreshBotsSilently(); }
      finally { btn.disabled = false; }
    }));
  }
  function renderQuickTemplates() {
    const wrap = $('quickTemplates');
    const picks = state.templates.filter(t => ['personal','support','shop','feedback'].includes(t.id));
    wrap.innerHTML = picks.map(t => `
      <button class="quick-template" data-pick-template="${esc(t.id)}">
        <div class="qt-icon" style="background:${esc(t.color)}1A;color:${esc(t.color)}">${esc(t.icon)}</div>
        <div style="min-width:0"><div class="qt-name">${esc(t.name)}</div><div class="qt-desc">${esc(t.description)}</div></div>
        <span class="qt-arrow"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="m15 6-6 6 6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      </button>`).join('');
    qa('[data-pick-template]', wrap).forEach(btn => btn.addEventListener('click', () => { state.selectedTemplateId = btn.dataset.pickTemplate; showPage('create'); }));
  }

  /* ---------- Bots page ---------- */
  function renderBotsPage() {
    const wrap = $('botsGrid');
    const qv = (state.search || '').trim().toLowerCase();
    let items = state.bots.slice();
    if (state.filter !== 'all') items = items.filter(b => b.status === state.filter);
    if (qv) items = items.filter(b => (b.name||'').toLowerCase().includes(qv) || (b.username||'').toLowerCase().includes(qv) || (catLabels[b.category]||'').includes(qv));
    if (!items.length) {
      wrap.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><div class="empty-icon">🔎</div><div class="empty-title">${state.bots.length ? 'نتیجه‌ای پیدا نشد' : 'هنوز رباتی ندارید'}</div><div class="empty-text">${state.bots.length ? 'فیلتر یا عبارت جستجو را تغییر دهید.' : 'برای شروع یک ربات جدید بسازید.'}</div>${state.bots.length ? '' : '<button class="btn btn-primary" id="botsEmptyCreateBtn">ساخت ربات جدید</button>'}</div>`;
      $('botsEmptyCreateBtn')?.addEventListener('click', () => showPage('create'));
      return;
    }
    wrap.innerHTML = items.map(b => {
      const initial = esc((b.name||'ر').trim()[0] || 'ر');
      const meta = esc(catLabels[b.category] || 'سفارشی');
      return `
        <div class="bot-card">
          <div class="bot-card-top">
            <div style="display:flex;gap:14px;align-items:center;min-width:0;">
              <div class="bot-avatar" style="background:${esc(b.avatar_color||'#6C5CE7')}">${initial}</div>
              <div style="min-width:0;"><div class="bot-card-name">${esc(b.name)}</div><div class="bot-card-cat">${meta}</div></div>
            </div>
            <span class="status-pill ${statusClass(b.status)}">${statusLabel(b.status)}</span>
          </div>
          <div class="bot-card-desc">${esc(b.description || 'بدون توضیحات. برای شخصی‌سازی این ربات وارد تنظیمات شوید.')}</div>
          <div class="bot-card-stats">
            <div class="bcs"><strong>${toFa(b.commands_count || 0)}</strong><span>دستور</span></div>
            <div class="bcs"><strong>${toFa(b.rules_count || 0)}</strong><span>پاسخ</span></div>
            <div class="bcs"><strong>${toFa(b.messages_count || 0)}</strong><span>پیام</span></div>
          </div>
          <div class="bot-card-foot">
            <span class="mono" style="font-size:12px;color:#7A868C;direction:ltr;">${b.username ? '@'+esc(b.username) : '—'}</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="btn btn-ghost btn-sm" data-toggle-bot="${b.id}">${b.status==='running'?'توقف':'اجرا'}</button>
              <button class="btn btn-soft btn-sm" data-open-bot="${b.id}">مدیریت</button>
            </div>
          </div>
        </div>`;
    }).join('');
    bindBotRowActions(wrap);
  }

  /* ---------- Create ---------- */
  function renderCreatePage() {
    const grid = $('templateGrid');
    if (!grid) return;
    grid.innerHTML = state.templates.map(t => `
      <button type="button" class="template-card ${state.selectedTemplateId === t.id ? 'selected' : ''}" data-template-id="${esc(t.id)}">
        <div class="template-card-top">
          <div class="template-icon" style="background:${esc(t.color)}18;color:${esc(t.color)}">${esc(t.icon)}</div>
          <span class="template-check">${state.selectedTemplateId === t.id ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="m5 12 4 4 10-9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span>
        </div>
        <div class="template-name">${esc(t.name)}</div>
        <div class="template-desc">${esc(t.description)}</div>
      </button>`).join('');
    qa('[data-template-id]', grid).forEach(btn => btn.addEventListener('click', () => {
      state.selectedTemplateId = btn.dataset.templateId;
      const tpl = state.templates.find(x => x.id === state.selectedTemplateId);
      const nameInput = $('createName');
      if (tpl && nameInput && !nameInput.dataset.touched) nameInput.value = tpl.name;
      renderCreatePage();
    }));
  }
  async function handleCreateSubmit(e) {
    e.preventDefault();
    const name = $('createName').value.trim();
    const token = $('createToken').value.trim();
    const owner = $('createOwner').value.trim();
    if (!name) { toast('نام ربات را وارد کنید.', 'error'); return; }
    const btn = $('createSubmitBtn'); btn.disabled = true;
    try {
      const data = await api('/api/bots', { method: 'POST', body: JSON.stringify({ name, token, owner_name: owner, templateId: state.selectedTemplateId }) });
      toast('ربات ساخته شد.', 'success');
      $('createName').value = ''; $('createName').dataset.touched = ''; $('createToken').value = ''; $('createOwner').value = '';
      await refreshBotsSilently();
      if (data.bot && data.bot.id) openBot(data.bot.id); else showPage('bots');
    } catch (err) { toast(err.message, 'error'); }
    finally { btn.disabled = false; }
  }

  /* ---------- Editor ---------- */
  function normalizeCommand(c) { return { command: (c.command||'').replace(/^\//,''), description: c.description||'', response_type: c.response_type||'text', response_text: c.response_text||'', buttons: Array.isArray(c.buttons) ? c.buttons : [] }; }
  function normalizeRule(r) { return { title: r.title||'', trigger_type: r.trigger_type||'keyword', trigger_value: r.trigger_value||'', response_text: r.response_text||'', enabled: r.enabled !== false && r.enabled !== 0 }; }

  function syncEditorHeader() {
    const b = state.currentBot; if (!b) return;
    $('editorAvatar').textContent = (b.name||'ر').trim()[0] || 'ر';
    $('editorAvatar').style.background = b.avatar_color || '#6C5CE7';
    $('editorBotName').textContent = b.name || 'ربات';
    $('editorCategoryLabel').textContent = catLabels[b.category] || 'ربات';
    const metaParts = [];
    if (b.username) metaParts.push('@' + b.username);
    metaParts.push(b.status === 'running' ? 'در حال اجرا' : b.status === 'error' ? 'دارای خطا' : 'متوقف');
    if (b.last_error) metaParts.push(b.last_error);
    $('editorBotMeta').textContent = metaParts.join(' • ');
    const pill = $('editorStatusPill');
    pill.className = 'status-pill ' + statusClass(b.status);
    pill.textContent = statusLabel(b.status);
    const runBtn = $('editorToggleRunBtn');
    runBtn.textContent = b.status === 'running' ? 'توقف ربات' : 'اجرای ربات';
    runBtn.className = 'btn ' + (b.status === 'running' ? 'btn-ghost' : 'btn-soft');
    $('editorMsgCount').textContent = toFa(b.messages_count || 0);
    $('editorCmdCount').textContent = toFa(state.currentCommands.length);
    $('editorRuleCount').textContent = toFa(state.currentRules.length);
  }

  function renderEditor() {
    const b = state.currentBot; if (!b) return;
    syncEditorHeader();
    $('overviewWelcome').value = b.welcome_message || '';
    $('overviewFallback').value = b.fallback_message || '';
    $('overviewToken').value = b.token || '';
    $('tokenStatus').textContent = ''; $('tokenStatus').className = 'token-status';
    $('settingsName').value = b.name || '';
    $('settingsOwner').value = b.owner_name || '';
    $('settingsCategory').value = b.category || 'custom';
    $('settingsDescription').value = b.description || '';
    renderCommands(); renderRules(); renderMessages();
    switchTab('overview');
  }
  function switchTab(name) {
    qa('.tab[data-tab]').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    qa('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  }

  function renderCommands() {
    const wrap = $('commandsList');
    $('commandsEmpty').style.display = state.currentCommands.length ? 'none' : 'block';
    wrap.innerHTML = state.currentCommands.map((c, i) => `
      <div class="item-card" data-cmd-index="${i}">
        <div class="item-card-head">
          <div class="item-card-title"><span class="item-index">${toFa(i+1)}</span><span>دستور /${esc(c.command || 'cmd')}</span></div>
          <div class="item-card-actions"><button class="item-remove" data-remove-cmd="${i}" title="حذف"><svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 7l1 13h10l1-13M9 7V5h6v2M5 7h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button></div>
        </div>
        <div class="item-grid">
          <div class="field field-sm"><label class="label">نام دستور (انگلیسی)</label><input class="input ltr" data-cmd-field="command" data-cmd-i="${i}" value="${esc(c.command)}" placeholder="start" /></div>
          <div class="field field-sm"><label class="label">عنوان دکمه / توضیح کوتاه</label><input class="input" data-cmd-field="description" data-cmd-i="${i}" value="${esc(c.description)}" placeholder="مثلاً: درباره ما" /></div>
        </div>
        <div class="item-row field field-sm"><label class="label">متن پاسخ ربات</label><textarea class="input textarea" data-cmd-field="response_text" data-cmd-i="${i}" rows="3" placeholder="پاسخی که ربات می‌دهد...">${esc(c.response_text)}</textarea></div>
        <div class="item-row field field-sm"><label class="label">دکمه‌های کیبورد (با کاما جدا کنید)</label><input class="input" data-cmd-field="buttons" data-cmd-i="${i}" value="${esc((c.buttons||[]).join('، '))}" placeholder="مثلاً: قیمت‌ها، تماس با ما" /><div class="field-hint">اختیاری. بعد از این پاسخ به کاربر نشان داده می‌شوند.</div></div>
      </div>`).join('');
    qa('[data-cmd-field]', wrap).forEach(el => el.addEventListener('input', onCmdFieldChange));
    qa('[data-remove-cmd]', wrap).forEach(btn => btn.addEventListener('click', () => { state.currentCommands.splice(Number(btn.dataset.removeCmd), 1); renderCommands(); syncEditorHeader(); }));
  }
  function onCmdFieldChange(e) {
    const i = Number(e.target.dataset.cmdI); const field = e.target.dataset.cmdField; if (!state.currentCommands[i]) return;
    if (field === 'buttons') state.currentCommands[i].buttons = e.target.value.split(/[,،\n]+/).map(s => s.trim()).filter(Boolean).slice(0,12);
    else state.currentCommands[i][field] = e.target.value;
    if (field === 'command') { /* update title live */ const card = e.target.closest('.item-card'); const t = card && card.querySelector('.item-card-title span:last-child'); if (t) t.textContent = 'دستور /' + (e.target.value || 'cmd'); }
    syncEditorHeader();
  }
  function collectCommandsFromDOM() {
    qa('.item-card[data-cmd-index]').forEach(card => {
      const i = Number(card.dataset.cmdIndex); if (!state.currentCommands[i]) return;
      const get = (f) => card.querySelector('[data-cmd-field="'+f+'"]');
      const cmd = get('command'), desc = get('description'), resp = get('response_text'), btns = get('buttons');
      if (cmd) state.currentCommands[i].command = cmd.value;
      if (desc) state.currentCommands[i].description = desc.value;
      if (resp) state.currentCommands[i].response_text = resp.value;
      if (btns) state.currentCommands[i].buttons = btns.value.split(/[,،\n]+/).map(s=>s.trim()).filter(Boolean).slice(0,12);
    });
  }
  function addCommand() { state.currentCommands.push({ command: 'command'+(state.currentCommands.length+1), description: '', response_type: 'text', response_text: '', buttons: [] }); renderCommands(); syncEditorHeader(); }
  async function saveCommands() {
    if (!state.currentBot) return; collectCommandsFromDOM();
    const btn = $('saveCommandsBtn'); btn.disabled = true;
    try { const data = await api('/api/bots/' + state.currentBot.id + '/commands', { method: 'PUT', body: JSON.stringify({ commands: state.currentCommands }) }); state.currentCommands = (data.commands || []).map(normalizeCommand); renderCommands(); syncEditorHeader(); toast('دستورها ذخیره شد.', 'success'); }
    catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }

  function renderRules() {
    const wrap = $('rulesList');
    $('rulesEmpty').style.display = state.currentRules.length ? 'none' : 'block';
    wrap.innerHTML = state.currentRules.map((r, i) => `
      <div class="item-card" data-rule-index="${i}">
        <div class="item-card-head">
          <div class="item-card-title"><span class="item-index">${toFa(i+1)}</span><span>${esc(r.title || 'پاسخ خودکار')}</span></div>
          <div class="item-card-actions">
            <label class="toggle-wrap"><span>${r.enabled ? 'فعال' : 'غیرفعال'}</span><button type="button" class="toggle ${r.enabled ? 'on' : ''}" data-rule-toggle="${i}" aria-label="تغییر وضعیت"></button></label>
            <button class="item-remove" data-remove-rule="${i}" title="حذف"><svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 7l1 13h10l1-13M9 7V5h6v2M5 7h14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button>
          </div>
        </div>
        <div class="item-grid-3">
          <div class="field field-sm"><label class="label">عنوان (برای خودتان)</label><input class="input" data-rule-field="title" data-rule-i="${i}" value="${esc(r.title)}" placeholder="مثلاً: سوال درباره قیمت" /></div>
          <div class="field field-sm"><label class="label">نوع تطابق</label>
            <select class="input" data-rule-field="trigger_type" data-rule-i="${i}">
              <option value="keyword" ${r.trigger_type==='keyword'?'selected':''}>شامل کلمه</option>
              <option value="contains" ${r.trigger_type==='contains'?'selected':''}>شامل عبارت</option>
              <option value="exact" ${r.trigger_type==='exact'?'selected':''}>دقیقاً برابر</option>
              <option value="regex" ${r.trigger_type==='regex'?'selected':''}>الگوی پیشرفته (Regex)</option>
              <option value="any" ${r.trigger_type==='any'?'selected':''}>هر پیامی</option>
            </select>
          </div>
          <div class="field field-sm"><label class="label">کلمه/عبارت Trigger</label><input class="input" data-rule-field="trigger_value" data-rule-i="${i}" value="${esc(r.trigger_value)}" placeholder="مثلاً: قیمت" ${r.trigger_type==='any'?'disabled':''} /></div>
        </div>
        <div class="item-row field field-sm"><label class="label">پاسخ ربات</label><textarea class="input textarea" data-rule-field="response_text" data-rule-i="${i}" rows="3" placeholder="متنی که ربات در جواب ارسال می‌کند...">${esc(r.response_text)}</textarea></div>
      </div>`).join('');
    qa('[data-rule-field]', wrap).forEach(el => el.addEventListener('input', onRuleFieldChange));
    qa('[data-rule-field]', wrap).forEach(el => el.addEventListener('change', onRuleFieldChange));
    qa('[data-remove-rule]', wrap).forEach(btn => btn.addEventListener('click', () => { state.currentRules.splice(Number(btn.dataset.removeRule), 1); renderRules(); syncEditorHeader(); }));
    qa('[data-rule-toggle]', wrap).forEach(btn => btn.addEventListener('click', () => { const i = Number(btn.dataset.ruleToggle); if (!state.currentRules[i]) return; state.currentRules[i].enabled = !state.currentRules[i].enabled; renderRules(); }));
  }
  function onRuleFieldChange(e) {
    const i = Number(e.target.dataset.ruleI); const field = e.target.dataset.ruleField; if (!state.currentRules[i]) return;
    state.currentRules[i][field] = e.target.value;
    if (field === 'trigger_type') renderRules(); // to toggle disabled state
    if (field === 'title') { const card = e.target.closest('.item-card'); const t = card && card.querySelector('.item-card-title span:last-child'); if (t) t.textContent = e.target.value || 'پاسخ خودکار'; }
  }
  function collectRulesFromDOM() {
    qa('.item-card[data-rule-index]').forEach(card => {
      const i = Number(card.dataset.ruleIndex); if (!state.currentRules[i]) return;
      const get = (f) => card.querySelector('[data-rule-field="'+f+'"]');
      ['title','trigger_type','trigger_value','response_text'].forEach(f => { const el = get(f); if (el) state.currentRules[i][f] = el.value; });
    });
  }
  function addRule() { state.currentRules.push({ title: '', trigger_type: 'keyword', trigger_value: '', response_text: '', enabled: true }); renderRules(); syncEditorHeader(); }
  async function saveRules() {
    if (!state.currentBot) return; collectRulesFromDOM();
    const btn = $('saveRulesBtn'); btn.disabled = true;
    try { const data = await api('/api/bots/' + state.currentBot.id + '/rules', { method: 'PUT', body: JSON.stringify({ rules: state.currentRules }) }); state.currentRules = (data.rules || []).map(normalizeRule); renderRules(); syncEditorHeader(); toast('پاسخ‌ها ذخیره شد.', 'success'); }
    catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }

  function renderMessages() {
    const wrap = $('messagesList');
    $('messagesEmpty').style.display = state.currentMessages.length ? 'none' : 'block';
    wrap.innerHTML = state.currentMessages.slice().reverse().map(m => {
      const out = m.direction === 'out';
      const name = out ? 'ربات' : (m.from_name || 'کاربر');
      const initial = esc((name.trim()[0] || '?'));
      return `
        <div class="msg-item ${out ? 'out' : ''}">
          <div class="msg-avatar">${initial}</div>
          <div class="msg-body">
            <div class="msg-top"><span class="msg-name">${esc(name)}</span><span class="msg-meta">${esc(fmtDate(m.created_at))}${m.chat_id ? ' • chat: ' + esc(m.chat_id) : ''}</span></div>
            <div class="msg-text">${esc(m.text || '')}</div>
          </div>
        </div>`;
    }).join('');
  }

  /* ---------- Editor actions ---------- */
  async function toggleRun() {
    const b = state.currentBot; if (!b) return;
    const btn = $('editorToggleRunBtn'); btn.disabled = true;
    try {
      if (b.status === 'running') { await api('/api/bots/'+b.id+'/stop', { method:'POST' }); toast('ربات متوقف شد.', 'success'); }
      else { await api('/api/bots/'+b.id+'/start', { method:'POST' }); toast('ربات با موفقیت اجرا شد.', 'success'); }
      await refreshBotsSilently();
      const fresh = state.bots.find(x => x.id === b.id);
      if (fresh) { state.currentBot = { ...state.currentBot, ...fresh }; syncEditorHeader(); }
    } catch (err) { toast(err.message, 'error'); await refreshBotsSilently(); const fresh = state.bots.find(x=>x.id===b.id); if (fresh) { state.currentBot = {...state.currentBot, ...fresh}; syncEditorHeader(); } }
    finally { btn.disabled = false; }
  }

  async function saveOverview() {
    const b = state.currentBot; if (!b) return;
    const btn = $('saveOverviewBtn'); btn.disabled = true;
    try {
      const payload = { welcome_message: $('overviewWelcome').value, fallback_message: $('overviewFallback').value };
      const data = await api('/api/bots/'+b.id, { method:'PUT', body: JSON.stringify(payload) });
      state.currentBot = { ...state.currentBot, ...data.bot }; syncEditorHeader(); await refreshBotsSilently(); toast('ذخیره شد.', 'success');
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }

  async function saveToken() {
    const b = state.currentBot; if (!b) return;
    const token = $('overviewToken').value.trim();
    const btn = $('saveTokenBtn'); btn.disabled = true;
    try {
      const data = await api('/api/bots/'+b.id, { method:'PUT', body: JSON.stringify({ token }) });
      state.currentBot = { ...state.currentBot, ...data.bot }; syncEditorHeader(); await refreshBotsSilently(); toast('توکن ذخیره شد.', 'success');
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }

  async function testToken() {
    const b = state.currentBot; if (!b) return;
    const token = $('overviewToken').value.trim();
    const st = $('tokenStatus');
    if (!token) { st.className='token-status err'; st.textContent='اول توکن را وارد کنید.'; return; }
    const btn = $('testTokenBtn'); btn.disabled = true; st.className='token-status'; st.textContent='در حال بررسی...';
    try {
      const data = await api('/api/bots/'+b.id+'/test-token', { method:'POST', body: JSON.stringify({ token }) });
      st.className='token-status ok';
      st.textContent = '✅ توکن معتبر است. نام ربات: ' + (data.bot.first_name || '') + (data.bot.username ? ' (@' + data.bot.username + ')' : '');
      // store username locally
      if (data.bot && data.bot.username) { state.currentBot.username = data.bot.username; syncEditorHeader(); await refreshBotsSilently(); }
    } catch (err) { st.className='token-status err'; st.textContent = '❌ ' + err.message; }
    finally { btn.disabled = false; }
  }

  async function saveSettings() {
    const b = state.currentBot; if (!b) return;
    const btn = $('saveSettingsBtn'); btn.disabled = true;
    try {
      const payload = {
        name: $('settingsName').value.trim(),
        owner_name: $('settingsOwner').value.trim(),
        category: $('settingsCategory').value,
        description: $('settingsDescription').value.trim(),
      };
      if (!payload.name) { toast('نام ربات نمی‌تواند خالی باشد.', 'error'); btn.disabled = false; return; }
      const data = await api('/api/bots/'+b.id, { method:'PUT', body: JSON.stringify(payload) });
      state.currentBot = { ...state.currentBot, ...data.bot }; syncEditorHeader(); await refreshBotsSilently(); toast('تنظیمات ذخیره شد.', 'success');
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  }

  async function deleteCurrentBot() {
    const b = state.currentBot; if (!b) return;
    const ok = await confirmDialog({ title: 'حذف ربات', text: `آیا از حذف «${b.name}» مطمئن هستید؟ این کار قابل بازگشت نیست.`, okText: 'حذف ربات', danger: true });
    if (!ok) return;
    try {
      await api('/api/bots/'+b.id, { method:'DELETE' });
      toast('ربات حذف شد.', 'success');
      state.currentBot = null;
      await refreshBotsSilently();
      showPage('bots');
    } catch (err) { toast(err.message, 'error'); }
  }

  /* ---------- Bindings ---------- */
  function bindUI() {
    // nav
    qa('.nav-item[data-page]').forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.page)));
    $('dashCreateBtn').addEventListener('click', () => showPage('create'));
    $('botsCreateBtn').addEventListener('click', () => showPage('create'));
    $('viewAllBotsBtn').addEventListener('click', () => showPage('bots'));
    $('topbarCreateBtn').addEventListener('click', () => showPage('create'));

    // mobile sidebar
    const overlay = document.createElement('div');
    overlay.id = 'sidebarOverlay';
    overlay.className = 'sidebar-overlay';
    document.body.appendChild(overlay);
    $('mobileMenuBtn').addEventListener('click', () => { $('sidebar').classList.toggle('open'); overlay.classList.toggle('show'); });
    overlay.addEventListener('click', () => { $('sidebar').classList.remove('open'); overlay.classList.remove('show'); });

    // create form
    $('createBotForm').addEventListener('submit', handleCreateSubmit);
    $('createName').addEventListener('input', () => { $('createName').dataset.touched = '1'; });

    // bots filters
    $('botSearchInput').addEventListener('input', (e) => { state.search = e.target.value; renderBotsPage(); });
    qa('#botFilterPills .pill').forEach(p => p.addEventListener('click', () => {
      qa('#botFilterPills .pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      state.filter = p.dataset.filter;
      renderBotsPage();
    }));

    // editor
    $('editorBackBtn').addEventListener('click', () => showPage('bots'));
    $('editorToggleRunBtn').addEventListener('click', toggleRun);
    $('saveOverviewBtn').addEventListener('click', saveOverview);
    $('saveTokenBtn').addEventListener('click', saveToken);
    $('testTokenBtn').addEventListener('click', testToken);
    $('saveSettingsBtn').addEventListener('click', saveSettings);
    $('deleteBotBtn').addEventListener('click', deleteCurrentBot);
    $('addCommandBtn').addEventListener('click', addCommand);
    $('saveCommandsBtn').addEventListener('click', saveCommands);
    $('addRuleBtn').addEventListener('click', addRule);
    $('saveRulesBtn').addEventListener('click', saveRules);
    $('refreshMessagesBtn').addEventListener('click', () => { if (state.currentBot) loadMessages(state.currentBot.id).then(()=>{renderMessages(); toast('بروزرسانی شد.');}).catch(e=>toast(e.message,'error')); });

    qa('.tab[data-tab]').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  }

  /* ---------- Init ---------- */
  async function init() {
    bindUI();
    try {
      await loadAll();
    } catch (err) {
      console.error(err);
      toast('خطا در ارتباط با سرور. مطمئن شوید سرور اجرا شده است.', 'error');
      // Still render empty state
      renderSidebarRecents(); renderStats(); renderDashboard(); renderCreatePage();
    }
    // periodic refresh for status/messages
    setInterval(refreshBotsSilently, 8000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
