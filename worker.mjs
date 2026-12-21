// Cloudflare Worker + Durable Object backend for BotForge / باتساز
// Serves the static frontend from ./public and implements the same JSON API
// as the local Express server. Bot polling runs via Durable Object alarms.

const TEMPLATES = [
  {
    id: 'personal', name: 'ربات شخصی', icon: '👤', color: '#6C5CE7', category: 'personal',
    description: 'یک ربات شخصی برای معرفی خودتان، لینکها و پاسخ سریع به مخاطبان.',
    welcome_message: 'سلام! 👋\nبه ربات شخصی من خوش آمدید.\nاز منوی زیر یکی از گزینهها را انتخاب کنید.',
    fallback_message: 'متوجه نشدم 🤔\nلطفا از دکمههای منو استفاده کنید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! 👋\nبه ربات شخصی من خوش آمدید.', buttons: ['درباره من', 'راههای ارتباطی', 'لینکها'] },
      { command: 'about', description: 'درباره من', response_type: 'text', response_text: 'من [نام شما] هستم.\nاینجا میتوانید درباره خودتان بنویسید.', buttons: [] },
      { command: 'contact', description: 'راههای ارتباطی', response_type: 'text', response_text: '📞 ایمیل: you@example.com\nتلگرام: @username', buttons: [] },
    ],
    rules: [
      { title: 'درباره من', trigger_type: 'exact', trigger_value: 'درباره من', response_text: 'من [نام شما] هستم.', enabled: true },
      { title: ' راههای ارتباطی', trigger_type: 'exact', trigger_value: 'راههای ارتباطی', response_text: '📞 ایمیل: you@example.com', enabled: true },
      { title: 'لینکها', trigger_type: 'exact', trigger_value: 'لینکها', response_text: '🔗 وبسایت: https://example.com', enabled: true },
      { title: 'سلام', trigger_type: 'keyword', trigger_value: 'سلام', response_text: 'سلام! خوش آمدید 🌸', enabled: true },
    ],
  },
  {
    id: 'support', name: 'پشتیبانی و FAQ', icon: '💬', color: '#00B894', category: 'support',
    description: 'پاسخ خودکار به سوالات پرتکرار و راهنمایی مشتریان.',
    welcome_message: 'سلام! 👋\nبه ربات پشتیبانی خوش آمدید.',
    fallback_message: 'پاسخ این سوال ثبت نشده. لطفا با @support تماس بگیرید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! 👋\nسوال خود را انتخاب کنید.', buttons: ['ساعات کاری', 'قیمتها', 'تماس با ما'] },
      { command: 'hours', description: 'ساعات کاری', response_type: 'text', response_text: '🕒 شنبه تا چهارشنبه ۹ تا ۱۸', buttons: [] },
    ],
    rules: [
      { title: 'ساعات کاری', trigger_type: 'keyword', trigger_value: 'ساعت', response_text: '🕒 شنبه تا چهارشنبه ۹ تا ۱۸', enabled: true },
      { title: 'قیمت', trigger_type: 'keyword', trigger_value: 'قیمت', response_text: '💰 لیست قیمتها در وبسایت موجود است.', enabled: true },
      { title: 'تماس', trigger_type: 'keyword', trigger_value: 'تماس', response_text: '📞 تلگرام: @support', enabled: true },
      { title: 'سلام', trigger_type: 'keyword', trigger_value: 'سلام', response_text: 'سلام! خوش آمدید 🌷', enabled: true },
    ],
  },
  {
    id: 'shop', name: 'فروشگاه ساده', icon: '🛍️', color: '#F39C12', category: 'shop',
    description: 'نمایش محصولات، قیمتها و دریافت سفارش به صورت ساده.',
    welcome_message: 'به فروشگاه ما خوش آمدید! 🛍️',
    fallback_message: 'لطفا از منوی فروشگاه انتخاب کنید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'به فروشگاه ما خوش آمدید! 🛍️', buttons: ['محصولات', 'قیمتها', 'ثبت سفارش'] },
      { command: 'products', description: 'محصولات', response_type: 'text', response_text: '📦 محصول اول / دوم / سوم', buttons: [] },
    ],
    rules: [
      { title: 'محصولات', trigger_type: 'exact', trigger_value: 'محصولات', response_text: '📦 محصولات: ۱، ۲، ۳', enabled: true },
      { title: 'قیمتها', trigger_type: 'exact', trigger_value: 'قیمتها', response_text: '💳 لیست قیمتها', enabled: true },
      { title: 'سفارش', trigger_type: 'keyword', trigger_value: 'سفارش', response_text: '📝 نام محصول و شماره تماس خود را بفرستید.', enabled: true },
    ],
  },
  {
    id: 'feedback', name: 'دریافت پیام ناشناس', icon: '📩', color: '#E84393', category: 'feedback',
    description: 'گیرنده پیام و بازخورد از کاربران.',
    welcome_message: 'پیام خود را بنویسید تا برای من ارسال شود.',
    fallback_message: 'پیام شما دریافت شد ✅',
    commands: [{ command: 'start', description: 'شروع', response_type: 'text', response_text: 'پیام خود را بنویسید.', buttons: [] }],
    rules: [{ title: 'پاسخ پیشفرض', trigger_type: 'any', trigger_value: '*', response_text: 'پیام شما دریافت شد ✅\nممنون!', enabled: true }],
  },
  {
    id: 'community', name: 'خوشآمدگویی و قوانین', icon: '👥', color: '#0984E3', category: 'community',
    description: 'نمایش قوانین، لینکها و اطلاعات گروه/کانال.',
    welcome_message: 'خوش آمدید! 👋',
    fallback_message: 'لطفا یکی از گزینههای منو را انتخاب کنید.',
    commands: [{ command: 'start', description: 'شروع', response_type: 'text', response_text: 'خوش آمدید! 👋', buttons: ['قوانین', 'لینک کانال'] }],
    rules: [
      { title: 'قوانین', trigger_type: 'exact', trigger_value: 'قوانین', response_text: '📜 احترام به دیگران، ممنوعیت اسپم', enabled: true },
      { title: 'کانال', trigger_type: 'exact', trigger_value: 'لینک کانال', response_text: '📣 https://t.me/yourchannel', enabled: true },
    ],
  },
  {
    id: 'custom', name: 'ربات سفارشی', icon: '✨', color: '#2D3436', category: 'custom',
    description: 'از صفر شروع کنید و هر رفتاری را تعریف کنید.',
    welcome_message: 'سلام! به ربات من خوش آمدید.',
    fallback_message: 'پیام شما دریافت شد.',
    commands: [{ command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! به ربات من خوش آمدید.', buttons: [] }],
    rules: [],
  },
];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const pickColor = () => ['#6C5CE7', '#00B894', '#0984E3', '#E17055', '#E84393', '#F39C12'][Math.floor(Math.random() * 6)];

function shapeBot(bot) {
  if (!bot) return null;
  const { commands, rules, messages, offset, ...rest } = bot;
  return { ...rest, isRunning: bot.status === 'running' };
}

function cleanCommands(input) {
  return (Array.isArray(input) ? input : [])
    .filter((c) => c && (c.command || c.response_text))
    .map((c) => ({
      command: String(c.command || '').trim().replace(/^\//, '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32) || 'cmd',
      description: String(c.description || '').slice(0, 120),
      response_type: c.response_type === 'menu' ? 'menu' : 'text',
      response_text: String(c.response_text || '').slice(0, 4000),
      buttons: Array.isArray(c.buttons) ? c.buttons.map((b) => String(b).slice(0, 64)).filter(Boolean).slice(0, 12) : [],
    }));
}

function cleanRules(input) {
  const allowed = ['keyword', 'contains', 'exact', 'regex', 'any'];
  return (Array.isArray(input) ? input : [])
    .map((r) => ({
      title: String(r.title || '').slice(0, 80),
      trigger_type: allowed.includes(r.trigger_type) ? r.trigger_type : 'keyword',
      trigger_value: String(r.trigger_value || '').slice(0, 200),
      response_text: String(r.response_text || '').slice(0, 4000),
      enabled: r.enabled !== false,
    }))
    .filter((r) => r.response_text || r.trigger_value || r.trigger_type === 'any');
}

function matchRule(rule, text) {
  if (rule.enabled === false) return false;
  const value = String(rule.trigger_value || '');
  const t = String(text || '');
  switch (rule.trigger_type) {
    case 'exact': return t.trim() === value.trim();
    case 'contains': return t.includes(value);
    case 'keyword': return value ? t.toLowerCase().includes(value.toLowerCase()) : false;
    case 'regex':
      try { return new RegExp(value, 'i').test(t); } catch { return false; }
    case 'any': return true;
    default: return false;
  }
}

async function telegram(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

export class BotSuite {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async read() {
    const data = await this.state.storage.get('data');
    return data || { nextId: 1, bots: [] };
  }

  async write(data) {
    await this.state.storage.put('data', data);
  }

  async listBots() { const d = await this.read(); return d.bots.map(shapeBot); }

  async getBot(id) { const d = await this.read(); return d.bots.find((b) => b.id === Number(id)) || null; }

  async createBot(input) {
    const d = await this.read();
    const template = input.templateId ? TEMPLATES.find((t) => t.id === input.templateId) : null;
    const base = template || {};
    const bot = {
      id: d.nextId++,
      name: String(input.name || base.name || 'ربات جدید').slice(0, 80),
      token: String(input.token || '').trim(),
      category: input.category || base.category || 'custom',
      description: String(input.description || base.description || '').slice(0, 400),
      welcome_message: String(input.welcome_message || base.welcome_message || 'سلام! به ربات خوش آمدید 👋').slice(0, 4000),
      fallback_message: String(input.fallback_message || base.fallback_message || 'متوجه پیام شما نشدم.').slice(0, 4000),
      owner_name: String(input.owner_name || '').slice(0, 80),
      avatar_color: input.avatar_color || base.color || pickColor(),
      username: '',
      status: 'stopped',
      last_error: '',
      created_at: new Date().toISOString(),
      offset: 0,
      commands: cleanCommands(template ? template.commands : [{ command: 'start', description: 'شروع', response_type: 'text', response_text: input.welcome_message || 'سلام!', buttons: [] }]),
      rules: cleanRules(template ? template.rules : []),
      messages: [],
    };
    d.bots.push(bot);
    await this.write(d);
    return shapeBot(bot);
  }

  async updateBot(id, patch) {
    const d = await this.read();
    const bot = d.bots.find((b) => b.id === Number(id));
    if (!bot) return null;
    const allowed = ['name', 'token', 'category', 'description', 'welcome_message', 'fallback_message', 'owner_name', 'avatar_color', 'username'];
    for (const k of allowed) {
      if (k in patch) bot[k] = typeof patch[k] === 'string' ? patch[k].trim() : patch[k];
    }
    await this.write(d);
    return shapeBot(bot);
  }

  async deleteBot(id) {
    const d = await this.read();
    const i = d.bots.findIndex((b) => b.id === Number(id));
    if (i < 0) return false;
    d.bots.splice(i, 1);
    await this.write(d);
    return true;
  }

  async setStatus(id, status, error = '') {
    const d = await this.read();
    const bot = d.bots.find((b) => b.id === Number(id));
    if (!bot) return null;
    bot.status = status;
    bot.last_error = error;
    await this.write(d);
    if (status === 'running') await this.state.storage.setAlarm(Date.now() + 1000);
    return shapeBot(bot);
  }

  async getCommands(id) { const b = await this.getBot(id); return b ? b.commands : null; }
  async getRules(id) { const b = await this.getBot(id); return b ? b.rules : null; }

  async replaceCommands(id, commands) {
    const d = await this.read();
    const bot = d.bots.find((b) => b.id === Number(id));
    if (!bot) return null;
    bot.commands = cleanCommands(commands);
    await this.write(d);
    return bot.commands;
  }

  async replaceRules(id, rules) {
    const d = await this.read();
    const bot = d.bots.find((b) => b.id === Number(id));
    if (!bot) return null;
    bot.rules = cleanRules(rules);
    await this.write(d);
    return bot.rules;
  }

  async listMessages(id, limit) {
    const b = await this.getBot(id);
    return b ? b.messages.slice(-Math.min(200, Math.max(1, Number(limit) || 100))) : null;
  }

  async stats() {
    const d = await this.read();
    return {
      total_bots: d.bots.length,
      running_bots: d.bots.filter((b) => b.status === 'running').length,
      total_messages: d.bots.reduce((a, b) => a + b.messages.length, 0),
      total_rules: d.bots.reduce((a, b) => a + b.rules.length, 0),
    };
  }

  async pollAll() {
    const d = await this.read();
    const active = d.bots.filter((b) => b.status === 'running' && b.token);
    for (const bot of active) {
      try {
        const res = await telegram(bot.token, 'getUpdates', { offset: bot.offset || 0, timeout: 0, limit: 20 });
        if (!res.ok) {
          bot.last_error = res.description || 'Telegram error';
          bot.status = 'error';
          continue;
        }
        bot.last_error = '';
        for (const upd of res.result || []) {
          const msg = upd.message || upd.edited_message;
          if (msg && msg.text) {
            const chatId = msg.chat?.id;
            const text = String(msg.text || '');
            const fromName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim() || 'کاربر';
            bot.messages.push({ id: Date.now() + Math.random(), direction: 'in', from_name: fromName, chat_id: chatId, text, created_at: new Date().toISOString() });
            let replyText = bot.fallback_message || 'متوجه نشدم.';
            const cmdName = text.startsWith('/') ? text.split(/\s/)[0].slice(1).split('@')[0].toLowerCase() : '';
            const cmd = cmdName ? bot.commands.find((c) => c.command.toLowerCase() === cmdName) : null;
            if (cmd) replyText = cmd.response_text || replyText;
            else {
              const rule = bot.rules.find((r) => matchRule(r, text));
              if (rule) replyText = rule.response_text || replyText;
            }
            const buttons = cmd?.buttons?.length ? cmd.buttons.map((b) => [String(b)]) : undefined;
            await telegram(bot.token, 'sendMessage', {
              chat_id: chatId,
              text: replyText,
              ...(buttons ? { reply_markup: { keyboard: buttons, resize_keyboard: true, one_time_keyboard: false } } : {}),
            });
            bot.messages.push({ id: Date.now() + Math.random(), direction: 'out', from_name: 'ربات', chat_id: chatId, text: replyText, created_at: new Date().toISOString() });
          }
          bot.offset = Math.max(bot.offset || 0, upd.update_id + 1);
        }
      } catch (e) {
        bot.last_error = String(e?.message || e);
        bot.status = 'error';
      }
    }
    for (const b of d.bots) b.messages = b.messages.slice(-200);
    await this.write(d);
    if (d.bots.some((b) => b.status === 'running')) {
      await this.state.storage.setAlarm(Date.now() + 5000);
    }
  }

  async alarm() {
    await this.pollAll();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/')) {
      const stub = env.BOT_SUITE.get(env.BOT_SUITE.idFromName('global'));
      const method = request.method;

      if (path === '/api/health') return json({ ok: true, time: new Date().toISOString() });

      if (path === '/api/stats' && method === 'GET') return json({ ok: true, stats: await stub.stats() });

      if (path === '/api/templates' && method === 'GET') return json({ ok: true, templates: TEMPLATES });

      if (path === '/api/bots' && method === 'GET') return json({ ok: true, bots: await stub.listBots() });

      if (path === '/api/bots' && method === 'POST') {
        const body = await request.json().catch(() => ({}));
        return json({ ok: true, bot: await stub.createBot(body) });
      }

      const m = path.match(/^\/api\/bots\/(\d+)(?:\/(commands|rules|messages|start|stop|test-token))?$/);
      if (m) {
        const id = Number(m[1]);
        const action = m[2] || '';
        if (!action && method === 'GET') {
          const bot = await stub.getBot(id);
          if (!bot) return json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
          return json({ ok: true, bot: shapeBot(bot), commands: bot.commands, rules: bot.rules });
        }
        if (!action && method === 'PUT') {
          const body = await request.json().catch(() => ({}));
          const bot = await stub.updateBot(id, body);
          if (!bot) return json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
          return json({ ok: true, bot });
        }
        if (!action && method === 'DELETE') {
          const ok = await stub.deleteBot(id);
          if (!ok) return json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
          return json({ ok: true });
        }
        if (action === 'start' && method === 'POST') {
          const bot = await stub.getBot(id);
          if (!bot) return json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
          if (!bot.token) return json({ ok: false, error: 'اول توکن ربات را ذخیره کنید.' }, 400);
          const updated = await stub.setStatus(id, 'running');
          return json({ ok: true, bot: updated, result: 'started' });
        }
        if (action === 'stop' && method === 'POST') {
          const bot = await stub.setStatus(id, 'stopped');
          if (!bot) return json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
          return json({ ok: true, bot });
        }
        if (action === 'test-token' && method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const token = String(body.token || '').trim();
          if (!token) return json({ ok: false, error: 'توکن را وارد کنید.' }, 400);
          try {
            const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
            const data = await res.json();
            if (!data.ok) return json({ ok: false, error: data.description || 'توکن نامعتبر است.' }, 400);
            await stub.updateBot(id, { username: data.result.username || '' });
            return json({ ok: true, bot: data.result });
          } catch (e) {
            return json({ ok: false, error: 'خطا در اتصال به تلگرام: ' + String(e?.message || e) }, 400);
          }
        }
        if (action === 'commands' && method === 'GET') {
          const c = await stub.getCommands(id);
          return c ? json({ ok: true, commands: c }) : json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
        }
        if (action === 'commands' && method === 'PUT') {
          const body = await request.json().catch(() => ({}));
          const c = await stub.replaceCommands(id, body.commands);
          return c ? json({ ok: true, commands: c }) : json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
        }
        if (action === 'rules' && method === 'GET') {
          const r = await stub.getRules(id);
          return r ? json({ ok: true, rules: r }) : json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
        }
        if (action === 'rules' && method === 'PUT') {
          const body = await request.json().catch(() => ({}));
          const r = await stub.replaceRules(id, body.rules);
          return r ? json({ ok: true, rules: r }) : json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
        }
        if (action === 'messages' && method === 'GET') {
          const limit = Number(url.searchParams.get('limit') || 100);
          const msgs = await stub.listMessages(id, limit);
          return msgs ? json({ ok: true, messages: msgs }) : json({ ok: false, error: 'ربات پیدا نشد.' }, 404);
        }
      }
      return json({ ok: false, error: 'مسیر API یافت نشد.' }, 404);
    }

    if (env.ASSETS) {
      const res = await env.ASSETS.fetch(request);
      if (res.status !== 404 || path.startsWith('/assets/') || /\.[a-zA-Z0-9]+$/.test(path)) return res;
      return env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));
    }
    return new Response('Static assets not configured', { status: 503 });
  },

  async scheduled(controller, env) {
    const stub = env.BOT_SUITE.get(env.BOT_SUITE.idFromName('global'));
    controller.waitUntil(stub.pollAll());
  },
};
