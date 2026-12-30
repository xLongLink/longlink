#!/usr/bin/env bash
set -euo pipefail
fixture=$(mktemp -d)
project=$fixture/first/project
second=$fixture/second/project
mkdir -p "$project" "$second"
echo 'browser fixture' > "$project/example.txt"
git -C "$second" init -q -b main
git -C "$second" config user.name Tester
git -C "$second" config user.email test@example.com
echo 'original' > "$second/example.txt"
git -C "$second" add example.txt
git -C "$second" commit -qm Original
echo 'second fixture' > "$second/example.txt"

export VSWORK_TOKEN=$(openssl rand -hex 32)
export WEB_ORIGIN="http://127.0.0.1:${WEB_TEST_PORT:-5173}"
server=(bun ide/dist/server.js)
if [[ -n ${IDE_BIN:-} ]]; then server=("$IDE_BIN"); fi
PORT=${API_TEST_PORT:-8787} "${server[@]}" "$project" &
first=$!
PORT=8788 VSWORK_TOKEN="${VSWORK_TOKEN}-second" "${server[@]}" "$second" &
other=$!
trap 'kill "$first" "$other" 2>/dev/null || true; rm -rf "$fixture"' EXIT
curl -fsS --retry 5 --retry-connrefused http://127.0.0.1:8788/v1/health
curl -fsS --retry 5 --retry-connrefused "http://127.0.0.1:${API_TEST_PORT:-8787}/v1/health"
VSWORK_BROWSER_FIXTURE="$project" bun web/editor/tests/browser.ts
test "$(git -C "$second" log -1 --format=%s)" = 'Browser commit'
test "$(git -C "$second" show HEAD:example.txt)" = 'second fixture'
