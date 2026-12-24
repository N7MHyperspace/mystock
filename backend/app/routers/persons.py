"""People of the inventory.

The access code identifies the device (session); a person is then chosen on that device,
optionally protected by a personal PIN. Items and containers belong to a person and can be
private (only their owner sees them) or public.
"""
import json
import sqlite3

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from fastapi.responses import FileResponse

from ..config import UPLOAD_DIR
from ..db import get_db, now
from ..images import delete_if_unused, is_valid_filename, save_upload
from ..repo import next_position, person_dicts, person_prefs
from ..schemas import PersonCreate, PersonUpdate, PinChange, PinIn
from ..security import check_pin_format, hash_pin, require_person, require_session, verify_person_pin

router = APIRouter(prefix="/api/persons", tags=["persons"], dependencies=[Depends(require_session)])


def _person(conn: sqlite3.Connection, person_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM persons WHERE id = ?", (person_id,)).fetchone()
    if not row:
        raise HTTPException(404, "person_not_found")
    return row


def _public(conn: sqlite3.Connection, person_id: int) -> dict:
    return next(p for p in person_dicts(conn) if p["id"] == person_id)


@router.get("")
def list_persons(conn: sqlite3.Connection = Depends(get_db)):
    return person_dicts(conn)


@router.post("", status_code=201)
def create_person(body: PersonCreate, session: sqlite3.Row = Depends(require_session),
                  conn: sqlite3.Connection = Depends(get_db)):
    """Create a person (with an optional PIN) and choose it on this device."""
    pin_hash = pin_salt = None
    if body.pin:
        pin_hash, pin_salt = hash_pin(check_pin_format(body.pin, body.pin_mode))
    ts = now()
    pid = conn.execute(
        """INSERT INTO persons (name, icon, color_hex, pin_hash, pin_salt, pin_mode, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (body.name, body.icon, body.color, pin_hash, pin_salt, body.pin_mode if body.pin else None,
         next_position(conn, "persons"), ts, ts),
    ).lastrowid
    conn.execute("UPDATE sessions SET person_id = ? WHERE id = ?", (pid, session["id"]))
    conn.commit()
    return _public(conn, pid)


@router.post("/{person_id}/select")
def select_person(person_id: int, body: PinIn, session: sqlite3.Row = Depends(require_session),
                  conn: sqlite3.Connection = Depends(get_db)):
    """Choose who is using this device. The person's PIN is required when it has one."""
    person = _person(conn, person_id)
    verify_person_pin(conn, person, body.pin)
    conn.execute("UPDATE sessions SET person_id = ? WHERE id = ?", (person_id, session["id"]))
    conn.commit()
    return _public(conn, person_id)


@router.post("/release")
def release(session: sqlite3.Row = Depends(require_session), conn: sqlite3.Connection = Depends(get_db)):
    """Back to the "who are you?" screen (the device stays logged in)."""
    conn.execute("UPDATE sessions SET person_id = NULL WHERE id = ?", (session["id"],))
    conn.commit()
    return {"ok": True}


@router.get("/me")
def read_me(me: int = Depends(require_person), conn: sqlite3.Connection = Depends(get_db)):
    return _public(conn, me)


@router.patch("/me")
def update_me(body: PersonUpdate, me: int = Depends(require_person), conn: sqlite3.Connection = Depends(get_db)):
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None and k != "prefs"}
    if body.prefs is not None:
        # Merge: only the keys sent change; null removes a key (back to the default).
        prefs = person_prefs(_person(conn, me))
        for key, value in body.prefs.model_dump(exclude_unset=True).items():
            if isinstance(value, dict):
                value = {k: v for k, v in value.items() if v is not None} or None
            if value is None:
                prefs.pop(key, None)
            else:
                prefs[key] = value
        data["prefs"] = json.dumps(prefs)
    if "color" in data:
        data["color_hex"] = data.pop("color")
    if data:
        data["updated_at"] = now()
        cols = ", ".join(f"{k} = :{k}" for k in data)
        conn.execute(f"UPDATE persons SET {cols} WHERE id = :id", {**data, "id": me})
        conn.commit()
    return _public(conn, me)


AVATAR_SIDE = 512   # people's photos are cropped square, small: they are shown as round avatars


@router.put("/me/image")
def upload_my_image(file: UploadFile = File(...), me: int = Depends(require_person),
                    conn: sqlite3.Connection = Depends(get_db)):
    """My photo, shown instead of my icon."""
    old = _person(conn, me)["image"]
    name = save_upload(file, square=AVATAR_SIDE)
    conn.execute("UPDATE persons SET image = ?, updated_at = ? WHERE id = ?", (name, now(), me))
    conn.commit()
    delete_if_unused(conn, old)
    return _public(conn, me)


@router.delete("/me/image")
def delete_my_image(me: int = Depends(require_person), conn: sqlite3.Connection = Depends(get_db)):
    """Back to my icon."""
    old = _person(conn, me)["image"]
    conn.execute("UPDATE persons SET image = NULL, updated_at = ? WHERE id = ?", (now(), me))
    conn.commit()
    delete_if_unused(conn, old)
    return _public(conn, me)


@router.get("/{person_id}/image")
def person_image(person_id: int, conn: sqlite3.Connection = Depends(get_db)):
    """A person's photo, for any logged-in device: it is shown on "Who are you?" too, before
    anyone is chosen. The URL carries ?v=<file name>, so it can be cached for good."""
    name = _person(conn, person_id)["image"]
    path = UPLOAD_DIR / name if name and is_valid_filename(name) else None
    if not path or not path.is_file():
        raise HTTPException(404, "file_not_found")
    return FileResponse(path, media_type="image/webp",
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


@router.put("/me/pin")
def change_pin(body: PinChange, me: int = Depends(require_person), conn: sqlite3.Connection = Depends(get_db)):
    """Set, change or remove (pin = null) my PIN. The current PIN is required when there is one."""
    verify_person_pin(conn, _person(conn, me), body.current_pin)
    if body.pin:
        pin_hash, pin_salt = hash_pin(check_pin_format(body.pin, body.pin_mode))
        conn.execute("""UPDATE persons SET pin_hash = ?, pin_salt = ?, pin_mode = ?, failed_count = 0,
                        locked_until = 0, updated_at = ? WHERE id = ?""",
                     (pin_hash, pin_salt, body.pin_mode, now(), me))
    else:
        conn.execute("""UPDATE persons SET pin_hash = NULL, pin_salt = NULL, pin_mode = NULL, failed_count = 0,
                        locked_until = 0, updated_at = ? WHERE id = ?""", (now(), me))
    conn.commit()
    return _public(conn, me)


@router.get("/me/stats")
def my_stats(me: int = Depends(require_person), conn: sqlite3.Connection = Depends(get_db)):
    """What deleting my profile would remove (private) or keep (public)."""
    count = lambda sql: conn.execute(sql, (me,)).fetchone()[0]  # noqa: E731
    return {
        "private_items": count("SELECT COUNT(*) FROM items WHERE owner_id = ? AND private = 1"),
        "private_containers": count("SELECT COUNT(*) FROM containers WHERE owner_id = ? AND private = 1"),
    }


@router.post("/me/delete")
def delete_me(body: PinIn, response: Response, me: int = Depends(require_person),
              conn: sqlite3.Connection = Depends(get_db)):
    """Delete my profile. My private items and containers are deleted (nobody else could ever see
    them); my public ones stay, without owner. Every device using me goes back to "who are you?"."""
    verify_person_pin(conn, _person(conn, me), body.pin)
    files: list[str] = []
    for r in conn.execute("SELECT id, profile_image FROM items WHERE owner_id = ? AND private = 1", (me,)).fetchall():
        files.append(r["profile_image"])
        files += [g["filename"] for g in conn.execute("SELECT filename FROM item_images WHERE item_id = ?", (r["id"],))]
    files += [r["image"] for r in conn.execute("SELECT image FROM containers WHERE owner_id = ? AND private = 1", (me,))]
    files.append(_person(conn, me)["image"])
    conn.execute("DELETE FROM items WHERE owner_id = ? AND private = 1", (me,))
    conn.execute("DELETE FROM containers WHERE owner_id = ? AND private = 1", (me,))
    conn.execute("UPDATE items SET owner_id = NULL WHERE owner_id = ?", (me,))
    conn.execute("UPDATE containers SET owner_id = NULL WHERE owner_id = ?", (me,))
    conn.execute("UPDATE sessions SET person_id = NULL WHERE person_id = ?", (me,))
    conn.execute("DELETE FROM persons WHERE id = ?", (me,))
    conn.commit()
    delete_if_unused(conn, *[f for f in files if f])
    return {"ok": True}
