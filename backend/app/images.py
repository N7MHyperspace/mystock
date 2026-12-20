"""Image upload handling: every upload is decoded, resized and re-encoded as WebP."""
import io
import re
import sqlite3
import threading
import uuid

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps

from .config import IMAGE_MAX_PIXELS, IMAGE_MAX_SIDE, MAX_UPLOAD_BYTES, UPLOAD_DIR

# Security: only the common photo formats are parsed. Pillow knows dozens of rarer formats
# (some, like EPS, hand the file to external programs); a crafted file in one of those is the
# classic way to attack an image upload, so they are never even opened.
ALLOWED_FORMATS = ("JPEG", "PNG", "WEBP", "GIF")
Image.MAX_IMAGE_PIXELS = IMAGE_MAX_PIXELS          # Pillow's own bomb check, as a second guard
# Decoding a big photo takes a lot of memory: a few at a time, so a flood of uploads can't
# exhaust the server's memory (the others wait their turn).
_decoding = threading.BoundedSemaphore(2)
FILENAME_RE = re.compile(r"^[0-9a-f]{32}\.webp$")


def save_upload(upload: UploadFile, square: int | None = None) -> str:
    """Decode, check and re-encode an uploaded image; square=N crops the center to N x N (avatars)."""
    data = upload.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "file_too_large")
    with _decoding:
        try:
            img = Image.open(io.BytesIO(data), formats=ALLOWED_FORMATS)   # reads the header only
        except Image.DecompressionBombError:
            raise HTTPException(413, "image_too_large")
        except Exception:
            raise HTTPException(415, "not_an_image")
        width, height = img.size
        if width * height > IMAGE_MAX_PIXELS:          # checked before decoding anything
            raise HTTPException(413, "image_too_large")
        try:
            img.load()
            img = ImageOps.exif_transpose(img)
            has_alpha = img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info)
            img = img.convert("RGBA" if has_alpha else "RGB")
            if square:
                img = ImageOps.fit(img, (square, square))
            else:
                img.thumbnail((IMAGE_MAX_SIDE, IMAGE_MAX_SIDE))
        except Exception:
            raise HTTPException(415, "not_an_image")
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
               UNION ALL SELECT 1 FROM rooms WHERE image = :n
               UNION ALL SELECT 1 FROM persons WHERE image = :n LIMIT 1""",
            {"n": name},
        ).fetchone()
        if not used:
            (UPLOAD_DIR / name).unlink(missing_ok=True)
