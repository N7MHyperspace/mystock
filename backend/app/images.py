"""Image upload handling: every upload is decoded, resized and re-encoded as WebP."""
import io
import re
import sqlite3
import uuid

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps

from .config import IMAGE_MAX_SIDE, MAX_UPLOAD_BYTES, UPLOAD_DIR

Image.MAX_IMAGE_PIXELS = 60_000_000
FILENAME_RE = re.compile(r"^[0-9a-f]{32}\.webp$")


def save_upload(upload: UploadFile) -> str:
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "file_too_large")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        img = ImageOps.exif_transpose(img)
    except Exception:
        raise HTTPException(415, "not_an_image")
    has_alpha = img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info)
    img = img.convert("RGBA" if has_alpha else "RGB")
    img.thumbnail((IMAGE_MAX_SIDE, IMAGE_MAX_SIDE))
    name = f"{uuid.uuid4().hex}.webp"
    img.save(UPLOAD_DIR / name, "WEBP", quality=85, method=4)
    return name


def is_valid_filename(name: str) -> bool:
    return bool(FILENAME_RE.match(name))


def delete_if_unused(conn: sqlite3.Connection, *names: str | None) -> None:
    """Remove image files no longer referenced anywhere. Call after committing."""
    for name in names:
        if not name or not is_valid_filename(name):
            continue
        used = conn.execute(
            """SELECT 1 FROM items WHERE profile_image = :n
               UNION ALL SELECT 1 FROM item_images WHERE filename = :n
               UNION ALL SELECT 1 FROM containers WHERE image = :n
               UNION ALL SELECT 1 FROM rooms WHERE image = :n LIMIT 1""",
            {"n": name},
        ).fetchone()
        if not used:
            (UPLOAD_DIR / name).unlink(missing_ok=True)
