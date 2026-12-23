#!/usr/bin/env bash
# Runs Core or the web UI of this folder, restarting on file changes: `server.sh core` or `server.sh web`. This is for
# development, with a machine folder, data and ports of its own. Until Workstation is installed, this folder is the only
# Workstation there is, and runs on the usual ones.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -e "$HOME/.workstation/app/current" ]]; then
  export WORKSTATION_HOME="$HOME/.workstation-dev" WORKSTATION_CORE_PORT=7432 WORKSTATION_WEB_PORT=5174
fi
exec pnpm --filter "@workstation/${1:?core or web}" dev
