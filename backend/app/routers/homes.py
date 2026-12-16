"""Recommended places: where each item belongs (one per item, no quantity).

The "tidy up" view of the app compares them with where the items really are.
"""
import sqlite3

from fastapi import APIRouter, Depends, Response

from ..db import get_db, now
from ..repo import get_container, get_home, get_item, list_homes
from ..schemas import HomeIn, HomeUpdate
from ..security import require_person

router = APIRouter(prefix="/api/homes", tags=["homes"], dependencies=[Depends(require_person)])


@router.get("")
def all_homes(conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    return list_homes(conn, me)


@router.post("", status_code=201)
def set_home(body: HomeIn, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Create or replace the recommended place of an item."""
    get_item(conn, body.item_id, me)
    get_container(conn, body.container_id, me)
    ts = now()
    conn.execute(
        """INSERT INTO homes (item_id, container_id, location, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(item_id) DO UPDATE SET container_id = excluded.container_id,
                                              location = excluded.location, updated_at = excluded.updated_at""",
        (body.item_id, body.container_id, body.location, ts, ts))
    conn.commit()
    hid = conn.execute("SELECT id FROM homes WHERE item_id = ?", (body.item_id,)).fetchone()["id"]
    return get_home(conn, hid, me)


@router.patch("/{home_id}")
def update_home(home_id: int, body: HomeUpdate, conn: sqlite3.Connection = Depends(get_db),
                me: int = Depends(require_person)):
    get_home(conn, home_id, me)
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "container_id" in data:
        get_container(conn, data["container_id"], me)
    data["updated_at"] = now()
    cols = ", ".join(f"{k} = :{k}" for k in data)
    conn.execute(f"UPDATE homes SET {cols} WHERE id = :id", {**data, "id": home_id})
    conn.commit()
    return get_home(conn, home_id, me)


@router.delete("/{home_id}", status_code=204)
def delete_home(home_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    get_home(conn, home_id, me)
    conn.execute("DELETE FROM homes WHERE id = ?", (home_id,))
    conn.commit()
    return Response(status_code=204)
