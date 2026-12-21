const express = require('express');
const path = require('path');
const db = require('./db');
const runner = require('./bot-runner');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));

const TEMPLATES = [
  {
    id: 'personal',
    name: 'ربات شخصی',
    icon: '👤',
    color: '#6C5CE7',
    category: 'personal',
    description: 'یک ربات شخصی برای معرفی خودتان، لینک‌ها و پاسخ سریع به مخاطبان.',
    welcome_message: 'سلام! 👋\nبه ربات شخصی من خوش آمدید.\nاز منوی زیر یکی از گزینه‌ها را انتخاب کنید.',
    fallback_message: 'متوجه نشدم 🤔\nلطفا از دکمه‌های منو استفاده کنید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! 👋\nبه ربات شخصی من خوش آمدید.\nاز منوی زیر یکی از گزینه‌ها را انتخاب کنید.', buttons: ['درباره من', 'راه‌های ارتباطی', 'لینک‌ها'] },
      { command: 'about', description: 'درباره من', response_type: 'text', response_text: 'من [نام شما] هستم.\nاینجا می‌توانید درباره خودتان بنویسید.', buttons: [] },
      { command: 'contact', description: 'راه‌های ارتباطی', response_type: 'text', response_text: '📞 راه‌های ارتباطی:\nایمیل: you@example.com\nتلگرام: @username', buttons: [] },
    ],
    rules: [
      { title: 'درباره من', trigger_type: 'exact', trigger_value: 'درباره من', response_text: 'من [نام شما] هستم.\nاینجا می‌توانید درباره خودتان بنویسید.', enabled: true },
      { title: 'راه‌های ارتباطی', trigger_type: 'exact', trigger_value: 'راه‌های ارتباطی', response_text: '📞 راه‌های ارتباطی:\nایمیل: you@example.com\nتلگرام: @username', enabled: true },
      { title: 'لینک‌ها', trigger_type: 'exact', trigger_value: 'لینک‌ها', response_text: '🔗 لینک‌های من:\n- وب‌سایت: https://example.com\n- اینستاگرام: https://instagram.com/...', enabled: true },
      { title: 'سلام', trigger_type: 'keyword', trigger_value: 'سلام', response_text: 'سلام! خوش آمدید 🌸\nچطور می‌تونم کمکتون کنم؟', enabled: true },
    ]
  },
  {
    id: 'support',
    name: 'پشتیبانی و FAQ',
    icon: '💬',
    color: '#00B894',
    category: 'support',
    description: 'پاسخ خودکار به سوالات پرتکرار و راهنمایی مشتریان.',
    welcome_message: 'سلام! 👋\nبه ربات پشتیبانی خوش آمدید.\nسوال خود را انتخاب کنید یا تایپ کنید.',
    fallback_message: 'پاسخ این سوال در سیستم ثبت نشده.\nلطفا با پشتیبانی انسانی تماس بگیرید: @support',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! 👋\nبه ربات پشتیبانی خوش آمدید.\nسوال خود را انتخاب کنید.', buttons: ['ساعات کاری', 'قیمت‌ها', 'تماس با ما'] },
      { command: 'hours', description: 'ساعات کاری', response_type: 'text', response_text: '🕒 ساعات کاری:\nشنبه تا چهارشنبه ۹ تا ۱۸\nپنجشنبه ۹ تا ۱۳', buttons: [] },
    ],
    rules: [
      { title: 'ساعات کاری', trigger_type: 'keyword', trigger_value: 'ساعت', response_text: '🕒 ساعات کاری:\nشنبه تا چهارشنبه ۹ تا ۱۸\nپنجشنبه ۹ تا ۱۳', enabled: true },
      { title: 'قیمت', trigger_type: 'keyword', trigger_value: 'قیمت', response_text: '💰 برای دریافت لیست قیمت‌ها لطفا با ما تماس بگیرید یا از وب‌سایت بازدید کنید.', enabled: true },
      { title: 'تماس', trigger_type: 'keyword', trigger_value: 'تماس', response_text: '📞 راه‌های تماس:\nتلگرام: @support\nتلفن: 021-00000000', enabled: true },
      { title: 'سلام', trigger_type: 'keyword', trigger_value: 'سلام', response_text: 'سلام! خوش آمدید 🌷\nچطور می‌تونم راهنمایی‌تون کنم؟', enabled: true },
    ]
  },
  {
    id: 'shop',
    name: 'فروشگاه ساده',
    icon: '🛍️',
    color: '#F39C12',
    category: 'shop',
    description: 'نمایش محصولات، قیمت‌ها و دریافت سفارش به صورت ساده.',
    welcome_message: 'به فروشگاه ما خوش آمدید! 🛍️\nبرای مشاهده محصولات از منو استفاده کنید.',
    fallback_message: 'گزینه نامعتبر است. لطفا از منوی فروشگاه انتخاب کنید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'به فروشگاه ما خوش آمدید! 🛍️\nبرای مشاهده محصولات از منو استفاده کنید.', buttons: ['محصولات', 'قیمت‌ها', 'ثبت سفارش', 'تماس با ما'] },
      { command: 'products', description: 'محصولات', response_type: 'text', response_text: '📦 محصولات ما:\n1) محصول اول\n2) محصول دوم\n3) محصول سوم\n\nبرای ثبت سفارش بنویسید: ثبت سفارش', buttons: [] },
    ],
    rules: [
      { title: 'محصولات', trigger_type: 'exact', trigger_value: 'محصولات', response_text: '📦 محصولات ما:\n1) محصول اول - 100,000 تومان\n2) محصول دوم - 200,000 تومان\n3) محصول سوم - 350,000 تومان', enabled: true },
      { title: 'قیمت‌ها', trigger_type: 'exact', trigger_value: 'قیمت‌ها', response_text: '💳 لیست قیمت‌ها:\nمحصول اول: 100,000 تومان\nمحصول دوم: 200,000 تومان\nمحصول سوم: 350,000 تومان', enabled: true },
      { title: 'ثبت سفارش', trigger_type: 'keyword', trigger_value: 'سفارش', response_text: '📝 برای ثبت سفارش لطفا نام محصول و شماره تماس خود را ارسال کنید.\nپشتیبانی: @support', enabled: true },
      { title: 'تماس', trigger_type: 'exact', trigger_value: 'تماس با ما', response_text: '📞 تماس با ما:\nتلگرام: @support\nشماره: 09120000000', enabled: true },
    ]
  },
  {
    id: 'feedback',
    name: 'دریافت پیام ناشناس',
    icon: '📩',
    color: '#E84393',
    category: 'feedback',
    description: 'گیرنده پیام و بازخورد از کاربران (لینک بیو).',
    welcome_message: 'سلام! 👋\nپیام خود را بنویسید تا برای من ارسال شود.\nمی‌توانید نظر، پیشنهاد یا سوال خود را بفرستید.',
    fallback_message: 'پیام شما دریافت شد ✅\nممنون از ارسال پیام!',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! 👋\nپیام خود را بنویسید تا برای من ارسال شود.', buttons: [] },
    ],
    rules: [
      { title: 'پاسخ پیش‌فرض', trigger_type: 'any', trigger_value: '*', response_text: 'پیام شما دریافت شد ✅\nممنون از ارسال پیام!', enabled: true },
    ]
  },
  {
    id: 'community',
    name: 'خوش‌آمدگویی و قوانین',
    icon: '👥',
    color: '#0984E3',
    category: 'community',
    description: 'نمایش قوانین، لینک‌ها و اطلاعات گروه/کانال.',
    welcome_message: 'خوش آمدید! 👋\nبرای مشاهده قوانین و اطلاعات از منو استفاده کنید.',
    fallback_message: 'لطفا یکی از گزینه‌های منو را انتخاب کنید.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'خوش آمدید! 👋\nبرای مشاهده قوانین و اطلاعات از منو استفاده کنید.', buttons: ['قوانین', 'لینک کانال', 'تماس با ادمین'] },
    ],
    rules: [
      { title: 'قوانین', trigger_type: 'exact', trigger_value: 'قوانین', response_text: '📜 قوانین:\n1) احترام به دیگران\n2) ممنوعیت اسپم\n3) ممنوعیت تبلیغات بدون هماهنگی', enabled: true },
      { title: 'لینک کانال', trigger_type: 'exact', trigger_value: 'لینک کانال', response_text: '📣 لینک کانال: https://t.me/yourchannel', enabled: true },
      { title: 'تماس با ادمین', trigger_type: 'exact', trigger_value: 'تماس با ادمین', response_text: '👤 ادمین: @admin', enabled: true },
    ]
  },
  {
    id: 'custom',
    name: 'ربات سفارشی',
    icon: '✨',
    color: '#2D3436',
    category: 'custom',
    description: 'از صفر شروع کنید و هر نوع رفتاری که می‌خواهید بسازید.',
    welcome_message: 'سلام! به ربات من خوش آمدید.',
    fallback_message: 'پیام شما دریافت شد.',
    commands: [
      { command: 'start', description: 'شروع', response_type: 'text', response_text: 'سلام! به ربات من خوش آمدید.', buttons: [] },
    ],
    rules: []
  }
];

function getTemplate(id) {
  return TEMPLATES.find(t => t.id === id) || null;
}

function shapeBot(bot) {
  if (!bot) return null;
  return {
    ...bot,
    isRunning: runner.isRunning(bot.id),
  };
}

// API
app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/stats', (req, res) => {
  res.json({ ok: true, stats: db.getStats() });
});

app.get('/api/templates', (req, res) => {
  res.json({ ok: true, templates: TEMPLATES });
});

app.get('/api/bots', (req, res) => {
  const bots = db.listBots().map(shapeBot);
  res.json({ ok: true, bots });
});

app.post('/api/bots', (req, res) => {
  try {
    const body = req.body || {};
    const template = body.templateId ? getTemplate(body.templateId) : null;
    const base = template ? {
      name: body.name || template.name,
      category: template.category,
      description: template.description,
      welcome_message: template.welcome_message,
      fallback_message: template.fallback_message,
      avatar_color: template.color,
    } : {};

    const bot = db.createBot({
      name: body.name || base.name || 'ربات جدید',
      token: (body.token || '').trim(),
      category: body.category || base.category || 'custom',
      description: body.description || base.description || '',
      welcome_message: body.welcome_message || base.welcome_message || 'سلام! به ربات خوش آمدید 👋',
      fallback_message: body.fallback_message || base.fallback_message || 'متوجه پیام شما نشدم.',
      owner_name: body.owner_name || '',
      avatar_color: body.avatar_color || base.avatar_color || pickColor(),
      status: 'stopped',
    });

    // seed commands & rules from template
    const commands = template ? template.commands : [{ command: 'start', description: 'شروع', response_type: 'text', response_text: bot.welcome_message, buttons: [] }];
    const rules = template ? template.rules : [];
    db.replaceCommands(bot.id, commands);
    db.replaceRules(bot.id, rules);

    res.json({ ok: true, bot: shapeBot(db.getBot(bot.id)) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.get('/api/bots/:id', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const commands = db.listCommands(bot.id).map(c => ({ ...c, buttons: safeJson(c.buttons_json, []) }));
  const rules = db.listRules(bot.id).map(r => ({ ...r, enabled: !!r.enabled }));
  res.json({ ok: true, bot: shapeBot(bot), commands, rules });
});

app.put('/api/bots/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.getBot(id);
  if (!existing) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const body = req.body || {};
  const allowed = ['name','token','category','description','welcome_message','fallback_message','owner_name','avatar_color'];
  const patch = {};
  for (const k of allowed) if (k in body) patch[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
  if ('token' in patch) patch.token = patch.token.trim();
  const bot = db.updateBot(id, patch);
  res.json({ ok: true, bot: shapeBot(bot) });
});

app.delete('/api/bots/:id', async (req, res) => {
  const id = Number(req.params.id);
  await runner.stop(id).catch(() => {});
  const ok = db.deleteBot(id);
  if (!ok) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  res.json({ ok: true });
});

app.post('/api/bots/:id/start', async (req, res) => {
  const id = Number(req.params.id);
  const bot = db.getBot(id);
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  try {
    const result = await runner.start(bot);
    res.json({ ok: true, result, bot: shapeBot(db.getBot(id)) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message, bot: shapeBot(db.getBot(id)) });
  }
});

app.post('/api/bots/:id/stop', async (req, res) => {
  const id = Number(req.params.id);
  const bot = db.getBot(id);
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  await runner.stop(id);
  res.json({ ok: true, bot: shapeBot(db.getBot(id)) });
});

app.post('/api/bots/:id/test-token', async (req, res) => {
  const body = req.body || {};
  const token = (body.token || '').trim();
  if (!token) return res.status(400).json({ ok: false, error: 'توکن را وارد کنید.' });
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const data = await r.json();
    if (!data.ok) return res.status(400).json({ ok: false, error: data.description || 'توکن نامعتبر است.' });
    // if bot exists, store username
    const id = Number(req.params.id);
    if (id) {
      const existing = db.getBot(id);
      if (existing) db.updateBot(id, { username: data.result.username || '' });
    }
    res.json({ ok: true, bot: data.result });
  } catch (e) {
    res.status(400).json({ ok: false, error: 'خطا در اتصال به تلگرام: ' + e.message });
  }
});

app.get('/api/bots/:id/commands', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const commands = db.listCommands(bot.id).map(c => ({ ...c, buttons: safeJson(c.buttons_json, []) }));
  res.json({ ok: true, commands });
});

app.put('/api/bots/:id/commands', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const commands = Array.isArray(req.body.commands) ? req.body.commands : [];
  const cleaned = commands
    .filter(c => c && (c.command || c.response_text))
    .map(c => ({
      command: String(c.command || '').trim().replace(/^\//, '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32) || 'cmd',
      description: String(c.description || '').slice(0, 120),
      response_type: c.response_type === 'menu' ? 'menu' : 'text',
      response_text: String(c.response_text || '').slice(0, 4000),
      buttons: Array.isArray(c.buttons) ? c.buttons.map(b => String(b).slice(0, 64)).filter(Boolean).slice(0, 12) : [],
    }));
  const saved = db.replaceCommands(bot.id, cleaned).map(c => ({ ...c, buttons: safeJson(c.buttons_json, []) }));
  res.json({ ok: true, commands: saved });
});

app.get('/api/bots/:id/rules', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const rules = db.listRules(bot.id).map(r => ({ ...r, enabled: !!r.enabled }));
  res.json({ ok: true, rules });
});

app.put('/api/bots/:id/rules', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const rules = Array.isArray(req.body.rules) ? req.body.rules : [];
  const allowedTypes = ['keyword','contains','exact','regex','any'];
  const cleaned = rules.map(r => ({
    title: String(r.title || '').slice(0, 80),
    trigger_type: allowedTypes.includes(r.trigger_type) ? r.trigger_type : 'keyword',
    trigger_value: String(r.trigger_value || '').slice(0, 200),
    response_text: String(r.response_text || '').slice(0, 4000),
    enabled: r.enabled !== false,
  })).filter(r => r.response_text || r.trigger_value || r.trigger_type === 'any');
  const saved = db.replaceRules(bot.id, cleaned).map(r => ({ ...r, enabled: !!r.enabled }));
  res.json({ ok: true, rules: saved });
});

app.get('/api/bots/:id/messages', (req, res) => {
  const bot = db.getBot(Number(req.params.id));
  if (!bot) return res.status(404).json({ ok: false, error: 'ربات پیدا نشد.' });
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const messages = db.listMessages(bot.id, limit);
  res.json({ ok: true, messages });
});

// Static
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

function safeJson(s, fallback) {
  try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; }
}
function pickColor() {
  const colors = ['#6C5CE7','#00B894','#0984E3','#E17055','#E84393','#F39C12','#2D3436','#00CEC9'];
  return colors[Math.floor(Math.random() * colors.length)];
}

async function main() {
  await runner.syncWithDb();
  app.listen(PORT, () => {
    console.log(`BotForge running at http://localhost:${PORT}`);
  });
}

main().catch(err => {
  console.error('Failed to start server', err);
  process.exit(1);
});
