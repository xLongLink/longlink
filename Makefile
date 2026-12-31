.PHONY: install apt check format build test up image down clear api mcp stripe tunnel web web-deps sdk-deps sample sdk seed main editor ide editor-deps ide-deps contract test-contract test-ide test-editor test-browser test-artcraft

# Keep user-installed development tools available across separate make invocations.
export PATH := $(HOME)/.bun/bin:$(HOME)/.local/bin:$(PATH)
CONFIRM :=
RESET_SAMPLE :=
SAMPLE_IMAGE := localhost:15000/sample:latest

# Install host requirements (make, docker, k3d, helm, kubectl, uv, Bun) on Ubuntu.
apt:
	sudo apt-get update
	sudo apt-get install -y apt-transport-https ca-certificates curl gnupg unzip
	sudo install -m 0755 -d /etc/apt/keyrings
	curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo tee /etc/apt/keyrings/docker.asc > /dev/null
	sudo chmod a+r /etc/apt/keyrings/docker.asc
	@CODENAME=$$(. /etc/os-release && echo "$${UBUNTU_CODENAME:-$$VERSION_CODENAME}"); \
	ARCH=$$(dpkg --print-architecture); \
	printf "Types: deb\nURIs: https://download.docker.com/linux/ubuntu\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/docker.asc\n" "$$CODENAME" "$$ARCH" | sudo tee /etc/apt/sources.list.d/docker.sources > /dev/null
	curl -fsSL https://packages.buildkite.com/helm-linux/helm-debian/gpgkey -o $${TMPDIR:-/tmp}/helm.gpg
	@if [ "$$(gpg --show-keys --with-colons $${TMPDIR:-/tmp}/helm.gpg | awk -F: '$$1 == "fpr" {print $$10}' | head -n 1)" != "DDF78C3E6EBB2D2CC223C95C62BA89D07698DBC6" ]; then echo "ERROR: Unexpected Helm APT key ID" >&2; exit 1; fi
	cat $${TMPDIR:-/tmp}/helm.gpg | gpg --dearmor | sudo tee /usr/share/keyrings/helm.gpg > /dev/null
	echo "deb [signed-by=/usr/share/keyrings/helm.gpg] https://packages.buildkite.com/helm-linux/helm-debian/any/ any main" | sudo tee /etc/apt/sources.list.d/helm-stable-debian.list > /dev/null
	curl -fsSL https://pkgs.k8s.io/core:/stable:/v1.37/deb/Release.key | sudo gpg --dearmor -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
	sudo chmod 644 /etc/apt/keyrings/kubernetes-apt-keyring.gpg
	echo 'deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] https://pkgs.k8s.io/core:/stable:/v1.37/deb/ /' | sudo tee /etc/apt/sources.list.d/kubernetes.list > /dev/null
	sudo chmod 644 /etc/apt/sources.list.d/kubernetes.list
	sudo apt-get update
	sudo apt-get install -y make docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin helm kubectl
	@if ! command -v k3d >/dev/null 2>&1; then curl -s https://raw.githubusercontent.com/k3d-io/k3d/main/install.sh | bash; fi
	@if ! command -v uv >/dev/null 2>&1; then curl -LsSf https://astral.sh/uv/install.sh | sh; fi
	@if ! command -v bun >/dev/null 2>&1; then bash -o pipefail -c 'curl -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"'; fi
	@bun --version
	@if ! id -nG | grep -qw docker; then \
		printf '\nTo use Docker without sudo (grants root-level access), run:\n  sudo usermod -aG docker "$$USER"\nThen log out and back in before running make up.\n'; \
	fi

# Install all development dependencies.
install: api/.env web-deps sdk-deps editor-deps ide-deps
	cd api && uv sync --locked --extra dev

api/.env:
	@umask 077; cp --update=none api/.env.sample api/.env

web-deps:
	cd web && bun install --frozen-lockfile

editor-deps:
	bun install --cwd web/editor --frozen-lockfile

ide-deps:
	bun install --cwd ide --frozen-lockfile

editor: editor-deps
	bun run --cwd web/editor dev

ide: ide-deps
	WEB_ORIGIN="$${WEB_ORIGIN:-http://localhost:5173}" LIFECYCLE="$${LIFECYCLE:-managed}" bun ide/src/server.ts "$${WORKSPACE:-$(CURDIR)}"

contract: ide-deps editor-deps
	bun run --cwd ide contract
	cp ide/src/protocol.d.ts web/editor/src/protocol.d.ts
	bun web/editor/build/validators.ts

test-contract: contract
	git diff --exit-code -- ide/src/protocol.d.ts web/editor/src/protocol.d.ts web/editor/src/validators.js

test-ide: ide-deps
	bun run --cwd ide check
	bun run --cwd ide test
	bun run --cwd ide build

test-editor: editor-deps
	bun run --cwd web/editor check
	bun run --cwd web/editor test

test-browser: ide-deps editor-deps
	bun run --cwd ide build
	bun run --cwd web/editor build
	bash web/editor/tests/browser.sh

test-artcraft: editor-deps
	bun run --cwd web/editor artcraft:check
	bun run --cwd web/editor artcraft:lint
	bun run --cwd web/editor artcraft:test

sdk-deps:
	cd sdk && bun install --frozen-lockfile


# Update main without discarding local commits or edits.
main:
	@test -z "$$(git status --porcelain)" || { echo "Commit or stash local changes first." >&2; exit 1; }
	git fetch origin --prune
	git switch main
	git merge --ff-only origin/main


# Run lint, type, and contract checks.
check:
	bun run --cwd ide check
	bun run --cwd web/editor check
	cd api && uv run --locked ruff check .
	cd api && uv run --locked --extra dev ty check
	cd sdk && bun run check
	cd sdk && bun run typecheck
	cd web && bun run check
	cd web && bun run check:platform-api
	cd web && bun run typecheck


# Format Python imports, web code, repository documentation, and plain YAML.
format:
	cd api && uv run --locked ruff check --select I --fix .
	cd sdk && bun run format
	cd web && bun run format
	cd web && bun fmt $$(git -C .. ls-files '*.md' '*.mdx' '*.yml' '*.yaml' ':!web/**' ':!k8s/chart/templates/**' ':!k8s/chart/charts/**/templates/**' | sed 's#^#../#')


# Typecheck and build both web bundle modes.
build:
	bun run --cwd ide build
	cd web && bun run build


# Build required bundles and run all test suites.
test: build
	bun run --cwd ide test
	bun run --cwd web/editor test
	cd web && bun run typecheck:views
	cd api && uv run --locked --extra dev pytest --cov=main --cov=src --cov-report=term-missing
	cd sdk && bun test tests
	cd web && bun run test


# Create or reapply local resources in dependency order.
up: SHELL := /bin/bash
up:
	# Fail fast when storage.localhost does not resolve to loopback for the k3d port mapping.
	@getent ahosts storage.localhost | awk '$$1 !~ /^(127\..*|::1)$$/ {print "storage.localhost must resolve to loopback." > "/dev/stderr"; exit 1} END {if (NR == 0) {print "storage.localhost does not resolve." > "/dev/stderr"; exit 1}}'

	# Start supporting services and install the shared compute infrastructure.
	docker compose -f dev/compose.yml up --detach --wait mail
	@if k3d cluster list compute >/dev/null 2>&1; then k3d cluster start compute; else k3d cluster create --config dev/cluster.yaml; fi
	# Docker's resolver must reach public registries and the local image registry from the k3d node.
	@docker exec k3d-compute-server-0 nslookup gcr.io. >/dev/null 2>&1 && docker exec k3d-compute-server-0 nslookup longlink-registry. >/dev/null 2>&1 || { echo 'k3d node DNS cannot resolve public or local image registries. Check host/VPN DNS and the Docker network before deploying.' >&2; exit 1; }
	@umask 077; k3d kubeconfig get compute > dev/kubeconfig.yaml
	helm --kubeconfig dev/kubeconfig.yaml upgrade --install longlink-compute k8s/chart --namespace longlink-system --create-namespace --values dev/values.yaml --wait=legacy --timeout 15m

	# Wait for the storage backend to pass its readiness probe before checking through the proxies.
	kubectl --kubeconfig dev/kubeconfig.yaml wait --for=condition=Ready pod --selector=app.kubernetes.io/name=rustfs --namespace rustfs --timeout=10m
	kubectl --kubeconfig dev/kubeconfig.yaml rollout status deployment/longlink-storage --namespace rustfs --timeout=5m

	# Verify host TLS connectivity through the k3d port mappings.
	@set -euo pipefail; \
	certificates=$$(mktemp -d); \
	trap 'rm -rf -- "$$certificates"' EXIT; \
	kubectl --kubeconfig dev/kubeconfig.yaml --namespace knative-serving get secret longlink-gateway-tls --output jsonpath='{.data.tls\.crt}' | base64 --decode > "$$certificates/gateway.crt"; \
	kubectl --kubeconfig dev/kubeconfig.yaml --namespace rustfs get secret longlink-storage-tls --output jsonpath='{.data.tls\.crt}' | base64 --decode > "$$certificates/storage.crt"; \
	curl --fail --silent --show-error --retry 30 --retry-all-errors --retry-delay 2 --max-time 5 --cacert "$$certificates/gateway.crt" --header 'Host: internalkourier' https://127.0.0.1:8443/ready; \
	curl --fail --silent --show-error --retry 30 --retry-all-errors --retry-delay 2 --max-time 5 --cacert "$$certificates/storage.crt" --output /dev/null https://storage.localhost:9443/health/ready


# Prepare the same Bun sample for development and deployment.
sample: web-deps sdk-deps
	cd sdk && bun run frontend

image: sample
	cd sdk && bun run build --image "$(SAMPLE_IMAGE)"
	docker push "$(SAMPLE_IMAGE)"


# Stop local services without deleting their data.
down:
	@if k3d cluster list compute >/dev/null 2>&1; then k3d cluster stop compute; fi
	docker compose -f dev/compose.yml stop mail


# Reset local development state without changing tracked files or unrelated Docker resources.
clear:
	@test "$$CONFIRM" = 1 || { echo "Run make clear CONFIRM=1 to delete the local cluster, registry, mail and API database." >&2; exit 1; }
	@if k3d cluster list compute >/dev/null 2>&1; then k3d cluster delete compute; fi
	@if k3d registry list longlink-registry >/dev/null 2>&1; then k3d registry delete longlink-registry; fi
	docker compose -f dev/compose.yml rm --stop --force --volumes mail
	rm -f api/dev.db api/dev.db-wal api/dev.db-shm api/dev.db-journal dev/kubeconfig.yaml


# Prepare and run the local LongLink Platform API server.
api: api/.env
	cd api && uv run --locked alembic upgrade head
	cd api && DEV_SERVER=true uv run --locked uvicorn main:app --host 127.0.0.1 --port 8000 --reload


mcp:
	bunx --bun -p @modelcontextprotocol/inspector inspector


# Install the pinned Stripe CLI locally and forward card-registration webhooks.
stripe: dev/bin/stripe
	dev/bin/stripe listen --events checkout.session.completed --forward-to http://localhost:8000/api/v1/stripe/webhook

dev/bin/stripe:
	@set -eu; \
	[ "$$(uname -s)-$$(uname -m)" = "Linux-x86_64" ] || { echo "This local Stripe CLI installer requires Linux AMD64." >&2; exit 1; }; \
	download=$$(mktemp); \
	trap 'rm -f "$$download"' EXIT; \
	curl --fail --location --silent --show-error --output "$$download" https://github.com/stripe/stripe-cli/releases/download/v1.54.0/stripe_1.54.0_linux_x86_64.tar.gz; \
	printf '%s  %s\n' 7e8b0693b56b3690bf0bd5d50f1f8a96bd8b84ad4efd1f08c493220b191e074b "$$download" | sha256sum --check --status; \
	install -d dev/bin; \
	tar --extract --gzip --file "$$download" --directory dev/bin stripe; \
	chmod 0755 dev/bin/stripe


# Install cloudflared when missing and expose the running local API through a temporary HTTPS URL.
tunnel:
	@set -eu; \
	if ! command -v cloudflared >/dev/null 2>&1; then \
		[ "$$(uname -s)-$$(uname -m)" = "Linux-x86_64" ] || { echo "Install cloudflared manually on platforms other than Linux AMD64." >&2; exit 1; }; \
		download=$$(mktemp); \
		trap 'rm -f "$$download"' EXIT; \
		curl --fail --location --silent --show-error --output "$$download" https://github.com/cloudflare/cloudflared/releases/download/2026.10.0/cloudflared-linux-amd64; \
		printf '%s  %s\n' d33ff2d14475178d2012c2c56beba87389ac5ded27649519f198a7d3134a99db "$$download" | sha256sum --check --status; \
		install -D -m 0755 "$$download" "$(HOME)/.local/bin/cloudflared"; \
	fi
	@printf '%s\n' 'Temporary public API tunnel. Press Ctrl+C to stop.' 'For OAuth, set PUBLIC_URL in api/.env to the printed HTTPS URL and restart make api.'
	cloudflared tunnel --url http://127.0.0.1:8000 --no-autoupdate


# Run the web development server.
web: web-deps editor-deps
	cd web && bun run dev


sdk: sample
	cd sdk && bun run dev


seed: api/.env image
	cd api && SAMPLE_IMAGE="$(SAMPLE_IMAGE)" uv run --locked python ../dev/scripts/seed.py $(if $(filter 1,$(RESET_SAMPLE)),--reset-sample)
