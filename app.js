(() => {
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, el = document) => Array.from(el.querySelectorAll(sel));

  const state = {
    user: null,
    page: 'dashboard',
    users: { offset: 0, limit: 20, q: '', total: 0 },
  };

  // ---------- Utilities ----------
  function toast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('fa-IR');
  }

  function fmtTime(ts) {
    if (!ts) return '—';
    const d = new Date(Number(ts) * 1000);
    return d.toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      credentials: 'same-origin',
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.detail || data.message || 'خطا در ارتباط با سرور';
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function showApp() {
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    $('adminName').textContent = state.user?.username || 'admin';
  }

  function showLogin() {
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
  }

  function setPage(page) {
    state.page = page;
    qsa('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === page));
    qsa('.page').forEach((p) => p.classList.add('hidden'));
    const el = $(`page-${page}`);
    if (el) el.classList.remove('hidden');

    const titles = {
      dashboard: ['داشبورد', 'نمای کلی وضعیت ربات و کاربران'],
      users: ['کاربران', 'مشاهده، جستجو و مدیریت کاربران ربات'],
      broadcast: ['پیام همگانی', 'ارسال پیام به کاربران و مشاهده تاریخچه'],
      settings: ['تنظیمات', 'پیکربندی اطلاعات و گزینه‌های پنل'],
    };
    const [t, s] = titles[page] || ['پنل', ''];
    $('pageTitle').textContent = t;
    $('pageSubtitle').textContent = s;

    if (page === 'dashboard') loadDashboard();
    if (page === 'users') loadUsers();
    if (page === 'broadcast') loadBroadcasts();
    if (page === 'settings') loadSettings();
  }

  // ---------- Auth ----------
  async function checkAuth() {
    try {
      const data = await api('/api/me');
      state.user = { username: data.username };
      showApp();
      setPage('dashboard');
    } catch {
      showLogin();
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    const username = $('loginUsername').value.trim();
    const password = $('loginPassword').value;
    const err = $('loginError');
    const btn = $('loginBtn');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'در حال ورود...';
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      state.user = { username: data.username };
      showApp();
      setPage('dashboard');
    } catch (e2) {
      err.textContent = e2.message || 'ورود ناموفق بود.';
    } finally {
      btn.disabled = false;
      btn.textContent = 'ورود به پنل';
    }
  }

  async function logout() {
    try { await api('/api/logout', { method: 'POST' }); } catch {}
    state.user = null;
    showLogin();
  }

  // ---------- Dashboard ----------
  async function loadDashboard() {
    try {
      const data = await api('/api/stats');
      const s = data.stats || {};
      $('statTotal').textContent = fmtNum(s.total_users);
      $('statNew').textContent = fmtNum(s.new_today);
      $('statActiveToday').textContent = fmtNum(s.active_today);
      $('statActiveWeek').textContent = fmtNum(s.active_week);
      $('statPremium').textContent = fmtNum(s.premium_users);
      $('statMessages').textContent = fmtNum(s.total_messages);
      renderDailyChart(data.daily_new_users || []);
      renderTopEvents(data.top_events || []);
      await loadRecentUsers();
    } catch (e) {
      if (e.status === 401) return showLogin();
      toast(e.message, true);
    }
  }

  function renderDailyChart(items) {
    const root = $('dailyChart');
    if (!items.length) {
      root.innerHTML = '<div class="muted center" style="width:100%;padding:40px 0">داده‌ای برای نمایش وجود ندارد.</div>';
      return;
    }
    const max = Math.max(1, ...items.map((x) => Number(x.count || 0)));
    root.innerHTML = items.map((it) => {
      const count = Number(it.count || 0);
      const h = Math.max(4, Math.round((count / max) * 190));
      const day = String(it.day || '').slice(5); // MM-DD
      return `
        <div class="bar-col" title="${escapeHtml(String(it.day))}: ${count}">
          <div class="bar-val">${fmtNum(count)}</div>
          <div class="bar" style="height:${h}px"></div>
          <div class="bar-label">${escapeHtml(day)}</div>
        </div>`;
    }).join('');
  }

  function renderTopEvents(items) {
    const root = $('topEvents');
    if (!items.length) {
      root.innerHTML = '<div class="muted">هنوز رویدادی ثبت نشده.</div>';
      return;
    }
    const max = Math.max(1, ...items.map((x) => Number(x.count || 0)));
    root.innerHTML = items.map((it) => {
      const count = Number(it.count || 0);
      const pct = Math.round((count / max) * 100);
      return `
        <div class="event-row">
          <div class="event-name">${escapeHtml(it.kind || '—')}</div>
          <div class="event-bar-bg"><div class="event-bar-fill" style="width:${pct}%"></div></div>
          <div class="event-count">${fmtNum(count)}</div>
        </div>`;
    }).join('');
  }

  async function loadRecentUsers() {
    const body = $('recentUsersBody');
    try {
      const data = await api('/api/users?limit=8&offset=0');
      const items = data.items || [];
      if (!items.length) {
        body.innerHTML = '<tr><td colspan="5" class="muted center">کاربری یافت نشد.</td></tr>';
        return;
      }
      body.innerHTML = items.map(userRowHtmlMini).join('');
    } catch (e) {
      body.innerHTML = `<tr><td colspan="5" class="muted center">${escapeHtml(e.message)}</td></tr>`;
    }
  }

  function userRowHtmlMini(u) {
    const name = escapeHtml(((u.first_name || '') + ' ' + (u.last_name || '')).trim() || 'بدون نام');
    const username = u.username ? '@' + escapeHtml(u.username) : '—';
    const status = u.is_banned
      ? '<span class="pill pill-bad">مسدود</span>'
      : '<span class="pill pill-ok">فعال</span>';
    return `
      <tr>
        <td><div class="user-name">${name}</div></td>
        <td><span class="mono">${escapeHtml(u.user_id)}</span></td>
        <td>${username}</td>
        <td>${fmtTime(u.last_seen)}</td>
        <td>${status}</td>
      </tr>`;
  }

  // ---------- Users ----------
  async function loadUsers() {
    const body = $('usersBody');
    body.innerHTML = '<tr><td colspan="7" class="muted center">در حال بارگذاری...</td></tr>';
    try {
      const { offset, limit, q } = state.users;
      const data = await api(`/api/users?limit=${limit}&offset=${offset}&q=${encodeURIComponent(q)}`);
      state.users.total = data.total || 0;
      const items = data.items || [];
      $('usersCountLabel').textContent = `${fmtNum(state.users.total)} کاربر`;
      if (!items.length) {
        body.innerHTML = '<tr><td colspan="7" class="muted center">کاربری یافت نشد.</td></tr>';
      } else {
        body.innerHTML = items.map(userRowHtml).join('');
      }
      const from = state.users.total === 0 ? 0 : offset + 1;
      const to = Math.min(offset + items.length, state.users.total);
      $('usersPageInfo').textContent = `${fmtNum(from)} تا ${fmtNum(to)} از ${fmtNum(state.users.total)}`;
      bindUserActions();
    } catch (e) {
      if (e.status === 401) return showLogin();
      body.innerHTML = `<tr><td colspan="7" class="muted center">${escapeHtml(e.message)}</td></tr>`;
    }
  }

  function userRowHtml(u) {
    const name = escapeHtml(((u.first_name || '') + ' ' + (u.last_name || '')).trim() || 'بدون نام');
    const username = u.username ? '@' + escapeHtml(u.username) : '—';
    const banned = !!u.is_banned;
    const status = banned
      ? '<span class="pill pill-bad">مسدود</span>'
      : '<span class="pill pill-ok">فعال</span>';
    const actionBtn = banned
      ? `<button class="btn btn-success btn-sm" data-unban="${u.user_id}">رفع مسدودیت</button>`
      : `<button class="btn btn-danger btn-sm" data-ban="${u.user_id}">مسدود کردن</button>`;
    return `
      <tr>
        <td>
          <div class="user-name">${name}</div>
          <div class="user-sub">${u.is_premium ? '💎 پریمیوم' : 'کاربر عادی'}</div>
        </td>
        <td><span class="mono">${escapeHtml(u.user_id)}</span></td>
        <td>${username}</td>
        <td>${fmtNum(u.message_count || 0)}</td>
        <td>${fmtTime(u.last_seen)}</td>
        <td>${status}</td>
        <td>${actionBtn}</td>
      </tr>`;
  }

  function bindUserActions() {
    qsa('[data-ban]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-ban'));
        if (!confirm(`کاربر ${id} مسدود شود؟`)) return;
        try {
          await api('/api/ban', { method: 'POST', body: JSON.stringify({ user_id: id, banned: true }) });
          toast('کاربر مسدود شد.');
          loadUsers();
        } catch (e) { toast(e.message, true); }
      });
    });
    qsa('[data-unban]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.getAttribute('data-unban'));
        try {
          await api('/api/ban', { method: 'POST', body: JSON.stringify({ user_id: id, banned: false }) });
          toast('مسدودیت کاربر برداشته شد.');
          loadUsers();
        } catch (e) { toast(e.message, true); }
      });
    });
  }

  // ---------- Broadcast ----------
  async function loadBroadcasts() {
    const root = $('broadcastHistory');
    try {
      const data = await api('/api/broadcasts');
      const items = data.items || [];
      if (!items.length) {
        root.innerHTML = '<div class="muted">هنوز پیامی ارسال نشده است.</div>';
        return;
      }
      root.innerHTML = items.map((b) => `
        <div class="broadcast-item">
          <div class="broadcast-meta">
            <span>${fmtTime(b.created_at)}</span>
            <span class="badge-sent">موفق: ${fmtNum(b.sent_count)}</span>
            <span class="badge-fail">ناموفق: ${fmtNum(b.failed_count)}</span>
          </div>
          <div class="broadcast-text">${escapeHtml(b.text || '')}</div>
        </div>
      `).join('');
    } catch (e) {
      if (e.status === 401) return showLogin();
      root.innerHTML = `<div class="muted">${escapeHtml(e.message)}</div>`;
    }
  }

  async function sendBroadcast() {
    const text = $('broadcastText').value.trim();
    const onlyActive = $('broadcastOnlyActive').checked;
    const status = $('broadcastStatus');
    const btn = $('sendBroadcastBtn');
    if (!text) { toast('متن پیام را وارد کنید.', true); return; }
    if (!confirm('پیام همگانی ارسال شود؟')) return;
    btn.disabled = true;
    status.textContent = 'در حال ارسال...';
    try {
      const data = await api('/api/broadcast', {
        method: 'POST',
        body: JSON.stringify({ text, only_active: onlyActive }),
      });
      status.textContent = `ارسال شد: ${fmtNum(data.sent)} موفق، ${fmtNum(data.failed)} ناموفق`;
      $('broadcastText').value = '';
      toast('پیام همگانی ارسال شد.');
      loadBroadcasts();
      loadDashboard();
    } catch (e) {
      status.textContent = '';
      toast(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Settings ----------
  async function loadSettings() {
    try {
      const data = await api('/api/settings');
      const s = data.settings || {};
      $('setWelcome').value = s.welcome_text || '';
      $('setSupport').value = s.support_username || '';
      $('setForceJoin').value = s.force_join_channel || '';
      $('setNotes').value = s.bot_notes || '';
    } catch (e) {
      if (e.status === 401) return showLogin();
      toast(e.message, true);
    }
  }

  async function saveSettings() {
    const btn = $('saveSettingsBtn');
    const status = $('settingsStatus');
    btn.disabled = true;
    status.textContent = 'در حال ذخیره...';
    try {
      await api('/api/settings', {
        method: 'POST',
        body: JSON.stringify({
          welcome_text: $('setWelcome').value,
          support_username: $('setSupport').value,
          force_join_channel: $('setForceJoin').value,
          bot_notes: $('setNotes').value,
        }),
      });
      status.textContent = 'ذخیره شد.';
      toast('تنظیمات ذخیره شد.');
    } catch (e) {
      status.textContent = '';
      toast(e.message, true);
    } finally {
      btn.disabled = false;
      setTimeout(() => { status.textContent = ''; }, 2500);
    }
  }

  // ---------- Wiring ----------
  function bind() {
    $('loginForm').addEventListener('submit', handleLogin);
    $('logoutBtn').addEventListener('click', logout);
    $('refreshBtn').addEventListener('click', () => {
      if (state.page === 'dashboard') loadDashboard();
      if (state.page === 'users') loadUsers();
      if (state.page === 'broadcast') loadBroadcasts();
      if (state.page === 'settings') loadSettings();
      toast('بروزرسانی شد.');
    });

    qsa('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => setPage(btn.dataset.page));
    });
    qsa('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => setPage(btn.getAttribute('data-goto')));
    });

    $('userSearchBtn').addEventListener('click', () => {
      state.users.q = $('userSearch').value.trim();
      state.users.offset = 0;
      loadUsers();
    });
    $('userSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        state.users.q = $('userSearch').value.trim();
        state.users.offset = 0;
        loadUsers();
      }
    });
    $('prevUsers').addEventListener('click', () => {
      state.users.offset = Math.max(0, state.users.offset - state.users.limit);
      loadUsers();
    });
    $('nextUsers').addEventListener('click', () => {
      if (state.users.offset + state.users.limit < state.users.total) {
        state.users.offset += state.users.limit;
        loadUsers();
      }
    });

    $('sendBroadcastBtn').addEventListener('click', sendBroadcast);
    $('saveSettingsBtn').addEventListener('click', saveSettings);
  }

  function startClock() {
    const tick = () => {
      const d = new Date();
      $('clock').textContent = d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    };
    tick();
    setInterval(tick, 15000);
  }

  // ---------- Init ----------
  bind();
  startClock();
  checkAuth();
})();
