# Access, people and privacy

[← README](../README.md)

Two levels: the **access code** lets a **device** in; then the app asks **"Who are you?"** to pick a
**person**, who may be protected by a **PIN**.

## Access codes

Every device (browser) needs its own code. A code is **single use**: the first browser that enters
it gets a session cookie (HttpOnly, SameSite), and no other browser can use it again. Logging out
keeps the code consumed. Codes are 8 characters (`ABCD-EFGH`, no 0/O or 1/I).

On the server (`install.sh --codes N` does the same):

```bash
cd /var/www/mystock/backend
sudo -u mystock MYSTOCK_DATA_DIR=/var/lib/mystock .venv/bin/python manage.py codes new -n 5 --label "kitchen tablet"
#                                                                  manage.py codes list
#                                                                  manage.py codes revoke ABCD-EFGH   # kick that device out forever
#                                                                  manage.py codes reset  ABCD-EFGH   # log it out, the code works again
```

Listing and creating codes is also available over HTTP when `MYSTOCK_ADMIN_TOKEN` is set
(`/api/admin/codes`, header `X-Admin-Token`), **from the server itself only** (`curl http://127.0.0.1:8000/api/admin/...`):
nginx answers 404 to `/api/admin/` from outside.

## Giving a code: `server/access-code.sh`

Run without options, it asks whether to show a code now, send one by email, or list the codes.

### Right away, on screen

```bash
sudo ./server/access-code.sh --now                    # one code, with its one-tap link
sudo ./server/access-code.sh --now -n 3 --label shop  # three codes
sudo ./server/access-code.sh --list                   # all codes and their state
sudo ./server/access-code.sh --revoke ABCD-EFGH       # cancel a code (logs its device out)
sudo ./server/access-code.sh --devices                # logged-in devices: number, person, browser, last seen
sudo ./server/access-code.sh --remove-device 4        # log device 4 out for good (several numbers, or all)
```

Removing a device revokes its code too: it goes back to the login screen and needs a new code.
**Logging a device out is done only on the server**, with this script (`--remove-device`,
`--revoke`) or `manage.py`: the app has no log-out button and the API no log-out endpoint, so a
shared tablet cannot be logged out by mistake (or by a curious child).

Type the code on the device's login screen, or open the link on the device. With `qrencode`
installed (`sudo apt install qrencode`), a QR code of the link is printed too: scan it with the
device. The link uses the site address saved for mails, else this server's; `--url` overrides it.

### By email

With Postfix (or any `sendmail`) on the server:

```bash
sudo ./server/access-code.sh --to bob@mail.com --to-name Bob --lang en
sudo ./server/access-code.sh --mail                  # asks the recipient
sudo ./server/access-code.sh --setup                 # change the sender settings
sudo ./server/access-code.sh --test you@mail.com     # sample mail to check delivery (no real code)
sudo ./server/access-code.sh --to X --dry-run        # show the mail, create and send nothing
```

| Option | |
|---|---|
| `--to EMAIL` | recipient |
| `--to-name NAME` | name used in the greeting |
| `--lang fr\|en` | language of the mail (default: the one in the settings) |
| `--label TEXT` | note stored with the code (default: the address) |
| `-y` | no confirmation |
| `--name X` | instance name |

**Sender settings** are asked on the first run and kept in `/etc/mystock/mail.conf`: sender address
and name, Reply-To, a Bcc copy for yourself, language, site name and address, signature. Enter keeps
the value in brackets, `-` clears it.

**The mail** (text + HTML) holds the code, a **Log in** button/link `https://site/#code=XXXX-XXXX`,
the next steps and good-to-know notes. The code sits after `#`, so it never reaches the server logs.

**Opening the link** first asks *"Are you sure you want to use this browser to save the
authentication token?"* (a code works once). If not, the link is shown with a **Copy** button to open
it in another browser; the code stays unused.

If Postfix refuses the mail, the code is revoked at once. Each code is labeled with the recipient
(`manage.py codes list`).

**Delivery:** use a sender address on a domain this server may send for (SPF, ideally DKIM), or
mails may end up in spam. Check with `sudo tail -n 20 /var/log/mail.log` and `mailq`.

## User notice

Right after logging in, each browser shows a **user notice** with the rules of use:

* no intimate personal items;
* no micromanagement (MyStock is for finding things, not for controlling everything);
* keep talking to each other: using MyStock without communicating (moving, giving or hiding things
  without a word) causes misunderstandings.
* MyStock is a tool, not real life: it doesn't define who really owns an object (the owner shown,
  gifts and the common pool have no legal value).
* always check in real life who owns an object and where it really is before taking or moving it:
  the app no longer matches reality as soon as something is moved without updating it.

It can't be dismissed: **Done** only works once **I have read the notice** is ticked. The acceptance is
stored in the browser (`localStorage`), so the notice comes back in a new browser or after clearing
its data. To show it again to everyone (after changing it), raise `userNoticeVersion` in
`frontend/js/config.js`. The texts are in `frontend/js/core/i18n.js` (`notice.*`).

## People and PIN

After the access code, the app asks **"Who are you?"**: pick your person or create one. A person
can be protected by a **personal PIN**, typed on the app's own keypad:

* digits only (4 to 12), or letters and digits (4 to 32, case-insensitive);
* stored as a salted scrypt hash;
* after 5 wrong tries the person is locked for 30 s, doubling on each new failure (max 15 min).
  The lock is kept in the database, so restarting the server doesn't reset it.

A person without PIN can be chosen by any logged-in device.

```bash
manage.py persons list
manage.py persons reset-pin 3      # forgotten PIN: remove it (the person sets a new one)
```

## Private and public

Every **item** and **container** is **public** (everybody sees it) or **private** (only its owner
sees it). The server enforces it everywhere: lists, details, pictures (`/api/files`), placements
(only shown when both the item and the container are visible), moves and deletions. Something
private that belongs to someone else doesn't exist for you (404).

| Rule | |
|---|---|
| Make private | anyone can make a public thing private; it stays its owner's and disappears for everyone else |
| Make public | only the owner (nobody else can see it) |
| Give | only the owner can give an item to someone else or put it in the **common pool**; a private item given away stays private: it becomes the receiver's only and disappears for the giver |
| Common pool | items without owner (also everything created before 1.10): visible to everyone, **can't be private**; anyone can **take** one for themselves, but not give it to someone else |
| Container without owner | made private, it becomes the requester's |
| Private container | an item stored in it is private too, and can't be made public, given or put in the common pool until it is moved out; an item private by its own setting stays private when moved out |
| Into a private container | only the container owner's own items; a container holding other people's or common items can't become private |
| Rooms | always visible to everyone |
| Deleting your profile | deletes your private items and containers; your public ones stay, without owner |

The default for new things is in `frontend/js/config.js` (`defaultPrivate`).
