"""How "Who are you?" is arranged: groups of people and links between two people.

Only for looks (who stands next to whom, under which heading); it changes no right. It is set
from a hidden menu on that screen, so it needs a logged-in device but no chosen person.
"""
import sqlite3

from fastapi import APIRouter, Depends, HTTPException

from ..db import get_db
from ..schemas import PersonGroupIn, PersonGroupSet, PersonLinkIcon, PersonLinkIn, Reorder
from ..security import require_session

router = APIRouter(prefix="/api/person-layout", tags=["persons"], dependencies=[Depends(require_session)])


def _layout(conn: sqlite3.Connection) -> dict:
    groups = [{**dict(r), "show_head": bool(r["show_head"])} for r in conn.execute("SELECT id, name, icon, position, show_head FROM person_groups ORDER BY position, id")]
    links = [dict(r) for r in conn.execute("SELECT id, a_id, b_id, icon FROM person_links ORDER BY id")]
    return {"groups": groups, "links": links}


def _check_person(conn: sqlite3.Connection, pid: int) -> None:
    if not conn.execute("SELECT 1 FROM persons WHERE id = ?", (pid,)).fetchone():
        raise HTTPException(404, "person_not_found")


@router.get("")
def read_layout(conn: sqlite3.Connection = Depends(get_db)):
    return _layout(conn)


@router.post("/groups", status_code=201)
def create_group(body: PersonGroupIn, conn: sqlite3.Connection = Depends(get_db)):
    if not body.name:
        raise HTTPException(422, "name_required")
    top = conn.execute("SELECT COALESCE(MAX(position), 0) FROM person_groups").fetchone()[0]
    conn.execute("INSERT INTO person_groups (name, icon, position) VALUES (?, ?, ?)",
                 (body.name, body.icon or "groups", top + 1))
    conn.commit()
    return _layout(conn)


@router.patch("/groups/{group_id}")
def update_group(group_id: int, body: PersonGroupIn, conn: sqlite3.Connection = Depends(get_db)):
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if data:
        cols = ", ".join(f"{k} = :{k}" for k in data)
        if conn.execute(f"UPDATE person_groups SET {cols} WHERE id = :id", {**data, "id": group_id}).rowcount == 0:
            raise HTTPException(404, "group_not_found")
        conn.commit()
    return _layout(conn)


@router.delete("/groups/{group_id}")
def delete_group(group_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """The group goes; its people stay, without a group."""
    conn.execute("UPDATE persons SET group_id = NULL WHERE group_id = ?", (group_id,))
    conn.execute("DELETE FROM person_groups WHERE id = ?", (group_id,))
    conn.commit()
    return _layout(conn)


@router.put("/groups/order")
def reorder_groups(body: Reorder, conn: sqlite3.Connection = Depends(get_db)):
    for pos, gid in enumerate(body.ids, start=1):
        conn.execute("UPDATE person_groups SET position = ? WHERE id = ?", (pos, gid))
    conn.commit()
    return _layout(conn)


@router.put("/persons/order")
def reorder_persons(body: Reorder, conn: sqlite3.Connection = Depends(get_db)):
    """Display order of the people: their ids, first to last."""
    for pos, pid in enumerate(body.ids, start=1):
        conn.execute("UPDATE persons SET position = ? WHERE id = ?", (pos, pid))
    conn.commit()
    return _layout(conn)


@router.put("/persons/{person_id}/group")
def set_group(person_id: int, body: PersonGroupSet, conn: sqlite3.Connection = Depends(get_db)):
    _check_person(conn, person_id)
    if body.group_id is not None and not conn.execute("SELECT 1 FROM person_groups WHERE id = ?", (body.group_id,)).fetchone():
        raise HTTPException(404, "group_not_found")
    conn.execute("UPDATE persons SET group_id = ? WHERE id = ?", (body.group_id, person_id))
    conn.commit()
    return _layout(conn)


@router.post("/links", status_code=201)
def create_link(body: PersonLinkIn, conn: sqlite3.Connection = Depends(get_db)):
    """Link two people (a link that exists gets the new icon)."""
    a, b = sorted((body.a, body.b))
    if a == b:
        raise HTTPException(422, "same_person")
    _check_person(conn, a)
    _check_person(conn, b)
    conn.execute("""INSERT INTO person_links (a_id, b_id, icon) VALUES (?, ?, ?)
                    ON CONFLICT (a_id, b_id) DO UPDATE SET icon = excluded.icon""", (a, b, body.icon))
    conn.commit()
    return _layout(conn)


@router.patch("/links/{link_id}")
def update_link(link_id: int, body: PersonLinkIcon, conn: sqlite3.Connection = Depends(get_db)):
    if conn.execute("UPDATE person_links SET icon = ? WHERE id = ?", (body.icon, link_id)).rowcount == 0:
        raise HTTPException(404, "link_not_found")
    conn.commit()
    return _layout(conn)


@router.delete("/links/{link_id}")
def delete_link(link_id: int, conn: sqlite3.Connection = Depends(get_db)):
    conn.execute("DELETE FROM person_links WHERE id = ?", (link_id,))
    conn.commit()
    return _layout(conn)
