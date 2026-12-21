import asyncio
import io
import logging
import re
from typing import Optional

from telegram import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    ReplyKeyboardMarkup,
    Update,
)
from telegram.constants import ChatAction, ParseMode
from telegram.error import Forbidden, BadRequest
from telegram.ext import (
    Application,
    ApplicationBuilder,
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

import database as db
from config import ADMIN_IDS, BOT_TOKEN
from utils import (
    all_font_variants,
    b64_decode,
    b64_encode,
    clean_link,
    estimate_account_creation,
    format_account_age,
    format_text_stats,
    generate_password,
    gregorian_to_jalali,
    jalali_to_gregorian,
    make_qr,
    stylize_text,
    to_arabic_digits,
    to_english_digits,
    to_persian_digits,
)

logging.basicConfig(
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger("bot")

# In-memory per-user mode: what the bot is waiting for
USER_MODE: dict[int, str] = {}


# ---------- UI helpers ----------

def main_menu_kb() -> ReplyKeyboardMarkup:
    rows = [
        [KeyboardButton("🆔 سن اکانت من"), KeyboardButton("👤 اطلاعات کاربر")],
        [KeyboardButton("🖼 عکس پروفایل"), KeyboardButton("🔤 فونت و متن")],
        [KeyboardButton("🔢 تبدیل اعداد"), KeyboardButton("🔗 پاکسازی لینک")],
        [KeyboardButton("📅 تبدیل تاریخ"), KeyboardButton("🔐 رمز تصادفی")],
        [KeyboardButton("🏷 ساخت QR"), KeyboardButton("📝 Base64")],
        [KeyboardButton("🧾 آمار متن"), KeyboardButton("📌 راهنما")],
    ]
    return ReplyKeyboardMarkup(rows, resize_keyboard=True)


def back_kb() -> ReplyKeyboardMarkup:
    return ReplyKeyboardMarkup([[KeyboardButton("🏠 منوی اصلی")]], resize_keyboard=True)


def admin_inline_kb() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [InlineKeyboardButton("📊 آمار", callback_data="admin:stats")],
            [InlineKeyboardButton("📣 پیام همگانی", callback_data="admin:broadcast")],
            [InlineKeyboardButton("👥 آخرین کاربران", callback_data="admin:users")],
        ]
    )


def is_admin(user_id: int) -> bool:
    return user_id in ADMIN_IDS


async def ensure_allowed(update: Update) -> bool:
    user = update.effective_user
    if not user:
        return False
    if db.is_banned(user.id) and not is_admin(user.id):
        if update.message:
            await update.message.reply_text("⛔️ دسترسی شما به این ربات مسدود شده است.")
        return False
    return True


def track(update: Update, kind: str, payload: str = "") -> None:
    user = update.effective_user
    if user:
        db.upsert_user(user, is_admin=is_admin(user.id))
        db.log_event(user.id, kind, payload)


# ---------- Format helpers ----------

def user_display_name(user) -> str:
    name = (getattr(user, "first_name", None) or "").strip()
    last = (getattr(user, "last_name", None) or "").strip()
    full = (name + " " + last).strip()
    return full or "بدون نام"


def format_user_info(user, chat=None) -> str:
    uname = f"@{user.username}" if getattr(user, "username", None) else "—"
    premium = "بله" if getattr(user, "is_premium", False) else "خیر"
    bot = "بله" if getattr(user, "is_bot", False) else "خیر"
    lang = getattr(user, "language_code", None) or "—"
    lines = [
        "👤 <b>اطلاعات کاربر</b>",
        "",
        f"• نام: <b>{user_display_name(user)}</b>",
        f"• یوزرنیم: {uname}",
        f"• شناسه عددی: <code>{user.id}</code>",
        f"• پریمیوم: {premium}",
        f"• ربات: {bot}",
        f"• زبان: {lang}",
    ]
    return "\n".join(lines)


# ---------- Command handlers ----------

async def start_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    track(update, "start")
    user = update.effective_user
    name = user_display_name(user)
    text = (
        f"سلام {name} 👋\n\n"
        "به ربات چندکاره خوش اومدی.\n"
        "از منوی زیر یکی از امکانات رو انتخاب کن:\n\n"
        "• تخمین سن اکانت تلگرام\n"
        "• دریافت اطلاعات کاربر/آیدی\n"
        "• دریافت عکس پروفایل\n"
        "• تبدیل فونت، اعداد، تاریخ، لینک، QR و...\n\n"
        "برای دیدن توضیحات: دکمه «📌 راهنما»"
    )
    await update.message.reply_text(text, reply_markup=main_menu_kb())


async def help_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    track(update, "help")
    text = (
        "📌 <b>راهنمای امکانات</b>\n\n"
        "🆔 <b>سن اکانت من:</b> تخمین تاریخ ساخت و قدمت اکانت شما بر اساس شناسه عددی.\n"
        "👤 <b>اطلاعات کاربر:</b> یک پیام از کاربر فوروارد کن یا آیدی عددی/یوزرنیم را بفرست تا اطلاعاتش نمایش داده شود.\n"
        "🖼 <b>عکس پروفایل:</b> آیدی عددی یا یوزرنیم بفرست (یا پیام کاربر را فوروارد کن) تا عکس پروفایلش ارسال شود.\n"
        "🔤 <b>فونت و متن:</b> متن انگلیسی بفرست تا نسخه‌های فانتزی/بولد/مونواسپیس بگیری.\n"
        "🔢 <b>تبدیل اعداد:</b> تبدیل بین اعداد فارسی، انگلیسی و عربی.\n"
        "🔗 <b>پاکسازی لینک:</b> لینک را بفرست تا پارامترهای ردیابی (utm, fbclid, ...) حذف شوند.\n"
        "📅 <b>تبدیل تاریخ:</b> تبدیل شمسی به میلادی و برعکس.\n"
        "🔐 <b>رمز تصادفی:</b> ساخت رمز قوی.\n"
        "🏷 <b>ساخت QR:</b> متن یا لینک بفرست تا QR بسازم.\n"
        "📝 <b>Base64:</b> انکد/دیکد Base64.\n"
        "🧾 <b>آمار متن:</b> شمارش کاراکتر، کلمه و خط.\n\n"
        "💡 نکته: برای تبدیل عکس به استیکر، کافیست یک عکس بفرستی. برای تبدیل استیکر به عکس، یک استیکر بفرست.\n\n"
        "⚠️ تخمین سن اکانت تقریبی است و توسط تلگرام به‌صورت رسمی ارائه نمی‌شود."
    )
    await update.message.reply_text(text, parse_mode=ParseMode.HTML, reply_markup=main_menu_kb())


async def admin_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    user = update.effective_user
    if not is_admin(user.id):
        await update.message.reply_text("این بخش فقط برای ادمین است.")
        return
    track(update, "admin_panel")
    await update.message.reply_text("پنل مدیریت ربات:", reply_markup=admin_inline_kb())


# ---------- Menu actions ----------

async def show_my_age(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    track(update, "age_self")
    info = format_user_info(user)
    age = format_account_age(user.id)
    await update.message.reply_text(
        f"{info}\n\n{age}",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(),
    )


async def prompt_mode(update: Update, context: ContextTypes.DEFAULT_TYPE, mode: str, text: str) -> None:
    USER_MODE[update.effective_user.id] = mode
    await update.message.reply_text(text, parse_mode=ParseMode.HTML, reply_markup=back_kb())


# ---------- Core text router ----------

async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    msg = update.message
    if not msg or not msg.text:
        return
    text = msg.text.strip()
    user = update.effective_user
    track(update, "text", text[:60])

    # Menu buttons
    if text == "🏠 منوی اصلی":
        USER_MODE.pop(user.id, None)
        await msg.reply_text("منوی اصلی:", reply_markup=main_menu_kb())
        return
    if text == "📌 راهنما":
        USER_MODE.pop(user.id, None)
        await help_cmd(update, context)
        return
    if text == "🆔 سن اکانت من":
        USER_MODE.pop(user.id, None)
        await show_my_age(update, context)
        return
    if text == "👤 اطلاعات کاربر":
        await prompt_mode(
            update, context, "await_user_info",
            "👤 یک پیام از کاربر را <b>فوروارد</b> کن، یا شناسه عددی/یوزرنیم او را بفرست.\n"
            "مثال: <code>123456789</code> یا <code>@username</code>",
        )
        return
    if text == "🖼 عکس پروفایل":
        await prompt_mode(
            update, context, "await_profile_photo",
            "🖼 یک پیام از کاربر را <b>فوروارد</b> کن یا شناسه عددی/یوزرنیم او را بفرست تا عکس پروفایلش را بگیرم.",
        )
        return
    if text == "🔤 فونت و متن":
        await prompt_mode(update, context, "await_font_text", "🔤 متن انگلیسی خود را بفرست تا چند مدل فونت بسازم.")
        return
    if text == "🔢 تبدیل اعداد":
        await prompt_mode(
            update, context, "await_number_text",
            "🔢 متن/عدد را بفرست. من نسخه‌های فارسی، انگلیسی و عربی را می‌سازم.",
        )
        return
    if text == "🔗 پاکسازی لینک":
        await prompt_mode(update, context, "await_link", "🔗 لینک را بفرست تا پارامترهای ردیابی حذف شوند.")
        return
    if text == "📅 تبدیل تاریخ":
        await prompt_mode(
            update, context, "await_date",
            "📅 تاریخ را بفرست:\n"
            "• شمسی به میلادی: <code>1403/01/15</code>\n"
            "• میلادی به شمسی: <code>2024-04-03</code>\n\n"
            "نوع تبدیل را خودم تشخیص می‌دهم.",
        )
        return
    if text == "🔐 رمز تصادفی":
        USER_MODE.pop(user.id, None)
        await send_password(update, context)
        return
    if text == "🏷 ساخت QR":
        await prompt_mode(update, context, "await_qr", "🏷 متن یا لینک را بفرست تا QR Code بسازم.")
        return
    if text == "📝 Base64":
        await prompt_mode(
            update, context, "await_base64",
            "📝 یکی از این فرمت‌ها را بفرست:\n"
            "<code>encode: متن شما</code>\n"
            "<code>decode: QmFzZTY0...</code>",
        )
        return
    if text == "🧾 آمار متن":
        await prompt_mode(update, context, "await_text_stats", "🧾 متنی را بفرست تا آمارش (کاراکتر/کلمه/خط) را بگم.")
        return

    mode = USER_MODE.get(user.id)
    if mode:
        await handle_mode_input(update, context, mode, text)
        return

    # Fallback: if user sends a link or number or plain text, be helpful
    if re.match(r"^https?://\S+$", text):
        cleaned = clean_link(text)
        await msg.reply_text(
            f"🔗 لینک پاکسازی‌شده:\n<code>{cleaned}</code>",
            parse_mode=ParseMode.HTML,
        )
        return
    if text.isdigit() and len(text) >= 5:
        await msg.reply_text(format_account_age(int(text)), parse_mode=ParseMode.HTML)
        return

    await msg.reply_text(
        "متوجه نشدم. از منوی زیر یک گزینه را انتخاب کن.",
        reply_markup=main_menu_kb(),
    )


async def handle_mode_input(update: Update, context: ContextTypes.DEFAULT_TYPE, mode: str, text: str) -> None:
    msg = update.message
    user = update.effective_user

    if mode == "await_font_text":
        await msg.reply_text(all_font_variants(text), parse_mode=ParseMode.HTML)
        return

    if mode == "await_number_text":
        out = (
            "🔢 <b>تبدیل اعداد</b>\n\n"
            f"فارسی: <code>{to_persian_digits(text)}</code>\n"
            f"انگلیسی: <code>{to_english_digits(text)}</code>\n"
            f"عربی: <code>{to_arabic_digits(text)}</code>"
        )
        await msg.reply_text(out, parse_mode=ParseMode.HTML)
        return

    if mode == "await_link":
        cleaned = clean_link(text)
        await msg.reply_text(
            "🔗 <b>لینک پاکسازی‌شده:</b>\n"
            f"<code>{cleaned}</code>\n\n"
            "پارامترهای ردیابی رایج مثل utm/fbclid/gclid حذف شدند.",
            parse_mode=ParseMode.HTML,
        )
        return

    if mode == "await_date":
        try:
            # detect jalali vs gregorian by year
            m = re.match(r"^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*$", text)
            if not m:
                raise ValueError("فرمت نامعتبر است. نمونه: 1403/01/15 یا 2024-04-03")
            year = int(m.group(1))
            if year < 1700:
                # jalali -> gregorian
                g = jalali_to_gregorian(text)
                await msg.reply_text(
                    f"📅 شمسی به میلادی:\n<b>{text.strip()}</b> → <code>{g}</code>",
                    parse_mode=ParseMode.HTML,
                )
            else:
                j = gregorian_to_jalali(text)
                await msg.reply_text(
                    f"📅 میلادی به شمسی:\n<b>{text.strip()}</b> → <code>{j}</code>",
                    parse_mode=ParseMode.HTML,
                )
        except Exception as e:
            await msg.reply_text(f"❌ خطا: {e}")
        return

    if mode == "await_qr":
        try:
            data = make_qr(text)
            await msg.reply_photo(photo=io.BytesIO(data), caption="🏷 QR Code ساخته شد.")
        except Exception as e:
            await msg.reply_text(f"❌ ساخت QR ناموفق بود: {e}")
        return

    if mode == "await_base64":
        try:
            if text.lower().startswith("encode:"):
                payload = text.split(":", 1)[1].strip()
                out = b64_encode(payload)
                await msg.reply_text(f"✅ Base64 Encode:\n<code>{out}</code>", parse_mode=ParseMode.HTML)
            elif text.lower().startswith("decode:"):
                payload = text.split(":", 1)[1].strip()
                out = b64_decode(payload)
                # avoid telegram parse errors
                safe = out.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                await msg.reply_text(f"✅ Base64 Decode:\n<pre>{safe}</pre>", parse_mode=ParseMode.HTML)
            else:
                # default: encode
                out = b64_encode(text)
                await msg.reply_text(
                    "✅ (حالت پیش‌فرض Encode)\n"
                    f"<code>{out}</code>\n\n"
                    "برای دیکد از <code>decode: ...</code> استفاده کن.",
                    parse_mode=ParseMode.HTML,
                )
        except Exception as e:
            await msg.reply_text(f"❌ خطا در پردازش Base64: {e}")
        return

    if mode == "await_text_stats":
        await msg.reply_text(format_text_stats(text), parse_mode=ParseMode.HTML)
        return

    if mode == "await_user_info":
        await resolve_user_lookup(update, context, text, want_photo=False)
        return

    if mode == "await_profile_photo":
        await resolve_user_lookup(update, context, text, want_photo=True)
        return

    if mode == "await_broadcast":
        if not is_admin(user.id):
            USER_MODE.pop(user.id, None)
            await msg.reply_text("دسترسی ندارید.")
            return
        await do_broadcast(update, context, text)
        USER_MODE.pop(user.id, None)
        return

    await msg.reply_text("حالت نامشخص بود. به منوی اصلی برگشتیم.", reply_markup=main_menu_kb())
    USER_MODE.pop(user.id, None)
# ---------- User lookup / profile photo ----------

async def resolve_user_lookup(update: Update, context: ContextTypes.DEFAULT_TYPE, text: str, want_photo: bool) -> None:
    msg = update.message
    # forwarded message case is handled in handle_forward; here we handle text input
    target_id: Optional[int] = None
    target_username: Optional[str] = None

    t = text.strip()
    if t.startswith("@"):
        target_username = t[1:]
    elif t.isdigit():
        target_id = int(t)
    else:
        # maybe t.me/username
        m = re.search(r"(?:t\.me/|@)([A-Za-z0-9_]{4,})", t)
        if m:
            target_username = m.group(1)
        else:
            await msg.reply_text("ورودی معتبر نیست. یک آیدی عددی یا @username بفرست.")
            return

    try:
        if target_id is not None:
            chat = await context.bot.get_chat(target_id)
        else:
            chat = await context.bot.get_chat(f"@{target_username}")
    except Exception as e:
        await msg.reply_text(
            "❌ نتوانستم این کاربر را پیدا کنم.\n"
            "دلایل رایج: آیدی اشتباه است، کاربر هیچ‌وقت با ربات تعامل نداشته، یا یوزرنیم تغییر کرده.\n\n"
            f"جزئیات: <code>{str(e)[:200]}</code>",
            parse_mode=ParseMode.HTML,
        )
        return

    # Build a lightweight user-like object view
    info_lines = [
        "👤 <b>اطلاعات حساب</b>",
        "",
        f"• نام: <b>{((chat.first_name or '') + ' ' + (chat.last_name or '')).strip() or '—'}</b>",
        f"• یوزرنیم: {'@' + chat.username if chat.username else '—'}",
        f"• شناسه عددی: <code>{chat.id}</code>",
        f"• نوع: {chat.type}",
    ]
    if getattr(chat, "bio", None):
        bio = chat.bio[:300]
        info_lines.append(f"• بیو: {bio}")

    # Age estimate works for user IDs
    age_text = ""
    if chat.type == "private" or str(chat.id).isdigit():
        try:
            age_text = "\n\n" + format_account_age(chat.id)
        except Exception:
            age_text = ""

    await msg.reply_text("\n".join(info_lines) + age_text, parse_mode=ParseMode.HTML)

    if want_photo:
        await send_profile_photos(update, context, chat.id)


async def send_profile_photos(update: Update, context: ContextTypes.DEFAULT_TYPE, target_user_id: int) -> None:
    msg = update.message
    try:
        photos = await context.bot.get_user_profile_photos(target_user_id, limit=1)
    except Exception as e:
        await msg.reply_text(f"❌ خطا در دریافت عکس پروفایل: {e}")
        return

    if not photos or photos.total_count == 0:
        await msg.reply_text("این کاربر عکس پروفایل قابل مشاهده‌ای ندارد (یا دسترسی محدود است).")
        return

    # send the largest size of the most recent photo
    sizes = photos.photos[0]
    best = sizes[-1]
    await msg.reply_photo(photo=best.file_id, caption=f"🖼 عکس پروفایل\nID: <code>{target_user_id}</code>", parse_mode=ParseMode.HTML)


async def handle_forward(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    msg = update.message
    if not msg:
        return
    track(update, "forward")

    origin = msg.forward_origin
    target_user = None
    hidden_name = None

    # PTB v21 uses forward_origin
    try:
        from telegram import MessageOriginUser, MessageOriginHiddenUser, MessageOriginChat, MessageOriginChannel
        if isinstance(origin, MessageOriginUser):
            target_user = origin.sender_user
        elif isinstance(origin, MessageOriginHiddenUser):
            hidden_name = origin.sender_user_name
        elif isinstance(origin, (MessageOriginChat, MessageOriginChannel)):
            # forwarded from a chat/channel
            chat = origin.sender_chat if hasattr(origin, "sender_chat") else origin.chat
            info = (
                "📣 <b>پیام فوروارد شده از چت/کانال</b>\n\n"
                f"• نام: <b>{getattr(chat, 'title', '—')}</b>\n"
                f"• یوزرنیم: {'@' + chat.username if getattr(chat, 'username', None) else '—'}\n"
                f"• شناسه: <code>{chat.id}</code>\n"
                f"• نوع: {getattr(chat, 'type', '—')}"
            )
            await msg.reply_text(info, parse_mode=ParseMode.HTML)
            return
    except Exception:
        # fallback for older structures
        target_user = getattr(msg, "forward_from", None)
        hidden_name = getattr(msg, "forward_sender_name", None)

    if target_user:
        info = format_user_info(target_user)
        age = format_account_age(target_user.id)
        await msg.reply_text(f"{info}\n\n{age}", parse_mode=ParseMode.HTML)
        # also try to show profile photo
        try:
            await send_profile_photos(update, context, target_user.id)
        except Exception:
            pass
        return

    if hidden_name:
        await msg.reply_text(
            "🔒 این کاربر تنظیمات حریم خصوصی‌اش باعث شده هویتش در پیام فوروارد شده مخفی باشد.\n"
            f"نام نمایشی: <b>{hidden_name}</b>\n\n"
            "برای شناسایی دقیق‌تر، اگر شناسه عددی دارید همان را بفرستید.",
            parse_mode=ParseMode.HTML,
        )
        return

    await msg.reply_text("نتوانستم فرستنده این پیام فوروارد شده را تشخیص بدم.")


# ---------- Media handlers ----------

async def handle_photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    track(update, "photo_to_sticker")
    msg = update.message
    if not msg or not msg.photo:
        return
    await msg.reply_chat_action(ChatAction.UPLOAD_PHOTO)
    try:
        photo = msg.photo[-1]
        f = await context.bot.get_file(photo.file_id)
        bio = io.BytesIO()
        await f.download_to_memory(out=bio)
        bio.seek(0)

        from PIL import Image
        img = Image.open(bio).convert("RGBA")
        # make square sticker (512x512) preserving aspect
        img.thumbnail((512, 512))
        canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        x = (512 - img.size[0]) // 2
        y = (512 - img.size[1]) // 2
        canvas.paste(img, (x, y))
        out = io.BytesIO()
        out.name = "sticker.png"
        canvas.save(out, format="PNG")
        out.seek(0)

        await msg.reply_document(document=out, filename="sticker.png", caption="✅ عکس به PNG مناسب استیکر تبدیل شد.")
        out.seek(0)
        await msg.reply_sticker(sticker=out)
    except Exception as e:
        await msg.reply_text(f"❌ خطا در تبدیل عکس: {e}")


async def handle_sticker(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    track(update, "sticker_to_photo")
    msg = update.message
    if not msg or not msg.sticker:
        return
    sticker = msg.sticker
    if sticker.is_animated or sticker.is_video:
        await msg.reply_text("فعلاً تبدیل استیکر ویدیویی/انیمیشنی پشتیبانی نمی‌شود. استیکر ثابت بفرست.")
        return
    await msg.reply_chat_action(ChatAction.UPLOAD_PHOTO)
    try:
        f = await context.bot.get_file(sticker.file_id)
        bio = io.BytesIO()
        await f.download_to_memory(out=bio)
        bio.seek(0)

        from PIL import Image
        img = Image.open(bio).convert("RGBA")
        out = io.BytesIO()
        out.name = "sticker.png"
        img.save(out, format="PNG")
        out.seek(0)
        await msg.reply_photo(photo=out, caption="✅ استیکر به عکس تبدیل شد.")
        out.seek(0)
        await msg.reply_document(document=out, filename="sticker.png")
    except Exception as e:
        await msg.reply_text(f"❌ خطا در تبدیل استیکر: {e}")


# ---------- Utilities ----------

async def send_password(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    track(update, "password")
    p1 = generate_password(16, symbols=True)
    p2 = generate_password(12, symbols=False)
    p3 = generate_password(20, symbols=True)
    await update.message.reply_text(
        "🔐 <b>رمزهای تصادفی:</b>\n\n"
        f"قوی (16): <code>{p1}</code>\n"
        f"ساده (12): <code>{p2}</code>\n"
        f"خیلی قوی (20): <code>{p3}</code>\n\n"
        "یکی را لمس کن تا کپی شود.",
        parse_mode=ParseMode.HTML,
        reply_markup=main_menu_kb(),
    )


async def age_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    args = context.args
    if args and args[0].isdigit():
        track(update, "age_lookup", args[0])
        await update.message.reply_text(format_account_age(int(args[0])), parse_mode=ParseMode.HTML)
        return
    await show_my_age(update, context)


async def whois_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not await ensure_allowed(update):
        return
    track(update, "whois_cmd")
    args = context.args
    if not args:
        await prompt_mode(update, context, "await_user_info", "شناسه عددی یا @username را بفرست.")
        return
    await resolve_user_lookup(update, context, args[0], want_photo=False)


# ---------- Admin / broadcast ----------

async def callback_handler(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query:
        return
    await query.answer()
    user = query.from_user
    if not is_admin(user.id):
        await query.edit_message_text("دسترسی ندارید.")
        return

    data = query.data or ""
    if data == "admin:stats":
        s = db.get_stats()
        text = (
            "📊 <b>آمار ربات</b>\n\n"
            f"• کل کاربران: <b>{s['total_users']}</b>\n"
            f"• کاربران جدید (24 ساعت): <b>{s['new_today']}</b>\n"
            f"• فعال امروز: <b>{s['active_today']}</b>\n"
            f"• فعال 7 روز: <b>{s['active_week']}</b>\n"
            f"• کاربران پریمیوم: <b>{s['premium_users']}</b>\n"
            f"• مسدود شده: <b>{s['banned_users']}</b>\n"
            f"• مجموع پیام‌ها: <b>{s['total_messages']}</b>"
        )
        await query.edit_message_text(text, parse_mode=ParseMode.HTML, reply_markup=admin_inline_kb())
        return

    if data == "admin:users":
        users = db.get_recent_users(limit=10)
        if not users:
            await query.edit_message_text("کاربری ثبت نشده.", reply_markup=admin_inline_kb())
            return
        lines = ["👥 <b>آخرین کاربران</b>", ""]
        for u in users:
            uname = f"@{u['username']}" if u.get("username") else "—"
            name = ((u.get("first_name") or "") + " " + (u.get("last_name") or "")).strip() or "بدون نام"
            flag = "⛔" if u.get("is_banned") else "✅"
            lines.append(f"{flag} <code>{u['user_id']}</code> | {name} | {uname}")
        await query.edit_message_text("\n".join(lines), parse_mode=ParseMode.HTML, reply_markup=admin_inline_kb())
        return

    if data == "admin:broadcast":
        USER_MODE[user.id] = "await_broadcast"
        await query.edit_message_text(
            "📣 متن پیام همگانی را ارسال کنید.\n"
            "برای لغو، دکمه «🏠 منوی اصلی» را بزنید."
        )
        return


async def do_broadcast(update: Update, context: ContextTypes.DEFAULT_TYPE, text: str) -> None:
    admin = update.effective_user
    user_ids = db.get_all_user_ids(only_active=True)
    if not user_ids:
        await update.message.reply_text("کاربری برای ارسال وجود ندارد.")
        return

    status_msg = await update.message.reply_text(f"در حال ارسال به {len(user_ids)} کاربر...")
    sent = 0
    failed = 0
    for uid in user_ids:
        try:
            await context.bot.send_message(chat_id=uid, text=text)
            sent += 1
        except Forbidden:
            failed += 1
            db.set_banned(uid, True)  # blocked bot / deactivated
        except Exception:
            failed += 1
        await asyncio.sleep(0.05)  # gentle throttle

    db.record_broadcast(admin.id, text, sent, failed)
    await status_msg.edit_text(
        f"✅ ارسال همگانی انجام شد.\n\nارسال موفق: {sent}\nناموفق: {failed}"
    )


async def ban_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if not is_admin(user.id):
        return
    if not context.args or not context.args[0].isdigit():
        await update.message.reply_text("استفاده: /ban <user_id>")
        return
    target = int(context.args[0])
    db.set_banned(target, True)
    await update.message.reply_text(f"کاربر {target} مسدود شد.")


async def unban_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if not is_admin(user.id):
        return
    if not context.args or not context.args[0].isdigit():
        await update.message.reply_text("استفاده: /unban <user_id>")
        return
    target = int(context.args[0])
    db.set_banned(target, False)
    await update.message.reply_text(f"کاربر {target} آزاد شد.")


async def stats_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if not is_admin(user.id):
        return
    s = db.get_stats()
    await update.message.reply_text(
        "📊 آمار ربات\n\n"
        f"کل کاربران: {s['total_users']}\n"
        f"جدید 24h: {s['new_today']}\n"
        f"فعال امروز: {s['active_today']}\n"
        f"فعال 7 روز: {s['active_week']}\n"
        f"پریمیوم: {s['premium_users']}\n"
        f"مسدود: {s['banned_users']}\n"
        f"مجموع پیام‌ها: {s['total_messages']}"
    )


# ---------- Error handler ----------

async def on_error(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    logger.exception("Unhandled error", exc_info=context.error)
    try:
        if isinstance(update, Update) and update.effective_message:
            await update.effective_message.reply_text("⚠️ یک خطای داخلی رخ داد. لطفاً دوباره تلاش کن.")
    except Exception:
        pass


# ---------- App builder ----------

def build_application() -> Application:
    if not BOT_TOKEN:
        raise RuntimeError("BOT_TOKEN تنظیم نشده است. فایل .env را بسازید.")

    db.init_db()
    app = ApplicationBuilder().token(BOT_TOKEN).build()

    app.add_handler(CommandHandler("start", start_cmd))
    app.add_handler(CommandHandler("help", help_cmd))
    app.add_handler(CommandHandler("admin", admin_cmd))
    app.add_handler(CommandHandler("stats", stats_cmd))
    app.add_handler(CommandHandler("age", age_cmd))
    app.add_handler(CommandHandler("whois", whois_cmd))
    app.add_handler(CommandHandler("ban", ban_cmd))
    app.add_handler(CommandHandler("unban", unban_cmd))

    app.add_handler(CallbackQueryHandler(callback_handler))

    # forwarded messages (must be before generic text handler)
    app.add_handler(MessageHandler(filters.FORWARDED & ~filters.COMMAND, handle_forward))

    # media
    app.add_handler(MessageHandler(filters.PHOTO, handle_photo))
    app.add_handler(MessageHandler(filters.Sticker.ALL, handle_sticker))

    # text
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text))

    app.add_error_handler(on_error)
    return app


def run_bot() -> None:
    app = build_application()
    logger.info("Bot is starting...")
    app.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    run_bot()
