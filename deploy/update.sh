#!/usr/bin/env bash
# =============================================================================
#  MyStock updater: pulls the latest code from the Git repository and deploys
#  it with install.sh --update. The database and images are NOT touched
#  (they live in the data folder, e.g. /var/lib/mystock); a backup is made first.
#
#  Usage (from anywhere, as the user who cloned the repo or with sudo):
#    ./deploy/update.sh            check, show what changed, ask, update
#    ./deploy/update.sh -y         no questions (for cron/automation)
#    ./deploy/update.sh --check    only tell whether an update is available
#                                  (exit code 0 = up to date, 10 = update available)
#    ./deploy/update.sh --force    redeploy even if nothing changed
#    ./deploy/update.sh --name X   instance name (default: mystock)
#    ./deploy/update.sh --branch B switch the clone to branch B of the remote,
#                                  then update (e.g. --branch test to try the
#                                  test branch, --branch main to come back)
# =============================================================================
set -Eeuo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="mystock"
ASSUME_YES=no; CHECK_ONLY=no; FORCE=no; WANT_BRANCH=""

if [[ -t 1 ]]; then
  B=$'\e[1m'; DIM=$'\e[2m'; BLUE=$'\e[1;34m'; GREEN=$'\e[1;32m'; YELLOW=$'\e[1;33m'; RED=$'\e[1;31m'; OFF=$'\e[0m'
else
  B=""; DIM=""; BLUE=""; GREEN=""; YELLOW=""; RED=""; OFF=""
fi
info() { echo "${BLUE}==>${OFF} $*"; }
ok()   { echo "${GREEN} ✓${OFF} $*"; }
warn() { echo "${YELLOW} !${OFF} $*"; }
die()  { echo "${RED} ✗ $*${OFF}" >&2; exit 1; }
trap 'echo "${RED}Failed at line ${LINENO}: ${BASH_COMMAND}${OFF}" >&2' ERR

yesno() {  # yesno "Question" y|n
  local def=${2:-n} reply hint="y/N"
  [[ ${def} == y ]] && hint="Y/n"
  if [[ ${ASSUME_YES} == yes ]]; then [[ ${def} == y ]]; return; fi
  while true; do
    read -r -p "  $1 [${hint}] " reply || die "No input. Use -y for unattended runs."
    case "${reply:-${def}}" in [Yy]|[Yy][Ee][Ss]) return 0 ;; [Nn]|[Nn][Oo]) return 1 ;; esac
  done
}

while (($#)); do
  case $1 in
    -y|--yes) ASSUME_YES=yes ;;
    --check) CHECK_ONLY=yes ;;
    --force) FORCE=yes ;;
    --name) APP_NAME=${2:-}; [[ ${APP_NAME} =~ ^[a-z][a-z0-9-]{1,30}$ ]] || die "--name needs a valid name"; shift ;;
    -b|--branch) WANT_BRANCH=${2:-}; [[ -n ${WANT_BRANCH} && ${WANT_BRANCH} != -* ]] || die "--branch needs a branch name"; shift ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
  shift
done

command -v git >/dev/null || die "git is not installed (sudo apt install git)."

# Git always runs as the owner of the clone, even under sudo, so that no
# root-owned files end up in the repository.
OWNER="$(stat -c %U "${REPO_DIR}")"
g() {
  if [[ "$(id -un)" == "${OWNER}" ]]; then
    git -C "${REPO_DIR}" "$@"
  else
    sudo -u "${OWNER}" -H git -C "${REPO_DIR}" "$@"
  fi
}
as_root() { if [[ ${EUID} -eq 0 ]]; then "$@"; else sudo "$@"; fi; }

g rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "${REPO_DIR} is not a Git clone."
BRANCH="$(g rev-parse --abbrev-ref HEAD)"
[[ ${BRANCH} != HEAD ]] || die "Detached HEAD: check out a branch first (git checkout main)."
SWITCH=no
if [[ -n ${WANT_BRANCH} && ${WANT_BRANCH} != "${BRANCH}" ]]; then
  # Switching branch: compare with the remote branch we are moving to.
  g check-ref-format --branch "${WANT_BRANCH}" >/dev/null 2>&1 || die "Invalid branch name: ${WANT_BRANCH}"
  SWITCH=yes
  UPSTREAM="origin/${WANT_BRANCH}"
else
  UPSTREAM="$(g rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null)" \
    || die "Branch '${BRANCH}' has no remote branch (git branch -u origin/${BRANCH})."
fi

# Which commit is currently deployed? (written by install.sh)
INSTALL_DIR="/var/www/${APP_NAME}"
conf="/etc/${APP_NAME}/install.conf"
saved_dir="$( (cat "${conf}" 2>/dev/null || sudo -n cat "${conf}" 2>/dev/null || true) | sed -n 's/^INSTALL_DIR=//p' | tr -d "'\"")"
[[ -n ${saved_dir} ]] && INSTALL_DIR="${saved_dir}"
DEPLOYED="$(cat "${INSTALL_DIR}/.deployed-commit" 2>/dev/null || true)"

echo "${B}MyStock updater${OFF}  ${DIM}(${REPO_DIR}, branch ${BRANCH} → ${UPSTREAM})${OFF}"
info "Fetching from $(g remote get-url "${UPSTREAM%%/*}" 2>/dev/null || echo "${UPSTREAM%%/*}")"
g fetch --quiet --prune "${UPSTREAM%%/*}" || die "git fetch failed (network or credentials?)."
g rev-parse --verify -q "refs/remotes/${UPSTREAM}" >/dev/null \
  || die "There is no branch '${UPSTREAM#*/}' on ${UPSTREAM%%/*}. Branches: $(g branch -r --format='%(refname:lstrip=3)' | grep -v '^HEAD$' | tr '\n' ' ')"
[[ ${SWITCH} == yes ]] && warn "Switching branch: ${BRANCH} → ${WANT_BRANCH}"

LOCAL="$(g rev-parse HEAD)"
REMOTE="$(g rev-parse "refs/remotes/${UPSTREAM}")"
BASE="$(g merge-base HEAD "${REMOTE}" || true)"
short() { g rev-parse --short "$1"; }

echo "  Repository : $(short "${LOCAL}")  $(g log -1 --format='%s (%cr)' "${LOCAL}")"
echo "  Remote     : $(short "${REMOTE}")  $(g log -1 --format='%s (%cr)' "${REMOTE}")"
echo "  Deployed   : ${DEPLOYED:-unknown (deployed before version tracking, or not installed)}"

NEED_PULL=no
if [[ ${SWITCH} == yes ]]; then
  NEED_PULL=yes   # the switch itself; the branch's commits are shown below
elif [[ ${LOCAL} == "${REMOTE}" ]]; then
  :
elif [[ ${BASE} == "${LOCAL}" ]]; then
  NEED_PULL=yes
elif [[ ${BASE} == "${REMOTE}" ]]; then
  warn "Your clone has commits that are not on ${UPSTREAM}; nothing to pull."
else
  die "Your clone and ${UPSTREAM} have diverged. Resolve it manually (git status / git pull --rebase)."
fi

DEPLOYED_FULL=""
[[ -n ${DEPLOYED} ]] && DEPLOYED_FULL="$(g rev-parse --verify -q "${DEPLOYED}^{commit}" 2>/dev/null || true)"
TARGET=$([[ ${NEED_PULL} == yes ]] && echo "${REMOTE}" || echo "${LOCAL}")
NEED_DEPLOY=no
[[ ${DEPLOYED_FULL} != "${TARGET}" ]] && NEED_DEPLOY=yes
[[ ${FORCE} == yes ]] && NEED_DEPLOY=yes

if [[ ${NEED_PULL} == yes ]]; then
  echo
  if [[ ${SWITCH} == yes ]]; then
    echo "  ${B}Commits on ${WANT_BRANCH} that are not in the current code:${OFF}"
  else
    echo "  ${B}New commits:${OFF}"
  fi
  g log --format='    %C(yellow)%h%C(reset) %s %C(dim)(%an, %cr)%C(reset)' --color=always "HEAD..${REMOTE}"
  if [[ ${SWITCH} == yes ]] && [[ -n "$(g rev-list -1 "${REMOTE}..HEAD")" ]]; then
    echo "  ${B}Commits in the current code that ${WANT_BRANCH} does not have (they will no longer be deployed):${OFF}"
    g log --format='    %C(yellow)%h%C(reset) %s %C(dim)(%an, %cr)%C(reset)' --color=always "${REMOTE}..HEAD"
  fi
  echo
  g diff --stat --color=always "HEAD..${REMOTE}" | tail -n 15 | sed 's/^/  /'
elif [[ ${NEED_DEPLOY} == yes && ${FORCE} != yes ]]; then
  echo
  warn "The code in the repository is newer than what is deployed."
fi

if [[ ${CHECK_ONLY} == yes ]]; then
  if [[ ${NEED_PULL} == yes || ${NEED_DEPLOY} == yes ]]; then echo; warn "Update available."; exit 10; fi
  ok "Up to date."; exit 0
fi

if [[ ${NEED_PULL} == no && ${NEED_DEPLOY} == no ]]; then
  ok "Already up to date. (Use --force to redeploy anyway.)"
  exit 0
fi

# Local edits would block the pull: offer to set them aside.
if [[ ${NEED_PULL} == yes ]] && [[ -n "$(g status --porcelain --untracked-files=no)" ]]; then
  warn "You have local changes in the clone:"
  g status --short --untracked-files=no | sed 's/^/      /'
  [[ ${ASSUME_YES} == yes ]] && die "Local changes present. Commit, stash or discard them, then retry."
  yesno "Stash them (git stash) and continue? They can be restored with 'git stash pop'." n \
    || die "Aborted, nothing changed."
  g stash push -m "update.sh $(date -Is)" >/dev/null
  ok "Local changes stashed"
fi

echo
yesno "Update now? (database and images are kept, a backup is made first)" y || die "Aborted, nothing changed."

if [[ ${SWITCH} == yes ]]; then
  info "Switching to branch ${WANT_BRANCH}"
  if g show-ref --verify -q "refs/heads/${WANT_BRANCH}"; then
    g checkout --quiet "${WANT_BRANCH}"
    g branch --quiet -u "${UPSTREAM}" >/dev/null
  else
    g checkout --quiet -b "${WANT_BRANCH}" --track "${UPSTREAM}"
  fi
  ok "On branch ${WANT_BRANCH}"
fi

if [[ ${NEED_PULL} == yes ]]; then
  info "Pulling"
  g pull --ff-only --quiet || die "Could not fast-forward ${WANT_BRANCH:-${BRANCH}} to ${UPSTREAM} (local commits?). Resolve it manually (git status)."
  ok "Repository at $(short HEAD)"
fi

info "Deploying (install.sh --update)"
args=(--update --name "${APP_NAME}")
[[ ${ASSUME_YES} == yes ]] && args+=(-y)
# Run the freshly pulled install.sh, not the copy that was running before the pull.
as_root bash "${REPO_DIR}/deploy/install.sh" "${args[@]}"

echo
ok "MyStock updated to $(short HEAD) (branch $(g rev-parse --abbrev-ref HEAD)). Reload the page in the browser (Ctrl+Shift+R)."
