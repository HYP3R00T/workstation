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

adb install "$apk"
# The camera is only asked for to scan a code, and nothing in the app hears.
if adb shell dumpsys package io.github.hyp3r00t.workstation |
  grep -E 'android.permission.RECORD_AUDIO'; then
  echo "The app asks for the microphone."
  exit 1
fi
if adb shell dumpsys package io.github.hyp3r00t.workstation |
  grep -E 'android.permission.CAMERA: granted=true'; then
  echo "The app has the camera without having asked."
  exit 1
fi
adb shell cmd uimode night yes
adb logcat -c
# Maestro keeps its pictures and its log in a folder of its own.
result=0
maestro test "$here/flow.yaml" || result=$?
find ~/.maestro/tests \( -name '*.png' -o -name maestro.log \) -exec cp {} . \;
[ "$result" = 0 ] && exit
adb exec-out screencap -p > failed.png
{
  echo "== The app"
  adb logcat -d -s ReactNative:V ReactNativeJS:V AndroidRuntime:E unknown:W OkHttp:V
  echo "== The computer"
  cat computer.log
  echo "== On screen"
  adb shell uiautomator dump /sdcard/screen.xml
  adb exec-out cat /sdcard/screen.xml |
    grep -oE ' (text|content-desc|bounds)="[^"]+"' | tail -n 80
} | tee failed.log
exit 1
