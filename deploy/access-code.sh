#!/usr/bin/env bash
# =============================================================================
#  MyStock access codes: create a single-use code and either show it right
#  away (with a one-tap link, and a QR code when qrencode is installed) or
#  send it by email through the server's Postfix.
#
#  Usage (on the server, from the repository):
#    sudo ./deploy/access-code.sh                   asks: show now or send by email
#    sudo ./deploy/access-code.sh --now             a code right now, on screen
#    sudo ./deploy/access-code.sh --now -n 3        three codes
#    sudo ./deploy/access-code.sh --to bob@mail.com send a code by email
#    sudo ./deploy/access-code.sh --list            list the codes and their state
#    sudo ./deploy/access-code.sh --revoke ABCD-EFGH  cancel a code (logs its device out)
#    sudo ./deploy/access-code.sh --devices         list the logged-in devices
#    sudo ./deploy/access-code.sh --remove-device 4 log device 4 out for good (or: all)
#    sudo ./deploy/access-code.sh --setup           (re)configure the mail sender
#    sudo ./deploy/access-code.sh --test you@mail.com  sample mail, no code created
#    sudo ./deploy/access-code.sh --to X --dry-run  show the mail, create and send nothing
#  Options:
#    --to EMAIL        recipient            --to-name NAME   recipient's name (greeting)
#    --lang fr|en      language of the mail --label TEXT     note stored with the code
#    -n N              how many codes (--now)  --url URL     site address for the link
#    -y, --yes         no confirmation      --name X         instance name (default: mystock)
#
#  Sender settings are kept in /etc/<instance>/mail.conf (asked on first mail).
# =============================================================================
set -Eeuo pipefail

APP_NAME="mystock"
ORIG_ARGS=("$@")
TO=""; TO_NAME=""; LABEL=""; LANG_OPT=""; ASSUME_YES=no; SETUP=no; DRY_RUN=no; TEST_TO=""
MODE=""; COUNT=1; URL_OPT=""; REVOKE=""; DEVICE_IDS=()

if [[ -t 1 ]]; then
  B=$'\e[1m'; DIM=$'\e[2m'; BLUE=$'\e[1;34m'; GREEN=$'\e[1;32m'; YELLOW=$'\e[1;33m'; RED=$'\e[1;31m'; OFF=$'\e[0m'
else
  B=""; DIM=""; BLUE=""; GREEN=""; YELLOW=""; RED=""; OFF=""
fi
info() { echo "${BLUE}==>${OFF} $*"; }
ok()   { echo "${GREEN} ✓${OFF} $*"; }
warn() { echo "${YELLOW} !${OFF} $*"; }
die()  { echo "${RED} ✗ $*${OFF}" >&2; exit 1; }

valid_email() { [[ $1 =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$ ]]; }

ask() {  # ask VAR "Question" "default" [validator]
  local __var=$1 q=$2 def=${3:-} check=${4:-} reply
  while true; do
    if [[ -n ${def} ]]; then read -r -p "  ${q} [${def}]: " reply || die "No input."; reply=${reply:-${def}}
    else read -r -p "  ${q}: " reply || die "No input."; fi
    reply="$(printf '%s' "${reply}" | tr -d '\000-\037\177')"     # no control characters (header safety)
    [[ ${reply} == "-" ]] && reply=""                                 # "-" clears a saved value
    if [[ -z ${check} ]] || ${check} "${reply}"; then printf -v "${__var}" '%s' "${reply}"; return; fi
    warn "Invalid value, try again."
  done
}

yesno() {  # yesno "Question" y|n
  local def=${2:-n} reply hint="y/N"
  [[ ${def} == y ]] && hint="Y/n"
  if [[ ${ASSUME_YES} == yes ]]; then [[ ${def} == y ]]; return; fi
  while true; do
    read -r -p "  $1 [${hint}] " reply || die "No input. Use -y for unattended runs."
    case "${reply:-${def}}" in [Yy]|[Yy][Ee][Ss]|[Oo]|[Oo][Uu][Ii]) return 0 ;; [Nn]|[Nn][Oo]|[Nn][Oo][Nn]) return 1 ;; esac
  done
}

while (($#)); do
  case $1 in
    --now|--show) MODE=now ;;
    -n) COUNT=${2:-}; [[ ${COUNT} =~ ^[1-9][0-9]?$ ]] || die "-n needs a number (1-99)"; shift ;;
    --url) URL_OPT=${2:-}; [[ ${URL_OPT} =~ ^https?://[^[:space:]\"\'\<\>]+$ ]] || die "--url needs http(s)://…"; shift ;;
    --list) MODE=list ;;
    --devices) MODE=devices ;;
    --remove-device)
      MODE=remove; shift
      while (($#)) && [[ $1 =~ ^([0-9]+|all)$ ]]; do DEVICE_IDS+=("$1"); shift; done
      ((${#DEVICE_IDS[@]})) || die "--remove-device needs device numbers (see --devices) or 'all'"
      continue ;;
    --revoke) MODE=revoke; REVOKE=${2:-}; [[ -n ${REVOKE} ]] || die "--revoke needs a code"; shift ;;
    --mail) MODE=mail ;;
    --to) TO=${2:-}; MODE=mail; shift ;;
    --to-name) TO_NAME=${2:-}; shift ;;
    --label) LABEL=${2:-}; shift ;;
    --lang) LANG_OPT=${2:-}; [[ ${LANG_OPT} =~ ^(fr|en)$ ]] || die "--lang must be fr or en"; shift ;;
    --setup) SETUP=yes; MODE=mail ;;
    --test) TEST_TO=${2:-}; valid_email "${TEST_TO}" || die "--test needs an email address"; MODE=mail; shift ;;
    --dry-run) DRY_RUN=yes ;;
    -y|--yes) ASSUME_YES=yes ;;
    --name) APP_NAME=${2:-}; [[ ${APP_NAME} =~ ^[a-z][a-z0-9-]{1,30}$ ]] || die "--name needs a valid name"; shift ;;
    -h|--help) sed -n '3,/^# ====/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
  shift
done
[[ -z ${TO} ]] || valid_email "${TO}" || die "Invalid email: ${TO}"

# Root is needed to read the install settings and to run manage.py as the service user.
if [[ ${EUID} -ne 0 ]]; then
  command -v sudo >/dev/null || die "Run as root."
  exec sudo -- "$0" "${ORIG_ARGS[@]}"
fi

# ------------------------------ install settings -----------------------------
CONFIG_DIR="/etc/${APP_NAME}"
INSTALL_CONF="${CONFIG_DIR}/install.conf"
ENV_FILE="${CONFIG_DIR}/${APP_NAME}.env"
MAIL_CONF="${CONFIG_DIR}/mail.conf"
[[ -f ${INSTALL_CONF} ]] || die "${INSTALL_CONF} not found: is MyStock installed with deploy/install.sh (instance '${APP_NAME}')?"
DOMAIN=""; HTTPS_MODE="none"; INSTALL_DIR="/var/www/${APP_NAME}"; DATA_DIR=""; APP_USER=""
# shellcheck disable=SC1090
source "${INSTALL_CONF}"                 # root-owned, written by install.sh with printf %q
DATA_DIR=${DATA_DIR:-/var/lib/${APP_NAME}}
APP_USER=${APP_USER:-${APP_NAME}}
SESSION_DAYS="$(sed -n 's/^MYSTOCK_SESSION_DAYS=//p' "${ENV_FILE}" 2>/dev/null || true)"
SESSION_DAYS=${SESSION_DAYS:-365}

if [[ -n ${DOMAIN} && ${HTTPS_MODE} != none ]]; then DEFAULT_URL="https://${DOMAIN}/"
elif [[ -n ${DOMAIN} ]]; then DEFAULT_URL="http://${DOMAIN}/"
else DEFAULT_URL="http://$(hostname -I 2>/dev/null | awk '{print $1}')/"; fi

run_manage() {
  (cd "${INSTALL_DIR}/backend" && runuser -u "${APP_USER}" -- env MYSTOCK_DATA_DIR="${DATA_DIR}" \
    PYTHONDONTWRITEBYTECODE=1 "${INSTALL_DIR}/backend/.venv/bin/python" manage.py "$@")
}

new_code() {  # new_code LABEL -> prints one new code
  local code
  code="$(run_manage codes new -n 1 --label "$1" | tail -n 1 | tr -d '[:space:]')"
  [[ ${code} =~ ^[A-Z0-9]{4}-[A-Z0-9]{4}$ ]] || die "Could not create a code (got: '${code}')."
  printf '%s' "${code}"
}

# ------------------------------ what to do -----------------------------------
if [[ -z ${MODE} ]]; then
  [[ -t 0 && ${ASSUME_YES} != yes ]] || die "Say what to do: --now (show a code) or --to EMAIL (send it). See --help."
  echo
  echo "  ${B}MyStock access code${OFF}"
  echo "    1) Show a code now (to type on the device, or open its link / QR code)"
  echo "    2) Send a code by email"
  echo "    3) List the codes"
  echo "    4) Remove a device (log it out for good)"
  while true; do
    read -r -p "  Choice [1]: " reply || die "No input."
    case "${reply:-1}" in 1) MODE=now; break ;; 2) MODE=mail; break ;; 3) MODE=list; break ;; 4) MODE=remove; break ;; esac
  done
fi

if [[ ${MODE} == list ]]; then
  run_manage codes list
  exit 0
fi
if [[ ${MODE} == devices ]]; then
  run_manage devices list
  exit 0
fi
if [[ ${MODE} == remove ]]; then
  # Removing a device deletes its session and revokes its code: it is logged out and
  # cannot log in again with that code (give it a new one if needed).
  echo
  run_manage devices list | sed 's/^/  /'
  if ((${#DEVICE_IDS[@]} == 0)); then
    echo
    read -r -p "  Device number(s) to remove (space-separated, or all; empty = cancel): " reply || die "No input."
    for id in ${reply}; do
      [[ ${id} =~ ^([0-9]+|all)$ ]] || die "Not a device number: ${id}"
      DEVICE_IDS+=("${id}")
    done
    ((${#DEVICE_IDS[@]})) || { echo "  Nothing done."; exit 0; }
  fi
  echo
  yesno "Log out device(s) ${DEVICE_IDS[*]} for good?" y || { echo "  Nothing done."; exit 0; }
  if run_manage devices remove "${DEVICE_IDS[@]}"; then ok "Done. The device(s) will see the login screen."
  else die "Some devices were not found (see the list above)."; fi
  exit 0
fi
if [[ ${MODE} == revoke ]]; then
  run_manage codes revoke "${REVOKE}" && ok "Code ${REVOKE} revoked (its device is logged out)."
  exit 0
fi

# Site address used in the one-tap link: --url, else the one saved for mails, else this server.
# shellcheck disable=SC1090
SAVED_URL="$( [[ -f ${MAIL_CONF} ]] && . "${MAIL_CONF}"; printf '%s' "${MAIL_SITE_URL:-}")"
SITE_URL=${URL_OPT:-${SAVED_URL:-${DEFAULT_URL}}}
[[ ${SITE_URL} == */ ]] || SITE_URL="${SITE_URL}/"

# ------------------------------ code right now -------------------------------
if [[ ${MODE} == now ]]; then
  if [[ -z ${LABEL} && ${ASSUME_YES} != yes && -t 0 ]]; then
    read -r -p "  Note stored with the code (e.g. kitchen tablet, optional): " LABEL || true
    LABEL="$(printf '%s' "${LABEL}" | tr -d '\000-\037\177')"
  fi
  LABEL=${LABEL:-"on screen $(date +%F)"}
  for ((i = 1; i <= COUNT; i++)); do
    CODE="$(new_code "${LABEL}")"
    echo
    echo "  Access code   ${B}${CODE}${OFF}"
    echo "  One-tap link  ${SITE_URL}#code=${CODE}"
    if command -v qrencode >/dev/null; then
      qrencode -t ANSIUTF8 -m 2 "${SITE_URL}#code=${CODE}" | sed 's/^/  /'
    elif [[ ${i} -eq 1 ]]; then
      echo "  ${DIM}(sudo apt install qrencode to also get a QR code to scan with the device)${OFF}"
    fi
  done
  echo
  echo "  ${DIM}Single use: one code = one device (browser). Type it on the login screen, or open the link on the device.${OFF}"
  echo "  ${DIM}Cancel a code: sudo $0 --revoke XXXX-XXXX${OFF}"
  exit 0
fi

# ------------------------------ by email --------------------------------------
SENDMAIL="$(command -v sendmail || true)"
if [[ -z ${SENDMAIL} && -x /usr/sbin/sendmail ]]; then SENDMAIL=/usr/sbin/sendmail; fi
[[ -n ${SENDMAIL} || ${DRY_RUN} == yes ]] || die "sendmail not found: is Postfix installed? (sudo apt install postfix)"

# ------------------------------ sender settings ------------------------------
MAIL_FROM=""; MAIL_FROM_NAME="MyStock"; MAIL_REPLY_TO=""; MAIL_BCC=""; MAIL_LANG="fr"
MAIL_SITE_NAME="MyStock"; MAIL_SITE_URL="${DEFAULT_URL}"; MAIL_SIGNATURE=""
# shellcheck disable=SC1090
[[ -f ${MAIL_CONF} ]] && source "${MAIL_CONF}"
[[ -n ${URL_OPT} ]] && MAIL_SITE_URL=${SITE_URL}

setup_mail() {
  local host; host="${DOMAIN:-$(postconf -h myhostname 2>/dev/null || hostname -f)}"
  echo
  echo "  ${B}Sender settings${OFF} ${DIM}(saved in ${MAIL_CONF})${OFF}"
  echo "  ${DIM}Use an address of a domain this server may send for (SPF/DKIM), or mails may land in spam.${OFF}"
  echo "  ${DIM}Enter keeps the value in [brackets]; \"-\" clears it.${OFF}"
  ask MAIL_FROM "Sender address (From)" "${MAIL_FROM:-mystock@${host}}" valid_email
  ask MAIL_FROM_NAME "Sender name" "${MAIL_FROM_NAME}"
  ask MAIL_REPLY_TO "Reply-To address (empty = none)" "${MAIL_REPLY_TO}" "valid_email_or_empty"
  ask MAIL_BCC "Send yourself a copy (Bcc, empty = no)" "${MAIL_BCC}" "valid_email_or_empty"
  ask MAIL_LANG "Language of the mails (fr/en)" "${MAIL_LANG}" valid_lang
  ask MAIL_SITE_NAME "Name of the site in the mail" "${MAIL_SITE_NAME}"
  ask MAIL_SITE_URL "Address of the site" "${MAIL_SITE_URL}" valid_url
  ask MAIL_SIGNATURE "Signature (e.g. your name, empty = none)" "${MAIL_SIGNATURE}"
  [[ ${MAIL_SITE_URL} == */ ]] || MAIL_SITE_URL="${MAIL_SITE_URL}/"
  install -d -m 750 "${CONFIG_DIR}"
  {
    echo "# MyStock mail settings, written by deploy/access-code.sh on $(date -Is)"
    local v
    for v in MAIL_FROM MAIL_FROM_NAME MAIL_REPLY_TO MAIL_BCC MAIL_LANG MAIL_SITE_NAME MAIL_SITE_URL MAIL_SIGNATURE; do
      printf '%s=%q\n' "${v}" "${!v}"
    done
  } > "${MAIL_CONF}"
  chmod 600 "${MAIL_CONF}"
  ok "Saved ${MAIL_CONF}"
}
valid_email_or_empty() { [[ -z $1 ]] || valid_email "$1"; }
valid_lang() { [[ $1 =~ ^(fr|en)$ ]]; }
valid_url() { [[ $1 =~ ^https?://[^[:space:]\"\'\<\>]+$ ]]; }

if [[ ${SETUP} == yes || ! -f ${MAIL_CONF} ]]; then
  setup_mail
  [[ ${SETUP} == yes && -z ${TO} && -z ${TEST_TO} ]] && { yesno "Send a code now?" y || exit 0; }
fi
LANG_MAIL=${LANG_OPT:-${MAIL_LANG}}

# --------------------------------- the mail ----------------------------------
b64() { base64 -w 76; }
hdr() { printf '=?UTF-8?B?%s?=' "$(printf '%s' "$1" | base64 -w 0)"; }   # RFC 2047 (accents, safe)
html() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&#39;/g"; }

build_texts() {  # build_texts CODE NAME -> sets SUBJECT TEXT HTML
  local code=$1 name=$2
  local link="${MAIL_SITE_URL}#code=${code}"
  local hi site sig e_name e_site e_sig e_url
  if [[ ${LANG_MAIL} == fr ]]; then
    SUBJECT="Votre code d'accès ${MAIL_SITE_NAME}"
    hi="Bonjour${name:+ ${name}},"
  else
    SUBJECT="Your ${MAIL_SITE_NAME} access code"
    hi="Hello${name:+ ${name}},"
  fi
  site=${MAIL_SITE_NAME}; sig=${MAIL_SIGNATURE}
  if [[ ${LANG_MAIL} == fr ]]; then
    TEXT="${hi}

Voici votre code d'accès à ${site}, l'inventaire de la maison :

        ${code}

LE PLUS SIMPLE : ouvrez ce lien sur l'appareil à connecter (téléphone,
tablette, ordinateur), le code est saisi pour vous :

  ${link}

Ou ouvrez ${MAIL_SITE_URL} et tapez le code.

Ensuite :
  1. « Qui êtes-vous ? » : choisissez votre nom, ou créez-le.
  2. Si vous le souhaitez, protégez-le par un code PIN personnel
     (menu de votre profil) : vos objets privés restent à vous.

Bon à savoir :
  - Ce code ne sert qu'une fois, pour un seul appareil (navigateur).
    Pour un autre appareil, demandez un autre code.
  - Ne le partagez pas : il ouvre l'accès à l'inventaire.
  - L'appareil reste connecté tant qu'il sert (déconnecté après
    ${SESSION_DAYS} jours sans utilisation).
  - Astuce : ajoutez la page à l'écran d'accueil pour l'ouvrir comme une app.

Vous n'attendiez pas ce message ? Ignorez-le simplement.
${sig:+
${sig}}"
  else
    TEXT="${hi}

Here is your access code to ${site}, the home inventory:

        ${code}

EASIEST: open this link on the device to connect (phone, tablet,
computer), the code is typed for you:

  ${link}

Or open ${MAIL_SITE_URL} and type the code.

Then:
  1. \"Who are you?\": pick your name, or create it.
  2. If you like, protect it with a personal PIN (your profile menu):
     your private items stay yours.

Good to know:
  - This code works once, for a single device (browser).
    For another device, ask for another code.
  - Don't share it: it opens the inventory.
  - The device stays logged in while it is used (logged out after
    ${SESSION_DAYS} days without use).
  - Tip: add the page to your home screen to open it like an app.

Not expecting this message? Just ignore it.
${sig:+
${sig}}"
  fi

  e_name="$(printf '%s' "${hi}" | html)"; e_site="$(printf '%s' "${site}" | html)"
  e_sig="$(printf '%s' "${sig}" | html)"; e_url="$(printf '%s' "${MAIL_SITE_URL}" | html)"
  local e_link; e_link="$(printf '%s' "${link}" | html)"
  local t_intro t_btn t_or t_then t_s1 t_s2 t_good t_g1 t_g2 t_g3 t_g4 t_ignore
  if [[ ${LANG_MAIL} == fr ]]; then
    t_intro="Voici votre code d'accès à <b>${e_site}</b>, l'inventaire de la maison :"
    t_btn="Se connecter avec ce code"
    t_or="Ouvrez le bouton sur l'appareil à connecter : le code est saisi pour vous. Ou ouvrez <a href=\"${e_url}\" style=\"color:#264653\">${e_url}</a> et tapez le code."
    t_then="Ensuite"; t_s1="« Qui êtes-vous ? » : choisissez votre nom, ou créez-le."
    t_s2="Si vous le souhaitez, protégez-le par un code PIN personnel (menu de votre profil) : vos objets privés restent à vous."
    t_good="Bon à savoir"; t_g1="Ce code ne sert qu'<b>une fois</b>, pour <b>un seul appareil</b> (navigateur). Pour un autre appareil, demandez un autre code."
    t_g2="Ne le partagez pas : il ouvre l'accès à l'inventaire."
    t_g3="L'appareil reste connecté tant qu'il sert (déconnecté après ${SESSION_DAYS} jours sans utilisation)."
    t_g4="Astuce : ajoutez la page à l'écran d'accueil pour l'ouvrir comme une app."
    t_ignore="Vous n'attendiez pas ce message ? Ignorez-le simplement."
  else
    t_intro="Here is your access code to <b>${e_site}</b>, the home inventory:"
    t_btn="Log in with this code"
    t_or="Open the button on the device to connect: the code is typed for you. Or open <a href=\"${e_url}\" style=\"color:#264653\">${e_url}</a> and type the code."
    t_then="Then"; t_s1="&ldquo;Who are you?&rdquo;: pick your name, or create it."
    t_s2="If you like, protect it with a personal PIN (your profile menu): your private items stay yours."
    t_good="Good to know"; t_g1="This code works <b>once</b>, for <b>a single device</b> (browser). For another device, ask for another code."
    t_g2="Don't share it: it opens the inventory."
    t_g3="The device stays logged in while it is used (logged out after ${SESSION_DAYS} days without use)."
    t_g4="Tip: add the page to your home screen to open it like an app."
    t_ignore="Not expecting this message? Just ignore it."
  fi
  HTML="<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"></head>
<body style=\"margin:0;padding:0;background:#e3f1ef;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1b2f37\">
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#e3f1ef;padding:24px 12px\"><tr><td align=\"center\">
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden\">
<tr><td style=\"background:#264653;color:#ffffff;padding:20px 28px;font-size:20px;font-weight:700\">${e_site}</td></tr>
<tr><td style=\"padding:28px\">
<p style=\"margin:0 0 12px;font-size:16px\">${e_name}</p>
<p style=\"margin:0 0 20px;font-size:16px;line-height:1.5\">${t_intro}</p>
<p style=\"margin:0 0 24px;text-align:center\"><span style=\"display:inline-block;padding:14px 22px;border:3px solid #264653;border-radius:14px;font-family:Consolas,'SF Mono',monospace;font-size:30px;font-weight:800;letter-spacing:4px;color:#264653\">${code}</span></p>
<p style=\"margin:0 0 16px;text-align:center\"><a href=\"${e_link}\" style=\"display:inline-block;background:#E76F51;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 26px;border-radius:999px\">${t_btn}</a></p>
<p style=\"margin:0 0 24px;font-size:14px;line-height:1.5;color:#4a636b\">${t_or}</p>
<p style=\"margin:0 0 6px;font-weight:700\">${t_then}</p>
<ol style=\"margin:0 0 20px;padding-left:22px;line-height:1.5\"><li>${t_s1}</li><li>${t_s2}</li></ol>
<p style=\"margin:0 0 6px;font-weight:700\">${t_good}</p>
<ul style=\"margin:0 0 20px;padding-left:22px;line-height:1.5;font-size:14px\"><li>${t_g1}</li><li>${t_g2}</li><li>${t_g3}</li><li>${t_g4}</li></ul>
<p style=\"margin:0;font-size:13px;color:#4a636b\">${t_ignore}</p>
${e_sig:+<p style=\"margin:20px 0 0\">${e_sig}</p>}
</td></tr></table></td></tr></table></body></html>"
}

build_message() {  # build_message TO NAME -> prints the whole mail (uses SUBJECT TEXT HTML)
  local to=$1 name=$2 boundary="mystock-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  local domain=${MAIL_FROM#*@}
  printf 'From: %s <%s>\n' "$(hdr "${MAIL_FROM_NAME}")" "${MAIL_FROM}"
  if [[ -n ${name} ]]; then printf 'To: %s <%s>\n' "$(hdr "${name}")" "${to}"; else printf 'To: %s\n' "${to}"; fi
  [[ -n ${MAIL_BCC} ]] && printf 'Bcc: %s\n' "${MAIL_BCC}"
  [[ -n ${MAIL_REPLY_TO} ]] && printf 'Reply-To: %s\n' "${MAIL_REPLY_TO}"
  printf 'Subject: %s\n' "$(hdr "${SUBJECT}")"
  printf 'Date: %s\n' "$(LC_ALL=C date -R)"
  printf 'Message-ID: <%s.%s@%s>\n' "$(date +%s)" "$(head -c 8 /dev/urandom | od -An -tx1 | tr -d ' \n')" "${domain}"
  printf 'Auto-Submitted: auto-generated\nMIME-Version: 1.0\n'
  printf 'Content-Type: multipart/alternative; boundary="%s"\n\n' "${boundary}"
  printf -- '--%s\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: base64\n\n' "${boundary}"
  printf '%s\n' "${TEXT}" | b64
  printf -- '\n--%s\nContent-Type: text/html; charset=UTF-8\nContent-Transfer-Encoding: base64\n\n' "${boundary}"
  printf '%s\n' "${HTML}" | b64
  printf -- '\n--%s--\n' "${boundary}"
}

send() {  # send TO NAME -> builds and hands the mail to Postfix
  build_message "$1" "$2" | "${SENDMAIL}" -t -oi -f "${MAIL_FROM}"
}

delivery_hint() {
  echo "  ${DIM}Handed to Postfix. Delivery: sudo tail -n 20 /var/log/mail.log   (queue: mailq)${OFF}"
}

# ---------------------------------- test mail --------------------------------
if [[ -n ${TEST_TO} ]]; then
  build_texts "TEST-0000" ""
  SUBJECT="[TEST] ${SUBJECT}"
  send "${TEST_TO}" "" && ok "Sample mail sent to ${TEST_TO} (the code in it is not real)."
  delivery_hint
  exit 0
fi

# --------------------------------- recipient ---------------------------------
echo
echo "  ${B}Send a ${MAIL_SITE_NAME} access code by email${OFF} ${DIM}(from ${MAIL_FROM_NAME} <${MAIL_FROM}>)${OFF}"
[[ -n ${TO} ]] || ask TO "Recipient email" "" valid_email
[[ -n ${TO_NAME} ]] || { [[ ${ASSUME_YES} == yes ]] || ask TO_NAME "Recipient's name (for the greeting, optional)" ""; }
TO_NAME="$(printf '%s' "${TO_NAME}" | tr -d '\000-\037\177')"
LABEL=${LABEL:-"mail ${TO}${TO_NAME:+ (${TO_NAME})}"}

if [[ ${DRY_RUN} == yes ]]; then
  build_texts "ABCD-EFGH" "${TO_NAME}"
  echo; echo "${DIM}----- dry run: nothing created, nothing sent. Text version: -----${OFF}"
  echo "To: ${TO}"; echo "Subject: ${SUBJECT}"; echo; printf '%s\n' "${TEXT}"
  exit 0
fi

echo
echo "  To:      ${TO}${TO_NAME:+ (${TO_NAME})}"
echo "  From:    ${MAIL_FROM_NAME} <${MAIL_FROM}>${MAIL_BCC:+   (copy to ${MAIL_BCC})}"
echo "  Site:    ${MAIL_SITE_URL}   Language: ${LANG_MAIL}"
echo "  Label:   ${LABEL}"
yesno "Create a new access code and send it?" y || { echo "  Nothing done."; exit 0; }

CODE="$(new_code "${LABEL}")"
build_texts "${CODE}" "${TO_NAME}"
if send "${TO}" "${TO_NAME}"; then
  ok "Code ${B}${CODE}${OFF} sent to ${TO}"
  delivery_hint
  echo "  ${DIM}Revoke it if needed: sudo $0 --revoke ${CODE}${OFF}"
else
  run_manage codes revoke "${CODE}" >/dev/null 2>&1 || true
  die "Postfix refused the mail; the code ${CODE} was revoked. Check: sudo tail -n 20 /var/log/mail.log"
fi
