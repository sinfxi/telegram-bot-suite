const db = require('./db');

const API = 'https://api.telegram.org/bot';

async function tg(token, method, body) {
  const res = await fetch(`${API}${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const err = new Error(data.description || `Telegram API error ${res.status}`);
    err.code = data.error_code;
    err.description = data.description;
    throw err;
  }
  return data.result;
}

async function getMe(token) {
  return tg(token, 'getMe', {});
}

function normalizeCommand(text) {
  const m = String(text || '').trim().match(/^\/([a-zA-Z0-9_]+)(?:@[\w_]+)?/);
  return m ? m[1].toLowerCase() : null;
}

function matchRule(rules, text) {
  const t = String(text || '');
  const lower = t.toLowerCase();
  for (const r of rules) {
    if (!r.enabled) continue;
    const val = String(r.trigger_value || '');
    const vLower = val.toLowerCase();
    switch (r.trigger_type) {
      case 'exact':
        if (lower === vLower) return r;
        break;
      case 'contains':
        if (val && lower.includes(vLower)) return r;
        break;
      case 'keyword':
        if (val && lower.split(/\s+/).some(w => w === vLower || lower.includes(vLower))) return r;
        break;
      case 'regex':
        try { if (new RegExp(val, 'i').test(t)) return r; } catch { /* ignore bad regex */ }
        break;
      case 'any':
        return r;
      default:
        if (val && lower.includes(vLower)) return r;
    }
  }
  return null;
}

function buildKeyboard(buttons) {
  const rows = [];
  const flat = (Array.isArray(buttons) ? buttons : []).map(b => String(b).trim()).filter(Boolean);
  for (let i = 0; i < flat.length; i += 2) {
    rows.push(flat.slice(i, i + 2).map(text => ({ text })));
  }
  return rows.length ? { keyboard: rows, resize_keyboard: true } : undefined;
}

class BotRunner {
  constructor() {
    this.runners = new Map(); // botId -> { token, offset, abort, running, username }
  }

  isRunning(botId) {
    const r = this.runners.get(Number(botId));
    return !!(r && r.running);
  }

  async start(bot) {
    const id = Number(bot.id);
    if (this.isRunning(id)) return { ok: true, already: true };
    if (!bot.token || !bot.token.trim()) {
      db.updateBot(id, { status: 'error', last_error: 'توکن ربات تنظیم نشده است.' });
      throw new Error('توکن ربات تنظیم نشده است.');
    }

    let me;
    try {
      me = await getMe(bot.token.trim());
    } catch (e) {
      db.updateBot(id, { status: 'error', last_error: e.message || 'توکن نامعتبر است.' });
      throw new Error('توکن نامعتبر است: ' + (e.description || e.message));
    }

    const state = { token: bot.token.trim(), offset: 0, running: true, username: me.username || '', abort: null };
    this.runners.set(id, state);
    db.updateBot(id, { status: 'running', username: me.username || '', last_error: '' });

    // delete webhook to be safe for polling
    try { await tg(state.token, 'deleteWebhook', { drop_pending_updates: false }); } catch { /* ignore */ }

    this.loop(id).catch((e) => {
      console.error('[runner] loop crashed', id, e);
      const cur = this.runners.get(id);
      if (cur && cur.running) {
        cur.running = false;
        db.updateBot(id, { status: 'error', last_error: e.message || 'خطای اجرا' });
      }
    });

    return { ok: true, username: me.username || '' };
  }

  async stop(botId) {
    const id = Number(botId);
    const r = this.runners.get(id);
    if (r) {
      r.running = false;
      if (r.abort) try { r.abort.abort(); } catch {}
      this.runners.delete(id);
    }
    db.updateBot(id, { status: 'stopped', last_error: '' });
    return { ok: true };
  }

  async loop(botId) {
    const id = Number(botId);
    while (true) {
      const state = this.runners.get(id);
      if (!state || !state.running) return;
      const bot = db.getBot(id);
      if (!bot) { this.stop(id); return; }

      try {
        const controller = new AbortController();
        state.abort = controller;
        const timeout = setTimeout(() => controller.abort(), 30000);
        let res;
        try {
          res = await fetch(`${API}${state.token}/getUpdates`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offset: state.offset, timeout: 20, allowed_updates: ['message'] }),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeout);
        }
        const data = await res.json().catch(() => ({}));
        if (!data.ok) {
          const desc = data.description || 'خطای دریافت پیام';
          // auth errors -> stop
          if (data.error_code === 401 || data.error_code === 404) {
            db.updateBot(id, { status: 'error', last_error: desc });
            state.running = false;
            this.runners.delete(id);
            return;
          }
          console.error('[runner] getUpdates error', id, desc);
          await sleep(2000);
          continue;
        }
        for (const update of (data.result || [])) {
          state.offset = update.update_id + 1;
          await this.handleUpdate(bot, state, update).catch(e => console.error('[runner] handleUpdate error', e.message));
        }
      } catch (e) {
        if (!state.running) return;
        if (e.name === 'AbortError') continue; // normal timeout/stop
        console.error('[runner] poll error', id, e.message);
        await sleep(2000);
      }
    }
  }

  async handleUpdate(bot, state, update) {
    const msg = update.message;
    if (!msg || !msg.chat) return;
    const chatId = msg.chat.id;
    const fromName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || String(chatId);
    const text = msg.text || msg.caption || (msg.contact ? '[contact]' : msg.photo ? '[photo]' : msg.document ? '[document]' : '[message]');

    db.addMessage({ bot_id: bot.id, chat_id: chatId, from_name: fromName, direction: 'in', text });

    // refresh bot config for each message so edits apply live
    const fresh = db.getBot(bot.id) || bot;
    const commands = db.listCommands(bot.id).map(c => ({ ...c, buttons: safeJson(c.buttons_json, []) }));
    const rules = db.listRules(bot.id);

    const cmd = normalizeCommand(text);
    if (cmd === 'start') {
      await this.sendMessage(state.token, bot.id, chatId, fresh.welcome_message || 'سلام!', commands);
      return;
    }

    if (cmd) {
      const found = commands.find(c => String(c.command || '').toLowerCase() === cmd);
      if (found) {
        await this.sendMessage(state.token, bot.id, chatId, found.response_text || '...', null, found.buttons ? safeJson(found.buttons_json, []) : []);
        return;
      }
    }

    // Also match command by button text equals /command label or command name
    const byButton = commands.find(c => {
      const label = '/' + String(c.command || '').toLowerCase();
      return text.trim().toLowerCase() === label || (c.description && text.trim() === c.description);
    });
    if (byButton) {
      await this.sendMessage(state.token, bot.id, chatId, byButton.response_text || '...', null, safeJson(byButton.buttons_json, []));
      return;
    }

    const rule = matchRule(rules, text);
    if (rule) {
      await this.sendMessage(state.token, bot.id, chatId, rule.response_text || '...', null, []);
      return;
    }

    // fallback
    const fallback = fresh.fallback_message || '';
    if (fallback.trim()) {
      await this.sendMessage(state.token, bot.id, chatId, fallback, null, []);
    }
  }

  async sendMessage(token, botId, chatId, text, commandsForKeyboard, explicitButtons) {
    const payload = { chat_id: chatId, text: String(text || '').slice(0, 4096) };
    let buttons = Array.isArray(explicitButtons) ? explicitButtons : [];
    if ((!buttons || buttons.length === 0) && Array.isArray(commandsForKeyboard) && commandsForKeyboard.length > 0) {
      // show command buttons as keyboard when no explicit buttons
      // only show commands that look like menu items (have description) or first few
      const menu = commandsForKeyboard
        .filter(c => c.response_type === 'menu' || c.description)
        .slice(0, 8)
        .map(c => c.description ? c.description : '/' + c.command);
      buttons = menu;
    }
    const keyboard = buildKeyboard(buttons);
    if (keyboard) payload.reply_markup = keyboard;
    try {
      await tg(token, 'sendMessage', payload);
      db.addMessage({ bot_id: botId, chat_id: chatId, from_name: 'bot', direction: 'out', text: payload.text });
    } catch (e) {
      console.error('[runner] sendMessage failed', botId, e.message);
      // if blocked, just ignore
    }
  }

  async syncWithDb() {
    const bots = db.listBots().filter(b => b.status === 'running' && b.token);
    for (const b of bots) {
      try { await this.start(b); } catch (e) { console.error('[runner] sync start failed', b.id, e.message); }
    }
  }
}

function safeJson(s, fallback) {
  try { const v = JSON.parse(s); return v ?? fallback; } catch { return fallback; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = new BotRunner();
