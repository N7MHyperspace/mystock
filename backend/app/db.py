"""SQLite access: one connection per request."""
import re
import sqlite3
from datetime import datetime, timezone
from typing import Iterator

from .config import DATA_DIR, DB_PATH, UPLOAD_DIR

SCHEMA = """
CREATE TABLE IF NOT EXISTS access_codes (
    id          INTEGER PRIMARY KEY,
    code        TEXT    NOT NULL UNIQUE,
    label       TEXT    NOT NULL DEFAULT '',
    created_at  TEXT    NOT NULL,
    used_at     TEXT,
    revoked     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
    id          INTEGER PRIMARY KEY,
    token_hash  TEXT    NOT NULL UNIQUE,
    code_id     INTEGER NOT NULL UNIQUE REFERENCES access_codes(id) ON DELETE CASCADE,
    created_at  TEXT    NOT NULL,
    last_seen   TEXT    NOT NULL,
    user_agent  TEXT    NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS items (
    id            INTEGER PRIMARY KEY,
    identifier    TEXT    NOT NULL UNIQUE,
    name          TEXT    NOT NULL,
    description   TEXT    NOT NULL DEFAULT '',
    quantity_type TEXT    NOT NULL DEFAULT 'count' CHECK (quantity_type IN ('count','weight','length','volume','surface','unique')),
    unit          TEXT    NOT NULL DEFAULT 'pcs',
    profile_image TEXT,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS item_images (
    id          INTEGER PRIMARY KEY,
    item_id     INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    filename    TEXT    NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_item_images_item ON item_images(item_id);
CREATE TABLE IF NOT EXISTS rooms (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    icon        TEXT    NOT NULL DEFAULT 'living',
    color       INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 2),
    image       TEXT,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS containers (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    icon        TEXT    NOT NULL DEFAULT 'inventory_2',
    color       INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 2),
    image       TEXT,
    room_id     INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
);
CREATE TABLE IF NOT EXISTS placements (
    id           INTEGER PRIMARY KEY,
    item_id      INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    container_id INTEGER NOT NULL REFERENCES containers(id) ON DELETE CASCADE,
    quantity     REAL    NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    location     TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    UNIQUE (item_id, container_id)
);
CREATE INDEX IF NOT EXISTS ix_placements_container ON placements(container_id);
-- 1.13: recommended place of an item (where it belongs), no quantity.
CREATE TABLE IF NOT EXISTS homes (
    id           INTEGER PRIMARY KEY,
    item_id      INTEGER NOT NULL UNIQUE REFERENCES items(id) ON DELETE CASCADE,
    container_id INTEGER NOT NULL REFERENCES containers(id) ON DELETE CASCADE,
    location     TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_homes_container ON homes(container_id);
CREATE TABLE IF NOT EXISTS persons (
    id            INTEGER PRIMARY KEY,
    name          TEXT    NOT NULL,
    icon          TEXT    NOT NULL DEFAULT 'person',
    color_hex     TEXT    NOT NULL DEFAULT '#1E88E5',
    pin_hash      TEXT,
    pin_salt      TEXT,
    pin_mode      TEXT    CHECK (pin_mode IN ('numeric', 'alnum')),
    failed_count  INTEGER NOT NULL DEFAULT 0,
    locked_until  REAL    NOT NULL DEFAULT 0,
    prefs         TEXT    NOT NULL DEFAULT '{}',
    image         TEXT,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        migrate(conn)
        conn.commit()
    finally:
        conn.close()


def _allow_unique_items(conn: sqlite3.Connection) -> None:
    """New quantity types ("unique" in 1.12, "volume" and "surface" in 1.24). SQLite can't change a
    CHECK constraint, so the items table is rebuilt with the same columns and rows (foreign keys
    off meanwhile, so nothing cascades)."""
    sql = conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'items'").fetchone()[0]
    found = re.search(r"CHECK \(quantity_type IN \([^)]*\)\)", sql)
    assert found, "unexpected items schema"
    if found.group(0) == NEW_CHECK:
        return
    old_check = found.group(0)
    conn.commit()
    conn.execute("PRAGMA foreign_keys = OFF")
    try:
        # After a previous rebuild SQLite stores the name quoted (CREATE TABLE "items"): match any form.
        new_sql, renamed = re.subn(r'^\s*CREATE\s+TABLE\s+(?:"items"|`items`|\[items\]|items)(?=\s*\()',
                                   "CREATE TABLE items__new", sql.replace(old_check, NEW_CHECK), count=1)
        assert renamed == 1, "unexpected items schema"
        conn.execute("DROP TABLE IF EXISTS items__new")   # leftover of an interrupted attempt
        conn.executescript(f"""
            BEGIN;
            {new_sql};
            INSERT INTO items__new SELECT * FROM items;
            DROP TABLE items;
            ALTER TABLE items__new RENAME TO items;
            COMMIT;""")
        broken = conn.execute("PRAGMA foreign_key_check").fetchall()
        assert not broken, f"foreign keys broken after rebuild: {broken}"
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")      # leave the database exactly as it was
        raise
    finally:
        conn.execute("PRAGMA foreign_keys = ON")


NEW_CHECK = "CHECK (quantity_type IN ('count','weight','length','volume','surface','unique'))"


def migrate(conn: sqlite3.Connection) -> None:
    """Upgrade databases created by older versions (adds columns, never drops data)."""
    _allow_unique_items(conn)
    columns = {r["name"] for r in conn.execute("PRAGMA table_info(containers)")}
    if "room_id" not in columns:
        conn.execute("ALTER TABLE containers ADD COLUMN room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL")
    conn.execute("CREATE INDEX IF NOT EXISTS ix_containers_room ON containers(room_id)")

    # 1.6: free colors (hex) for items, containers and rooms, independent of the UI palette.
    for table in ("items", "containers", "rooms"):
        if "color_hex" not in {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN color_hex TEXT")
    # 1.10: people. The session (device) selects a person; items and containers have an
    # owner and a private flag. Existing data stays public, without owner.
    if "person_id" not in {r["name"] for r in conn.execute("PRAGMA table_info(sessions)")}:
        conn.execute("ALTER TABLE sessions ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL")
    for table in ("items", "containers"):
        cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
        if "owner_id" not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN owner_id INTEGER REFERENCES persons(id) ON DELETE SET NULL")
        if "private" not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN private INTEGER NOT NULL DEFAULT 0")
        conn.execute(f"CREATE INDEX IF NOT EXISTS ix_{table}_owner ON {table}(owner_id)")
    # 1.12: "loose" container = the room itself (items put in a room without a container).
    # One per room, named / colored like its room, always public.
    if "loose" not in {r["name"] for r in conn.execute("PRAGMA table_info(containers)")}:
        conn.execute("ALTER TABLE containers ADD COLUMN loose INTEGER NOT NULL DEFAULT 0")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_containers_loose ON containers(room_id) WHERE loose = 1")
    # 1.30: one loose spot without a room (in the house, in no room). NULLs don't collide in the index
    # above, so this one allows a single such row.
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_containers_loose_noroom ON containers(loose) WHERE loose = 1 AND room_id IS NULL")
    # 1.20: recommended room of a container (where it should be put back).
    if "home_room_id" not in {r["name"] for r in conn.execute("PRAGMA table_info(containers)")}:
        conn.execute("ALTER TABLE containers ADD COLUMN home_room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL")
    # 1.35: each person's own display style and interface colors (JSON).
    if "prefs" not in {r["name"] for r in conn.execute("PRAGMA table_info(persons)")}:
        conn.execute("ALTER TABLE persons ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}'")
    # 1.39: a person's own photo (instead of the icon).
    if "image" not in {r["name"] for r in conn.execute("PRAGMA table_info(persons)")}:
        conn.execute("ALTER TABLE persons ADD COLUMN image TEXT")
    # 1.61: order of rooms and containers, set by dragging (0 = never ordered: by name).
    for table in ("rooms", "containers"):
        if "position" not in {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
    # 1.63: groups of people and links between two people (how "Who are you?" is arranged).
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS person_groups (
            id        INTEGER PRIMARY KEY,
            name      TEXT    NOT NULL,
            icon      TEXT    NOT NULL DEFAULT 'groups',
            position  INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS person_links (
            id    INTEGER PRIMARY KEY,
            a_id  INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
            b_id  INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
            icon  TEXT    NOT NULL DEFAULT 'favorite',
            CHECK (a_id < b_id),
            UNIQUE (a_id, b_id)
        );
    """)
    if "group_id" not in {r["name"] for r in conn.execute("PRAGMA table_info(persons)")}:
        conn.execute("ALTER TABLE persons ADD COLUMN group_id INTEGER REFERENCES person_groups(id) ON DELETE SET NULL")
    # 1.65: a group's heading (title and line) can be hidden on "Who are you?".
    if "show_head" not in {r["name"] for r in conn.execute("PRAGMA table_info(person_groups)")}:
        conn.execute("ALTER TABLE person_groups ADD COLUMN show_head INTEGER NOT NULL DEFAULT 1")
    # 1.64: display order of the people (0 = never ordered: by name).
    if "position" not in {r["name"] for r in conn.execute("PRAGMA table_info(persons)")}:
        conn.execute("ALTER TABLE persons ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
    # Old containers/rooms stored an index into the 3 UI colors: keep the same look.
    for table in ("containers", "rooms"):
        conn.execute(f"""UPDATE {table} SET color_hex = CASE color
                             WHEN 0 THEN '#264653' WHEN 1 THEN '#2A9D8F' ELSE '#E76F51' END
                         WHERE color_hex IS NULL""")


def get_db() -> Iterator[sqlite3.Connection]:
    """FastAPI dependency. Endpoints commit explicitly; anything uncommitted is rolled back."""
    conn = connect()
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()
