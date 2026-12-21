#!/usr/bin/env bash
set -euo pipefail

archive=$(realpath "$1")
workspace=$(mktemp -d)
cleanup() {
    if [[ -n ${server:-} ]]; then kill -- "-$server" 2>/dev/null || true; fi
    rm -rf "$workspace"
}
trap cleanup EXIT

cd "$workspace"
mkdir cli
cd cli
bun add "longlink@file:$archive"
bun run longlink init ../orders --ci github
cd ../orders
test -s AGENTS.md
test "$(jq -r .dependencies.longlink package.json)" = "$(jq -r .version ../cli/node_modules/longlink/package.json)"
bun add "longlink@file:$archive"
test -s node_modules/longlink/dist/jsx/frontend.d.ts
test -s node_modules/longlink/dist/jsx/components.json
bun run typecheck
bun test
bun run generate
bun run migrate
test -s .github/workflows/solution.yml
bun run build --compile-only
dist/solution environments | jq -e 'any(.name == "PROJECT_LIMIT" and .required == false)'
LONGLINK_ENV=development dist/solution permissions | jq -e '.endpoints | any(.path == "/api/projects")'

echo 'PROJECT_LIMIT=1' > .env
PORT=18007 setsid bun run dev >dev.log 2>&1 &
server=$!
url=http://127.0.0.1:18007
if ! curl --retry 20 --retry-connrefused --retry-delay 1 -fs "$url/ready" | jq -e '.ok'; then
    cat dev.log
    exit 1
fi
curl -fsS "$url/views.json" | jq -e '.tabs | any(.route == "/projects")'
curl -fsS "$url/views/runtime.js" -o runtime.js
test -s runtime.js
curl -fsS "$url/api/projects" -H 'Content-Type: application/json' -d '{"name":"Launch"}' | jq -e '.name == "Launch"'
curl -fsS "$url/api/projects" -H 'Content-Type: application/json' -d '{"name":"Next"}' | jq -e '.name == "Next"'
curl -fsS "$url/api/projects" | jq -e 'length == 1 and .[0].name == "Launch"'
