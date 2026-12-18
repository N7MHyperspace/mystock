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

#### Send a code by email

With Postfix (or any `sendmail`) on the server:

```bash
sudo ./deploy/send-code.sh                       # asks the recipient, creates a code, mails it
sudo ./deploy/send-code.sh --to bob@mail.com --to-name Bob --lang en
sudo ./deploy/send-code.sh --setup               # sender address, name, Reply-To, Bcc copy, language, site, signature
sudo ./deploy/send-code.sh --test you@mail.com   # sample mail to check delivery (no real code)
sudo ./deploy/send-code.sh --dry-run             # show the mail, create and send nothing
```

The sender settings are asked on the first run and kept in `/etc/mystock/mail.conf`. The mail
(text + HTML, fr or en) holds the code, a link `https://site/#code=XXXX-XXXX` and short instructions.
The code sits after `#`, so it never reaches the server logs. Opening the link asks first whether
**this** browser should keep the login (a code works once); if not, the link can be copied and opened
in another browser. If Postfix refuses the mail, the code is revoked. Each code is labeled with the recipient
(`manage.py codes list`). Use a sender address of a domain the server may send for (SPF/DKIM), or the
mails may end up in spam.

The same is available over HTTP when `MYSTOCK_ADMIN_TOKEN` is set (`/api/admin/codes`, header `X-Admin-Token`),
**from the server itself only** (`curl http://127.0.0.1:8000/api/admin/...`): nginx answers 404 to `/api/admin/` from outside.

### People, personal PIN, private and public

The access code identifies the **device**. After it, the app asks **"Who are you?"**: pick your
person (or create one). A person can be protected by a **personal PIN**, typed on the app's own
keypad: digits only (4 to 12) or letters and digits (4 to 32, case-insensitive). The PIN is stored as
a salted scrypt hash. After 5 wrong tries the person is locked for 30 s, doubling on each new failure
(max 15 min). The lock is kept in the database, so restarting the server doesn't reset it.

Every **item** and **container** is **public** (everybody sees it) or **private** (only its owner sees
it). The server enforces it everywhere: lists, details, pictures (`/api/files`), placements (only
shown when both the item and the container are visible), moves and deletions. Anything private
belongs to someone else, so for you it doesn't exist (404).
* Anyone can make a public thing private. It stays its owner's and disappears for everyone else.
* **Give**: only the owner of an item can give it to someone else or put it in the **common pool**. A private
  item given away stays private: it becomes the receiver's only and disappears for the giver.
* **Common pool** = items without owner (also everything created before 1.10): visible to everyone,
  they **can't be private**, and anyone can **take** one for themselves (but not give it to someone else).
  A container without owner made private becomes the requester's.
* Only the owner can make a private thing public again (nobody else can see it).
* An item stored in a **private container** is private too, and can't be made public, given or put in
  the common pool until it is moved out. An item private by its own setting stays private when moved out.
  Only the container owner's own items can go into a private container, and a container holding other
  people's or common items can't become private.
* Rooms are always visible to everyone.
* Deleting your profile deletes your private items and containers; your public ones stay, without owner.

```bash
python manage.py persons list
python manage.py persons reset-pin 3      # forgotten PIN: remove it (the person sets a new one)
```

### Environment variables

| Variable | Default | |
|---|---|---|
| `MYSTOCK_DATA_DIR` | `backend/data` | SQLite file + uploaded images |
| `MYSTOCK_COOKIE_SECURE` | `0` | set `1` behind HTTPS |
| `MYSTOCK_SESSION_DAYS` | `365` | idle session lifetime |
| `MYSTOCK_ADMIN_TOKEN` | *(off)* | enables `/api/admin/*` |
| `MYSTOCK_MAX_UPLOAD_MB` | `15` | per image |
| `MYSTOCK_IMAGE_MAX_PIXELS` | `40000000` | largest picture accepted (width × height) |
| `MYSTOCK_MAX_FILES_PER_UPLOAD` | `12` | photos per gallery upload (the app sends batches of 10) |
| `MYSTOCK_API_DOCS` | `0` | `1` = interactive API docs at `/api/docs` |
| `MYSTOCK_FRONTEND_DIR` | *(off)* | serve the frontend from FastAPI (dev without nginx) |
| `MYSTOCK_CORS_ORIGINS` | *(off)* | comma list, only if the frontend is on another origin |

Uploaded images are decoded, resized (max 1600 px) and re-encoded as WebP. Files are only served
to logged-in clients, and pictures of private things only to their owner. Unused files are deleted automatically.
Every non-GET API call must carry the `X-MyStock` header (CSRF protection). The web client sends it.

### Security hardening

* **Images**: only JPEG, PNG, WebP and GIF are parsed (rarer formats, a classic attack path, are never
  opened); the pixel count is checked before decoding; at most 2 pictures are decoded at a time.
* **nginx** (written by `install.sh`, added to existing sites by `update.sh`): per-IP rate limits
  (10/min for access codes and PINs, 50/s for the rest of the API, answer 429), `/api/admin/` closed
  from outside, and a strict `Content-Security-Policy` (the page only runs and loads its own files).
* **Dependencies** are upgraded on every install and update (`pip install --upgrade`), so security
  fixes of FastAPI, uvicorn and Pillow arrive with the next `update.sh`.
* The API docs are off, and `/api/version` gives the exact commit only to logged-in devices.

API docs (when `MYSTOCK_API_DOCS=1`): `http://host/api/docs`.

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
| People | top-right button with your avatar: switch person, edit your profile, add / change / remove your PIN, delete your profile, log out the device |
| Private / public | **Who can see it?** in the item and container sheets: **Public** or **Private** (red padlock on cards). Default in `config.js` (`defaultPrivate`) |
| Browse | the container column starts with **All**. Choosing a room selects All and shows only that room's items; tapping a container shows only its items; tapping the selected container again opens its detail panel. Dragging an item from a selected container to another container **moves** it |
| Unique items | quantity type **Unique** (besides count, weight, length): always 1, in one place at a time; dropping it elsewhere moves it |
| Items without container | drag an item (or a row of a container panel) onto a **room tab**: it lies **loose** in the room. The room's *Loose* tile appears first in its container list while it holds something |
| Put away | **Put away** button in the top bar (badge = items to put away). **Places** tab: create / change / delete the recommended place of each item (a container or a room, plus an optional precise spot; no quantity). **To put away** tab: every item that is not at its place, from where to where, with a **Put away** button (moves it to its place and precise spot) and **Put all away**. Also in the item sheet |
| Photos | 📷 on the profile picture of an item / the picture of a container or room, and a **Take a photo** tile in the gallery: live camera in the app (HTTPS needed; falls back to the system camera). Tap a picture (sheets, container panel header) or the 🔍 on an item card to see it big |
| Read mode | **Edit / Read** button in the top bar: in **Read** mode nothing can be created, changed or deleted, but items and containers can still be **moved** by drag and drop; tapping an item opens a read-only sheet (photos, description, where it is stored). Read mode is the default (`readOnlyByDefault` in `config.js`); the choice is remembered per device |
| Item display | round **Display** button above **New item**: press it and 4 buttons spring out: **Large**, **Normal**, **Compact**, **List**. Remembered per device; default in `config.js` (`itemView`) |
| Rooms | tabs under the top bar (the red badge = items whose recommended place is in that room but which are not put away) (a split button on the left: **All** | **No room**): tap a room tab to see its containers (its color tints the screen), tap it again to edit it, **+ New room** to add one |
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
