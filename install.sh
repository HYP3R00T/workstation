#!/bin/sh
# Installs Workstation: the command `workstation`, Core and the desktop app, for this user alone and without a password.
#
#   curl -fsSL https://raw.githubusercontent.com/HYP3R00T/workstation/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/HYP3R00T/workstation/main/install.sh | sh -s -- --dev
#
# What it does, and the choices: docs/designs/installing.md. A rehearsal gives WORKSTATION_FROM, where a release's files
# are, and WORKSTATION_WANT, its version, and WORKSTATION_SYSTEM, a folder in place of /proc/sys.
set -eu

REPOSITORY=HYP3R00T/workstation

say() { printf '%s\n' "$*"; }
stop() {
  printf '%s\n' "$*" >&2
  exit 1
}

usage() {
  say "Installs Workstation for this user."
  say ""
  say "  --dev          the newest dev version, and each new one from then on"
  say "  --web          turn the browser version on as well"
  say "  --no-desktop   leave the desktop app out"
  say "  --no-start     do not start it yet"
}

# The newest stable version, or with --dev the newest of all. Nothing when there is none.
newest() {
  if [ "$dev" = yes ]; then
    curl -fsSL "https://api.github.com/repos/$REPOSITORY/releases?per_page=1" |
      sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' | head -n 1
  else
    at=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPOSITORY/releases/latest" 2>/dev/null) || return 0
    case $at in */tag/v*) say "${at##*/tag/v}" ;; esac
  fi
}

# Whether Ubuntu's rules keep user namespaces from programs, which both bubblewrap and the desktop app need.
is_restricted() {
  [ "$(cat "${WORKSTATION_SYSTEM:-/proc/sys}/kernel/apparmor_restrict_unprivileged_userns" 2>/dev/null)" = 1 ]
}

# Bubblewrap keeps agents away from the owner's keys and sign-ins, so without it nothing is installed. This tries it as
# Core does (safety/fence/try.ts), and says the same (packages/protocol, fence-help.ts).
needs_fence() {
  command -v bwrap >/dev/null ||
    stop "Bubblewrap is missing. It keeps agents away from your keys and sign-ins. Install the package bubblewrap, then run this again."
  said=$(bwrap --bind / / --dev /dev --tmpfs /tmp -- true 2>&1) && return 0
  is_restricted || stop "Your system blocks bubblewrap, which keeps agents away from your keys and sign-ins. It does not start here: $said"
  stop "Your system blocks bubblewrap, which keeps agents away from your keys and sign-ins. To allow it, run this, and then the installer again:

  sudo apt install apparmor-profiles
  sudo ln -sf /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/
  sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict"
}

# All of it is read before any of it runs: a download that is cut off then does nothing.
main() {
  dev=no
  web=no
  desktop=yes
  start=yes
  for choice in "$@"; do
    case $choice in
      --dev) dev=yes ;;
      --web) web=yes ;;
      --no-desktop) desktop=no ;;
      --no-start) start=no ;;
      --help | -h)
        usage
        exit 0
        ;;
      *)
        usage >&2
        stop "There is no $choice."
        ;;
    esac
  done

  [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] ||
    stop "Workstation runs on Linux on x86-64 for now, and this is $(uname -s) on $(uname -m)."
  [ "$(id -u)" != 0 ] || stop "Run this as yourself, not as root: Workstation is installed for one user."
  for program in curl tar sha256sum; do
    command -v "$program" >/dev/null || stop "This needs $program. Install it, then run this again."
  done
  needs_fence
  if [ -e "${WORKSTATION_HOME:-$HOME/.workstation}/app/current" ]; then
    say "Workstation is installed already. For the newest version: workstation update"
    exit 0
  fi

  version=${WORKSTATION_WANT:-$(newest)}
  if [ -z "$version" ]; then
    [ "$dev" = yes ] && stop "There is no version to install yet, or GitHub could not be reached."
    stop "There is no stable version yet, or GitHub could not be reached. For the newest dev version, add --dev."
  fi
  case $version in *[!0-9a-z.-]*) stop "GitHub named no proper version: $version" ;; esac
  from=${WORKSTATION_FROM:-https://github.com/$REPOSITORY/releases/download/v$version}
  file=workstation-$version-linux-x64.tar.gz

  # Not in /tmp, which can be small and is everybody's.
  cache=${XDG_CACHE_HOME:-$HOME/.cache}
  mkdir -p "$cache"
  work=$(mktemp -d "$cache/workstation-install-XXXXXX")
  trap 'rm -rf "${work:?}"' EXIT
  trap 'exit 1' HUP INT TERM

  say "Workstation is an early alpha: it changes often, and things will break. Do not depend on it yet."
  say "Downloading Workstation $version…"
  curl -fL --progress-bar -o "$work/$file" "$from/$file" || stop "The download did not come. Nothing was installed."
  curl -fsSL -o "$work/SHA256SUMS" "$from/SHA256SUMS" || stop "The checksums did not come. Nothing was installed."
  (cd "$work" && grep "  $file\$" SHA256SUMS | sha256sum --check --strict --status -) ||
    stop "The download is not the file that was published. Nothing was installed."
  mkdir "$work/package"
  tar -xzf "$work/$file" -C "$work/package" --strip-components=1 --no-same-owner --no-same-permissions

  case $("$work/package/bin/node" --version 2>&1) in
    *libatomic.so.1*) stop "The library libatomic is missing. Install the package libatomic1 (Ubuntu, Debian) or libatomic (Fedora), then run this again. Nothing was installed." ;;
  esac

  set -- install
  [ "$dev" = no ] || set -- "$@" --dev
  [ "$web" = no ] || set -- "$@" --web
  [ "$desktop" = no ] || set -- "$@" --desktop
  [ "$start" = yes ] || set -- "$@" --no-start
  say "Installing…"
  "$work/package/bin/workstation" "$@" </dev/null

  say ""
  if [ "$desktop" = yes ] && is_restricted; then
    profile=${WORKSTATION_HOME:-$HOME/.workstation}/app/desktop/current/resources/apparmor-profile
    say "Your system lets the desktop app open only after you allow it. Run this first:"
    say ""
    say "  sudo cp '$profile' /etc/apparmor.d/workstation-desktop"
    say "  sudo apparmor_parser -r /etc/apparmor.d/workstation-desktop"
    say ""
  fi
  [ "$desktop" = no ] || say "Open Workstation from your applications, or with: workstation desktop open"
  say "What it can do from here: workstation help"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) say "To use the command, add ~/.local/bin to your PATH and open a new terminal." ;;
  esac
}

main "$@"
