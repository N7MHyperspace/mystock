import sqlite3

from fastapi import APIRouter, Depends, File, Response, UploadFile

from ..db import get_db, now
from ..images import delete_if_unused, save_upload
from ..repo import get_room, list_rooms
from ..schemas import RoomCreate, RoomUpdate
from ..security import require_session

router = APIRouter(prefix="/api/rooms", tags=["rooms"], dependencies=[Depends(require_session)])


@router.get("")
def all_rooms(conn: sqlite3.Connection = Depends(get_db)):
    return list_rooms(conn)


@router.post("", status_code=201)
def create_room(body: RoomCreate, conn: sqlite3.Connection = Depends(get_db)):
    ts = now()
    cur = conn.execute(
        "INSERT INTO rooms (name, description, icon, color_hex, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (body.name, body.description, body.icon, body.color, ts, ts),
    )
    conn.commit()
    return get_room(conn, cur.lastrowid)


@router.get("/{room_id}")
def read_room(room_id: int, conn: sqlite3.Connection = Depends(get_db)):
    room = get_room(conn, room_id)
    room["containers"] = [r["id"] for r in conn.execute(
        "SELECT id FROM containers WHERE room_id = ? ORDER BY name COLLATE NOCASE", (room_id,))]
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
    conn.commit()
    return get_room(conn, room_id)


@router.delete("/{room_id}", status_code=204)
def delete_room(room_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """Containers of the room are kept; they simply have no room any more."""
    old = get_room(conn, room_id)["image"]
    conn.execute("UPDATE containers SET room_id = NULL WHERE room_id = ?", (room_id,))
    conn.execute("DELETE FROM rooms WHERE id = ?", (room_id,))
    conn.commit()
    delete_if_unused(conn, old)
    return Response(status_code=204)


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
