#!/bin/sh
set -eu

install_ide() {
    case "$(uname -s)" in
        Linux) os=linux ;;
        Darwin) os=darwin ;;
        *) echo 'LongLink IDE supports Linux and macOS.' >&2; exit 1 ;;
    esac
    case "$(uname -m)" in
        x86_64|amd64) arch=x64 ;;
        arm64|aarch64) arch=arm64 ;;
        *) echo 'LongLink IDE requires x64 or ARM64.' >&2; exit 1 ;;
    esac

    bin="$HOME/.local/bin"
    mkdir -p "$bin"
    tmp=$(mktemp -d "$bin/.longlink-ide.XXXXXXXX")
    trap 'rm -rf "$tmp"' EXIT
    cd "$tmp"
    release=https://github.com/xLongLink/longlink/releases/latest/download
    archive="longlink-ide-$os-$arch.tar.gz"
    curl -fsSL --proto '=https' "$release/$archive.sha256" -o "$archive.sha256"
    curl -fsSL --proto '=https' "$release/$archive" -o "$archive"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum -c "$archive.sha256"
    else
        shasum -a 256 -c "$archive.sha256"
    fi
    tar -xzf "$archive" longlink-ide
    chmod 755 longlink-ide
    mv -f longlink-ide "$bin/longlink-ide"
    echo "Installed $bin/longlink-ide"
    echo 'Run this in a trusted project directory:'
    echo '  ~/.local/bin/longlink-ide .'
    echo 'Open https://longlink.dev/editor and paste the session token into Connect to Server.'
    if ! command -v rg >/dev/null 2>&1; then
        echo 'Install ripgrep (rg) to enable workspace search.'
    fi
}

install_ide
