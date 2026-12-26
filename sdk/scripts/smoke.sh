#!/usr/bin/env bash
set -euo pipefail

archive=$(realpath "$1")
sdk=$(realpath "$(dirname "$0")/..")
workspace=$(mktemp -d)
image=
cleanup() {
    if [[ -n ${server:-} ]]; then kill -- "-$server" 2>/dev/null || true; fi
    if [[ -n ${image:-} ]]; then docker image rm "$image" >/dev/null 2>&1 || true; fi
    rm -rf "$workspace"
}
trap cleanup EXIT

cd "$workspace"
tar -xzf "$archive" package/dist/sample package/package.json
bun create "$workspace/package/dist/sample" orders --no-git --no-install
cd orders
test -s AGENTS.md
test -s bunfig.toml
test -s .gitignore
test "$(jq -r .dependencies.longlink package.json)" = "$(jq -r .version ../package/package.json)"
bun add "longlink@file:$archive"
test -s node_modules/longlink/dist/jsx/frontend.d.ts
test -s node_modules/longlink/dist/jsx/components.json
bun run typecheck
bun test
bun run generate
bun run migrate
test -s .github/workflows/solution.yml
test -s .gitlab-ci.yml
if [[ ${TEST_POSTGRES:-0} == 1 ]]; then
    image="longlink-smoke:$(basename "$workspace")"
    bun run build --image "$image"
    docker image inspect --format '{{index .Config.Labels "dev.longlink.environments"}}' "$image" |
        jq -e 'any(.name == "PROJECT_LIMIT" and .required == false)'
    (cd "$sdk" && SOLUTION_IMAGE="$image" bun test ./tests/projects.test.ts)
else
    bun run build --compile-only
fi
dist/solution environments | jq -e 'any(.name == "PROJECT_LIMIT" and .required == false)'
LONGLINK_ENV=development dist/solution permissions | jq -e '.endpoints | any(.path == "/api/projects")'

echo 'PROJECT_LIMIT=1' > .env
: >dev.log
env -u PORT setsid bun run dev >>dev.log 2>&1 &
server=$!
for attempt in {1..20}; do
    url=$(sed -nE 's|^Solution: (http://127\.0\.0\.1:[1-9][0-9]*)$|\1|p' dev.log)
    if [[ -n "$url" ]] || ! kill -0 "$server" 2>/dev/null; then break; fi
    sleep 1
done
if [[ -z "$url" ]] || ! curl -fs "$url/ready" | jq -e '.ok'; then
    cat dev.log
    exit 1
fi
curl -fsS "$url/views.json" | jq -e '.tabs | any(.route == "/projects")'
curl -fsS "$url/views/runtime.js" -o runtime.js
test -s runtime.js
curl -fsS "$url/api/projects" -H 'Content-Type: application/json' -d '{"name":"Launch"}' | jq -e '.name == "Launch"'
curl -fsS "$url/api/projects" -H 'Content-Type: application/json' -d '{"name":"Next"}' | jq -e '.name == "Next"'
curl -fsS "$url/api/projects" | jq -e 'length == 1 and .[0].name == "Launch"'
