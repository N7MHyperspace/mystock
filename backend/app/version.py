"""Application version: VERSION file + deployed Git commit (written by deploy/install.sh)."""
import subprocess
from pathlib import Path

from .config import BASE_DIR

ROOT = BASE_DIR.parent  # repository root in development, install folder on a server


def _read(path: Path) -> str:
    try:
        return path.read_text().strip()
    except OSError:
        return ""


def _git_commit() -> str:
    try:
        out = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"],
                             capture_output=True, text=True, timeout=3)
        return out.stdout.strip() if out.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


VERSION = _read(ROOT / "VERSION") or "dev"
BUILD = _read(ROOT / ".deployed-commit") or _git_commit() or "dev"
