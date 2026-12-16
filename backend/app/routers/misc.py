import sqlite3

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from ..config import UNITS, UPLOAD_DIR
from ..db import get_db
from ..images import is_valid_filename
from ..repo import item_dicts, list_containers, list_placements, list_rooms
from ..security import require_session

router = APIRouter(prefix="/api", tags=["misc"], dependencies=[Depends(require_session)])


@router.get("/state")
def state(conn: sqlite3.Connection = Depends(get_db)):
    """Everything the client needs in one call."""
    return {
        "items": item_dicts(conn),
        "rooms": list_rooms(conn),
        "containers": list_containers(conn),
        "placements": list_placements(conn),
        "units": UNITS,
    }


@router.get("/files/{name}")
def get_file(name: str):
    path = UPLOAD_DIR / name
    if not is_valid_filename(name) or not path.is_file():
        raise HTTPException(404, "file_not_found")
    # File names are random and never reused, so they can be cached forever.
    return FileResponse(path, media_type="image/webp",
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})
