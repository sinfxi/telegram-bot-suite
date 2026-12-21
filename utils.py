import base64
import io
import random
import re
import secrets
import string
from datetime import datetime, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import jdatetime
import qrcode

# --- Account age estimation (heuristic) ---
# Telegram user IDs are roughly monotonic. These checkpoints are approximate
# (community-sourced heuristics). We return an estimated range, not a fact.
_ID_CHECKPOINTS = [
    (0, datetime(2013, 8, 1, tzinfo=timezone.utc)),
    (2_768_409, datetime(2013, 12, 1, tzinfo=timezone.utc)),
    (7_679_610, datetime(2014, 10, 1, tzinfo=timezone.utc)),
    (11_538_514, datetime(2015, 6, 1, tzinfo=timezone.utc)),
    (15_835_244, datetime(2016, 2, 1, tzinfo=timezone.utc)),
    (23_646_077, datetime(2017, 1, 1, tzinfo=timezone.utc)),
    (38_015_510, datetime(2018, 3, 1, tzinfo=timezone.utc)),
    (44_634_663, datetime(2019, 1, 1, tzinfo=timezone.utc)),
    (63_524_168, datetime(2020, 1, 1, tzinfo=timezone.utc)),
    (104_908_666, datetime(2021, 1, 1, tzinfo=timezone.utc)),
    (175_512_083, datetime(2022, 1, 1, tzinfo=timezone.utc)),
    (510_517_092, datetime(2023, 1, 1, tzinfo=timezone.utc)),
    (800_000_000, datetime(2024, 1, 1, tzinfo=timezone.utc)),
    (1_600_000_000, datetime(2024, 8, 1, tzinfo=timezone.utc)),
    (5_000_000_000, datetime(2025, 3, 1, tzinfo=timezone.utc)),
    (9_000_000_000, datetime(2026, 1, 1, tzinfo=timezone.utc)),
]


def estimate_account_creation(user_id: int) -> dict:
    """Return an estimated creation date/age for a Telegram numeric user ID."""
    uid = int(user_id)
    # For very large IDs (newer accounts / special ranges) clamp to last segment.
    if uid < 0:
        uid = abs(uid)

    lower = _ID_CHECKPOINTS[0]
    upper = _ID_CHECKPOINTS[-1]
    for i in range(len(_ID_CHECKPOINTS) - 1):
        a = _ID_CHECKPOINTS[i]
        b = _ID_CHECKPOINTS[i + 1]
        if a[0] <= uid <= b[0]:
            lower, upper = a, b
            break
    else:
        # beyond last checkpoint: extrapolate gently
        if uid > upper[0]:
            lower = upper
            upper = (uid, datetime(2026, 12, 1, tzinfo=timezone.utc))

    span = upper[0] - lower[0]
    if span <= 0:
        est = lower[1]
    else:
        ratio = (uid - lower[0]) / span
        delta = upper[1] - lower[1]
        est = lower[1] + delta * ratio

    now = datetime.now(timezone.utc)
    if est > now:
        est = now

    age_days = (now - est).days
    years = age_days // 365
    months = (age_days % 365) // 30
    jalali = jdatetime.datetime.fromgregorian(datetime=est)

    return {
        "user_id": user_id,
        "estimated_date_utc": est.strftime("%Y-%m-%d"),
        "estimated_jalali": jalali.strftime("%Y/%m/%d"),
        "years": int(years),
        "months": int(months),
        "age_days": int(age_days),
        "confidence": "تخمینی (بر اساس بازه شناسه عددی)",
    }


def format_account_age(user_id: int) -> str:
    info = estimate_account_creation(user_id)
    return (
        f"🆔 <b>شناسه عددی:</b> <code>{info['user_id']}</code>\n"
        f"📅 <b>تاریخ ساخت تقریبی (میلادی):</b> {info['estimated_date_utc']}\n"
        f"📆 <b>تاریخ ساخت تقریبی (شمسی):</b> {info['estimated_jalali']}\n"
        f"⏳ <b>قدمت تقریبی:</b> {info['years']} سال و {info['months']} ماه ({info['age_days']} روز)\n"
        f"ℹ️ <b>دقت:</b> {info['confidence']}\n\n"
        f"⚠️ تلگرام تاریخ ساخت اکانت را به‌صورت رسمی در Bot API ارائه نمی‌دهد؛ این عدد یک تخمین بر اساس شناسه عددی است."
    )


# --- Text tools ---

_PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
_ENGLISH_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_ARABIC_DIGITS = str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩")


def to_persian_digits(text: str) -> str:
    return text.translate(_PERSIAN_DIGITS)


def to_english_digits(text: str) -> str:
    return text.translate(_ENGLISH_DIGITS)


def to_arabic_digits(text: str) -> str:
    # first normalize persian/arabic-indic to english, then to arabic-indic
    return to_english_digits(text).translate(_ARABIC_DIGITS)


def text_stats(text: str) -> dict:
    lines = text.splitlines() or [""]
    words = [w for w in re.split(r"\s+", text.strip()) if w]
    return {
        "chars": len(text),
        "chars_no_space": len(re.sub(r"\s", "", text)),
        "words": len(words),
        "lines": len(lines),
    }


def format_text_stats(text: str) -> str:
    s = text_stats(text)
    return (
        "🧾 <b>آمار متن</b>\n\n"
        f"• کاراکتر (با فاصله): <b>{s['chars']}</b>\n"
        f"• کاراکتر (بدون فاصله): <b>{s['chars_no_space']}</b>\n"
        f"• تعداد کلمه: <b>{s['words']}</b>\n"
        f"• تعداد خط: <b>{s['lines']}</b>"
    )


# Fancy font maps (basic latin + digits)
def _build_map(source: str, target: str) -> dict[int, str]:
    return {ord(a): b for a, b in zip(source, target)}


_AZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_az = "abcdefghijklmnopqrstuvwxyz"
_09 = "0123456789"

_FONT_MAPS = {
    "bold": _build_map(
        _AZ + _az + _09,
        "𝐀𝐁𝐂𝐃𝐄𝐅𝐆𝐇𝐈𝐉𝐊𝐋𝐌𝐍𝐎𝐏𝐐𝐑𝐒𝐓𝐔𝐕𝐖𝐗𝐘𝐙"
        "𝐚𝐛𝐜𝐝𝐞𝐟𝐠𝐡𝐢𝐣𝐤𝐥𝐦𝐧𝐨𝐩𝐪𝐫𝐬𝐭𝐮𝐯𝐰𝐱𝐲𝐳"
        "𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕𝟖𝟗",
    ),
    "italic": _build_map(
        _AZ + _az,
        "𝐴𝐵𝐶𝐷𝐸𝐹𝐺𝐻𝐼𝐽𝐾𝐿𝑀𝑁𝑂𝑃𝑄𝑅𝑆𝑇𝑈𝑉𝑊𝑋𝑌𝑍"
        "𝑎𝑏𝑐𝑑𝑒𝑓𝑔ℎ𝑖𝑗𝑘𝑙𝑚𝑛𝑜𝑝𝑞𝑟𝑠𝑡𝑢𝑣𝑤𝑥𝑦𝑧",
    ),
    "mono": _build_map(
        _AZ + _az + _09,
        "𝙰𝙱𝙲𝙳𝙴𝙵𝙶𝙷𝙸𝙹𝙺𝙻𝙼𝙽𝙾𝙿𝚀𝚁𝚂𝚃𝚄𝚅𝚆𝚇𝚈𝚉"
        "𝚊𝚋𝚌𝚍𝚎𝚏𝚐𝚑𝚒𝚓𝚔𝚕𝚖𝚗𝚘𝚙𝚚𝚛𝚜𝚝𝚞𝚟𝚠𝚡𝚢𝚣"
        "𝟶𝟷𝟸𝟹𝟺𝟻𝟼𝟽𝟾𝟿",
    ),
    "script": _build_map(
        _AZ + _az,
        "𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵"
        "𝒶𝒷𝒸𝒹ℯ𝒻ℊ𝒽𝒾𝒿𝓀𝓁𝓂𝓃ℴ𝓅𝓆𝓇𝓈𝓉𝓊𝓋𝓌𝓍𝓎𝓏",
    ),
    "double": _build_map(
        _AZ + _az + _09,
        "𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ"
        "𝕒𝕓𝕔𝕕𝕖𝕗𝕘𝕙𝕚𝕛𝕜𝕝𝕞𝕟𝕠𝕡𝕢𝕣𝕤𝕥𝕦𝕧𝕨𝕩𝕪𝕫"
        "𝟘𝟙𝟚𝟛𝟜𝟝𝟞𝟟𝟠𝟡",
    ),
}


def stylize_text(text: str, style: str) -> str:
    mapping = _FONT_MAPS.get(style)
    if not mapping:
        return text
    return "".join(mapping.get(ord(ch), ch) for ch in text)


def all_font_variants(text: str) -> str:
    # Limit length to avoid huge messages
    sample = text[:120]
    lines = ["🎨 <b>نسخه‌های فونت (لاتین):</b>", ""]
    labels = {
        "bold": "Bold",
        "italic": "Italic",
        "mono": "Mono",
        "script": "Script",
        "double": "Double",
    }
    for key, label in labels.items():
        lines.append(f"<b>{label}:</b> {stylize_text(sample, key)}")
    if len(text) > len(sample):
        lines.append("\n<i>برای نمایش، متن بلند شما کوتاه شد.</i>")
    return "\n".join(lines)


# --- Link cleaner ---

_TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "dclid", "igshid", "mc_cid", "mc_eid", "ref", "ref_src",
    "si", "feature", "mibextid", "s", "t", "ved", "ocid",
}


def clean_link(url: str) -> str:
    raw = url.strip()
    if not re.match(r"^https?://", raw, re.IGNORECASE):
        raw = "https://" + raw
    parts = urlsplit(raw)
    params = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in _TRACKING_PARAMS]
    clean_query = urlencode(params, doseq=True)
    cleaned = urlunsplit((parts.scheme, parts.netloc, parts.path, clean_query, ""))  # drop fragment
    return cleaned


# --- Password generator ---

def generate_password(length: int = 16, *, digits: bool = True, symbols: bool = True) -> str:
    length = max(6, min(64, length))
    alphabet = string.ascii_letters
    if digits:
        alphabet += string.digits
    if symbols:
        alphabet += "!@#$%^&*_-+="
    # ensure at least one from each selected class
    pwd = [secrets.choice(string.ascii_lowercase), secrets.choice(string.ascii_uppercase)]
    if digits:
        pwd.append(secrets.choice(string.digits))
    if symbols:
        pwd.append(secrets.choice("!@#$%^&*_-+="))
    while len(pwd) < length:
        pwd.append(secrets.choice(alphabet))
    random.SystemRandom().shuffle(pwd)
    return "".join(pwd[:length])


# --- QR code ---

def make_qr(text: str) -> bytes:
    qr = qrcode.QRCode(version=None, box_size=10, border=2)
    qr.add_data(text)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# --- Base64 ---

def b64_encode(text: str) -> str:
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def b64_decode(text: str) -> str:
    padded = text.strip() + "=" * (-len(text.strip()) % 4)
    return base64.b64decode(padded.encode("ascii")).decode("utf-8")


# --- Date conversion ---

def gregorian_to_jalali(date_str: str) -> str:
    # accepts YYYY-MM-DD or YYYY/MM/DD
    m = re.match(r"^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*$", date_str)
    if not m:
        raise ValueError("فرمت تاریخ میلادی باید YYYY-MM-DD باشد.")
    y, mo, d = map(int, m.groups())
    g = datetime(y, mo, d)
    j = jdatetime.date.fromgregorian(date=g.date())
    return j.strftime("%Y/%m/%d")


def jalali_to_gregorian(date_str: str) -> str:
    m = re.match(r"^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*$", date_str)
    if not m:
        raise ValueError("فرمت تاریخ شمسی باید YYYY/MM/DD باشد.")
    y, mo, d = map(int, m.groups())
    j = jdatetime.date(y, mo, d)
    g = j.togregorian()
    return g.strftime("%Y-%m-%d")
