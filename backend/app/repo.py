"""Row -> dict helpers shared by the routers."""
import sqlite3
from collections import defaultdict

from fastapi import HTTPException

from .config import UNITS


VISIBLE = "(private = 0 OR owner_id = ?)"   # what a person may see of items / containers


def _public(row: sqlite3.Row) -> dict:
    """Row -> API dict: the free color is exposed as "color" (hex); the legacy index column is hidden."""
    d = dict(row)
    if "color_hex" in d:
        d["color"] = d.pop("color_hex")
    if "private" in d:
        d["private"] = bool(d["private"])
    return d


def item_dicts(conn: sqlite3.Connection, me: int, where: str = "", params: tuple = ()) -> list[dict]:
    """Items visible to person `me`; `where` is an extra condition such as "id = ?"."""
    cond = f"WHERE {VISIBLE}" + (f" AND ({where})" if where else "")
    rows = conn.execute(f"SELECT * FROM items {cond} ORDER BY name COLLATE NOCASE, id", (me, *params)).fetchall()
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


def get_item(conn: sqlite3.Connection, item_id: int, me: int) -> dict:
    found = item_dicts(conn, me, "id = ?", (item_id,))
    if not found:
        raise HTTPException(404, "item_not_found")
    return found[0]


def get_container(conn: sqlite3.Connection, container_id: int, me: int) -> dict:
    row = conn.execute(f"SELECT * FROM containers WHERE id = ? AND {VISIBLE}", (container_id, me)).fetchone()
    if not row:
        raise HTTPException(404, "container_not_found")
    return _public(row)


def list_containers(conn: sqlite3.Connection, me: int) -> list[dict]:
    return [_public(r) for r in conn.execute(
        f"SELECT * FROM containers WHERE {VISIBLE} ORDER BY name COLLATE NOCASE, id", (me,))]


def get_room(conn: sqlite3.Connection, room_id: int) -> dict:
    row = conn.execute("SELECT * FROM rooms WHERE id = ?", (room_id,)).fetchone()
    if not row:
        raise HTTPException(404, "room_not_found")
    return _public(row)


def list_rooms(conn: sqlite3.Connection) -> list[dict]:
    return [_public(r) for r in conn.execute("SELECT * FROM rooms ORDER BY name COLLATE NOCASE, id")]


# A placement is visible when both its item and its container are.
_PLACEMENTS = """SELECT p.* FROM placements p
    JOIN items i ON i.id = p.item_id AND (i.private = 0 OR i.owner_id = :me)
    JOIN containers c ON c.id = p.container_id AND (c.private = 0 OR c.owner_id = :me)"""


def get_placement(conn: sqlite3.Connection, placement_id: int, me: int) -> dict:
    row = conn.execute(f"{_PLACEMENTS} WHERE p.id = :id", {"me": me, "id": placement_id}).fetchone()
    if not row:
        raise HTTPException(404, "placement_not_found")
    return dict(row)


def list_placements(conn: sqlite3.Connection, me: int, container_id: int | None = None) -> list[dict]:
    if container_id is None:
        return [dict(r) for r in conn.execute(f"{_PLACEMENTS} ORDER BY p.id", {"me": me})]
    return [dict(r) for r in conn.execute(f"{_PLACEMENTS} WHERE p.container_id = :c ORDER BY p.id",
                                          {"me": me, "c": container_id})]


_HOMES = """SELECT h.* FROM homes h
    JOIN items i ON i.id = h.item_id AND (i.private = 0 OR i.owner_id = :me)
    JOIN containers c ON c.id = h.container_id AND (c.private = 0 OR c.owner_id = :me)"""


def list_homes(conn: sqlite3.Connection, me: int) -> list[dict]:
    """Recommended places visible to `me` (item and container both visible)."""
    return [dict(r) for r in conn.execute(f"{_HOMES} ORDER BY h.id", {"me": me})]


def get_home(conn: sqlite3.Connection, home_id: int, me: int) -> dict:
    row = conn.execute(f"{_HOMES} WHERE h.id = :id", {"me": me, "id": home_id}).fetchone()
    if not row:
        raise HTTPException(404, "home_not_found")
    return dict(row)


def is_visible(conn: sqlite3.Connection, table: str, row_id: int, me: int) -> bool:
    return conn.execute(f"SELECT 1 FROM {table} WHERE id = ? AND {VISIBLE}", (row_id, me)).fetchone() is not None


def apply_privacy(data: dict, current: dict, me: int, common_stays_public: bool = False) -> None:
    """PATCH rule for the private flag.

    Public -> private: anyone who can see it. The owner stays the owner. Private -> public: only
    the owner, who is the only one who can see it. Items without owner are in the common pool:
    they can't be private (common_stays_public). A container without owner becomes the requester's.
    """
    if "private" not in data:
        return
    if data["private"] is None:
        data.pop("private")
        return
    want = bool(data["private"])
    if want and not current["private"] and current.get("owner_id") is None:
        if common_stays_public:
            raise HTTPException(422, "common_cannot_be_private")
        data["owner_id"] = me
    if not want and current["private"] and current.get("owner_id") != me:
        raise HTTPException(403, "owner_only")
    data["private"] = int(want)


def person_dicts(conn: sqlite3.Connection) -> list[dict]:
    """Public info about the people of this inventory (never the PIN)."""
    return [{"id": r["id"], "name": r["name"], "icon": r["icon"], "color": r["color_hex"],
             "has_pin": r["pin_hash"] is not None, "pin_mode": r["pin_mode"]}
            for r in conn.execute("SELECT * FROM persons ORDER BY name COLLATE NOCASE, id")]


def normalize_quantity(quantity_type: str, value: float) -> float:
    """Counts are whole numbers; weights and lengths keep 3 decimals."""
    if quantity_type == "unique":
        return 1.0
    value = max(0.0, value)
    return float(round(value)) if quantity_type == "count" else round(value, 3)


def check_unit(quantity_type: str, unit: str | None) -> str:
    allowed = UNITS[quantity_type]
    if unit is None:
        return allowed[0]
    if unit not in allowed:
        raise HTTPException(422, "invalid_unit")
    return unit
