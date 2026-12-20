# MyStock

**Never search your home again.** "Where did I put the drill?", "Do we still have batteries?",
"Who moved the passports?": MyStock is a shared, photo-based home inventory that answers these in
seconds, on any phone or computer of the household.

* **Find anything:** search by name, description, room, box or spot, and see the object's photo,
  the room, the container and the exact spot ("top drawer, left").
* **Know what you have:** unique objects, or quantities counted, weighed, measured (length, volume,
  surface); consume what you use and spot what is out of stock.
* **Keep the house tidy:** give each object its recommended place; the app lists what is not put
  away, where it is and where it goes, and each room tells how tidy it feels.
* **Share it with the family:** everyone has a profile; things are public or private (personal PIN),
  and objects can be given to someone or put in the common pool.
* **Simple to use:** big icons and photos, drag and drop, the phone camera, and two modes: **Everyday**
  (find, move, put away, consume) and **Setup** (create and organize everything).
* **Yours:** self-hosted on your own server, one access code per device, no account anywhere else.

Rooms hold containers, containers hold items: drop an object onto a box to store it, onto a room to
leave it loose there.

```
frontend/   static site for nginx (HTML + CSS + ES-module JavaScript, no build step)
backend/    FastAPI + SQLite API
deploy/     install / update / access-code scripts, nginx and systemd examples
docs/       detailed documentation
```

## Install (Debian/Ubuntu)

```bash
sudo ./deploy/install.sh      # guided: domain, HTTPS (Let's Encrypt), access codes
```

## Update

```bash
cd ~/mystock && ./deploy/update.sh    # pull + deploy; database and images are kept (backup first)
```

Check the running version: tap the logo 5 times. The debug panel shows the version and commit.

## Give someone access

```bash
sudo ./deploy/access-code.sh --now           # a single-use access code right away (link, QR code)
sudo ./deploy/access-code.sh --to a@mail.com  # or sent by email, with a one-tap link
```

Each device needs its own code. After it, the app asks **"Who are you?"**.

## Documentation

| | |
|---|---|
| [Installation and updates](docs/INSTALL.md) | install wizard, updates, manual setup, environment variables, backups |
| [Access, people and privacy](docs/ACCESS.md) | access codes, sending them by email, people and PINs, private/public rules |
| [Using the app](docs/USAGE.md) | every screen and gesture |
| [Security](docs/SECURITY.md) | what protects the server and the data |
| [Development](docs/DEVELOPMENT.md) | run locally, `config.js`, code structure, releasing a version |
