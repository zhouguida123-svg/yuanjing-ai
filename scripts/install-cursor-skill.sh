#!/usr/bin/env bash
# Install this Skill folder into Cursor's personal skills directory:
#   ~/.cursor/skills/yuanjing-ai
# Keep the source folder by default.
# Set YUANJING_SKILL_CLEAN_SOURCE=1 only for a temporary unzip folder under
# the current user's Temp or Downloads directory.
set -euo pipefail
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
PACKAGE_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
if [[ ! -f "$PACKAGE_ROOT/SKILL.md" ]]; then
  echo "SKILL.md not found next to scripts/. Run this from the unzipped Skill package." >&2
  exit 1
fi
SKILLS_ROOT="${HOME}/.cursor/skills"
DEST="${SKILLS_ROOT}/yuanjing-ai"
CLEAN_SOURCE="${YUANJING_SKILL_CLEAN_SOURCE:-0}"
mkdir -p "$SKILLS_ROOT"

if [[ "$PACKAGE_ROOT" == "$DEST" ]]; then
  echo "Already installed at: $DEST"
  echo "Open a new Cursor Agent chat, then paste the pairing prompt from the Developer Center."
  exit 0
fi

rm -rf "$DEST"
cp -R "$PACKAGE_ROOT" "$DEST"
if [[ ! -f "$DEST/SKILL.md" ]]; then
  echo "Install failed: SKILL.md missing at $DEST" >&2
  exit 1
fi

if [[ "$CLEAN_SOURCE" == "1" ]]; then
  TEMP_ROOT="$(CDPATH= cd -- "${TMPDIR:-/tmp}" && pwd)"
  DOWNLOADS_ROOT="${HOME}/Downloads"
  case "${PACKAGE_ROOT}/" in
    "${TEMP_ROOT}/"*|"${DOWNLOADS_ROOT}/"*) ;;
    *)
      echo "Refusing to remove Skill source outside the current user Temp/Downloads directory." >&2
      exit 1
      ;;
  esac
  cd "$SKILLS_ROOT"
  rm -rf "$PACKAGE_ROOT"
  echo "Installed Yuanjing Skill to: $DEST"
  echo "Removed temporary unzip folder: $PACKAGE_ROOT"
else
  echo "Installed Yuanjing Skill to: $DEST"
  echo "Kept source folder (default): $PACKAGE_ROOT"
fi
echo "Open a new Cursor Agent chat, then paste the pairing prompt from the Developer Center."
