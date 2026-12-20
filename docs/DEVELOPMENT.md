# Development

[← README](../README.md)

## Run locally

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
MYSTOCK_FRONTEND_DIR=../frontend MYSTOCK_API_DOCS=1 .venv/bin/uvicorn app.main:app --port 8000
# open http://localhost:8000 (the first access code is printed in the console)
# API docs: http://localhost:8000/api/docs
```

No build step: the frontend is plain HTML, CSS and ES modules.

## Configuration: `frontend/js/config.js`

| Key | |
|---|---|
| `apiBase` | where the API is (`/api` behind nginx) |
| `language` | `'auto'` (browser language), `'fr'` or `'en'`. Words are in `js/core/i18n.js` |
| `palette` | the **4 interface colors**: primary, secondary, accent, surface (background of cards and panels). Buttons, bars and panels use only these. Each person can override them in Settings, from their avatar menu (saved with their profile, on every device) unless `allowPaletteEditing` is `false` |
| `entityColors` | colors offered for items, containers and rooms (free colors, separate from the palette; any other can be picked) |
| `defaultQuantityType` | type preselected for a new item (`'unique'`) |
| `dragGhostView`, `dragGhostWidth` | look of a dragged item, the same whatever the display (`compact`, `120` px) |
| `tooltipDelay` | how long (ms) the mouse rests on something before its tooltip shows (`450`) |
| `onScreenKeyboard` | the app's own keyboard instead of the phone/tablet one: `'auto'` (touch screens without a mouse), `true`, `false`. Each device can switch it in the settings panel |
| `customCursors` | mouse cursors drawn in the palette colors (`js/core/cursors.js`); `false` = system cursors |
| `userNoticeVersion` | version of the user notice; raise it to show the notice again in every browser |
| `dragOpenRoomDelay` | how long (ms) a dragged item must stay over a room tab to open that room (`700`) |
| `readOnlyByDefault` | start in Everyday mode on new devices (`false` = Setup) |
| `modeIcons` | icons of the two modes |
| `defaultPrivate` | new items and containers private instead of public |
| `itemView` | item display of a person who has not chosen one (each person's choice is saved with their profile) |
| `showLabels` | `true` shows a word next to every icon; `false` = icons only |
| `animation` | durations and easings of the animation system (`js/core/Animator.js`) |
| `containerIcons`, `quantityIcons` | Google Material Symbols names |

The **Material Symbols** font is self-hosted in `frontend/assets/fonts/`. Re-download it with
`frontend/scripts/download-icons.sh`.

## Code structure

### Frontend (`frontend/js/`)

Every UI element is a class deriving from `Component` (`core/Component.js`). `render()` is lazy:
it runs the first time `.element` is read, and must set `this.el`.

* `core/`: `Component`, `EventBus`, `Store` (state + server calls), `Api`, `Animator` (global
  animations, FLIP, reduced motion), `DragManager` (pointer-based drag and drop, mouse and touch),
  `Theme` (palette and contrast), `dom.js` (`h()` element helper, `fill()`), `i18n.js`, `colors.js`.
* `ui/`: controls (`IconButton`, `TextField`, `SegmentedControl`, `Stepper`, `Toast`), `Modal` and
  dialogs, cards (`ItemCard`, `ContainerCard`), panels (`TopBar`, `ContainerPanel`, `ItemGrid`,
  drawer), `rooms.js`, editors, `SearchView`, `TidyPage` (put-away page) and `places.js` (place chips, pickers, place dialog), `PersonView`, `Keypad`, `Camera`,
  `LoginView`, `DebugPanel`, `SettingsPanel`, `MenuSheet` (menus of small sheets, reusable: subclass `MenuSheet` with `head()`, `rows()`
  `{ icon, label, value, onClick }`, `actions()`, `watches()` and `alive()`; open a `FieldSheet` or a ready-made
  `editText` / `editChoice` / `editIcon` / `editColor` / `editImage`, or a `SubMenu` (group of rows), from a row. Used by My profile and the
  item, container and room menus), `ColorDialog` (the app's color chooser: saturation/brightness
  square, hue bar, presets, recent colors, hex; used instead of `<input type="color">`), `OnScreenKeyboard` (gives text fields
  `inputmode="none"` and types into them with `execCommand('insertText')`; `data-no-osk` keeps the
  system keyboard for a field).
* **Hover colors** are relative to brightness: `hoverOf()` in `core/colors.js` darkens a light color
  and lightens a dark one, always by a visible amount. Use the variables `--c1-hover`… `--c4-hover`,
  `--c1-soft-hover`, `--c2-soft-hover` and `--surface-2-hover` (set by `Theme.js`), never a fixed
  `color-mix(…, #fff)`. Room tabs get `--tab-hover` from their own color (`visibleTint()`).
* **Tooltips**: `ui/Tooltip.js`, one bubble for the whole page. Give an element a tooltip with
  `'data-tip': text` in `h()` (or `el.dataset.tip = text`); never `title` (it is converted anyway).
  Rules: icon-only controls always have one, saying what a click does ("Switch to Setup mode"),
  sentence case without a final period; no tooltip when the same words are already visible;
  mouse and keyboard only, never on touch. Other modules add lines through
  `Tooltip.install({ sources })`.
* **Modes** (`core/Modes.js`): Everyday and Setup are sets of **capabilities** (`view`, `move`,
  `edit`, `create`, `delete`…). Code asks `ctx.modes.can('edit')` or `ctx.modes.allows('item.place')`,
  never which mode is on. Storing an item that is in no place yet (`item.place`) is a move into the
  house (Everyday); one more place for a stored item (`item.addPlace`) needs `create` (Setup).
  Interactive elements declare their gestures as lists of **actions**
  (`gestures(el, { click: ['item.edit', 'item.view'], drag: ['item.move'] })`); the first action
  the mode allows is the one that happens (`gestureAction()`, e.g. to refuse a drag), and the
  tooltip lines ("Click: see the item") are written from the same declaration. To change what a
  mode allows, edit `MODES` / `ACTIONS` only. The mode is stored per device as `readOnly`
  (Everyday) for compatibility; `body.read-only` hides the controls of the editing capabilities.
* `App.js` wires the screens and the user actions.

### Backend (`backend/app/`)

* `main.py`: the FastAPI app, CSRF guard, `/api/version`.
* `db.py`: schema and automatic migrations. `repo.py`: queries and visibility rules
  (`item_vis()`, `VISIBLE`). `security.py`: codes, sessions, PINs. `images.py`: upload handling.
* `routers/`: `auth`, `persons`, `items`, `containers`, `placements`, `rooms`, `homes`
  (recommended places), `misc` (`/api/state`, files), `admin`.
* `manage.py`: command line (codes, persons).

## Releasing a version

1. Bump `VERSION` and `APP_VERSION` in `frontend/js/version.js`.
2. Commit and push.
3. On the server: `./server/update.sh`. The debug panel (logo tapped 5 times) shows the new version and commit.
