"""Row -> dict helpers shared by the routers."""
import sqlite3
from collections import defaultdict

from fastapi import HTTPException

from .config import UNITS


def _public(row: sqlite3.Row) -> dict:
    """Row -> API dict: the free color is exposed as "color" (hex); the legacy index column is hidden."""
    d = dict(row)
    if "color_hex" in d:
        d["color"] = d.pop("color_hex")
    return d


def item_dicts(conn: sqlite3.Connection, where: str = "", params: tuple = ()) -> list[dict]:
    rows = conn.execute(f"SELECT * FROM items {where} ORDER BY name COLLATE NOCASE, id", params).fetchall()
    if not rows:
        return []
    ids = [r["id"] for r in rows]
    marks = ",".join("?" * len(ids))
    images: dict[int, list[dict]] = defaultdict(list)
    for r in conn.execute(
        f"SELECT id, item_id, filename FROM item_images WHERE item_id IN ({marks}) ORDER BY position, id", ids
    ):
        images[r["item_id"]].append({"id": r["id"], "filename": r["filename"]})
    return [{**_public(r), "images": images[r["id"]]} for r in rows]


def get_item(conn: sqlite3.Connection, item_id: int) -> dict:
    found = item_dicts(conn, "WHERE id = ?", (item_id,))
    if not found:
        raise HTTPException(404, "item_not_found")
    return found[0]


def get_container(conn: sqlite3.Connection, container_id: int) -> dict:
    row = conn.execute("SELECT * FROM containers WHERE id = ?", (container_id,)).fetchone()
    if not row:
        raise HTTPException(404, "container_not_found")
    return _public(row)


def list_containers(conn: sqlite3.Connection) -> list[dict]:
    return [_public(r) for r in conn.execute("SELECT * FROM containers ORDER BY name COLLATE NOCASE, id")]


def get_room(conn: sqlite3.Connection, room_id: int) -> dict:
    row = conn.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
    if not row:
        raise HTTPException(404, "room_not_found")
    return _public(row)


def list_rooms(conn: sqlite3.Connection) -> list[dict]:
    return [_public(r) for r in conn.execute("SELECT * FROM rooms ORDER BY name COLLATE NOCASE, id")]


def get_placement(conn: sqlite3.Connection, placement_id: int) -> dict:
    row = conn.execute("SELECT * FROM placements WHERE id = ?", (placement_id,)).fetchone()
    if not row:
        raise HTTPException(404, "placement_not_found")
    return dict(row)


def list_placements(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM placements ORDER BY id")]


def normalize_quantity(quantity_type: str, value: float) -> float:
    """Counts are whole numbers; weights and lengths keep 3 decimals."""
    value = max(0.0, value)
    return float(round(value)) if quantity_type == "count" else round(value, 3)


def check_unit(quantity_type: str, unit: str | None) -> str:
    allowed = UNITS[quantity_type]
    if unit is None:
        return allowed[0]
    if unit not in allowed:
        raise HTTPException(422, "invalid_unit")
    return unit
