import sqlite3

from fastapi import APIRouter, Depends, File, Response, UploadFile

from ..db import get_db, now
from ..images import delete_if_unused, save_upload
from ..repo import get_container, list_containers
from ..schemas import ContainerCreate, ContainerUpdate
from ..security import require_session

router = APIRouter(prefix="/api/containers", tags=["containers"], dependencies=[Depends(require_session)])


@router.get("")
def all_containers(conn: sqlite3.Connection = Depends(get_db)):
    return list_containers(conn)


@router.post("", status_code=201)
def create_container(body: ContainerCreate, conn: sqlite3.Connection = Depends(get_db)):
    ts = now()
    cur = conn.execute(
        """INSERT INTO containers (name, description, icon, color, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (body.name, body.description, body.icon, body.color, ts, ts),
    )
    conn.commit()
    return get_container(conn, cur.lastrowid)


@router.get("/{container_id}")
def read_container(container_id: int, conn: sqlite3.Connection = Depends(get_db)):
    container = get_container(conn, container_id)
    container["placements"] = [dict(r) for r in conn.execute(
        "SELECT * FROM placements WHERE container_id = ? ORDER BY id", (container_id,))]
    return container


@router.patch("/{container_id}")
def update_container(container_id: int, body: ContainerUpdate, conn: sqlite3.Connection = Depends(get_db)):
    get_container(conn, container_id)
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    data["updated_at"] = now()
    cols = ", ".join(f"{k} = :{k}" for k in data)
    conn.execute(f"UPDATE containers SET {cols} WHERE id = :id", {**data, "id": container_id})
    conn.commit()
    return get_container(conn, container_id)


@router.delete("/{container_id}", status_code=204)
def delete_container(container_id: int, conn: sqlite3.Connection = Depends(get_db)):
    old = get_container(conn, container_id)["image"]
    conn.execute("DELETE FROM containers WHERE id = ?", (container_id,))  # placements cascade
    conn.commit()
    delete_if_unused(conn, old)
    return Response(status_code=204)


@router.put("/{container_id}/image")
def upload_image(container_id: int, file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db)):
    old = get_container(conn, container_id)["image"]
    name = save_upload(file)
    conn.execute("UPDATE containers SET image = ?, updated_at = ? WHERE id = ?", (name, now(), container_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_container(conn, container_id)


@router.delete("/{container_id}/image")
def delete_image(container_id: int, conn: sqlite3.Connection = Depends(get_db)):
    old = get_container(conn, container_id)["image"]
    conn.execute("UPDATE containers SET image = NULL, updated_at = ? WHERE id = ?", (now(), container_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_container(conn, container_id)
