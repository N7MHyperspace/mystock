# Installation and updates

[← README](../README.md)

## Guided install (Debian/Ubuntu, HTTPS)

```bash
sudo ./server/install.sh            # detects what exists and asks
```

* **Nothing installed:** a wizard asks for the domain (checks DNS and nginx conflicts), extra domains
  (suggests `www.` if it resolves), HTTPS mode (Let's Encrypt, staging or none), email, API port
  (suggests a free one), optional advanced settings (folders, user, upload size, admin API) and the
  number of access codes. It shows a summary you can accept, edit or abort.
  If DNS isn't ready, you can install over HTTP now and enable HTTPS later.
* **Already installed:** status (service, certificate expiry, codes, last backup) and a menu:
  update code, create codes, enable or repair HTTPS, backup, change settings, uninstall.
* **Leftovers** (half install, or removed but data kept): repair/reinstall keeping data, or clean up.

Answers are saved in `/etc/mystock/install.conf` and suggested on the next run.
Defaults for the first run (and for `-y`) are at the top of the script.

Shortcuts:

| Option | |
|---|---|
| `-y` | unattended install or update |
| `--update` | deploy the code of this folder |
| `--codes N` | create N access codes |
| `--backup` | back up the database and images to `/var/backups/mystock/` |
| `--status` | service, certificate, codes, deployed version |
| `--uninstall` | remove the app only (data, settings and certificate kept) or everything (backups are never deleted) |
| `--name NAME` | a second instance on the same server |

### What gets installed

| Where | What |
|---|---|
| `/var/www/mystock/` | the code (frontend + backend with its Python venv) |
| `/var/lib/mystock/` | the data: `mystock.sqlite3` and `uploads/` |
| `/etc/mystock/` | `install.conf`, `mystock.env` (environment variables), `mail.conf` (access-code.sh mails) |
| `/etc/nginx/sites-available/mystock` | the site, with rate limits and security headers |
| `mystock.service` | systemd unit, uvicorn on `127.0.0.1` |

## Updating

```bash
./server/update.sh          # git pull + deploy; database and images are kept (backup made first)
./server/update.sh --check  # only tell whether an update is available (exit 10 = available)
./server/update.sh -y       # unattended (e.g. cron)
./server/update.sh --force  # redeploy even if nothing changed
./server/update.sh --branch test  # switch the server to the "test" branch and deploy it
./server/update.sh --branch main  # come back to the main branch
```

The scripts were in `deploy/` before 1.34; `deploy` is now a link to `server/`, so old commands
and cron lines keep working.

After `--branch`, the clone stays on that branch: a plain `./server/update.sh` then keeps
following it until you switch back.

It shows the new commits before updating, offers to stash local edits, and notices code that was
pulled but never deployed. Each update also:

* upgrades the Python dependencies (security fixes of FastAPI, uvicorn, Pillow);
* migrates the database (new columns and tables, automatically);
* updates the nginx site when a new version needs it (`nginx -t` first, rolled back if it fails).

### Checking the version

Tap the logo (or the key on the login screen) 5 times within 3 seconds: an information menu shows
whether the browser has old files, then one row per group, each opening its details: **Version**
(app, server, session, loaded at), **Device** (screen, browser, network, animations, blur) and
**Data**. **Copy** and **Reload** sit beside it. If the browser runs older files than the server, the page reloads itself once.
Every deploy gives all CSS/JS URLs a new `?v=` so Safari cannot reuse old copies.

## Manual setup

`server/nginx.conf` and `server/mystock.service` are plain examples:

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
```

Copy `frontend/` to the nginx root. nginx proxies `/api/` to uvicorn, so cookies stay same-origin.
On the first start (empty database) one access code is printed in the console.

## Environment variables

Set in `/etc/mystock/mystock.env` (installed) or in the shell (manual).

| Variable | Default | |
|---|---|---|
| `MYSTOCK_DATA_DIR` | `backend/data` | SQLite file + uploaded images |
| `MYSTOCK_COOKIE_SECURE` | `0` | set `1` behind HTTPS |
| `MYSTOCK_SESSION_DAYS` | `365` | idle session lifetime |
| `MYSTOCK_ADMIN_TOKEN` | *(off)* | enables `/api/admin/*` (from the server itself only) |
| `MYSTOCK_MAX_UPLOAD_MB` | `15` | per image |
| `MYSTOCK_IMAGE_MAX_SIDE` | `1600` | pictures are resized to this size |
| `MYSTOCK_IMAGE_MAX_PIXELS` | `40000000` | largest picture accepted (width × height) |
| `MYSTOCK_MAX_FILES_PER_UPLOAD` | `12` | photos per gallery upload (the app sends batches of 10) |
| `MYSTOCK_LOGIN_MAX_FAILURES` | `10` | wrong access codes per IP… |
| `MYSTOCK_LOGIN_WINDOW_SECONDS` | `600` | …within this time |
| `MYSTOCK_API_DOCS` | `0` | `1` = interactive API docs at `/api/docs` |
| `MYSTOCK_FRONTEND_DIR` | *(off)* | serve the frontend from FastAPI (development without nginx) |
| `MYSTOCK_CORS_ORIGINS` | *(off)* | comma list, only if the frontend is on another origin |

After a change: `sudo systemctl restart mystock`.

## Backups

`sudo ./server/install.sh --backup` (also offered before every update and before uninstalling)
writes `/var/backups/mystock/mystock-YYYYMMDD-HHMMSS.tar.gz`: a consistent copy of the database
(taken safely while the app runs) and the `uploads/` folder.

To restore:

```bash
sudo systemctl stop mystock
sudo tar -xzf /var/backups/mystock/mystock-….tar.gz -C /var/lib/mystock
sudo chown -R mystock: /var/lib/mystock
sudo systemctl start mystock
```
