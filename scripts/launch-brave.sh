#!/usr/bin/env bash
# Start HomeScreen fullscreen in Brave (Linux, Raspberry Pi, macOS).
#
#   ./scripts/launch-brave.sh           kiosk mode: no browser UI at all
#   ./scripts/launch-brave.sh --setup   same Brave profile, normal window,
#                                       to change Shields/filter settings
#
# Set HOMESCREEN_URL to use a hosted copy instead of the local server, e.g.
#   HOMESCREEN_URL=https://you.github.io/homescreen/ ./scripts/launch-brave.sh
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${HOMESCREEN_PORT:-8787}"
URL="${HOMESCREEN_URL:-http://localhost:$PORT/}"
# A dedicated Brave profile, so kiosk mode works even if Brave is already open
# and your normal browsing profile stays untouched.
PROFILE="${HOMESCREEN_PROFILE:-$HOME/.config/homescreen-brave}"

find_brave() {
  for b in brave-browser brave brave-browser-stable; do
    command -v "$b" >/dev/null 2>&1 && { echo "$b"; return; }
  done
  local mac="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
  [ -x "$mac" ] && { echo "$mac"; return; }
  command -v flatpak >/dev/null 2>&1 && flatpak info com.brave.Browser >/dev/null 2>&1 \
    && { echo "flatpak run com.brave.Browser"; return; }
  echo "Brave not found. Install it from https://brave.com/linux/ or set BRAVE=/path/to/brave" >&2
  exit 1
}
BRAVE="${BRAVE:-$(find_brave)}"

# Start the local server unless a hosted URL was given or one is already running.
if [ -z "${HOMESCREEN_URL:-}" ] && ! curl -fsS "$URL" >/dev/null 2>&1; then
  python3 "$DIR/scripts/serve.py" "$PORT" &
  SERVER_PID=$!
  trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
  for _ in $(seq 1 30); do curl -fsS "$URL" >/dev/null 2>&1 && break; sleep 0.1; done
fi

FLAGS=(
  --user-data-dir="$PROFILE"
  --no-first-run
  --no-default-browser-check
  --autoplay-policy=no-user-gesture-required
  --disable-session-crashed-bubble
)
# Wayland (Raspberry Pi OS Bookworm and newer, most modern desktops).
[ -n "${WAYLAND_DISPLAY:-}" ] && FLAGS+=(--ozone-platform=wayland)

if [ "${1:-}" = "--setup" ]; then
  # Normal window: configure Shields, filter lists and the home page here.
  $BRAVE "${FLAGS[@]}" "$URL" "brave://settings/shields" "brave://settings/shields/filters"
else
  $BRAVE "${FLAGS[@]}" --kiosk "$URL"
fi
