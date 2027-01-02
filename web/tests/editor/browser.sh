#!/usr/bin/env bash
set -euo pipefail
fixture=$(mktemp -d)
export XDG_STATE_HOME="$fixture/state"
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
read -r WEB_TEST_PORT API_TEST_PORT SECOND_TEST_PORT < <(bun -e '
    const servers = ["WEB_TEST_PORT", "API_TEST_PORT", "SECOND_TEST_PORT"].map(key =>
        Bun.serve({ hostname: "127.0.0.1", port: Number(Bun.env[key] || 0), fetch: () => new Response() })
    );
    console.log(...servers.map(server => server.port));
    for (const server of servers) server.stop(true);
')
export WEB_TEST_PORT API_TEST_PORT SECOND_TEST_PORT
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
args=()
if [[ ${WEB_BENCH:-} == 1 ]]; then
    args=(-t 'workspace startup')
fi
(cd web && VSWORK_BROWSER_FIXTURE="$project" bun test --timeout 90000 "${args[@]}" ./tests/editor/browser/scenarios.test.ts)
if [[ ${WEB_BENCH:-} == 1 ]]; then exit 0; fi
test "$(git -C "$second" log -1 --format=%s)" = 'Browser commit'
test "$(git -C "$second" show HEAD:example.txt)" = 'second fixture'
