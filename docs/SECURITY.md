# Security

[← README](../README.md)

What protects the server and the data against someone, a bot or an expert, who reaches the site.

## Getting in

| | |
|---|---|
| Access codes | 8 random characters (~10¹² combinations), single use, one per device |
| Guessing codes | 10 wrong codes per IP per 10 minutes in the API, plus 10 per minute in nginx |
| Session | random token in an HttpOnly cookie (Secure over HTTPS, SameSite); only its hash is stored |
| PINs | salted scrypt hashes; growing lock after 5 failures (30 s → 15 min), stored in the database |
| Admin API | off unless `MYSTOCK_ADMIN_TOKEN` is set (256-bit token), and nginx closes `/api/admin/` from outside |

## Requests

| | |
|---|---|
| CSRF | every non-GET API call must carry the `X-MyStock` header (a foreign site can't add it) |
| SQL | parameterized queries everywhere |
| XSS | the app never inserts HTML: all text goes through `textContent`. A strict **Content-Security-Policy** (only the site's own scripts, styles, images and fonts) would block a foreign script anyway |
| Privacy | private things are filtered in SQL on every route, pictures included (see [the rules](ACCESS.md#private-and-public)) |
| Rate limits | nginx, per IP: 10/min for access codes and PIN checks, 50/s for the rest of the API (answer 429) |
| Information | API docs off (`MYSTOCK_API_DOCS=1` to enable), `/api/version` gives the commit only to logged-in devices, no server header |

## Pictures

Uploads are the main attack surface of the API, so:

* only **JPEG, PNG, WebP and GIF** are parsed; rarer formats (a classic attack path: some hand the
  file to external programs) are never opened;
* the pixel count is checked from the header **before decoding** (`MYSTOCK_IMAGE_MAX_PIXELS`);
* at most 2 pictures are decoded at a time (memory), at most 12 files per upload;
* every picture is re-encoded as WebP with a random name; the original file is never kept or served;
* files are only served to logged-in devices, and pictures of private things only to their owner.

## Server

* uvicorn listens on `127.0.0.1` only, behind nginx; it runs as an unprivileged user.
* Each update upgrades the Python dependencies, so their security fixes arrive with `update.sh`.
* Headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`
  (camera for the site itself only), HSTS when HTTPS is set up by certbot.
* Emailed codes: the code is in the link after `#`, so it never appears in the server logs.

## Known limits

* A person without PIN can be chosen by any logged-in device: privacy relies on PINs.
* 5 wrong PINs lock a person for a while, so someone with a device could annoy them.
* A flood of requests from many IPs can still slow the server down (no global protection).
