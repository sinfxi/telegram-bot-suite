const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.sqlite');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS bots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  username TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'custom',
  description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'stopped',
  welcome_message TEXT DEFAULT 'سلام! به ربات خوش آمدید 👋',
  fallback_message TEXT DEFAULT 'متوجه پیام شما نشدم. لطفا از منوی ربات استفاده کنید.',
  owner_name TEXT DEFAULT '',
  avatar_color TEXT DEFAULT '#6C5CE7',
  last_error TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bot_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  command TEXT NOT NULL,
  description TEXT DEFAULT '',
  response_type TEXT NOT NULL DEFAULT 'text',
  response_text TEXT DEFAULT '',
  buttons_json TEXT DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bot_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  title TEXT DEFAULT '',
  trigger_type TEXT NOT NULL DEFAULT 'keyword',
  trigger_value TEXT DEFAULT '',
  response_text TEXT DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bot_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  chat_id TEXT DEFAULT '',
  from_name TEXT DEFAULT '',
  direction TEXT NOT NULL DEFAULT 'in',
  text TEXT DEFAULT '',
  payload_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_commands_bot ON bot_commands(bot_id);
CREATE INDEX IF NOT EXISTS idx_rules_bot ON bot_rules(bot_id);
CREATE INDEX IF NOT EXISTS idx_messages_bot ON bot_messages(bot_id, id DESC);
`);

function now() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function listBots() {
  return db.prepare(`
    SELECT b.*,
      (SELECT COUNT(*) FROM bot_commands c WHERE c.bot_id = b.id) AS commands_count,
      (SELECT COUNT(*) FROM bot_rules r WHERE r.bot_id = b.id) AS rules_count,
      (SELECT COUNT(*) FROM bot_messages m WHERE m.bot_id = b.id AND m.direction = 'in') AS messages_count
    FROM bots b ORDER BY b.id DESC
  `).all();
}

function getBot(id) {
  return db.prepare('SELECT * FROM bots WHERE id = ?').get(id) || null;
}

function createBot(data) {
  const stmt = db.prepare(`
    INSERT INTO bots (name, token, username, category, description, status, welcome_message, fallback_message, owner_name, avatar_color, created_at, updated_at)
    VALUES (@name, @token, @username, @category, @description, @status, @welcome_message, @fallback_message, @owner_name, @avatar_color, @created_at, @updated_at)
  `);
  const info = stmt.run({
    name: data.name || 'ربات جدید',
    token: data.token || '',
    username: data.username || '',
    category: data.category || 'custom',
    description: data.description || '',
    status: data.status || 'stopped',
    welcome_message: data.welcome_message || 'سلام! به ربات خوش آمدید 👋',
    fallback_message: data.fallback_message || 'متوجه پیام شما نشدم. لطفا از منوی ربات استفاده کنید.',
    owner_name: data.owner_name || '',
    avatar_color: data.avatar_color || '#6C5CE7',
    created_at: now(),
    updated_at: now(),
  });
  return getBot(Number(info.lastInsertRowid));
}

function updateBot(id, data) {
  const existing = getBot(id);
  if (!existing) return null;
  const merged = { ...existing, ...data, updated_at: now() };
  db.prepare(`
    UPDATE bots SET
      name=@name, token=@token, username=@username, category=@category, description=@description,
      status=@status, welcome_message=@welcome_message, fallback_message=@fallback_message,
      owner_name=@owner_name, avatar_color=@avatar_color, last_error=@last_error, updated_at=@updated_at
    WHERE id=@id
  `).run(merged);
  return getBot(id);
}

function deleteBot(id) {
  return db.prepare('DELETE FROM bots WHERE id = ?').run(id).changes > 0;
}

function listCommands(botId) {
  return db.prepare('SELECT * FROM bot_commands WHERE bot_id = ? ORDER BY sort_order ASC, id ASC').all(botId);
}
function replaceCommands(botId, commands) {
  const del = db.prepare('DELETE FROM bot_commands WHERE bot_id = ?');
  const ins = db.prepare(`
    INSERT INTO bot_commands (bot_id, command, description, response_type, response_text, buttons_json, sort_order)
    VALUES (@bot_id, @command, @description, @response_type, @response_text, @buttons_json, @sort_order)
  `);
  const tx = db.transaction(() => {
    del.run(botId);
    commands.forEach((c, i) => ins.run({
      bot_id: botId,
      command: String(c.command || '').trim().replace(/^\//, ''),
      description: c.description || '',
      response_type: c.response_type || 'text',
      response_text: c.response_text || '',
      buttons_json: JSON.stringify(Array.isArray(c.buttons) ? c.buttons : []),
      sort_order: i,
    }));
  });
  tx();
  return listCommands(botId);
}

function listRules(botId) {
  return db.prepare('SELECT * FROM bot_rules WHERE bot_id = ? ORDER BY sort_order ASC, id ASC').all(botId);
}
function replaceRules(botId, rules) {
  const del = db.prepare('DELETE FROM bot_rules WHERE bot_id = ?');
  const ins = db.prepare(`
    INSERT INTO bot_rules (bot_id, title, trigger_type, trigger_value, response_text, enabled, sort_order)
    VALUES (@bot_id, @title, @trigger_type, @trigger_value, @response_text, @enabled, @sort_order)
  `);
  const tx = db.transaction(() => {
    del.run(botId);
    rules.forEach((r, i) => ins.run({
      bot_id: botId,
      title: r.title || '',
      trigger_type: r.trigger_type || 'keyword',
      trigger_value: r.trigger_value || '',
      response_text: r.response_text || '',
      enabled: r.enabled === false ? 0 : 1,
      sort_order: i,
    }));
  });
  tx();
  return listRules(botId);
}

function addMessage(entry) {
  db.prepare(`
    INSERT INTO bot_messages (bot_id, chat_id, from_name, direction, text, payload_json, created_at)
    VALUES (@bot_id, @chat_id, @from_name, @direction, @text, @payload_json, @created_at)
  `).run({
    bot_id: entry.bot_id,
    chat_id: String(entry.chat_id || ''),
    from_name: entry.from_name || '',
    direction: entry.direction || 'in',
    text: entry.text || '',
    payload_json: JSON.stringify(entry.payload || {}),
    created_at: now(),
  });
}

function listMessages(botId, limit = 100) {
  return db.prepare('SELECT * FROM bot_messages WHERE bot_id = ? ORDER BY id DESC LIMIT ?').all(botId, limit).reverse();
}

function getStats() {
  const totalBots = db.prepare('SELECT COUNT(*) AS c FROM bots').get().c;
  const runningBots = db.prepare("SELECT COUNT(*) AS c FROM bots WHERE status = 'running'").get().c;
  const totalMessages = db.prepare("SELECT COUNT(*) AS c FROM bot_messages WHERE direction = 'in'").get().c;
  const totalRules = db.prepare('SELECT COUNT(*) AS c FROM bot_rules').get().c;
  return { totalBots, runningBots, totalMessages, totalRules };
}

module.exports = {
  db,
  listBots, getBot, createBot, updateBot, deleteBot,
  listCommands, replaceCommands,
  listRules, replaceRules,
  addMessage, listMessages,
  getStats,
};
