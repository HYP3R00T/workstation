#!/usr/bin/env bash
# Runs a command on the Workstation the owner uses, in its live copy; the first start or update makes that copy.
set -euo pipefail
cd "$(dirname "$0")/.."
live="${WORKSTATION_HOME:-$HOME/.workstation}-live"
if [ ! -e "$live/current" ]; then
  case "${1:-}" in
  start) node apps/core/src/cli/update.ts ;;
  update) exec node apps/core/src/cli/update.ts "${@:2}" ;;
  *) exec node apps/core/src/cli/live.ts "$@" ;;
  esac
fi
exec "$live/workstation" "$@"
