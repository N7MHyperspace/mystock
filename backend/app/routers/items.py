import sqlite3

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile

from ..config import UNITS
from ..db import get_db, now
from ..images import delete_if_unused, save_upload
from ..repo import check_unit, get_item, item_dicts, normalize_quantity
from ..schemas import ItemCreate, ItemUpdate
from ..security import generate_code, require_session

router = APIRouter(prefix="/api/items", tags=["items"], dependencies=[Depends(require_session)])


def _new_identifier(conn: sqlite3.Connection) -> str:
    while True:
        ident = "IT-" + generate_code()[:6]
        if not conn.execute("SELECT 1 FROM items WHERE identifier = ?", (ident,)).fetchone():
            return ident


@router.get("")
def list_items(conn: sqlite3.Connection = Depends(get_db)):
    return item_dicts(conn)


@router.post("", status_code=201)
def create_item(body: ItemCreate, conn: sqlite3.Connection = Depends(get_db)):
    unit = check_unit(body.quantity_type, body.unit)
    ident = body.identifier or _new_identifier(conn)
    ts = now()
    try:
        cur = conn.execute(
            """INSERT INTO items (identifier, name, description, quantity_type, unit, color_hex, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (ident, body.name, body.description, body.quantity_type, unit, body.color, ts, ts),
        )
    except sqlite3.IntegrityError:
        raise HTTPException(409, "identifier_taken")
    conn.commit()
    return get_item(conn, cur.lastrowid)


@router.get("/{item_id}")
def read_item(item_id: int, conn: sqlite3.Connection = Depends(get_db)):
    return get_item(conn, item_id)


@router.patch("/{item_id}")
def update_item(item_id: int, body: ItemUpdate, conn: sqlite3.Connection = Depends(get_db)):
    item = get_item(conn, item_id)
    data = body.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is None:
        raise HTTPException(422, "name_required")
    if "identifier" in data and not data["identifier"]:
        data["identifier"] = _new_identifier(conn)
    if data.get("description") is None:
        data.pop("description", None)
    qtype = data.get("quantity_type") or item["quantity_type"]
    data["quantity_type"] = qtype
    if "unit" in data or qtype != item["quantity_type"]:
        wanted = data.get("unit")
        if wanted is None and item["unit"] in UNITS[qtype]:
            wanted = item["unit"]
        data["unit"] = check_unit(qtype, wanted)
    if qtype == "count" and item["quantity_type"] != "count":
        # Whole numbers only for counted items.
        for p in conn.execute("SELECT id, quantity FROM placements WHERE item_id = ?", (item_id,)).fetchall():
            conn.execute("UPDATE placements SET quantity = ? WHERE id = ?",
                         (normalize_quantity("count", p["quantity"]), p["id"]))
    if "color" in data:  # null is meaningful: no color
        data["color_hex"] = data.pop("color")
    data["updated_at"] = now()
    cols = ", ".join(f"{k} = :{k}" for k in data)
    try:
        conn.execute(f"UPDATE items SET {cols} WHERE id = :id", {**data, "id": item_id})
    except sqlite3.IntegrityError:
        raise HTTPException(409, "identifier_taken")
    conn.commit()
    return get_item(conn, item_id)


@router.delete("/{item_id}", status_code=204)
def delete_item(item_id: int, conn: sqlite3.Connection = Depends(get_db)):
    item = get_item(conn, item_id)
    conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
    conn.commit()
    delete_if_unused(conn, item["profile_image"], *(i["filename"] for i in item["images"]))
    return Response(status_code=204)


# ----- profile image -----

@router.put("/{item_id}/profile")
def upload_profile(item_id: int, file: UploadFile = File(...), conn: sqlite3.Connection = Depends(get_db)):
    old = get_item(conn, item_id)["profile_image"]
    name = save_upload(file)
    conn.execute("UPDATE items SET profile_image = ?, updated_at = ? WHERE id = ?", (name, now(), item_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_item(conn, item_id)


@router.delete("/{item_id}/profile")
def delete_profile(item_id: int, conn: sqlite3.Connection = Depends(get_db)):
    old = get_item(conn, item_id)["profile_image"]
    conn.execute("UPDATE items SET profile_image = NULL, updated_at = ? WHERE id = ?", (now(), item_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_item(conn, item_id)


# ----- gallery -----

@router.post("/{item_id}/images", status_code=201)
def upload_images(item_id: int, files: list[UploadFile] = File(...), conn: sqlite3.Connection = Depends(get_db)):
    get_item(conn, item_id)
    pos = conn.execute("SELECT COALESCE(MAX(position), -1) FROM item_images WHERE item_id = ?",
                       (item_id,)).fetchone()[0]
    for f in files:
        pos += 1
        conn.execute("INSERT INTO item_images (item_id, filename, position, created_at) VALUES (?, ?, ?, ?)",
                     (item_id, save_upload(f), pos, now()))
    conn.execute("UPDATE items SET updated_at = ? WHERE id = ?", (now(), item_id))
    conn.commit()
    return get_item(conn, item_id)


@router.delete("/{item_id}/images/{image_id}")
def delete_image(item_id: int, image_id: int, conn: sqlite3.Connection = Depends(get_db)):
    row = conn.execute("SELECT filename FROM item_images WHERE id = ? AND item_id = ?",
                       (image_id, item_id)).fetchone()
    if not row:
        raise HTTPException(404, "image_not_found")
    conn.execute("DELETE FROM item_images WHERE id = ?", (image_id,))
    conn.commit()
    delete_if_unused(conn, row["filename"])
    return get_item(conn, item_id)


@router.post("/{item_id}/images/{image_id}/profile")
def image_as_profile(item_id: int, image_id: int, conn: sqlite3.Connection = Depends(get_db)):
    old = get_item(conn, item_id)["profile_image"]
    row = conn.execute("SELECT filename FROM item_images WHERE id = ? AND item_id = ?",
                       (image_id, item_id)).fetchone()
    if not row:
        raise HTTPException(404, "image_not_found")
    conn.execute("UPDATE items SET profile_image = ?, updated_at = ? WHERE id = ?",
                 (row["filename"], now(), item_id))
    conn.commit()
    delete_if_unused(conn, old)
    return get_item(conn, item_id)
