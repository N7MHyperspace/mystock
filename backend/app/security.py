"""Access codes, sessions and request guards."""
import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Header, HTTPException, Request

from .config import ADMIN_TOKEN, COOKIE_NAME, LOGIN_MAX_FAILURES, LOGIN_WINDOW_SECONDS, SESSION_DAYS
from .db import get_db, now

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I
CODE_LEN = 8


def generate_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def normalize_code(raw: str) -> str:
    return "".join(c for c in raw.upper() if c.isalnum())


def format_code(code: str) -> str:
    return f"{code[:4]}-{code[4:]}"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_codes(conn: sqlite3.Connection, count: int, label: str = "") -> list[str]:
    created: list[str] = []
    while len(created) < count:
        code = generate_code()
        try:
            conn.execute(
                "INSERT INTO access_codes (code, label, created_at) VALUES (?, ?, ?)",
                (code, label, now()),
            )
            created.append(code)
        except sqlite3.IntegrityError:
            continue  # astronomically unlikely collision, just retry
    conn.commit()
    return created


class LoginLimiter:
    """In-memory sliding window of failed login attempts per client IP."""

    def __init__(self, max_failures: int, window: int):
        self.max_failures = max_failures
        self.window = window
        self.failures: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str) -> deque[float]:
        q = self.failures[key]
        limit = time.monotonic() - self.window
        while q and q[0] < limit:
            q.popleft()
        return q

    def blocked(self, key: str) -> bool:
        return len(self._prune(key)) >= self.max_failures

    def fail(self, key: str) -> None:
        self._prune(key).append(time.monotonic())

    def reset(self, key: str) -> None:
        self.failures.pop(key, None)


login_limiter = LoginLimiter(LOGIN_MAX_FAILURES, LOGIN_WINDOW_SECONDS)


def require_session(request: Request, conn: sqlite3.Connection = Depends(get_db)) -> sqlite3.Row:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(401, "not_authenticated")
    row = conn.execute(
        """SELECT s.id, s.code_id, s.last_seen, s.person_id, c.code
           FROM sessions s JOIN access_codes c ON c.id = s.code_id
           WHERE s.token_hash = ? AND c.revoked = 0""",
        (hash_token(token),),
    ).fetchone()
    if not row:
        raise HTTPException(401, "not_authenticated")
    last_seen = datetime.fromisoformat(row["last_seen"])
    current = datetime.now(timezone.utc)
    if current - last_seen > timedelta(days=SESSION_DAYS):
        conn.execute("DELETE FROM sessions WHERE id = ?", (row["id"],))
        conn.commit()
        raise HTTPException(401, "session_expired")
    if current - last_seen > timedelta(minutes=5):
        conn.execute("UPDATE sessions SET last_seen = ? WHERE id = ?", (now(), row["id"]))
        conn.commit()
    return row


def has_session(request: Request, conn: sqlite3.Connection = Depends(get_db)) -> bool:
    """True when the request comes from a logged-in device (never raises)."""
    try:
        require_session(request, conn)
        return True
    except HTTPException:
        return False


def require_person(session: sqlite3.Row = Depends(require_session)) -> int:
    """The person chosen on this device (403 person_required until one is chosen)."""
    if session["person_id"] is None:
        raise HTTPException(403, "person_required")
    return session["person_id"]


# ---------------------------------------------------------------- personal PIN

PIN_RULES = {"numeric": re.compile(r"^[0-9]{4,12}$"), "alnum": re.compile(r"^[A-Z0-9]{4,32}$")}
PIN_FREE_TRIES = 5          # then the person is locked for a while
PIN_LOCK_BASE = 30          # seconds, doubled for each further failure
PIN_LOCK_MAX = 15 * 60


def normalize_pin(pin: str, mode: str) -> str:
    pin = (pin or "").strip()
    return pin.upper() if mode == "alnum" else pin


def check_pin_format(pin: str | None, mode: str | None) -> str:
    if mode not in PIN_RULES:
        raise HTTPException(422, "invalid_pin_mode")
    pin = normalize_pin(pin, mode)
    if not PIN_RULES[mode].match(pin):
        raise HTTPException(422, "invalid_pin")
    return pin


def hash_pin(pin: str, salt: bytes | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(pin.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return digest.hex(), salt.hex()


def verify_person_pin(conn: sqlite3.Connection, person: sqlite3.Row, pin: str | None) -> None:
    """Raise 403 wrong_pin / 429 pin_locked; persist failures so restarts don't reset the lock."""
    if not person["pin_hash"]:
        return
    current = time.time()
    if person["locked_until"] > current:
        raise HTTPException(429, {"code": "pin_locked", "retry_after": int(person["locked_until"] - current) + 1})
    candidate = normalize_pin(pin or "", person["pin_mode"] or "numeric")
    digest, _ = hash_pin(candidate, bytes.fromhex(person["pin_salt"]))
    if hmac.compare_digest(digest, person["pin_hash"]):
        if person["failed_count"]:
            conn.execute("UPDATE persons SET failed_count = 0, locked_until = 0 WHERE id = ?", (person["id"],))
            conn.commit()
        return
    failures = person["failed_count"] + 1
    locked_until = 0.0
    if failures >= PIN_FREE_TRIES:
        locked_until = current + min(PIN_LOCK_MAX, PIN_LOCK_BASE * 2 ** (failures - PIN_FREE_TRIES))
    conn.execute("UPDATE persons SET failed_count = ?, locked_until = ? WHERE id = ?",
                 (failures, locked_until, person["id"]))
    conn.commit()
    if locked_until:
        raise HTTPException(429, {"code": "pin_locked", "retry_after": int(locked_until - current) + 1})
    raise HTTPException(403, {"code": "wrong_pin", "tries_left": PIN_FREE_TRIES - failures})


def require_admin(x_admin_token: str | None = Header(default=None)) -> None:
    if not ADMIN_TOKEN:
        raise HTTPException(404, "not_found")
    if not x_admin_token or not hmac.compare_digest(x_admin_token, ADMIN_TOKEN):
        raise HTTPException(403, "forbidden")
