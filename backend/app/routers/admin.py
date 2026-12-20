import sqlite3

from fastapi import APIRouter, Depends, Query

from ..db import get_db
from ..security import create_codes, format_code, require_admin

# Local admin API (from the server itself, with MYSTOCK_ADMIN_TOKEN): list and create codes.
# Logging devices out is done only with server/access-code.sh (--revoke, --remove-device).
router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])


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

