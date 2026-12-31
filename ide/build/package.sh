#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist/release
if (( $# == 0 )); then set -- linux-x64 linux-arm64 darwin-x64 darwin-arm64; fi
for platform in "$@"; do
    target="bun-$platform"
    if [[ $platform == linux-x64 ]]; then target+=-baseline; fi
    bun build src/server.ts --compile --target="$target" --no-compile-autoload-dotenv \
        --no-compile-autoload-bunfig --outfile dist/longlink-ide
    archive="longlink-ide-$platform.tar.gz"
    tar -czf "dist/release/$archive" LICENSE -C dist longlink-ide
    (cd dist/release && sha256sum "$archive" > "$archive.sha256")
done
rm dist/longlink-ide
