# Using the app

[← README](../README.md)

On touch screens, **hold** a card briefly to pick it up (a normal swipe still scrolls).

With a mouse, the cursor tells what is possible: arrow (normal), pointing hand (clickable), open hand
(can be dragged), closed hand (dragging; green over a place that accepts the drop), slashed badge
(not available), hourglass (waiting for the server), magnifier (zoom on a picture).

## Modes

| | |
|---|---|
| Everyday / Setup | Mode button in the top bar (it shows the current mode). **Everyday** (hand icon) keeps what daily life needs: find, look, **move** items and containers by drag and drop, put away, consume, restock, and store an item that is in no place yet (tagged **Not stored yet**, with a dashed border, in the All and No room tabs) by dragging it into a container; tapping an item opens its sheet (photos, description, where it is stored). **Setup** (tools icon) adds everything else: create, edit and delete items, containers and rooms, recommended places, the trash. Everyday is the default (`readOnlyByDefault`); the choice is remembered per device. With a mouse, tooltips say what a click or a drag does in the current mode |
| People | top-right button with your avatar: **My profile**, **Settings** (your **Interface colors**, with Reset), **Switch person**. My profile has one small sheet per thing: name, picture (your own photo, from the camera or an image file, or an icon), color, personal code (add / change / remove) and delete my profile. A small **New person** button sits under the people of "Who are you?": it asks only the name (icon and color at random), then opens My profile for the picture, color and personal code. There is no log-out button: devices are logged out from the server (`server/access-code.sh --remove-device`) |
| People layout (hidden) | tap the question **Who are you?** 5 times: **Groups** (a heading per group on that screen, with a name, an icon, members, an order, and a switch to hide its title and line; **Group titles** hides or shows them all at once; people in no group come last under "Others") **Links** (two people side by side with an icon over both tiles, e.g. a heart for a couple) and **Display order** (up / down arrows for every group and every person). Only looks: no rights change. Many people get smaller tiles and the list scrolls |

## Browsing

| | |
|---|---|
| Rooms | tabs under the top bar, with a split button on the left: **All** \| **No room**. Tap a room tab to see its containers (its color tints the screen), tap it again to edit it, **+ New room** to add one. **No room** shows the containers without room and their items, plus the items stored nowhere. The red badge = items whose recommended place is in that room but which are not put away. In **Setup** mode, drag a room tab onto another to change their order (saved for everyone) |
| Containers | the container column starts with **All**. Choosing a room selects All and shows only that room's items; tapping a container shows only its items; tapping the selected container again opens its detail panel. An empty container says so, sadly. In **Setup** mode, drag a container onto another to change their order |
| Item display | round **Display** button above **New item**: **Large**, **Normal**, **Compact**, **List**. Saved for each person, on every device (default: `itemView`) |
| Explore / search | **Explorer** in the top bar (or Enter in the search field), in a container's panel, or **Show items** in a room's sheet. Every filter is a box showing its current choice; tap it to pick from big tiles: **Where?** (one choice for the room and the container: two tabs: **Rooms** (Everywhere, then the rooms: open one: that chooses the room; close, or take one of its containers; No room set apart) or **Containers** (every container A to Z, with its room); the search finds both), **Quantity type**, **Stock** (in stock, out of stock, not stored) and **Sort**; the results are shown like on the main screen, in the display you chose there (large, normal, compact, list). On a wide screen the filters are a column on the left and the results scroll on the right. Browse a wall of item photos. Search ignores accents and also matches spots, container and room names |
| Photos | tap a picture (sheets, container panel header) or the 🔍 on an item card to see it big |

## Items

| | |
|---|---|
| New item | big orange **+**: a small sheet asks only its **name** (it goes into the selected container, **Don't store** to skip), then the item menu opens on it for the rest. Quantity type **Unique** is preselected (`defaultQuantityType`). A **new container** works the same way (name, in the room shown, then its menu) |
| Quantity types | **Unique** (always 1, in one place at a time: dropping it elsewhere moves it), **count** (pieces), **weight** (g, kg, lb, oz), **length** (mm, cm, m, in, ft), **volume** (ml, cl, l, fl oz, gal), **surface** (cm², m², ft²) |
| Edit | tap the card: a menu: **Name, photos and color** (a sub-menu with name, identifier, description, photos and color), quantity type, containers, recommended place, who can see, owner, each opening its own small sheet that saves on its own. Containers and rooms (edit button, or tap the open room tab) work the same way. A **new** room is still made on one sheet |
| Put in a container | drag the item card onto a container (or the open container panel) → quantity + spot |
| Loose in a room | drag an item (or a container row) onto a **room tab**: it lies loose in the room. The room's *Loose* tile appears first in its container list while it holds something |
| In no room | drag an item (or a container row) onto **No room**: it stays in the house, loose, in no room (*Loose* tile of the No room tab). Hold the drag over **No room** (like over a room tab) and it opens, to drop the item in a container that has no room |
| Change quantity / spot | open the container: − / + (hold to repeat), spot field |
| Choosing a container | the pickers open room by room: tap a room (a dashed box that says how many things it holds) to see its containers, and the room itself (*Loose*) where it applies; the breadcrumb at the top (**House › Kitchen**) goes back. They open in the room of the current answer; the search looks through every room |
| Move | drag an item from the selected container, or a row's handle/picture, onto another container. With a quantity (several pieces, a weight, a length), the app asks **how much**: **All** or a chosen amount (the rest stays). Hold the item over a **room tab** for a moment to open that room and drop it in one of its containers |
| Consume | **Consume** in the item sheet (read and edit mode) for items with a quantity: pick where it is taken from (if stored in several places) and how much, or **All**. It is removed from the stock; a place at 0 stays, shown as out of stock |
| Restock | **Restock**, the mirror of Consume: pick where (the recommended place first, if the item is stored there; places at 0 included) and how much to add. Shown as soon as the item is stored somewhere |
| Quantity tag | the total, or **here / total** (e.g. `3 / 10`) when part of it is outside the shown container or room |
| Private / public | **Who can see it?** in the item and container sheets (red padlock on cards). See [the rules](ACCESS.md#private-and-public) |
| Give / take | in the item sheet: give to someone or to the common pool (owner only); take a common item |
| Pictures | drop files on the round picture or the gallery, ★ sets a gallery image as profile. 📷 and the **Take a photo** tile open the camera in the app (HTTPS needed; falls back to the system camera) |
| Delete | drag it onto the trash circle that appears at the bottom |

## Containers and rooms

| | |
|---|---|
| New container | dashed **+** in the container column |
| Recommended room | in the container sheet, **Recommended room**: the room where it should be put back (or **None**). A container elsewhere shows up in **Put away** |
| Move to another room | drag the container onto a room tab (or **No room**), or pick the room in its sheet |
| Delete a room | drag it onto the trash (its containers are kept, without a room) |
| Room mood | with **All** selected, the room tells how tidy it feels |

## Putting away

**Put away** button in the top bar (badge = things to put away), or tap the mood of a room: a page of
its own, laid out like the main screen, with **Back** (or Escape) to return.

* **Two views**, one button in the top bar switches between them:
  * **To put away**: what is not at its recommended place: where it is → where it
    belongs, with **Put away** (moves it to its place and spot), or **Store here** for something
    stored nowhere. The summary counts them and offers **Put all away**.
  * **Places**: the place editor: where each thing belongs, with its state (in place, to put
    away, not stored); **New place**, **Room of a container**, and tap a card to change it.
* The page works the same in **Everyday** and **Setup** modes: places are edited in the Places
  view, not by the mode.
* **Explorers**, shared by both views and with the main screen: the **room bar** and the
  **container column** select where things belong (a room, then a container). The numbers on the
  container tiles count what is to put away / placed there. Here they only filter: rooms and
  containers are not created, edited or moved from this page.
* **Tap a card**: in Places, change where it belongs; in To put away, see the item.
* The cards follow the **display** chosen for the items (large, normal, compact, list).
* **Containers** have a recommended **room** (container sheet, or **Room of a container**). A
  container outside its room is listed in **To put away**, and **Put away** moves it back. It also
  counts in the badges and in the room's mood.

## On-screen keyboard

On touch screens without a mouse (tablets, phones), the app types with **its own keyboard** instead
of the device's: big keys, letters (AZERTY in French, QWERTY in English), **123** for digits,
symbols and accents, and a number pad for quantities. It slides up when you tap a text field and
goes away when you leave it (or with the keyboard-down key). **⇧** puts the next letter in
capitals; tap it twice for caps lock. Hold **⌫** to erase quickly. **✓** validates the field.
**Hold the space bar** to switch the letters between **AZERTY** and **QWERTY** (saved for this
device; the space bar shows the current one).

Turn it on or off for this device in the app information menu (tap the logo 5 times) → **This device**, which also has the keyboard letters (AZERTY / QWERTY), the animations and the blurred background behind popups (turn both off on a slow tablet).
