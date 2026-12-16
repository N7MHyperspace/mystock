import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Query

from ..db import get_db
from ..security import create_codes, format_code, normalize_code, require_admin

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])


def _code_row(conn: sqlite3.Connection, raw: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM access_codes WHERE code = ?", (normalize_code(raw),)).fetchone()
    if not row:
        raise HTTPException(404, "code_not_found")
    return row


@router.get("/codes")
def list_codes(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute(
        """SELECT c.*, s.last_seen, s.user_agent FROM access_codes c
           LEFT JOIN sessions s ON s.code_id = c.id ORDER BY c.id"""
    ).fetchall()
    return [{**dict(r), "code": format_code(r["code"])} for r in rows]


@router.post("/codes", status_code=201)
def new_codes(count: int = Query(1, ge=1, le=100), label: str = Query("", max_length=100),
              conn: sqlite3.Connection = Depends(get_db)):
    return {"codes": [format_code(c) for c in create_codes(conn, count, label)]}


@router.post("/codes/{code}/revoke")
def revoke(code: str, conn: sqlite3.Connection = Depends(get_db)):
    row = _code_row(conn, code)
    conn.execute("UPDATE access_codes SET revoked = 1 WHERE id = ?", (row["id"],))
    conn.execute("DELETE FROM sessions WHERE code_id = ?", (row["id"],))
    conn.commit()
    return {"ok": True}


@router.post("/codes/{code}/reset")
def reset(code: str, conn: sqlite3.Connection = Depends(get_db)):
    """Make a code usable again (logs out whichever client holds it)."""
    row = _code_row(conn, code)
    conn.execute("UPDATE access_codes SET used_at = NULL, revoked = 0 WHERE id = ?", (row["id"],))
    conn.execute("DELETE FROM sessions WHERE code_id = ?", (row["id"],))
    conn.commit()
    return {"ok": True}
