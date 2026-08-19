#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$HOME/viegrand-edge-guardian"
UNIT_SOURCE="$(dirname "$0")/viegrand-edge-guardian.service"

test -f "$APP_DIR/main.py"
test -f "$APP_DIR/requirements.txt"

if [ ! -x "$APP_DIR/.venv/bin/python" ]; then
  python3 -m venv "$APP_DIR/.venv"
fi
"$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/requirements.txt"

sudo install -m 0644 "$UNIT_SOURCE" /etc/systemd/system/viegrand-edge-guardian.service
sudo systemctl daemon-reload
sudo systemctl enable --now viegrand-edge-guardian.service
sudo systemctl status viegrand-edge-guardian.service --no-pager
