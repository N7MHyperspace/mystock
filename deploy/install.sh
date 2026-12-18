#!/usr/bin/env bash
# =============================================================================
#  MyStock installer / manager for Debian & Ubuntu
#
#  Sets up the site (nginx + HTTPS with certbot) and the API service
#  (FastAPI/uvicorn under systemd). It looks at what is already on the server
#  and guides you:
#    - nothing installed      -> install wizard (asks questions, suggests defaults)
#    - installed              -> menu: update, access codes, HTTPS, backup,
#                                change settings, uninstall
#    - leftovers / half done  -> repair, reinstall or clean up
#
#  Usage:
#    sudo ./deploy/install.sh               interactive (recommended)
#    sudo ./deploy/install.sh -y            unattended: install with the defaults
#                                           below, or update if already installed
#    sudo ./deploy/install.sh --update      deploy the code of this clone (keeps data)
#    ./deploy/update.sh                     git pull + deploy in one step (keeps data)
#    sudo ./deploy/install.sh --codes 5     create 5 access codes
#    sudo ./deploy/install.sh --backup      back up database + images
#    sudo ./deploy/install.sh --status      show status
#    sudo ./deploy/install.sh --uninstall   remove (asks what to keep)
#    sudo ./deploy/install.sh --name NAME   manage another instance (default: mystock)
# =============================================================================

# ------------------------------ DEFAULTS -------------------------------------
# These are the suggested answers of the wizard (and the values used with -y).
# After the first install, the answers are saved in /etc/<APP_NAME>/install.conf
# and reused as defaults on the next runs.
APP_NAME="mystock"
DOMAIN=""                           # e.g. stock.example.com (required for -y)
EXTRA_DOMAINS=""                    # e.g. "www.stock.example.com"
HTTPS_MODE="letsencrypt"            # letsencrypt | staging | none
CERTBOT_EMAIL=""                    # Let's Encrypt notices (required for HTTPS with -y)
INSTALL_DIR=""                      # default /var/www/<APP_NAME>
DATA_DIR=""                         # default /var/lib/<APP_NAME>
APP_USER=""                         # default <APP_NAME>
API_PORT=8000                       # uvicorn on 127.0.0.1 (next free port suggested if busy)
MAX_UPLOAD_MB=15
ENABLE_ADMIN_API="yes"              # yes = generate MYSTOCK_ADMIN_TOKEN for /api/admin/*
INITIAL_CODES=3
# -----------------------------------------------------------------------------

set -Eeuo pipefail
umask 022

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SAVED_VARS=(APP_NAME DOMAIN EXTRA_DOMAINS HTTPS_MODE CERTBOT_EMAIL INSTALL_DIR DATA_DIR APP_USER
            API_PORT MAX_UPLOAD_MB ENABLE_ADMIN_API)

# ------------------------------ output helpers -------------------------------
if [[ -t 1 ]]; then
  B=$'\e[1m'; DIM=$'\e[2m'; BLUE=$'\e[1;34m'; GREEN=$'\e[1;32m'; YELLOW=$'\e[1;33m'; RED=$'\e[1;31m'; OFF=$'\e[0m'
else
  B=""; DIM=""; BLUE=""; GREEN=""; YELLOW=""; RED=""; OFF=""
fi
title() { echo; echo "${BLUE}━━ $* ${OFF}"; }
info()  { echo "${BLUE}==>${OFF} $*"; }
ok()    { echo "${GREEN} ✓${OFF} $*"; }
warn()  { echo "${YELLOW} !${OFF} $*"; }
die()   { echo "${RED} ✗ $*${OFF}" >&2; exit 1; }
trap 'echo "${RED}Failed at line ${LINENO}: ${BASH_COMMAND}${OFF}" >&2' ERR

# ------------------------------ prompt helpers -------------------------------
ASSUME_YES=no

# ask VAR "Question" "default" [validator]
ask() {
  local __var=$1 prompt=$2 def=${3:-} validator=${4:-} reply
  while true; do
    if [[ ${ASSUME_YES} == yes ]]; then
      reply=${def}
    else
      read -r -p "  ${prompt}${def:+ ${DIM}[${def}]${OFF}}: " reply || die "No input. Use -y for unattended runs."
      reply=${reply:-${def}}
    fi
    reply="${reply#"${reply%%[![:space:]]*}"}"; reply="${reply%"${reply##*[![:space:]]}"}"   # trim
    if [[ -z ${validator} ]] || ${validator} "${reply}"; then
      printf -v "${__var}" '%s' "${reply}"
      return 0
    fi
    [[ ${ASSUME_YES} == yes ]] && die "Invalid value for '${prompt}': '${reply}'"
    warn "Invalid value: '${reply}'"
  done
}

# yesno "Question" y|n   -> exit status 0 = yes
yesno() {
  local def=${2:-n} reply hint="y/N"
  [[ ${def} == y ]] && hint="Y/n"
  if [[ ${ASSUME_YES} == yes ]]; then [[ ${def} == y ]]; return; fi
  while true; do
    read -r -p "  $1 [${hint}] " reply || die "No input. Use -y for unattended runs."
    case "${reply:-${def}}" in [Yy]|[Yy][Ee][Ss]) return 0 ;; [Nn]|[Nn][Oo]) return 1 ;; esac
  done
}

# choose VAR "Question" default_number "option 1" "option 2" ...   (VAR = chosen number)
choose() {
  local __var=$1 question=$2 def=$3 i reply mark
  shift 3
  local opts=("$@")
  if [[ ${ASSUME_YES} == yes ]]; then printf -v "${__var}" '%s' "${def}"; return 0; fi
  echo "  ${B}${question}${OFF}"
  for i in "${!opts[@]}"; do
    mark=" "; [[ $((i + 1)) -eq ${def} ]] && mark="${GREEN}›${OFF}"
    echo "   ${mark} $((i + 1))) ${opts[i]}"
  done
  while true; do
    read -r -p "  Choice ${DIM}[${def}]${OFF}: " reply || die "No input. Use -y for unattended runs."
    reply=${reply:-${def}}
    if [[ ${reply} =~ ^[0-9]+$ ]] && ((reply >= 1 && reply <= ${#opts[@]})); then
      printf -v "${__var}" '%s' "${reply}"
      return 0
    fi
  done
}

# ------------------------------ validators -----------------------------------
valid_domain()          { [[ $1 =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$ ]]; }
valid_domain_or_empty() { [[ -z $1 ]] || valid_domain "$1"; }
valid_domain_list()     { local d; for d in $1; do valid_domain "${d}" || return 1; done; }
valid_email()           { [[ $1 =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; }
valid_port()            { [[ $1 =~ ^[0-9]+$ ]] && (($1 >= 1024 && $1 <= 65535)); }
valid_count()           { [[ $1 =~ ^[0-9]+$ ]] && (($1 <= 100)); }
valid_mb()              { [[ $1 =~ ^[0-9]+$ ]] && (($1 >= 1 && $1 <= 500)); }
valid_abs_path()        { [[ $1 =~ ^/[A-Za-z0-9._/-]+$ && $1 != "/" && $1 != *..* ]]; }
valid_name()            { [[ $1 =~ ^[a-z][a-z0-9-]{1,30}$ ]]; }
valid_yes_no()          { [[ $1 == yes || $1 == no ]]; }

# ------------------------------ paths & state --------------------------------
derive_paths() {
  INSTALL_DIR=${INSTALL_DIR:-/var/www/${APP_NAME}}
  DATA_DIR=${DATA_DIR:-/var/lib/${APP_NAME}}
  APP_USER=${APP_USER:-${APP_NAME}}
  CONFIG_DIR="/etc/${APP_NAME}"
  INSTALL_CONF="${CONFIG_DIR}/install.conf"
  ENV_FILE="${CONFIG_DIR}/${APP_NAME}.env"
  SERVICE_NAME="${APP_NAME}"
  SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
  NGINX_SITE="/etc/nginx/sites-available/${APP_NAME}"
  NGINX_LINK="/etc/nginx/sites-enabled/${APP_NAME}"
  CERT_NAME="${APP_NAME}"
  BACKUP_DIR="/var/backups/${APP_NAME}"
  DB_FILE="${DATA_DIR}/mystock.sqlite3"
}

load_saved_conf() {
  derive_paths
  if [[ -f ${INSTALL_CONF} ]]; then
    # shellcheck disable=SC1090
    source "${INSTALL_CONF}"
    derive_paths
    return 0
  fi
  return 1
}

save_conf() {
  install -d -m 750 -o root -g "${APP_USER}" "${CONFIG_DIR}"
  {
    echo "# MyStock install answers, written by deploy/install.sh on $(date -Is)"
    local v
    for v in "${SAVED_VARS[@]}"; do printf '%s=%q\n' "${v}" "${!v}"; done
  } > "${INSTALL_CONF}"
  chmod 600 "${INSTALL_CONF}"
}

detect_state() {
  HAS_SERVICE=no; HAS_SITE=no; HAS_INSTALL=no; HAS_DATA=no; HAS_CONF=no; HAS_CERT=no
  [[ -e ${SERVICE_FILE} ]] || systemctl list-unit-files --no-legend "${SERVICE_NAME}.service" 2>/dev/null | grep -q . && HAS_SERVICE=yes
  [[ -e ${NGINX_SITE} || -L ${NGINX_LINK} ]] && HAS_SITE=yes
  [[ -d ${INSTALL_DIR} && -n "$(ls -A "${INSTALL_DIR}" 2>/dev/null)" ]] && HAS_INSTALL=yes
  [[ -f ${DB_FILE} ]] && HAS_DATA=yes
  [[ -f ${INSTALL_CONF} ]] && HAS_CONF=yes
  [[ -d /etc/letsencrypt/live/${CERT_NAME} ]] && HAS_CERT=yes
  return 0
}

is_installed() { [[ ${HAS_SERVICE} == yes && ${HAS_SITE} == yes && ${HAS_INSTALL} == yes ]]; }
has_leftovers() { [[ ${HAS_SERVICE} == yes || ${HAS_SITE} == yes || ${HAS_INSTALL} == yes || ${HAS_DATA} == yes || ${HAS_CONF} == yes ]]; }

port_in_use() { command -v ss >/dev/null && ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

port_is_ours() {  # the port is used by our own running service
  [[ ${HAS_SERVICE} == yes ]] && systemctl is-active -q "${SERVICE_NAME}" \
    && grep -q -- "--port $1 " "${SERVICE_FILE}" 2>/dev/null
}

next_free_port() {
  local p=$1
  while port_in_use "${p}" && ! port_is_ours "${p}"; do p=$((p + 1)); done
  echo "${p}"
}

domain_conflicts() {  # prints nginx files (other than ours) that already serve one of the domains
  local d f mine
  mine="$(readlink -f "${NGINX_SITE}" 2>/dev/null || echo "${NGINX_SITE}")"
  for d in "$@"; do
    while IFS= read -r f; do
      [[ -n ${f} && "$(readlink -f "${f}")" != "${mine}" ]] && echo "${f} (${d})"
    done < <(grep -rlEs "server_name[^;]*[[:space:]]${d//./\\.}([[:space:]]|;)" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null || true)
  done
}

public_ipv4() {
  command -v curl >/dev/null && curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || true
}

# check_dns DOMAIN -> sets DNS_STATUS (ok | mismatch | none), DNS_IPS and SERVER_IP.
# Must NOT be called inside $(...): the variables would be lost in the subshell.
DNS_STATUS=""; DNS_IPS=""; SERVER_IP=""
check_dns() {
  DNS_IPS="$(getent ahosts "$1" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
  SERVER_IP="$(public_ipv4)"
  if [[ -z ${DNS_IPS} ]]; then
    DNS_STATUS=none
  elif [[ -n ${SERVER_IP} && " ${DNS_IPS} " != *" ${SERVER_IP} "* ]]; then
    DNS_STATUS=mismatch
  else
    DNS_STATUS=ok
  fi
}

https_on() { [[ -n ${DOMAIN} && ${HTTPS_MODE} != none ]]; }
site_url() { if https_on; then echo "https://${DOMAIN}/"; elif [[ -n ${DOMAIN} ]]; then echo "http://${DOMAIN}/"; else echo "http://$(hostname -I 2>/dev/null | awk '{print $1}')/"; fi; }

safe_rm() {  # refuse to delete anything that is not at least two levels deep
  [[ -n $1 && $1 == /*/* && $1 != *..* ]] || die "Refusing to delete '$1'"
  rm -rf -- "$1"
}

run_manage() {
  (cd "${INSTALL_DIR}/backend" && runuser -u "${APP_USER}" -- env MYSTOCK_DATA_DIR="${DATA_DIR}" \
    PYTHONDONTWRITEBYTECODE=1 "${INSTALL_DIR}/backend/.venv/bin/python" manage.py "$@")
}

code_counts() {  # echoes "free used"
  [[ -f ${DB_FILE} ]] || { echo "0 0"; return; }
  python3 - "${DB_FILE}" <<'PY' 2>/dev/null || echo "? ?"
import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
free = c.execute("SELECT COUNT(*) FROM access_codes WHERE used_at IS NULL AND revoked = 0").fetchone()[0]
used = c.execute("SELECT COUNT(*) FROM access_codes WHERE used_at IS NOT NULL AND revoked = 0").fetchone()[0]
print(free, used)
PY
}

# =============================================================================
# Wizard
# =============================================================================
wizard() {  # wizard fresh|reconfigure
  local mode=$1 c
  FORCE_HTTP=no

  title "Site address"
  while true; do
    ask DOMAIN "Domain name (leave empty for no domain: HTTP on the server IP)" "${DOMAIN}" valid_domain_or_empty
    if [[ -z ${DOMAIN} ]]; then
      warn "Without a domain there is no HTTPS: codes and cookies travel unencrypted."
      yesno "Continue without a domain?" n || continue
      EXTRA_DOMAINS=""; HTTPS_MODE=none
      break
    fi

    local conflicts; conflicts="$(domain_conflicts "${DOMAIN}")"
    if [[ -n ${conflicts} ]]; then
      warn "Another nginx site already uses ${DOMAIN}:"; echo "${conflicts}" | sed 's/^/      /'
      [[ ${ASSUME_YES} == yes ]] && die "Domain conflict. Fix nginx or run interactively."
      choose c "What do you want to do?" 1 "Enter another domain" "Continue anyway (I will fix the other site)" "Abort"
      case ${c} in 1) continue ;; 3) die "Aborted." ;; esac
    fi

    info "Checking DNS for ${DOMAIN}…"
    check_dns "${DOMAIN}"
    case ${DNS_STATUS} in
      ok) ok "${DOMAIN} → ${DNS_IPS}" ;;
      none)
        warn "${DOMAIN} does not resolve yet. Let's Encrypt needs it to point to this server."
        [[ ${ASSUME_YES} == yes ]] && die "DNS not ready for ${DOMAIN}."
        choose c "What do you want to do?" 1 "Check again / enter another domain" \
          "Install with HTTP only for now (enable HTTPS later from this script)" "Abort"
        case ${c} in 1) continue ;; 2) FORCE_HTTP=yes ;; 3) die "Aborted." ;; esac ;;
      mismatch)
        warn "${DOMAIN} points to ${DNS_IPS}but this server's public IP looks like ${SERVER_IP}."
        [[ ${ASSUME_YES} == yes ]] && die "DNS of ${DOMAIN} does not point to this server."
        choose c "What do you want to do?" 1 "Check again / enter another domain" \
          "Continue with HTTPS anyway (e.g. behind a proxy/NAT)" \
          "Install with HTTP only for now (enable HTTPS later)" "Abort"
        case ${c} in 1) continue ;; 3) FORCE_HTTP=yes ;; 4) die "Aborted." ;; esac ;;
    esac
    break
  done

  if [[ -n ${DOMAIN} ]]; then
    if [[ ${DOMAIN} != www.* && -z ${EXTRA_DOMAINS} ]] && getent ahosts "www.${DOMAIN}" >/dev/null 2>&1; then
      yesno "www.${DOMAIN} also resolves. Serve it too?" y && EXTRA_DOMAINS="www.${DOMAIN}"
    else
      ask EXTRA_DOMAINS "Other domain names for the same site (space separated, optional)" "${EXTRA_DOMAINS}" valid_domain_list
    fi

    title "HTTPS"
    if [[ ${FORCE_HTTP} == yes ]]; then
      HTTPS_MODE=none
      warn "HTTP only for now. Run this script again and pick 'Enable HTTPS' when DNS is ready."
    else
      local def=1
      [[ ${HTTPS_MODE} == staging ]] && def=2
      [[ ${HTTPS_MODE} == none ]] && def=3
      [[ ${HAS_CERT} == yes ]] && ok "A certificate '${CERT_NAME}' already exists. It will be reused if still valid."
      choose c "Certificate:" "${def}" \
        "Let's Encrypt (recommended, free, auto-renewed)" \
        "Let's Encrypt staging (test certificate, browsers will warn; no rate limits)" \
        "No HTTPS (not recommended)"
      HTTPS_MODE=$(case ${c} in 1) echo letsencrypt ;; 2) echo staging ;; 3) echo none ;; esac)
      if [[ ${HTTPS_MODE} != none ]]; then
        ask CERTBOT_EMAIL "Email for Let's Encrypt expiry notices" "${CERTBOT_EMAIL}" valid_email
      fi
    fi
  fi

  title "Service"
  local suggested; suggested="$(next_free_port "${API_PORT}")"
  if [[ ${suggested} != "${API_PORT}" ]]; then
    warn "Port ${API_PORT} is busy; ${suggested} is free."
    API_PORT=${suggested}
  fi
  while true; do
    ask API_PORT "Internal API port (127.0.0.1 only)" "${API_PORT}" valid_port
    if port_in_use "${API_PORT}" && ! port_is_ours "${API_PORT}"; then
      warn "Port ${API_PORT} is in use. Try $(next_free_port "${API_PORT}")."
      [[ ${ASSUME_YES} == yes ]] && die "Port busy."
      continue
    fi
    break
  done

  if yesno "Change advanced settings (folders, user, upload size, admin API)?" n; then
    if [[ ${mode} == fresh ]]; then
      ask INSTALL_DIR "Application folder" "${INSTALL_DIR}" valid_abs_path
      ask DATA_DIR "Data folder (database + images)" "${DATA_DIR}" valid_abs_path
      ask APP_USER "System user running the API" "${APP_USER}" valid_name
    else
      echo "  ${DIM}Folders and user cannot be changed on an existing install (uninstall + reinstall instead).${OFF}"
    fi
    ask MAX_UPLOAD_MB "Max image size (MB)" "${MAX_UPLOAD_MB}" valid_mb
    ask ENABLE_ADMIN_API "Enable admin API with a token (yes/no)" "${ENABLE_ADMIN_API}" valid_yes_no
  fi

  if [[ ${mode} == fresh ]]; then
    local free; read -r free _ < <(code_counts)
    if [[ ${free} == 0 || ${free} == "?" ]]; then
      ask INITIAL_CODES "How many access codes to create now (one per client)" "${INITIAL_CODES}" valid_count
    else
      ok "The existing database already has ${free} unused access code(s)."
      ask INITIAL_CODES "Extra access codes to create now" "0" valid_count
    fi
  fi
}

print_summary() {
  title "Summary"
  printf '  %-18s %s\n' \
    "Site" "$(site_url)" \
    "Other domains" "${EXTRA_DOMAINS:--}" \
    "HTTPS" "$(https_on && echo "${HTTPS_MODE} (${CERTBOT_EMAIL})" || echo "off")" \
    "App folder" "${INSTALL_DIR}" \
    "Data folder" "${DATA_DIR}" \
    "Service / user" "${SERVICE_NAME} / ${APP_USER}" \
    "API" "127.0.0.1:${API_PORT}" \
    "Max image" "${MAX_UPLOAD_MB} MB" \
    "Admin API" "${ENABLE_ADMIN_API}"
  echo
}

confirm_summary() {  # loops through the wizard until the user accepts
  local mode=$1 c
  while true; do
    print_summary
    choose c "Ready?" 1 "Yes, go" "Change my answers" "Abort"
    case ${c} in 1) return 0 ;; 2) wizard "${mode}" ;; 3) die "Aborted, nothing changed." ;; esac
  done
}

# =============================================================================
# Steps
# =============================================================================
install_packages() {
  info "Installing packages"
  export DEBIAN_FRONTEND=noninteractive
  local pkgs=(nginx python3 python3-venv python3-pip rsync curl)
  https_on && pkgs+=(certbot python3-certbot-nginx)
  apt-get update -q
  apt-get install -y -q "${pkgs[@]}"
  ok "Packages ready"
}

setup_user_dirs() {
  if ! id -u "${APP_USER}" >/dev/null 2>&1; then
    useradd --system --home-dir "${DATA_DIR}" --no-create-home --shell /usr/sbin/nologin "${APP_USER}"
    ok "User ${APP_USER} created"
  fi
  install -d -m 755 -o root -g root "${INSTALL_DIR}"
  install -d -m 750 -o "${APP_USER}" -g "${APP_USER}" "${DATA_DIR}"
  install -d -m 750 -o root -g "${APP_USER}" "${CONFIG_DIR}"
}

deploy_code() {
  info "Copying application files from ${SRC_DIR}"
  [[ -f ${SRC_DIR}/backend/app/main.py && -f ${SRC_DIR}/frontend/index.html ]] \
    || die "backend/ and frontend/ not found next to deploy/ (${SRC_DIR})."
  [[ -s ${SRC_DIR}/frontend/assets/fonts/MaterialSymbolsRounded.woff2 ]] \
    || warn "Icon font missing: run frontend/scripts/download-icons.sh first."
  rsync -a --delete --exclude 'data/' --exclude '.venv/' --exclude '__pycache__/' \
    "${SRC_DIR}/backend/" "${INSTALL_DIR}/backend/"
  rsync -a --delete --exclude 'scripts/' "${SRC_DIR}/frontend/" "${INSTALL_DIR}/frontend/"
  chown -R root:root "${INSTALL_DIR}"
  find "${INSTALL_DIR}" -path "${INSTALL_DIR}/backend/.venv" -prune -o -type d -exec chmod 755 {} +
  find "${INSTALL_DIR}" -path "${INSTALL_DIR}/backend/.venv" -prune -o -type f -exec chmod 644 {} +
  # Version stamp: VERSION file + Git commit, for the server (/api/version),
  # the web page (startup popup), update.sh and the status screen.
  local commit version
  commit="$(git -c safe.directory="${SRC_DIR}" -C "${SRC_DIR}" rev-parse --short HEAD 2>/dev/null || echo unknown)"
  version="$(tr -cd '0-9A-Za-z.+-' < "${SRC_DIR}/VERSION" 2>/dev/null || true)"
  version=${version:-0.0.0}
  echo "${commit}" > "${INSTALL_DIR}/.deployed-commit"
  echo "${version}" > "${INSTALL_DIR}/VERSION"
  # Cache busting: every CSS/JS URL (index.html links and all ES-module imports)
  # gets ?v=<commit>, so browsers (Safari especially) cannot reuse old copies.
  local bust; bust="$(echo "${commit}-$(date +%s)" | tr -cd '0-9A-Za-z-')"
  sed -i -E "s#(href=\"css/[^\"?]+\.css)\"#\1?v=${bust}\"#g; s#(src=\"js/[^\"?]+\.js)\"#\1?v=${bust}\"#g" \
    "${INSTALL_DIR}/frontend/index.html"
  find "${INSTALL_DIR}/frontend/js" -name '*.js' -exec sed -i -E "s#(from '[^'?]+\.js)'#\1?v=${bust}'#g" {} +
  printf "// Generated by deploy/install.sh on %s\nexport const APP_VERSION = '%s';\nexport const APP_BUILD = '%s';\n" \
    "$(date -Is)" "${version}" "${commit}" > "${INSTALL_DIR}/frontend/js/version.js"
  chmod 644 "${INSTALL_DIR}/.deployed-commit" "${INSTALL_DIR}/VERSION" "${INSTALL_DIR}/frontend/js/version.js"
  ok "Files in ${INSTALL_DIR} (version ${version}, ${commit})"
}

setup_venv() {
  info "Installing Python dependencies"
  [[ -x ${INSTALL_DIR}/backend/.venv/bin/python ]] || python3 -m venv "${INSTALL_DIR}/backend/.venv"
  "${INSTALL_DIR}/backend/.venv/bin/pip" install -q --upgrade pip
  # --upgrade: every update also brings the security fixes of FastAPI, uvicorn, Pillow...
  "${INSTALL_DIR}/backend/.venv/bin/pip" install -q --upgrade -r "${INSTALL_DIR}/backend/requirements.txt"
  ok "Dependencies installed"
}

write_env() {
  local token=""
  if [[ ${ENABLE_ADMIN_API} == yes ]]; then
    token="$(sed -n 's/^MYSTOCK_ADMIN_TOKEN=//p' "${ENV_FILE}" 2>/dev/null || true)"   # keep the existing token
    [[ -n ${token} ]] || token="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  fi
  (
    umask 027
    cat > "${ENV_FILE}" <<EOF
# MyStock API settings (read by ${SERVICE_NAME}.service). Managed by deploy/install.sh.
MYSTOCK_DATA_DIR=${DATA_DIR}
MYSTOCK_COOKIE_SECURE=$(https_on && echo 1 || echo 0)
MYSTOCK_SESSION_DAYS=365
MYSTOCK_MAX_UPLOAD_MB=${MAX_UPLOAD_MB}
$([[ -n ${token} ]] && echo "MYSTOCK_ADMIN_TOKEN=${token}" || echo "# MYSTOCK_ADMIN_TOKEN=")
EOF
  )
  chown root:"${APP_USER}" "${ENV_FILE}"
  chmod 640 "${ENV_FILE}"
}

write_service() {
  cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=MyStock API (FastAPI)
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${INSTALL_DIR}/backend
EnvironmentFile=${ENV_FILE}
ExecStart=${INSTALL_DIR}/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT} --proxy-headers --forwarded-allow-ips=127.0.0.1 --no-server-header
Restart=on-failure
RestartSec=3

NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
ReadWritePaths=${DATA_DIR}

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
}

health_check() {
  local i
  for i in $(seq 1 30); do
    curl -fsS -o /dev/null "http://127.0.0.1:${API_PORT}/api/version" 2>/dev/null && { ok "API answers on port ${API_PORT}"; return 0; }
    sleep 0.5
  done
  journalctl -u "${SERVICE_NAME}" -n 20 --no-pager || true
  die "The API did not start (see log above)."
}

restart_service() {
  systemctl enable -q "${SERVICE_NAME}"
  systemctl restart "${SERVICE_NAME}"
  health_check
}

# ---- nginx hardening snippets (used by write_nginx and migrate_nginx) ----
# Request rate limits per client IP: a strict one for guessing access codes and PINs,
# a generous one for the rest of the API (a page full of photos makes many requests at once).
nginx_zones() {
  cat <<EOF
limit_req_zone \$binary_remote_addr zone=${APP_NAME}_login:10m rate=10r/m;
limit_req_zone \$binary_remote_addr zone=${APP_NAME}_api:10m rate=50r/s;
EOF
}
# Content-Security-Policy: the page may only run and load its own files. Even if a bug ever let
# someone inject HTML, the browser would refuse to run a foreign script.
nginx_csp() {
  echo "    add_header Content-Security-Policy \"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'\" always;"
}
nginx_proxy() {
  cat <<EOF
        proxy_pass http://127.0.0.1:${API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
EOF
}
nginx_guard_locations() {
  cat <<EOF
    # Access codes and PINs: few attempts per minute per IP (the API also locks after failures).
    location = /api/auth/login {
        limit_req zone=${APP_NAME}_login burst=10 nodelay;
$(nginx_proxy)
    }
    location ~ ^/api/persons/[0-9]+/select\$ {
        limit_req zone=${APP_NAME}_login burst=10 nodelay;
$(nginx_proxy)
    }
    # The admin API is for the server itself (manage.py, or curl on 127.0.0.1:${API_PORT}).
    location ^~ /api/admin/ {
        return 404;
    }

EOF
}

write_nginx() {
  local names="${DOMAIN:-_} ${EXTRA_DOMAINS}"
  names="$(echo "${names}" | xargs)"
  cat > "${NGINX_SITE}" <<EOF
# MyStock: generated by deploy/install.sh. certbot adds the TLS lines.
$(nginx_zones)

server {
    listen 80;
    listen [::]:80;
    server_name ${names};

    root ${INSTALL_DIR}/frontend;
    index index.html;

    client_max_body_size $((MAX_UPLOAD_MB * 2))m;
    limit_req_status 429;

    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/json;

    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy same-origin always;
    add_header X-Frame-Options DENY always;
    add_header Permissions-Policy "camera=(self), microphone=(), geolocation=()" always;
$(nginx_csp)

$(nginx_guard_locations)
    location /api/ {
        limit_req zone=${APP_NAME}_api burst=300 nodelay;
$(nginx_proxy)
        proxy_read_timeout 120s;
    }

    # No add_header inside locations: it would drop the server-level headers (incl. HSTS).
    location /assets/ {
        expires 30d;
    }

    # Always revalidate code and pages so an update is visible on the next reload
    # (cheap: unchanged files answer 304). "expires -1" = Cache-Control: no-cache.
    location ~* \.(js|css)\$ {
        expires -1;
    }

    location / {
        expires -1;
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
  ln -sfn "${NGINX_SITE}" "${NGINX_LINK}"

  if [[ -z ${DOMAIN} && -L /etc/nginx/sites-enabled/default ]]; then
    warn "nginx's default site also answers on port 80 without a domain."
    yesno "Disable nginx's default site so MyStock answers on the server IP?" y \
      && rm -f /etc/nginx/sites-enabled/default
  fi

  if ! nginx -t 2>/tmp/nginx-test.$$; then
    cat /tmp/nginx-test.$$ >&2; rm -f /tmp/nginx-test.$$
    rm -f "${NGINX_LINK}"
    die "nginx configuration test failed. Site disabled, nothing else touched."
  fi
  rm -f /tmp/nginx-test.$$
  systemctl enable -q nginx
  systemctl reload nginx 2>/dev/null || systemctl restart nginx
  ok "nginx site enabled"
}

open_firewall() {
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
    if ! ufw status | grep -qE "Nginx Full|80/tcp.*ALLOW"; then
      yesno "The ufw firewall is active. Allow HTTP/HTTPS (Nginx Full)?" y && ufw allow 'Nginx Full' >/dev/null && ok "Firewall opened"
    fi
  fi
  return 0
}

obtain_cert() {
  https_on || return 0
  command -v certbot >/dev/null || apt-get install -y -q certbot python3-certbot-nginx
  info "Setting up the HTTPS certificate (${HTTPS_MODE})"
  local args=(--nginx --cert-name "${CERT_NAME}" -d "${DOMAIN}")
  local d; for d in ${EXTRA_DOMAINS}; do args+=(-d "${d}"); done
  args+=(--non-interactive --agree-tos -m "${CERTBOT_EMAIL}" --redirect --hsts --keep-until-expiring)
  local renewal="/etc/letsencrypt/renewal/${CERT_NAME}.conf"
  if [[ ${HTTPS_MODE} == staging ]]; then
    args+=(--staging)
  elif [[ -f ${renewal} ]] && grep -q "staging" "${renewal}"; then
    info "Replacing the staging (test) certificate with a real one"
    args+=(--force-renewal --break-my-certs)
  fi
  if ! certbot "${args[@]}"; then
    warn "certbot failed. The site stays reachable over HTTP."
    local c
    choose c "What now?" 1 "Keep HTTP for now (run this script later and pick 'Enable HTTPS')" "Abort here"
    HTTPS_MODE=none
    write_env; systemctl restart "${SERVICE_NAME}"
    [[ ${c} == 2 ]] && { save_conf; die "Stopped after certbot failure."; }
    return 0
  fi
  nginx -t -q && systemctl reload nginx
  systemctl list-timers 2>/dev/null | grep -q certbot && ok "Automatic renewal is active" \
    || warn "No certbot renewal timer found; check 'certbot renew --dry-run'."
}

create_codes() {  # create_codes N LABEL -> prints codes
  local n=$1 label=${2:-} codes
  ((n > 0)) || return 0
  codes="$(run_manage codes new -n "${n}" --label "${label}")"
  echo
  echo "  ${B}Access codes${OFF} (one per client, single use):"
  while read -r c; do [[ -n ${c} ]] && echo "      ${GREEN}${c}${OFF}"; done <<< "${codes}"
  echo
}

backup_data() {
  [[ -f ${DB_FILE} ]] || { warn "No database to back up."; return 0; }
  install -d -m 700 "${BACKUP_DIR}"
  local ts tmp file
  ts="$(date +%Y%m%d-%H%M%S)"; tmp="$(mktemp -d)"; file="${BACKUP_DIR}/${APP_NAME}-${ts}.tar.gz"
  python3 - "${DB_FILE}" "${tmp}/mystock.sqlite3" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
src.backup(dst); dst.close(); src.close()
PY
  local parts=(-C "${tmp}" mystock.sqlite3)
  [[ -d ${DATA_DIR}/uploads ]] && parts+=(-C "${DATA_DIR}" uploads)
  tar -czf "${file}" "${parts[@]}"
  rm -rf -- "${tmp}"
  chmod 600 "${file}"
  ok "Backup: ${file} ($(du -h "${file}" | cut -f1))"
}

show_status() {
  local free used state
  read -r free used < <(code_counts)
  state="$(systemctl is-active "${SERVICE_NAME}" 2>/dev/null || true)"
  title "MyStock status (${APP_NAME})"
  printf '  %-16s %s\n' "Site" "$(site_url)" "Version" "$(cat "${INSTALL_DIR}/VERSION" 2>/dev/null || echo '?') ($(cat "${INSTALL_DIR}/.deployed-commit" 2>/dev/null || echo unknown))" "API service" "${state:-not installed} (port ${API_PORT})" \
    "App folder" "${INSTALL_DIR}" "Data folder" "${DATA_DIR} ($(du -sh "${DATA_DIR}" 2>/dev/null | cut -f1 || echo '-'))" \
    "Access codes" "${free} unused, ${used} in use"
  if [[ -f /etc/letsencrypt/live/${CERT_NAME}/cert.pem ]]; then
    printf '  %-16s %s\n' "Certificate" "$(openssl x509 -enddate -noout -in "/etc/letsencrypt/live/${CERT_NAME}/cert.pem" | cut -d= -f2)$(grep -qs staging "/etc/letsencrypt/renewal/${CERT_NAME}.conf" && echo ' (staging)')"
  else
    printf '  %-16s %s\n' "Certificate" "none"
  fi
  local last; last="$(ls -1t "${BACKUP_DIR}"/*.tar.gz 2>/dev/null | head -1 || true)"
  printf '  %-16s %s\n' "Last backup" "${last:-never}"
}

# =============================================================================
# Actions
# =============================================================================
do_install() {  # do_install fresh|repair
  local mode=$1
  if [[ ${mode} == fresh && ${ASSUME_YES} == yes ]]; then
    [[ -n ${DOMAIN} ]] || die "Set DOMAIN at the top of the script (or run interactively)."
    https_on && [[ -z ${CERTBOT_EMAIL} ]] && die "Set CERTBOT_EMAIL at the top of the script (or run interactively)."
  fi
  wizard fresh
  confirm_summary fresh

  title "Installing"
  install_packages
  setup_user_dirs
  deploy_code
  setup_venv
  write_env
  write_service
  save_conf
  # Codes are created before the first start so the service doesn't add a "bootstrap" code to the log.
  local codes_out=""
  ((INITIAL_CODES > 0)) && codes_out="$(create_codes "${INITIAL_CODES}" initial)"
  restart_service
  write_nginx
  open_firewall
  obtain_cert
  save_conf

  title "Done"
  if https_on && curl -fsS -o /dev/null --max-time 10 "$(site_url)" 2>/dev/null; then ok "$(site_url) is reachable"; fi
  show_status
  [[ -n ${codes_out} ]] && echo "${codes_out}"
  echo "  Run this script again any time to update, add codes, back up or change settings."
}

# Bring an nginx site written by an older version of this script up to date,
# in place (keeps the TLS lines added by certbot).
migrate_nginx() {
  [[ -f ${NGINX_SITE} ]] || return 0
  local -a edits=()
  if grep -q 'expires 1h;' "${NGINX_SITE}"; then
    info "Updating nginx caching rules (browsers will always get the new code)"
    edits+=(-e 's/expires 1h;/expires -1;/'
            -e '/try_files \$uri \$uri\/ \/index.html;/s/^\([[:space:]]*\)try_files/\1expires -1;\n\1try_files/')
  fi
  if grep -q 'camera=()' "${NGINX_SITE}"; then
    info "Allowing the camera for the site itself (take photos in the app)"
    edits+=(-e 's/camera=()/camera=(self)/')
  fi
  local harden=no
  grep -q 'limit_req_zone' "${NGINX_SITE}" || harden=yes
  [[ ${harden} == yes ]] && info "Hardening nginx: rate limits, admin API closed, Content-Security-Policy"
  (( ${#edits[@]} )) || [[ ${harden} == yes ]] || return 0
  cp -p "${NGINX_SITE}" "${NGINX_SITE}.bak"
  (( ${#edits[@]} )) && sed -i "${edits[@]}" "${NGINX_SITE}"
  if [[ ${harden} == yes ]]; then
    # Insert the same blocks write_nginx generates (certbot's TLS lines are left as they are).
    ZONES="$(nginx_zones)" CSP="$(nginx_csp)" GUARD="$(nginx_guard_locations)" \
    API_LIMIT="        limit_req zone=${APP_NAME}_api burst=300 nodelay;" \
    python3 - "${NGINX_SITE}" <<'PY' || warn "Could not add the nginx hardening (left unchanged)."
import os, sys
path = sys.argv[1]
lines = open(path).read().split("\n")
api = [i for i, l in enumerate(lines) if l.strip() == "location /api/ {"]
perm = [i for i, l in enumerate(lines) if "add_header Permissions-Policy" in l]
body = [i for i, l in enumerate(lines) if l.strip().startswith("client_max_body_size")]
if len(api) != 1 or len(perm) != 1 or len(body) != 1:
    sys.exit("unexpected layout")
a, p, b = api[0], perm[0], body[0]
out = []
for i, l in enumerate(lines):
    if i == a:
        out += os.environ["GUARD"].split("\n") + [l, os.environ["API_LIMIT"]]
        continue
    out.append(l)
    if i == p and "Content-Security-Policy" not in "\n".join(lines):
        out.append(os.environ["CSP"])
    if i == b:
        out.append("    limit_req_status 429;")
start = next(i for i, l in enumerate(out) if l.strip().startswith("server"))
out[start:start] = os.environ["ZONES"].split("\n") + [""]
open(path, "w").write("\n".join(out))
PY
  fi
  if nginx -t -q 2>/dev/null; then
    systemctl reload nginx
    rm -f "${NGINX_SITE}.bak"
    ok "nginx updated"
  else
    mv -f "${NGINX_SITE}.bak" "${NGINX_SITE}"
    warn "Could not update the nginx configuration (left unchanged)."
  fi
  return 0
}

do_update() {
  title "Update"
  echo "  Copies the current code from ${SRC_DIR}, updates dependencies and restarts. Data is kept."
  yesno "Back up the data first?" y && backup_data
  deploy_code
  setup_venv
  write_service
  restart_service
  migrate_nginx
  ok "Updated to $(cat "${INSTALL_DIR}/VERSION") ($(cat "${INSTALL_DIR}/.deployed-commit"))"
}

do_reconfigure() {
  local old_https=${HTTPS_MODE} old_domains="${DOMAIN} ${EXTRA_DOMAINS}"
  wizard reconfigure
  confirm_summary reconfigure
  write_env
  write_service
  restart_service
  write_nginx                      # rewrites the HTTP block (certbot lines are re-added below)
  if https_on; then
    obtain_cert
  elif [[ ${old_https} != none ]]; then
    warn "HTTPS is now off. The certificate '${CERT_NAME}' was kept (delete it with: certbot delete --cert-name ${CERT_NAME})."
  fi
  save_conf
  ok "Settings applied"
  [[ "${old_domains}" != "${DOMAIN} ${EXTRA_DOMAINS}" ]] && warn "Clients must now use $(site_url) (sessions are per domain: they need a new code)."
  return 0
}

do_enable_https() {
  title "Enable HTTPS"
  if [[ -z ${DOMAIN} ]]; then
    warn "HTTPS needs a domain name."
    do_reconfigure
    return
  fi
  check_dns "${DOMAIN}"
  case ${DNS_STATUS} in
    ok) ok "${DOMAIN} → ${DNS_IPS}" ;;
    none) die "${DOMAIN} still does not resolve. Fix DNS first." ;;
    mismatch) warn "${DOMAIN} points to ${DNS_IPS}(this server: ${SERVER_IP})."; yesno "Try anyway?" n || return 0 ;;
  esac
  local c
  choose c "Certificate:" 1 "Let's Encrypt" "Let's Encrypt staging (test)"
  HTTPS_MODE=$([[ ${c} == 1 ]] && echo letsencrypt || echo staging)
  ask CERTBOT_EMAIL "Email for Let's Encrypt notices" "${CERTBOT_EMAIL}" valid_email
  write_nginx
  obtain_cert
  write_env
  restart_service
  save_conf
  https_on && ok "HTTPS enabled: $(site_url)"
  return 0
}

do_codes() {
  local n label
  title "Access codes"
  local free used; read -r free used < <(code_counts)
  echo "  ${free} unused, ${used} in use."
  if [[ -n ${1:-} ]]; then n=$1; label=""; else
    ask n "How many new codes" "1" valid_count
    ask label "Label (who/which device, optional)" "" ""
  fi
  create_codes "${n}" "${label}"
}

do_uninstall() {
  title "Uninstall ${APP_NAME}"
  local c
  choose c "What should be removed?" 1 \
    "The app only: keep data, settings and certificate (reinstall later with everything back)" \
    "Everything: app, data, settings, certificate, user, backups excluded" \
    "Cancel"
  [[ ${c} == 3 ]] && return 0
  if [[ ${HAS_DATA} == yes ]] && yesno "Back up the data before removing?" y; then backup_data; fi
  if [[ ${c} == 2 ]]; then
    echo "  ${RED}This permanently deletes ${DATA_DIR} (database and images).${OFF}"
    [[ ${ASSUME_YES} == yes ]] && die "Refusing to delete everything in unattended mode."
    local confirm_name
    ask confirm_name "Type '${APP_NAME}' to confirm" "" ""
    [[ ${confirm_name} == "${APP_NAME}" ]] || die "Not confirmed, nothing removed."
  fi

  if [[ ${HAS_SERVICE} == yes ]]; then
    systemctl disable --now "${SERVICE_NAME}" 2>/dev/null || true
    rm -f "${SERVICE_FILE}"; systemctl daemon-reload; ok "Service removed"
  fi
  if [[ ${HAS_SITE} == yes ]]; then
    rm -f "${NGINX_LINK}" "${NGINX_SITE}"
    nginx -t -q 2>/dev/null && systemctl reload nginx; ok "nginx site removed"
  fi
  [[ -d ${INSTALL_DIR} ]] && safe_rm "${INSTALL_DIR}" && ok "App folder removed"

  if [[ ${c} == 2 ]]; then
    if [[ ${HAS_CERT} == yes ]] && command -v certbot >/dev/null; then
      certbot delete --cert-name "${CERT_NAME}" --non-interactive && ok "Certificate deleted"
    fi
    [[ -d ${DATA_DIR} ]] && safe_rm "${DATA_DIR}" && ok "Data deleted"
    [[ -d ${CONFIG_DIR} ]] && safe_rm "${CONFIG_DIR}" && ok "Settings deleted"
    if id -u "${APP_USER}" >/dev/null 2>&1 && (($(id -u "${APP_USER}") < 1000)); then
      userdel "${APP_USER}" 2>/dev/null && ok "User ${APP_USER} removed"
    fi
    [[ -d ${BACKUP_DIR} ]] && echo "  Backups kept in ${BACKUP_DIR}"
  else
    echo "  Kept: ${DATA_DIR}, ${CONFIG_DIR}$([[ ${HAS_CERT} == yes ]] && echo ", certificate ${CERT_NAME}")."
    echo "  Run this script again to reinstall with the same data and settings."
  fi
  return 0
}

menu_installed() {
  show_status
  echo
  local c https_item="Enable HTTPS"
  https_on && https_item="Renew / repair HTTPS certificate"
  choose c "What do you want to do?" 1 \
    "Update the app (copy current code, keep data)" \
    "Create access codes" \
    "${https_item}" \
    "Back up data now" \
    "Change settings (domain, port, HTTPS, upload size…)" \
    "Uninstall" \
    "Quit"
  case ${c} in
    1) do_update ;;
    2) do_codes ;;
    3) if https_on; then obtain_cert; else do_enable_https; fi ;;
    4) backup_data ;;
    5) do_reconfigure ;;
    6) do_uninstall ;;
    7) exit 0 ;;
  esac
}

menu_leftovers() {
  title "Existing traces of '${APP_NAME}' found"
  local f
  for f in "service:${HAS_SERVICE}:${SERVICE_FILE}" "nginx site:${HAS_SITE}:${NGINX_SITE}" \
           "app folder:${HAS_INSTALL}:${INSTALL_DIR}" "database:${HAS_DATA}:${DB_FILE}" \
           "saved settings:${HAS_CONF}:${INSTALL_CONF}" "certificate:${HAS_CERT}:/etc/letsencrypt/live/${CERT_NAME}"; do
    IFS=: read -r name has path <<< "${f}"
    [[ ${has} == yes ]] && echo "   • ${name}: ${path}"
  done
  echo
  local c
  choose c "This looks like an incomplete or removed install. What do you want to do?" 1 \
    "Repair / reinstall over it (keeps the data$([[ ${HAS_CONF} == yes ]] && echo ', suggests the saved settings'))" \
    "Remove these leftovers" \
    "Abort"
  case ${c} in
    1) do_install repair ;;
    2) do_uninstall ;;
    3) exit 0 ;;
  esac
}

usage() { sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

# =============================================================================
# Main
# =============================================================================
ACTION=""; CODES_N=""
while (($#)); do
  case $1 in
    -y|--yes) ASSUME_YES=yes ;;
    --update) ACTION=update ;;
    --uninstall) ACTION=uninstall ;;
    --backup) ACTION=backup ;;
    --status) ACTION=status ;;
    --codes) ACTION=codes; CODES_N=${2:-}; valid_count "${CODES_N}" || die "--codes needs a number"; shift ;;
    --name) APP_NAME=${2:-}; valid_name "${APP_NAME}" || die "--name needs a valid name (a-z, 0-9, -)"; shift ;;
    -h|--help) usage ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
  shift
done

[[ ${EUID} -eq 0 ]] || die "Run as root: sudo $0 $*"
command -v apt-get >/dev/null || die "Only Debian/Ubuntu (apt-get) are supported."
command -v systemctl >/dev/null || die "systemd is required."

load_saved_conf && ok "Loaded saved settings from ${INSTALL_CONF}" || true
detect_state

echo "${B}MyStock installer${OFF}  ${DIM}(source: ${SRC_DIR})${OFF}"

case ${ACTION} in
  status)    show_status ;;
  backup)    backup_data ;;
  codes)     is_installed || die "Not installed."; do_codes "${CODES_N}" ;;
  update)    is_installed || die "Not installed. Run without --update to install."; do_update ;;
  uninstall) has_leftovers || die "Nothing to uninstall."; do_uninstall ;;
  "")
    if is_installed; then
      if [[ ${ASSUME_YES} == yes ]]; then do_update; else menu_installed; fi
    elif has_leftovers; then
      if [[ ${ASSUME_YES} == yes ]]; then do_install repair; else menu_leftovers; fi
    else
      do_install fresh
    fi ;;
esac
