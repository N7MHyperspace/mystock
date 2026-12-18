import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Response

from ..db import get_db, now
from ..repo import get_container, get_item, get_placement, list_placements, normalize_quantity
from ..schemas import PlacementCreate, PlacementUpdate, PlacementSplit
from ..security import require_person

router = APIRouter(prefix="/api/placements", tags=["placements"], dependencies=[Depends(require_person)])


def check_private_target(item: dict, container: dict, me: int) -> None:
    """A private container only holds its owner's own items: anything stored there becomes
    private, so someone else's item (or a common one, which must stay public) can't go in."""
    if container["private"] and item["owner_id"] != container["owner_id"]:
        raise HTTPException(403, "private_container_own_items")


@router.get("")
def all_placements(conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    return list_placements(conn, me)


@router.post("", status_code=201)
def create_placement(body: PlacementCreate, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Put an item into a container. If it is already there, the quantity is added."""
    item = get_item(conn, body.item_id, me)
    check_private_target(item, get_container(conn, body.container_id, me), me)
    qty = normalize_quantity(item["quantity_type"], body.quantity)
    ts = now()
    if item["quantity_type"] == "unique":
        # One place only: move it from wherever it is (all its placements, even ones I can't see).
        current = conn.execute("SELECT * FROM placements WHERE item_id = ? ORDER BY id", (body.item_id,)).fetchall()
        if current:
            keep = current[0]
            conn.execute("DELETE FROM placements WHERE item_id = ? AND id != ?", (body.item_id, keep["id"]))
            location = body.location if body.location is not None else keep["location"]
            conn.execute("UPDATE placements SET container_id = ?, quantity = 1, location = ?, updated_at = ? WHERE id = ?",
                         (body.container_id, location, ts, keep["id"]))
            conn.commit()
            return get_placement(conn, keep["id"], me)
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
    return get_placement(conn, pid, me)


@router.get("/{placement_id}")
def read_placement(placement_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    return get_placement(conn, placement_id, me)


@router.patch("/{placement_id}")
def update_placement(placement_id: int, body: PlacementUpdate, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Change quantity (absolute and/or delta), location, or move to another container.

    Returns {"placement": ..., "removed_id": id|null}. When moving into a container that already
    holds the item, both placements are merged and the moved one is removed.
    """
    p = get_placement(conn, placement_id, me)
    qtype = get_item(conn, p["item_id"], me)["quantity_type"]
    qty = body.quantity if body.quantity is not None else p["quantity"]
    if body.delta is not None:
        qty += body.delta
    qty = normalize_quantity(qtype, qty)
    location = body.location if body.location is not None else p["location"]
    ts = now()
    removed_id = None
    target_id = p["id"]

    if body.container_id is not None and body.container_id != p["container_id"]:
        check_private_target(get_item(conn, p["item_id"], me), get_container(conn, body.container_id, me), me)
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
    return {"placement": get_placement(conn, target_id, me), "removed_id": removed_id}


@router.post("/{placement_id}/split")
def split_placement(placement_id: int, body: PlacementSplit, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Move `quantity` of this placement to another container (added to what is already there).

    Moving all of it (or a unique item) is a normal move. Returns {"source": placement|null,
    "target": placement, "removed_id": id|null}: source is null after a full move, and
    removed_id is set when the moved placement was merged into one already in the target.
    """
    p = get_placement(conn, placement_id, me)
    item = get_item(conn, p["item_id"], me)
    qty = normalize_quantity(item["quantity_type"], body.quantity)
    if item["quantity_type"] == "unique" or qty >= p["quantity"]:
        moved = update_placement(placement_id, PlacementUpdate(container_id=body.container_id), conn, me)
        return {"source": None, "target": moved["placement"], "removed_id": moved["removed_id"]}
    if body.container_id == p["container_id"]:
        raise HTTPException(422, "same_container")
    check_private_target(item, get_container(conn, body.container_id, me), me)
    ts = now()
    conn.execute("UPDATE placements SET quantity = ?, updated_at = ? WHERE id = ?",
                 (normalize_quantity(item["quantity_type"], p["quantity"] - qty), ts, p["id"]))
    other = conn.execute("SELECT * FROM placements WHERE item_id = ? AND container_id = ?",
                         (p["item_id"], body.container_id)).fetchone()
    if other:
        conn.execute("UPDATE placements SET quantity = ?, updated_at = ? WHERE id = ?",
                     (normalize_quantity(item["quantity_type"], other["quantity"] + qty), ts, other["id"]))
        target_id = other["id"]
    else:
        target_id = conn.execute(
            """INSERT INTO placements (item_id, container_id, quantity, location, created_at, updated_at)
               VALUES (?, ?, ?, '', ?, ?)""", (p["item_id"], body.container_id, qty, ts, ts)).lastrowid
    conn.commit()
    return {"source": get_placement(conn, p["id"], me), "target": get_placement(conn, target_id, me), "removed_id": None}


@router.delete("/{placement_id}", status_code=204)
def delete_placement(placement_id: int, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    get_placement(conn, placement_id, me)
    conn.execute("DELETE FROM placements WHERE id = ?", (placement_id,))
    conn.commit()
    return Response(status_code=204)
