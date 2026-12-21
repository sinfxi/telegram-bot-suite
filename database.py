import sqlite3
import threading
import time
from typing import Any, Optional

from config import DB_PATH

_lock = threading.Lock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


_CONN = _connect()


def init_db() -> None:
    with _lock:
        _CONN.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                user_id INTEGER PRIMARY KEY,
                username TEXT,
                first_name TEXT,
                last_name TEXT,
                is_bot INTEGER DEFAULT 0,
                is_premium INTEGER DEFAULT 0,
                language_code TEXT,
                is_banned INTEGER DEFAULT 0,
                is_admin INTEGER DEFAULT 0,
                first_seen INTEGER NOT NULL,
                last_seen INTEGER NOT NULL,
                message_count INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER,
                kind TEXT NOT NULL,
                payload TEXT,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS broadcasts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                admin_id INTEGER,
                text TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                sent_count INTEGER DEFAULT 0,
                failed_count INTEGER DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at);
            CREATE INDEX IF NOT EXISTS idx_events_user_id ON events(user_id);
            """
        )
        _CONN.commit()


def _now() -> int:
    return int(time.time())


def upsert_user(user, *, is_admin: bool = False) -> None:
    if user is None:
        return
    now = _now()
    with _lock:
        _CONN.execute(
            """
            INSERT INTO users (user_id, username, first_name, last_name, is_bot, is_premium, language_code, is_admin, first_seen, last_seen, message_count)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            ON CONFLICT(user_id) DO UPDATE SET
                username=excluded.username,
                first_name=excluded.first_name,
                last_name=excluded.last_name,
                is_bot=excluded.is_bot,
                is_premium=excluded.is_premium,
                language_code=excluded.language_code,
                is_admin=MAX(users.is_admin, excluded.is_admin),
                last_seen=excluded.last_seen,
                message_count=users.message_count + 1
            """,
            (
                user.id,
                getattr(user, "username", None),
                getattr(user, "first_name", None),
                getattr(user, "last_name", None),
                1 if getattr(user, "is_bot", False) else 0,
                1 if getattr(user, "is_premium", False) else 0,
                getattr(user, "language_code", None),
                1 if is_admin else 0,
                now,
                now,
            ),
        )
        _CONN.commit()


def log_event(user_id: Optional[int], kind: str, payload: str = "") -> None:
    with _lock:
        _CONN.execute(
            "INSERT INTO events (user_id, kind, payload, created_at) VALUES (?, ?, ?, ?)",
            (user_id, kind, payload[:1000], _now()),
        )
        _CONN.commit()


def get_user(user_id: int) -> Optional[dict]:
    with _lock:
        row = _CONN.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()
    return dict(row) if row else None


def is_banned(user_id: int) -> bool:
    row = get_user(user_id)
    return bool(row and row["is_banned"])


def set_banned(user_id: int, banned: bool) -> None:
    with _lock:
        _CONN.execute("UPDATE users SET is_banned = ? WHERE user_id = ?", (1 if banned else 0, user_id))
        _CONN.commit()


def get_setting(key: str, default: str = "") -> str:
    with _lock:
        row = _CONN.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(key: str, value: str) -> None:
    with _lock:
        _CONN.execute(
            "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )
        _CONN.commit()


def get_stats() -> dict[str, Any]:
    now = _now()
    day_ago = now - 24 * 3600
    week_ago = now - 7 * 24 * 3600
    with _lock:
        total = _CONN.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
        active_today = _CONN.execute("SELECT COUNT(*) AS c FROM users WHERE last_seen >= ?", (day_ago,)).fetchone()["c"]
        active_week = _CONN.execute("SELECT COUNT(*) AS c FROM users WHERE last_seen >= ?", (week_ago,)).fetchone()["c"]
        banned = _CONN.execute("SELECT COUNT(*) AS c FROM users WHERE is_banned = 1").fetchone()["c"]
        messages = _CONN.execute("SELECT COALESCE(SUM(message_count), 0) AS c FROM users").fetchone()["c"]
        new_today = _CONN.execute("SELECT COUNT(*) AS c FROM users WHERE first_seen >= ?", (day_ago,)).fetchone()["c"]
        premium = _CONN.execute("SELECT COUNT(*) AS c FROM users WHERE is_premium = 1").fetchone()["c"]
    return {
        "total_users": total,
        "active_today": active_today,
        "active_week": active_week,
        "banned_users": banned,
        "total_messages": messages,
        "new_today": new_today,
        "premium_users": premium,
    }


def get_recent_users(limit: int = 50, offset: int = 0, q: str = "") -> list[dict]:
    with _lock:
        if q:
            like = f"%{q}%"
            rows = _CONN.execute(
                """
                SELECT * FROM users
                WHERE CAST(user_id AS TEXT) LIKE ? OR COALESCE(username,'') LIKE ? OR COALESCE(first_name,'') LIKE ? OR COALESCE(last_name,'') LIKE ?
                ORDER BY last_seen DESC LIMIT ? OFFSET ?
                """,
                (like, like, like, like, limit, offset),
            ).fetchall()
        else:
            rows = _CONN.execute(
                "SELECT * FROM users ORDER BY last_seen DESC LIMIT ? OFFSET ?",
                (limit, offset),
            ).fetchall()
    return [dict(r) for r in rows]


def get_all_user_ids(only_active: bool = False) -> list[int]:
    with _lock:
        if only_active:
            rows = _CONN.execute("SELECT user_id FROM users WHERE is_banned = 0").fetchall()
        else:
            rows = _CONN.execute("SELECT user_id FROM users").fetchall()
    return [int(r["user_id"]) for r in rows]


def get_daily_new_users(days: int = 14) -> list[dict]:
    now = _now()
    start = now - days * 24 * 3600
    with _lock:
        rows = _CONN.execute(
            """
            SELECT date(first_seen, 'unixepoch') AS day, COUNT(*) AS count
            FROM users
            WHERE first_seen >= ?
            GROUP BY day
            ORDER BY day ASC
            """,
            (start,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_top_events(limit: int = 10) -> list[dict]:
    with _lock:
        rows = _CONN.execute(
            """
            SELECT kind, COUNT(*) AS count
            FROM events
            GROUP BY kind
            ORDER BY count DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def record_broadcast(admin_id: int, text: str, sent: int, failed: int) -> None:
    with _lock:
        _CONN.execute(
            "INSERT INTO broadcasts (admin_id, text, created_at, sent_count, failed_count) VALUES (?, ?, ?, ?, ?)",
            (admin_id, text, _now(), sent, failed),
        )
        _CONN.commit()


def get_broadcasts(limit: int = 20) -> list[dict]:
    with _lock:
        rows = _CONN.execute(
            "SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def total_users_count(q: str = "") -> int:
    with _lock:
        if q:
            like = f"%{q}%"
            row = _CONN.execute(
                """
                SELECT COUNT(*) AS c FROM users
                WHERE CAST(user_id AS TEXT) LIKE ? OR COALESCE(username,'') LIKE ? OR COALESCE(first_name,'') LIKE ? OR COALESCE(last_name,'') LIKE ?
                """,
                (like, like, like, like),
            ).fetchone()
        else:
            row = _CONN.execute("SELECT COUNT(*) AS c FROM users").fetchone()
    return int(row["c"])
