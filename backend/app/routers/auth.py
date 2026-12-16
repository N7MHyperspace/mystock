import secrets
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from ..config import COOKIE_NAME, COOKIE_SECURE, SESSION_DAYS
from ..db import get_db, now
from ..repo import person_dicts
from ..schemas import LoginIn
from ..security import format_code, hash_token, login_limiter, normalize_code, require_session

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, conn: sqlite3.Connection = Depends(get_db)):
    ip = request.client.host if request.client else "unknown"
    if login_limiter.blocked(ip):
        raise HTTPException(429, "too_many_attempts")

    code = normalize_code(body.code)
    # A code is single use: it is atomically claimed by the first client that enters it.
    claimed = conn.execute(
        "UPDATE access_codes SET used_at = ? WHERE code = ? AND used_at IS NULL AND revoked = 0",
        (now(), code),
    ).rowcount
    if claimed != 1:
        conn.rollback()
        login_limiter.fail(ip)
        raise HTTPException(403, "invalid_or_used_code")

    code_id = conn.execute("SELECT id FROM access_codes WHERE code = ?", (code,)).fetchone()["id"]
    token = secrets.token_urlsafe(32)
    ts = now()
    conn.execute(
        "INSERT INTO sessions (token_hash, code_id, created_at, last_seen, user_agent) VALUES (?, ?, ?, ?, ?)",
        (hash_token(token), code_id, ts, ts, request.headers.get("user-agent", "")[:300]),
    )
    conn.commit()
    login_limiter.reset(ip)
    response.set_cookie(
        COOKIE_NAME, token,
        max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=COOKIE_SECURE, path="/",
    )
    return {"ok": True}


@router.get("/me")
def me(session: sqlite3.Row = Depends(require_session), conn: sqlite3.Connection = Depends(get_db)):
    code = format_code(session["code"])
    person = None
    if session["person_id"] is not None:
        person = next((p for p in person_dicts(conn) if p["id"] == session["person_id"]), None)
    return {"authenticated": True, "code": code[:2] + "••-••" + code[-2:], "person": person}


@router.post("/logout")
def logout(response: Response, session: sqlite3.Row = Depends(require_session),
           conn: sqlite3.Connection = Depends(get_db)):
    # The code stays consumed: this client needs a new code to come back.
    conn.execute("DELETE FROM sessions WHERE id = ?", (session["id"],))
    conn.commit()
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}
