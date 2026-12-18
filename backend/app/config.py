"""Runtime configuration, read from environment variables."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("MYSTOCK_DATA_DIR", BASE_DIR / "data"))
DB_PATH = DATA_DIR / "mystock.sqlite3"
UPLOAD_DIR = DATA_DIR / "uploads"

COOKIE_NAME = "mystock_session"
# Set to 1 when the site is served over HTTPS (recommended in production).
COOKIE_SECURE = os.getenv("MYSTOCK_COOKIE_SECURE", "0") == "1"
SESSION_DAYS = int(os.getenv("MYSTOCK_SESSION_DAYS", "365"))

# When set, enables the /api/admin endpoints (header: X-Admin-Token).
ADMIN_TOKEN = os.getenv("MYSTOCK_ADMIN_TOKEN", "")

MAX_UPLOAD_BYTES = int(float(os.getenv("MYSTOCK_MAX_UPLOAD_MB", "15")) * 1024 * 1024)
IMAGE_MAX_SIDE = int(os.getenv("MYSTOCK_IMAGE_MAX_SIDE", "1600"))
# Largest picture accepted (width x height): decoding needs ~4 bytes per pixel of memory.
IMAGE_MAX_PIXELS = int(os.getenv("MYSTOCK_IMAGE_MAX_PIXELS", "40000000"))
# Pictures accepted in one gallery upload (the app sends larger selections in batches).
MAX_FILES_PER_UPLOAD = int(os.getenv("MYSTOCK_MAX_FILES_PER_UPLOAD", "12"))
# Interactive API docs at /api/docs (off in production: they only help someone exploring the API).
API_DOCS = os.getenv("MYSTOCK_API_DOCS", "0") == "1"

# Optional: serve the frontend folder from FastAPI (handy for development without nginx).
FRONTEND_DIR = os.getenv("MYSTOCK_FRONTEND_DIR", "")
# Optional comma separated list of allowed origins when the frontend is on another origin.
CORS_ORIGINS = [o.strip() for o in os.getenv("MYSTOCK_CORS_ORIGINS", "").split(",") if o.strip()]

# Login brute-force protection.
LOGIN_MAX_FAILURES = int(os.getenv("MYSTOCK_LOGIN_MAX_FAILURES", "10"))
LOGIN_WINDOW_SECONDS = int(os.getenv("MYSTOCK_LOGIN_WINDOW_SECONDS", "600"))

UNITS: dict[str, list[str]] = {
    "count": ["pcs"],
    "weight": ["g", "kg", "lb", "oz"],
    "length": ["mm", "cm", "m", "in", "ft"],
    "volume": ["ml", "cl", "l", "fl oz", "gal"],
    "surface": ["cm²", "m²", "ft²"],
    "unique": ["pcs"],   # a one-of-a-kind object: always 1, in one place at a time
}
