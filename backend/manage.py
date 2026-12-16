#!/usr/bin/env python3
"""Access code management.

    python manage.py codes new [-n 5] [--label "kitchen tablet"]
    python manage.py codes list
    python manage.py codes revoke ABCD-EFGH
    python manage.py codes reset  ABCD-EFGH     # make a used code usable again
    python manage.py persons list
    python manage.py persons reset-pin 3        # forgotten personal PIN: remove it
"""
import argparse
import sys

from app.db import connect, init_db
from app.security import create_codes, format_code, normalize_code


def main() -> int:
    parser = argparse.ArgumentParser(description="MyStock access codes")
    sub = parser.add_subparsers(dest="group", required=True)
    codes = sub.add_parser("codes").add_subparsers(dest="cmd", required=True)
    new = codes.add_parser("new", help="generate new codes")
    new.add_argument("-n", "--count", type=int, default=1)
    new.add_argument("--label", default="")
    codes.add_parser("list", help="list codes")
    for name in ("revoke", "reset"):
        codes.add_parser(name).add_argument("code")
    persons = sub.add_parser("persons").add_subparsers(dest="cmd", required=True)
    persons.add_parser("list", help="list people")
    persons.add_parser("reset-pin", help="remove the PIN of a person").add_argument("id", type=int)
    args = parser.parse_args()

    init_db()
    conn = connect()
    try:
        if args.group == "persons":
            if args.cmd == "list":
                print(f"{'ID':<4} {'PIN':<8} NAME")
                for r in conn.execute("SELECT id, name, pin_mode FROM persons ORDER BY id"):
                    print(f"{r['id']:<4} {r['pin_mode'] or '-':<8} {r['name']}")
            else:
                done = conn.execute("""UPDATE persons SET pin_hash = NULL, pin_salt = NULL, pin_mode = NULL,
                                       failed_count = 0, locked_until = 0 WHERE id = ?""", (args.id,)).rowcount
                conn.commit()
                print("ok" if done else "person not found")
                return 0 if done else 1
        elif args.cmd == "new":
            for code in create_codes(conn, max(1, args.count), args.label):
                print(format_code(code))
        elif args.cmd == "list":
            rows = conn.execute(
                """SELECT c.code, c.label, c.used_at, c.revoked, s.last_seen
                   FROM access_codes c LEFT JOIN sessions s ON s.code_id = c.id ORDER BY c.id""").fetchall()
            print(f"{'CODE':<11} {'STATE':<9} {'LAST SEEN':<26} LABEL")
            for r in rows:
                state = "revoked" if r["revoked"] else ("used" if r["used_at"] else "free")
                print(f"{format_code(r['code']):<11} {state:<9} {r['last_seen'] or '-':<26} {r['label']}")
        else:
            row = conn.execute("SELECT id FROM access_codes WHERE code = ?",
                               (normalize_code(args.code),)).fetchone()
            if not row:
                print("code not found", file=sys.stderr)
                return 1
            if args.cmd == "revoke":
                conn.execute("UPDATE access_codes SET revoked = 1 WHERE id = ?", (row["id"],))
            else:
                conn.execute("UPDATE access_codes SET used_at = NULL, revoked = 0 WHERE id = ?", (row["id"],))
            conn.execute("DELETE FROM sessions WHERE code_id = ?", (row["id"],))
            conn.commit()
            print("ok")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
