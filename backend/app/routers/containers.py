import sqlite3

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile

from ..db import get_db, now
from ..images import delete_if_unused, save_upload
from ..repo import VISIBLE, apply_privacy, get_container, get_room, is_visible, list_containers, list_placements, next_position
from ..schemas import ContainerCreate, ContainerUpdate, LooseNoRoom, Reorder
from ..security import require_person

router = APIRouter(prefix="/api/containers", tags=["containers"], dependencies=[Depends(require_person)])


@router.get("")
def all_containers(conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    return list_containers(conn, me)


@router.post("/loose")
def loose_no_room(body: LooseNoRoom, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """The spot for things in the house but in no room (created on first use, then reused)."""
    row = conn.execute("SELECT id FROM containers WHERE room_id IS NULL AND loose = 1").fetchone()
    if row:
        return get_container(conn, row["id"], me)
    ts = now()
    cid = conn.execute(
        """INSERT INTO containers (name, description, icon, color_hex, room_id, owner_id, private, loose, created_at, updated_at)
           VALUES (?, '', 'location_off', '#78909C', NULL, NULL, 0, 1, ?, ?)""",
        (body.name, ts, ts)).lastrowid
    conn.commit()
    return get_container(conn, cid, me)


@router.put("/order")
def reorder_containers(body: Reorder, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Containers in this order (dragged in the container column); only those I can see change."""
    for i, cid in enumerate(body.ids):
        conn.execute(f"UPDATE containers SET position = ? WHERE id = ? AND {VISIBLE}", (i + 1, cid, me))
    conn.commit()
    return list_containers(conn, me)


@router.post("", status_code=201)
def create_container(body: ContainerCreate, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    for room_id in (body.room_id, body.home_room_id):
        if room_id is not None:
            get_room(conn, room_id)
    ts = now()
    cur = conn.execute(
        """INSERT INTO containers (name, description, icon, color_hex, room_id, home_room_id, owner_id, private, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (body.name, body.description, body.icon, body.color, body.room_id, body.home_room_id, me, int(body.private),
         next_position(conn, "containers"), ts, ts),
    )
    conn.commit()
    return get_container(conn, cur.lastrowid, me)


@router.get("/{container_id}")
def read_container(container_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    container = get_container(conn, container_id, me)
    container["placements"] = list_placements(conn, me, container_id)
    return container


@router.patch("/{container_id}")
def update_container(container_id: int, body: ContainerUpdate, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    current = get_container(conn, container_id, me)
    sent = body.model_dump(exclude_unset=True)
    if current["loose"] and ({"room_id", "private", "home_room_id"} & sent.keys()):
        raise HTTPException(422, "loose_container")
    data = {k: v for k, v in sent.items() if v is not None}
    apply_privacy(data, current, me)
    if data.get("private") == 1 and not current["private"]:
        # Everything stored in a private container becomes private: only its owner's items may be in it.
        owner = data.get("owner_id", current["owner_id"])
        foreign = conn.execute("""SELECT 1 FROM placements p JOIN items i ON i.id = p.item_id
                                  WHERE p.container_id = ? AND (i.owner_id IS NULL OR i.owner_id != ?)""",
                               (container_id, owner)).fetchone()
        if foreign:
            raise HTTPException(409, "container_has_foreign_items")
    for key in ("room_id", "home_room_id"):   # null is meaningful here: "no room" / "no recommendation"
        if key in sent:
            if sent[key] is not None:
                get_room(conn, sent[key])
            data[key] = sent[key]
    if "color" in data:
        data["color_hex"] = data.pop("color")
    data["updated_at"] = now()
    cols = ", ".join(f"{k} = :{k}" for k in data)
    conn.execute(f"UPDATE containers SET {cols} WHERE id = :id", {**data, "id": container_id})
    conn.commit()
    if not is_visible(conn, "containers", container_id, me):
        return {"id": container_id, "hidden": True}
    return get_container(conn, container_id, me)


@router.delete("/{container_id}", status_code=204)
def delete_container(container_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    old = get_container(conn, container_id, me)["image"]
    conn.execute("DELETE FROM containers WHERE id = ?", (container_id,))  # placements cascade
    conn.commit()
    delete_if_unused(conn, old)
    return Response(status_code=204)


@router.put("/{container_id}/image")
def upload_image(container_id: int, file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    old = get_container(conn, container_id, me)["image"]
    name = save_upload(file)
    conn.execute("UPDATE containers SET image = ?, updated_at = ? WHERE id = ?", (name, now(), container_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_container(conn, container_id, me)


@router.delete("/{container_id}/image")
def delete_image(container_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    old = get_container(conn, container_id, me)["image"]
    conn.execute("UPDATE containers SET image = NULL, updated_at = ? WHERE id = ?", (now(), container_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_container(conn, container_id, me)
