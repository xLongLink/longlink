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
export WEB_TEST_PORT=${WEB_TEST_PORT:-18741}
export API_TEST_PORT=${API_TEST_PORT:-18747}
export SECOND_TEST_PORT=${SECOND_TEST_PORT:-18748}
export WEB_ORIGIN="http://127.0.0.1:$WEB_TEST_PORT"
server=${IDE_BIN:-ide/dist/longlink-ide}
PORT=$API_TEST_PORT "$server" "$project" &
first=$!
PORT=$SECOND_TEST_PORT VSWORK_TOKEN="${VSWORK_TOKEN}-second" "$server" "$second" &
other=$!
trap 'kill "$first" "$other" 2>/dev/null || true; rm -rf "$fixture"' EXIT
curl -fsS --retry 5 --retry-connrefused "http://127.0.0.1:$SECOND_TEST_PORT/v1/health"
curl -fsS --retry 5 --retry-connrefused "http://127.0.0.1:$API_TEST_PORT/v1/health"
kill -0 "$first" "$other"
VSWORK_BROWSER_FIXTURE="$project" bun test --timeout 90000 ./web/editor/tests/browser/scenarios.test.ts
test "$(git -C "$second" log -1 --format=%s)" = 'Browser commit'
test "$(git -C "$second" show HEAD:example.txt)" = 'second fixture'
