#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p dist/release
cp ../LICENSE dist/LICENSE
for target in "$@"; do
    bun run build --target="bun-$target"
    archive="longlink-${target%-baseline}.tar.gz"
    tar -czf "dist/release/$archive" -C dist LICENSE longlink
    (cd dist/release && sha256sum "$archive" > "$archive.sha256")
done
