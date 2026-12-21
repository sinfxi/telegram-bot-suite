import hashlib
import hmac
import os
import secrets
import time
from typing import Optional

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import database as db
from config import (
    BOT_TOKEN,
    PANEL_PASSWORD,
    PANEL_SECRET,
    PANEL_USERNAME,
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")

app = FastAPI(title="Telegram Bot Admin Panel", docs_url=None, redoc_url=None)

SESSION_COOKIE = "panel_session"
SESSION_TTL = 60 * 60 * 24 * 7  # 7 days


def _sign(value: str) -> str:
    mac = hmac.new(PANEL_SECRET.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{value}.{mac}"


def _unsign(token: str) -> Optional[str]:
    if not token or "." not in token:
        return None
    value, mac = token.rsplit(".", 1)
    expected = hmac.new(PANEL_SECRET.encode("utf-8"), value.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(mac, expected):
        return None
    # value format: username:ts:nonce
    parts = value.split(":")
    if len(parts) < 3:
        return None
    try:
        ts = int(parts[1])
    except ValueError:
        return None
    if time.time() - ts > SESSION_TTL:
        return None
    return parts[0]


def require_auth(request: Request) -> str:
    token = request.cookies.get(SESSION_COOKIE)
    username = _unsign(token) if token else None
    if not username:
        raise HTTPException(status_code=401, detail="unauthorized")
    return username


class LoginBody(BaseModel):
    username: str
    password: str


class BroadcastBody(BaseModel):
    text: str
    only_active: bool = True


class BanBody(BaseModel):
    user_id: int
    banned: bool = True


class SettingsBody(BaseModel):
    welcome_text: Optional[str] = None
    support_username: Optional[str] = None
    force_join_channel: Optional[str] = None
    bot_notes: Optional[str] = None


@app.on_event("startup")
def on_startup() -> None:
    db.init_db()


@app.post("/api/login")
def login(body: LoginBody, response: Response):
    if body.username != PANEL_USERNAME or body.password != PANEL_PASSWORD:
        raise HTTPException(status_code=401, detail="نام کاربری یا رمز عبور اشتباه است.")
    value = f"{body.username}:{int(time.time())}:{secrets.token_hex(8)}"
    token = _sign(value)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_TTL,
        secure=False,
        path="/",
    )
    return {"ok": True, "username": body.username}


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@app.get("/api/me")
def me(username: str = Depends(require_auth)):
    return {"ok": True, "username": username}


@app.get("/api/stats")
def stats(_: str = Depends(require_auth)):
    s = db.get_stats()
    daily = db.get_daily_new_users(days=14)
    top_events = db.get_top_events(limit=10)
    return {"ok": True, "stats": s, "daily_new_users": daily, "top_events": top_events}


@app.get("/api/users")
def users(q: str = "", limit: int = 30, offset: int = 0, _: str = Depends(require_auth)):
    limit = max(1, min(100, limit))
    offset = max(0, offset)
    items = db.get_recent_users(limit=limit, offset=offset, q=q.strip())
    total = db.total_users_count(q=q.strip())
    return {"ok": True, "items": items, "total": total, "limit": limit, "offset": offset}


@app.post("/api/ban")
def ban(body: BanBody, _: str = Depends(require_auth)):
    user = db.get_user(body.user_id)
    if not user:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    db.set_banned(body.user_id, body.banned)
    db.log_event(body.user_id, "ban" if body.banned else "unban", "by_panel")
    return {"ok": True}


@app.get("/api/broadcasts")
def broadcasts(_: str = Depends(require_auth)):
    return {"ok": True, "items": db.get_broadcasts(limit=30)}


@app.post("/api/broadcast")
async def broadcast(body: BroadcastBody, _: str = Depends(require_auth)):
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="متن پیام خالی است.")
    if not BOT_TOKEN:
        raise HTTPException(status_code=400, detail="BOT_TOKEN تنظیم نشده است.")

    user_ids = db.get_all_user_ids(only_active=body.only_active)
    if not user_ids:
        return {"ok": True, "sent": 0, "failed": 0, "total": 0}

    sent = 0
    failed = 0
    async with httpx.AsyncClient(timeout=20.0) as client:
        for uid in user_ids:
            try:
                r = await client.post(
                    f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
                    json={"chat_id": uid, "text": text},
                )
                data = r.json()
                if r.status_code == 200 and data.get("ok"):
                    sent += 1
                else:
                    failed += 1
                    # if blocked/deactivated, mark banned
                    desc = str(data.get("description", "")).lower()
                    if "forbidden" in desc or "blocked" in desc or "deactivated" in desc:
                        db.set_banned(uid, True)
            except Exception:
                failed += 1

    db.record_broadcast(0, text, sent, failed)
    db.log_event(None, "broadcast", f"sent={sent} failed={failed}")
    return {"ok": True, "sent": sent, "failed": failed, "total": len(user_ids)}


@app.get("/api/settings")
def get_settings(_: str = Depends(require_auth)):
    keys = ["welcome_text", "support_username", "force_join_channel", "bot_notes"]
    return {"ok": True, "settings": {k: db.get_setting(k, "") for k in keys}}


@app.post("/api/settings")
def save_settings(body: SettingsBody, _: str = Depends(require_auth)):
    data = body.model_dump(exclude_none=True)
    for k, v in data.items():
        db.set_setting(k, str(v))
    db.log_event(None, "settings_update", ",".join(data.keys()))
    return {"ok": True}


@app.get("/api/health")
def health():
    return {"ok": True, "time": int(time.time())}


# Serve static panel
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))
