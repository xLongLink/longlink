#!/usr/bin/env bash
set -euo pipefail

fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
export RELEASE=$PWD/ide/dist/release
installer=$PWD/web/editor/dist/install.sh

cat > "$fixture/curl" <<'SH'
#!/bin/sh
set -eu
name=${4##*/}
cp "$RELEASE/$name" "$6"
case "${CORRUPT:-}:$name" in
    yes:*.tar.gz) echo corrupt >> "$6" ;;
esac
SH
chmod +x "$fixture/curl"

HOME="$fixture" PATH="$fixture:$PATH" sh < "$installer"
binary=$fixture/.local/bin/longlink-ide
"$binary" --help
if CORRUPT=yes HOME="$fixture" PATH="$fixture:$PATH" sh < "$installer"; then
    echo 'Installer accepted a corrupt download.' >&2
    exit 1
fi
IDE_BIN="$binary" bash web/editor/tests/browser.sh
