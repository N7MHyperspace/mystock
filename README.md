# MyStock

Visual, icon-driven inventory: **items** (identifier, name, description, profile image + gallery),
**rooms** holding containers, **containers** holding items with a **location** per item, and quantities as **count, weight or length**.

```
frontend/   static site for nginx (HTML + CSS + ES-module JavaScript, no build step)
backend/    FastAPI + SQLite API
deploy/     nginx site config + systemd unit
```

## Production install (Debian/Ubuntu, HTTPS)

```bash
sudo ./deploy/install.sh            # guided: detects what exists and asks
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

Shortcuts: `-y` (unattended install or update), `--update`, `--codes N`, `--backup`,
`--status`, `--uninstall`, `--name NAME` (second instance). Backups go to `/var/backups/mystock/`.

### Updating

```bash
./deploy/update.sh          # git pull + deploy; database and images are kept (backup made first)
./deploy/update.sh --check  # only tell whether an update is available
./deploy/update.sh -y       # unattended (e.g. cron)
```

To check an update, tap the logo (or the key on the login screen) 5 times within 3 seconds: a debug panel shows the app and server versions, whether the browser has old files, session, screen and browser info (copy button included). If the browser runs older files than the server, the page reloads itself once; every deploy also gives all CSS/JS URLs a new `?v=` so Safari cannot reuse old copies.
To release a new version, bump the number in `VERSION` (and in `frontend/js/version.js` for development).

It shows the new commits before updating, offers to stash local edits, and notices code that
was pulled but never deployed. The deployed version is shown in `install.sh --status`.

`deploy/nginx.conf` and `deploy/mystock.service` are plain examples for a manual setup.

## Backend

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers
```

On the first start (empty database) one access code is printed in the console.

### Access codes

Every client must enter its own code. A code is **single use**: the first browser that enters it
gets a session cookie (HttpOnly, SameSite=Lax), and no other client can use it again.
Logging out keeps the code consumed.

```bash
python manage.py codes new -n 5 --label "kitchen tablet"
python manage.py codes list
python manage.py codes revoke ABCD-EFGH   # kick that client out forever
python manage.py codes reset  ABCD-EFGH   # log it out and make the code usable again
```

The same is available over HTTP when `MYSTOCK_ADMIN_TOKEN` is set (`/api/admin/codes`, header `X-Admin-Token`).

### Environment variables

| Variable | Default | |
|---|---|---|
| `MYSTOCK_DATA_DIR` | `backend/data` | SQLite file + uploaded images |
| `MYSTOCK_COOKIE_SECURE` | `0` | set `1` behind HTTPS |
| `MYSTOCK_SESSION_DAYS` | `365` | idle session lifetime |
| `MYSTOCK_ADMIN_TOKEN` | *(off)* | enables `/api/admin/*` |
| `MYSTOCK_MAX_UPLOAD_MB` | `15` | per image |
| `MYSTOCK_FRONTEND_DIR` | *(off)* | serve the frontend from FastAPI (dev without nginx) |
| `MYSTOCK_CORS_ORIGINS` | *(off)* | comma list, only if the frontend is on another origin |

Uploaded images are decoded, resized (max 1600 px) and re-encoded as WebP. Files are only served
to logged-in clients. Unused files are deleted automatically.
Every non-GET API call must carry the `X-MyStock` header (CSRF protection). The web client sends it.

API docs: `http://host/api/docs`.

## Frontend

Copy `frontend/` to the nginx root and use `deploy/nginx.conf`. nginx proxies `/api/` to uvicorn,
so cookies stay same-origin.

Quick local try without nginx:

```bash
cd backend && MYSTOCK_FRONTEND_DIR=../frontend .venv/bin/uvicorn app.main:app --port 8000
# open http://localhost:8000
```

### Configuration: `frontend/js/config.js`

* `palette`: the **4 interface colors** (primary, secondary, accent, surface = background of cards
  and panels). Buttons, bars and panels use only these. Users can override them in the palette panel
  (saved in their browser) unless `allowPaletteEditing` is `false`.
* `entityColors`: colors offered for **items, containers and rooms**. These are free colors, separate
  from the interface palette, and any other color can be picked too. Items may have no color.
* `animation`: durations and easings for the global animation system (`js/core/Animator.js`).
* `containerIcons`, `quantityIcons`: Google Material Symbols names.
* `language`: `'auto'` (browser language), `'fr'` or `'en'`. Words are in `js/core/i18n.js`.
* `showLabels`: `true` shows a word next to every icon; `false` = icons only.

The Google **Material Symbols** font is self-hosted in `assets/fonts/`. Re-download it with
`frontend/scripts/download-icons.sh`.

### How to use

| Action | Gesture |
|---|---|
| New item / container | big orange **+** / dashed **+** in the container column |
| Edit | tap the card |
| Explore / search | **Explorer** button in the top bar (or Enter in the search field), **Explorer** in a container's panel, **Show items** in a room's sheet: tap the **Where?** and **In which container?** answer boxes to pick from big tiles (everywhere, a room, a container), filter by type, stock (in stock, out of stock, not stored) and sort, then browse a wall of item photos. Search ignores accents and also matches locations, container and room names |
| Read mode | **Edit / Read** button in the top bar: in **Read** mode nothing can be created, changed, moved or deleted (no drag, no add or edit buttons); tapping an item opens a read-only sheet (photos, description, where it is stored). Read mode is the default (`readOnlyByDefault` in `config.js`); the choice is remembered per device |
| Item display | round **Display** button above **New item**: press it and 4 buttons spring out: **Large**, **Normal**, **Compact**, **List**. Remembered per device; default in `config.js` (`itemView`) |
| Rooms | tabs under the top bar (a split button on the left: **All** | **No room**): tap a room tab to see its containers (its color tints the screen), tap it again to edit it, **+ New room** to add one |
| Move a container to another room | drag the container onto a room (or onto **No room**), or pick the room in the container's sheet |
| Delete a room | drag it onto the trash (its containers are kept, without a room) |
| Put item in container | drag the item card onto a container (or onto the open container panel) → quantity + location |
| Change quantity / location | open the container (tap it): − / + (hold to repeat), pin field |
| Move item to another container | drag a row's handle or picture onto another container |
| Delete item / container / remove from container | drag it onto the trash circle that appears at the bottom |
| Images | drop files on the round picture / gallery, ★ sets a gallery image as profile |

On touch screens, **hold** a card briefly to pick it up (a normal swipe still scrolls).

### Code structure

Every UI element is a class deriving from `Component` (`js/core/Component.js`):

* `core/`: `Component`, `EventBus`, `Animator` (global animations, FLIP, reduced motion),
  `DragManager` (pointer-based drag and drop for mouse and touch), `Api`, `Store` (state + server calls), `Theme`.
* `ui/`: `IconButton`, `TextField`, `SegmentedControl`, `Stepper`, `Toast`, `Modal`, `ConfirmDialog`,
  `QuantityDialog`, `Lightbox`, `Thumb`, `ImageDrop`, `Gallery`, `KeyedList`, `ItemCard`, `ContainerCard`,
  `PlacementRow`, `TopBar`, `ContainerPanel`, `ItemGrid`, `ContainerDrawer`, `TrashZone`, `ItemEditor`,
  `ContainerEditor`, `LoginView`/`CodeInput`, `SettingsPanel`.
* `App.js` wires screens and user actions.
