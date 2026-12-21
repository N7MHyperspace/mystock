import sqlite3

from fastapi import APIRouter, Depends, File, Response, UploadFile

from ..db import get_db, now
from ..images import delete_if_unused, save_upload
from ..repo import get_container, get_room, list_containers, list_rooms, next_position
from ..schemas import Reorder, RoomCreate, RoomUpdate
from ..security import require_person

router = APIRouter(prefix="/api/rooms", tags=["rooms"], dependencies=[Depends(require_person)])


@router.get("")
def all_rooms(conn: sqlite3.Connection = Depends(get_db)):
    return list_rooms(conn)


@router.post("", status_code=201)
def create_room(body: RoomCreate, conn: sqlite3.Connection = Depends(get_db)):
    ts = now()
    cur = conn.execute(
        "INSERT INTO rooms (name, description, icon, color_hex, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (body.name, body.description, body.icon, body.color, next_position(conn, "rooms"), ts, ts),
    )
    conn.commit()
    return get_room(conn, cur.lastrowid)


@router.put("/order")
def reorder_rooms(body: Reorder, conn: sqlite3.Connection = Depends(get_db)):
    """Rooms in this order (dragged in the room bar); rooms not listed keep their place after."""
    for i, rid in enumerate(body.ids):
        conn.execute("UPDATE rooms SET position = ? WHERE id = ?", (i + 1, rid))
    conn.commit()
    return list_rooms(conn)


@router.get("/{room_id}")
def read_room(room_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    room = get_room(conn, room_id)
    room["containers"] = [c["id"] for c in list_containers(conn, me) if c["room_id"] == room_id]
    return room


@router.patch("/{room_id}")
def update_room(room_id: int, body: RoomUpdate, conn: sqlite3.Connection = Depends(get_db)):
    get_room(conn, room_id)
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "color" in data:
        data["color_hex"] = data.pop("color")
    data["updated_at"] = now()
    cols = ", ".join(f"{k} = :{k}" for k in data)
    conn.execute(f"UPDATE rooms SET {cols} WHERE id = :id", {**data, "id": room_id})
    _sync_loose(conn, room_id)
    conn.commit()
    return get_room(conn, room_id)


@router.delete("/{room_id}", status_code=204)
def delete_room(room_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """Containers of the room are kept; they simply have no room any more."""
    old = get_room(conn, room_id)["image"]
    # Items lying loose in the room keep a place: an ordinary container named like the room.
    conn.execute("UPDATE containers SET loose = 0 WHERE room_id = ? AND loose = 1", (room_id,))
    conn.execute("UPDATE containers SET room_id = NULL WHERE room_id = ?", (room_id,))
    conn.execute("UPDATE containers SET home_room_id = NULL WHERE home_room_id = ?", (room_id,))
    conn.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
    conn.commit()
    delete_if_unused(conn, old)
    return Response(status_code=204)


def _sync_loose(conn: sqlite3.Connection, room_id: int) -> None:
    room = conn.execute("SELECT name, icon, color_hex FROM rooms WHERE id = ?", (room_id,)).fetchone()
    conn.execute("UPDATE containers SET name = ?, icon = ?, color_hex = ?, updated_at = ? WHERE room_id = ? AND loose = 1",
                 (room["name"], room["icon"], room["color_hex"], now(), room_id))


@router.post("/{room_id}/loose")
def loose_container(room_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """The room itself as a place to put items without a container (created on first use)."""
    room = get_room(conn, room_id)
    row = conn.execute("SELECT id FROM containers WHERE room_id = ? AND loose = 1", (room_id,)).fetchone()
    if row:
        return get_container(conn, row["id"], me)
    ts = now()
    cid = conn.execute(
        """INSERT INTO containers (name, description, icon, color_hex, room_id, owner_id, private, loose, created_at, updated_at)
           VALUES (?, '', ?, ?, ?, NULL, 0, 1, ?, ?)""",
        (room["name"], room["icon"], room["color"], room_id, ts, ts)).lastrowid
    conn.commit()
    return get_container(conn, cid, me)


@router.put("/{room_id}/image")
def upload_image(room_id: int, file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db)):
    old = get_room(conn, room_id)["image"]
    name = save_upload(file)
    conn.execute("UPDATE rooms SET image = ?, updated_at = ? WHERE id = ?", (name, now(), room_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_room(conn, room_id)


@router.delete("/{room_id}/image")
def delete_image(room_id: int, conn: sqlite3.Connection = Depends(get_db)):
    old = get_room(conn, room_id)["image"]
    conn.execute("UPDATE rooms SET image = NULL, updated_at = ? WHERE id = ?", (now(), room_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_room(conn, room_id)
