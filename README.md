# MyStock

Visual, icon-driven home inventory. **Rooms** hold **containers**, containers hold **items** (photo,
gallery, description, a precise spot), and items are counted as **unique, count, weight or length**.
Several people share it, each with private or public things, an optional PIN, and recommended
places to put things away.

```
frontend/   static site for nginx (HTML + CSS + ES-module JavaScript, no build step)
backend/    FastAPI + SQLite API
deploy/     install / update / send-code scripts, nginx and systemd examples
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
sudo ./deploy/send-code.sh    # mails a single-use access code with a one-tap link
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
