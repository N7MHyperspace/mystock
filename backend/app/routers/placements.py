import sqlite3

from fastapi import APIRouter, Depends, Response

from ..db import get_db, now
from ..repo import get_container, get_item, get_placement, list_placements, normalize_quantity
from ..schemas import PlacementCreate, PlacementUpdate
from ..security import require_session

router = APIRouter(prefix="/api/placements", tags=["placements"], dependencies=[Depends(require_session)])


@router.get("")
def all_placements(conn: sqlite3.Connection = Depends(get_db)):
    return list_placements(conn)


@router.post("", status_code=201)
def create_placement(body: PlacementCreate, conn: sqlite3.Connection = Depends(get_db)):
    """Put an item into a container. If it is already there, the quantity is added."""
    item = get_item(conn, body.item_id)
    get_container(conn, body.container_id)
    qty = normalize_quantity(item["quantity_type"], body.quantity)
    ts = now()
    existing = conn.execute("SELECT * FROM placements WHERE item_id = ? AND container_id = ?",
                            (body.item_id, body.container_id)).fetchone()
    if existing:
        location = body.location if body.location is not None else existing["location"]
        conn.execute("UPDATE placements SET quantity = ?, location = ?, updated_at = ? WHERE id = ?",
                     (normalize_quantity(item["quantity_type"], existing["quantity"] + qty), location, ts,
                      existing["id"]))
        pid = existing["id"]
    else:
        pid = conn.execute(
            """INSERT INTO placements (item_id, container_id, quantity, location, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (body.item_id, body.container_id, qty, body.location or "", ts, ts),
        ).lastrowid
    conn.commit()
    return get_placement(conn, pid)


@router.get("/{placement_id}")
def read_placement(placement_id: int, conn: sqlite3.Connection = Depends(get_db)):
    return get_placement(conn, placement_id)


@router.patch("/{placement_id}")
def update_placement(placement_id: int, body: PlacementUpdate, conn: sqlite3.Connection = Depends(get_db)):
    """Change quantity (absolute and/or delta), location, or move to another container.

    Returns {"placement": ..., "removed_id": id|null}. When moving into a container that already
    holds the item, both placements are merged and the moved one is removed.
    """
    p = get_placement(conn, placement_id)
    qtype = get_item(conn, p["item_id"])["quantity_type"]
    qty = body.quantity if body.quantity is not None else p["quantity"]
    if body.delta is not None:
        qty += body.delta
    qty = normalize_quantity(qtype, qty)
    location = body.location if body.location is not None else p["location"]
    ts = now()
    removed_id = None
    target_id = p["id"]

    if body.container_id is not None and body.container_id != p["container_id"]:
        get_container(conn, body.container_id)
        other = conn.execute("SELECT * FROM placements WHERE item_id = ? AND container_id = ?",
                             (p["item_id"], body.container_id)).fetchone()
        if other:
            merged_location = other["location"] or location
            conn.execute("UPDATE placements SET quantity = ?, location = ?, updated_at = ? WHERE id = ?",
                         (normalize_quantity(qtype, other["quantity"] + qty), merged_location, ts, other["id"]))
            conn.execute("DELETE FROM placements WHERE id = ?", (p["id"],))
            removed_id, target_id = p["id"], other["id"]
        else:
            conn.execute(
                "UPDATE placements SET container_id = ?, quantity = ?, location = ?, updated_at = ? WHERE id = ?",
                (body.container_id, qty, location, ts, p["id"]))
    else:
        conn.execute("UPDATE placements SET quantity = ?, location = ?, updated_at = ? WHERE id = ?",
                     (qty, location, ts, p["id"]))
    conn.commit()
    return {"placement": get_placement(conn, target_id), "removed_id": removed_id}


@router.delete("/{placement_id}", status_code=204)
def delete_placement(placement_id: int, conn: sqlite3.Connection = Depends(get_db)):
    get_placement(conn, placement_id)
    conn.execute("DELETE FROM placements WHERE id = ?", (placement_id,))
    conn.commit()
    return Response(status_code=204)
