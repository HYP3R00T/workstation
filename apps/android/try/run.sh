#!/usr/bin/env bash
# Tries the app in the emulator that runs, against a Core of its own. Usage: run.sh <apk> <folder for the pictures>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
apk=$(realpath "$1")
mkdir -p "$2"
cd "$2"

node "$here/computer.mjs" > computer.log 2>&1 &
computer=$!
trap 'kill "$computer"' EXIT
for _ in $(seq 60); do
  grep -q '^ready$' computer.log && break
  sleep 1
done
grep -q '^ready$' computer.log || { cat computer.log; exit 1; }

adb reverse tcp:7431 tcp:7431
adb install "$apk"
adb shell cmd uimode night yes
adb logcat -c
maestro test "$here/flow.yaml" || {
  adb logcat -d -s ReactNative:V ReactNativeJS:V AndroidRuntime:E > app.log
  adb exec-out screencap -p > failed.png
  exit 1
}
