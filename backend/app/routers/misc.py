import sqlite3

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from ..config import UNITS, UPLOAD_DIR
from ..db import get_db
from ..images import is_valid_filename
from ..repo import item_dicts, list_containers, list_homes, list_placements, list_rooms, person_dicts

VIS = "(private = 0 OR owner_id = :me)"
from ..security import require_person

router = APIRouter(prefix="/api", tags=["misc"], dependencies=[Depends(require_person)])


@router.get("/state")
def state(conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    """Everything the client needs in one call."""
    return {
        "items": item_dicts(conn, me),
        "rooms": list_rooms(conn),
        "containers": list_containers(conn, me),
        "placements": list_placements(conn, me),
        "homes": list_homes(conn, me),
        "persons": person_dicts(conn),
        "me": me,
        "units": UNITS,
    }


@router.get("/files/{name}")
def get_file(name: str, conn: sqlite3.Connection = Depends(get_db), me: int = Depends(require_person)):
    path = UPLOAD_DIR / name
    if not is_valid_filename(name) or not path.is_file():
        raise HTTPException(404, "file_not_found")
    # Pictures of private items / containers are only served to their owner.
    visible = conn.execute(
        f"""SELECT 1 FROM items WHERE profile_image = :n AND {VIS}
            UNION ALL SELECT 1 FROM item_images g JOIN items i ON i.id = g.item_id
                      WHERE g.filename = :n AND (i.private = 0 OR i.owner_id = :me)
            UNION ALL SELECT 1 FROM containers WHERE image = :n AND {VIS}
            UNION ALL SELECT 1 FROM rooms WHERE image = :n
            LIMIT 1""", {"n": name, "me": me}).fetchone()
    if not visible:
        raise HTTPException(404, "file_not_found")
    # File names are random and never reused, so they can be cached forever.
    return FileResponse(path, media_type="image/webp",
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})
