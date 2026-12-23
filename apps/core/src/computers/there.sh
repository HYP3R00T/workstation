#!/usr/bin/env bash
# Runs one command on another computer of the owner's, over ssh: sends the files of the folder it is started in, runs
# the command there, and brings back the paths that were named. It is one program on this side, so what stops it here
# (Stop, a time limit, Core's end) closes the connection, and the other side then ends the command: see `main` below.
#
# there.sh <name> <user@host> <port or ""> <folder there> <mark of this run> <command> [path to bring back]...

# Nothing of this side's environment goes along: the owner's secrets are in it.
if [ -z "${THERE_CLEAN-}" ]; then
  exec env -i THERE_CLEAN=1 HOME="$HOME" PATH="$PATH" LANG="${LANG-C}" TMPDIR="${TMPDIR-/tmp}" \
    ${SSH_AUTH_SOCK:+SSH_AUTH_SOCK="$SSH_AUTH_SOCK"} bash "$0" "$@"
fi

set -uo pipefail
name=$1 host=$2 port=$3 folder=$4 run=$5 command=$6
shift 6

say() { printf '[%s] %s\n' "$name" "$1"; }

ssh=(ssh -T -a -x)
for option in BatchMode=yes StrictHostKeyChecking=yes UpdateHostKeys=no ConnectTimeout=15 \
  ServerAliveInterval=15 ServerAliveCountMax=4 ClearAllForwardings=yes Tunnel=no \
  ControlMaster=no ControlPath=none PermitLocalCommand=no RemoteCommand=none; do
  ssh+=(-o "$option")
done
[ -n "$port" ] && ssh+=(-p "$port")

# A folder of its own there for each folder here.
base=$(basename "$PWD" | tr -c 'A-Za-z0-9._\n-' '-')
place="$folder/$base-$(printf %s "$PWD" | cksum | cut -d' ' -f1)"

tmp=$(mktemp -d) || exit 1
trap 'rm -r -- "$tmp" 2>/dev/null' EXIT

# What git knows or would add, so what .gitignore names stays here; without git, all of it. Never .env files.
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git ls-files -z --cached --recurse-submodules
  git ls-files -z --others --exclude-standard
else
  find . -name .git -prune -o ! -type d -print0 | sed -z 's|^\./||'
fi | tr '\n\0' '\001\n' >"$tmp/all"
export LC_ALL=C
{
  grep -vE '(^|/)\.env(\.[^/]*)?$' "$tmp/all"
  grep -E '(^|/)\.env\.(example|sample|template)$' "$tmp/all"
} | sort -u >"$tmp/list"
kept=$(sort -u "$tmp/all" | comm -23 - "$tmp/list" | head -5 | paste -sd ' ' -)

rsync -lptz --force --ignore-missing-args --files-from="$tmp/list" -s \
  --rsync-path="mkdir -p '$place/files' && rsync" -e "${ssh[*]}" ./ "$host:$place/files/"
code=$?
# 24: a file went away meanwhile.
if [ $code -eq 0 ] || [ $code -eq 24 ]; then
  rsync -tz -s -e "${ssh[*]}" "$tmp/list" "$host:$place/sent.new"
  code=$?
fi
if [ $code -ne 0 ]; then
  say "The files could not be sent, so nothing ran."
  exit 125
fi
say "$(wc -l <"$tmp/list" | tr -d ' ') files are in $place/files${kept:+, without $kept}"

# The other side reads this as its script, and then a line every 15 seconds for as long as this side is there.
exec 4< <(
  exec 2>/dev/null
  printf 'place=%q run=%q command=%q\n' "$place" "$run" "$command"
  cat <<'THERE'
marked() {
  for one in /proc/[0-9]*; do
    [ -O "$one" ] && tr '\0' '\n' <"$one/environ" | grep -qx "WORKSTATION_RUN=$run" && echo "${one#/proc/}"
  done 2>/dev/null
}
# Ends the command with all it started: its group, and on Linux also what left the group.
end() {
  kill -TERM -- "-$job" $(marked) 2>/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30; do
    kill -0 -- "-$job" 2>/dev/null || [ -n "$(marked)" ] || return
    sleep 0.1
  done
  kill -KILL -- "-$job" $(marked) 2>/dev/null
}
main() {
  cd -- "$place/files" || exit 125
  here=$(pwd -P)
  # What is gone on the other side since the last time goes here too; what was built here stays.
  [ -f ../sent ] && LC_ALL=C comm -23 ../sent ../sent.new | while IFS= read -r gone; do
    # Not through a folder that is a link now.
    case $gone in */*) at=/${gone%/*} ;; *) at= ;; esac
    [ "$(cd -- "./$at" 2>/dev/null && pwd -P)" = "$here$at" ] && rm -f -- "$gone" 2>/dev/null
  done
  mv -f ../sent.new ../sent
  exec 3<&0 </dev/null
  set -m
  WORKSTATION_RUN=$run bash -lc "$command" 3<&- &
  job=$!
  {
    while read -r -t 90 _ <&3; do :; done
    end
  } >/dev/null 2>&1 &
  watch=$!
  disown "$watch"
  wait "$job" 2>/dev/null
  code=$?
  kill -KILL -- "-$watch" 2>/dev/null
  end
  exit "$code"
}
main
THERE
  while sleep 15; do echo; done
)
beat=$!
"${ssh[@]}" -- "$host" bash -s <&4
code=$?
exec 4<&-
kill "$beat" 2>/dev/null
if [ $code -eq 255 ]; then
  say "The connection ended. The command there is stopped if it was running."
  exit $code
fi

if [ $# -gt 0 ]; then
  from=()
  for path in "$@"; do from+=("$host:$place/files/./$path"); done
  # What was changed here since it was sent is newer than what the command started from.
  touch "$tmp/newer"
  for path in "$@"; do
    [ -e "$path" ] && find "./$path" ! -type d -newer "$tmp/list" -print
  done | sed 's|^\.||; s|//*|/|g' | sort -u >"$tmp/newer"
  sed 's|[][*?\\]|\\&|g' "$tmp/newer" >"$tmp/leave"
  [ -s "$tmp/newer" ] &&
    say "Left alone, as they changed here meanwhile: $(head -5 "$tmp/newer" | sed 's|^/||' | paste -sd ' ' -)"
  if rsync -rlptzR -s --safe-links --exclude=.git --exclude-from="$tmp/leave" -e "${ssh[*]}" "${from[@]}" ./; then
    say "Brought back: $*"
  else
    say "Not all of this could be brought back: $*"
    [ $code -eq 0 ] && code=1
  fi
fi
exit $code
