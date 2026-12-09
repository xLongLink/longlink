.PHONY: install apt check format build test up image down clear api mcp stripe tunnel web sdk seed main

# Keep user-installed development tools available across separate make invocations.
export PATH := $(HOME)/.vite-plus/bin:$(HOME)/.local/bin:$(PATH)

# Install host requirements (make, docker, k3d, helm, kubectl, uv, vp) on Ubuntu.
apt:
	sudo apt-get update
	sudo apt-get install -y apt-transport-https ca-certificates curl gnupg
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
	@if ! command -v vp >/dev/null 2>&1; then bash -o pipefail -c 'curl -fsSL https://vite.plus | VP_HOME="$$HOME/.vite-plus" VP_NODE_MANAGER=yes bash'; fi
	@command -v vp >/dev/null || { echo "ERROR: Vite+ was not installed on PATH" >&2; exit 1; }
	@if ! id -nG | grep -qw docker; then \
		printf '\nTo use Docker without sudo (grants root-level access), run:\n  sudo usermod -aG docker "$$USER"\nThen log out and back in before running make up.\n'; \
	fi

# Install all development dependencies.
install:
	@umask 077; cp --update=none api/.env.sample api/.env
	cd api && uv sync --locked --extra dev
	cd sdk && uv sync --locked --group dev
	cd web && vp install --frozen-lockfile


# Reset local main to origin and remove branches absent from origin.
main:
	git fetch origin --prune
	git switch main
	git reset --hard origin/main
	@for branch in $$(git for-each-ref --format='%(refname:short)' refs/heads); do \
		if [ "$$branch" != main ] && ! git show-ref --verify --quiet "refs/remotes/origin/$$branch"; then git branch -D -- "$$branch"; fi; \
	done


# Run lint, type, and contract checks.
check:
	cd api && uv run --locked ruff check .
	cd api && uv run --locked ruff check --config pyproject.toml ../ext/build.py
	cd api && uv run --locked --extra dev ty check
	cd api && uv run --locked --extra dev ty check ../ext/build.py
	cd sdk && uv run --locked ruff check .
	cd sdk && uv run --locked --group dev ty check
	cd web && vp run check
	cd web && vp run check:platform-api
	cd web && vp run typecheck


# Format Python imports, web code, repository documentation, and plain YAML.
format:
	cd api && uv run --locked ruff check --select I --fix .
	cd api && uv run --locked ruff check --config pyproject.toml --select I --fix ../ext/build.py
	cd sdk && uv run --locked ruff check --select I --fix .
	cd web && vp check --fix --no-fmt
	cd web && vp fmt --write . $$(git -C .. ls-files '*.md' '*.yml' '*.yaml' ':!k8s/chart/templates/**' ':!k8s/chart/charts/**/templates/**' | sed "s#^#$$(cd .. && pwd)/#")


# Typecheck and build both web bundle modes.
build:
	cd web && vp run build


# Build required bundles and run all test suites.
test:
	cd web && vp run build:views
	cd web && vp exec react-router build --mode api --logLevel warn
	cd web && vp exec react-router build --mode sdk --logLevel warn
	cd web && vp run typecheck:views
	cd api && uv run --locked --extra dev pytest --cov=main --cov=src --cov-report=term-missing
	cd sdk && uv run --locked --group dev pytest --cov --cov-report=term-missing
	cd web && vp test run


# Create or reapply local resources in dependency order.
up: SHELL := /bin/bash
up:
	# Fail fast when storage.localhost does not resolve to loopback for the k3d port mapping.
	@getent ahosts storage.localhost | awk '$$1 !~ /^(127\..*|::1)$$/ {print "storage.localhost must resolve to loopback." > "/dev/stderr"; exit 1} END {if (NR == 0) {print "storage.localhost does not resolve." > "/dev/stderr"; exit 1}}'

	# Start supporting services and install the shared compute infrastructure.
	docker compose -f dev/compose.yml up --detach --wait mail
	@k3d cluster list compute >/dev/null 2>&1 || k3d cluster create --config dev/cluster.yaml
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


# Build and push the local sample, preserving an existing development project.
# Keep sample preparation explicit in image and sdk so each workflow remains standalone.
image:
	cd web && vp run build:sdk:bundle --logLevel warn
	@if [ ! -d sdk/dev ]; then \
		cd sdk && uv run --locked longlink init --folder dev --name sample && \
		printf '\n\n[tool.uv.sources]\nlonglink = { path = "..", editable = true }\n' >> dev/pyproject.toml; \
	fi
	cd sdk && uv run --locked python ../dev/scripts/image.py


# Stop local services and remove generated cluster, API, and sample Solution state.
down:
	@if k3d cluster list compute >/dev/null 2>&1; then k3d cluster delete compute; fi
	@k3d registry delete longlink-registry >/dev/null 2>&1 || :
	docker compose -f dev/compose.yml down --remove-orphans
	rm -f api/dev.db dev/kubeconfig.yaml
	# Remove the local sample, including any edits; make seed or make sdk recreates it.
	rm -rf sdk/dev
	# Reap volumes orphaned by removed containers and superseded image layers.
	@docker volume ls -qf dangling=true | xargs -r docker volume rm
	docker image prune -f


# Reset local development state without changing tracked files or unrelated Docker resources.
clear:
	@if k3d cluster list compute >/dev/null 2>&1; then k3d cluster delete compute; fi
	@if k3d registry list longlink-registry >/dev/null 2>&1; then k3d registry delete longlink-registry; fi
	docker compose -f dev/compose.yml down --volumes --remove-orphans
	# Delete all ignored files, including environments, databases, dependencies, and local secrets.
	git clean -fdX


# Prepare and run the local LongLink Platform API server.
api:
	@umask 077; cp --update=none api/.env.sample api/.env
	cd api && uv run --locked alembic upgrade head
	cd api && uv run --locked uvicorn main:app --host 127.0.0.1 --port 8000 --reload


mcp:
	npx @modelcontextprotocol/inspector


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


# Run the Vite web app with fresh dependency and route caches.
web:
	cd web && vp install --frozen-lockfile
	rm -rf -- web/.react-router web/node_modules/.vite-api web/node_modules/.vite-temp
	cd web && vp run --no-cache dev --force


# Recreate and run the local sample Solution from the current scaffold.
sdk:
	cd web && vp run build:sdk:bundle --logLevel warn
	# Remove only the generated sample, including its database, storage, and local edits.
	rm -rf -- sdk/dev
	cd sdk && uv run --locked longlink init --folder dev --name sample
	printf '\n\n[tool.uv.sources]\nlonglink = { path = "..", editable = true }\n' >> sdk/dev/pyproject.toml
	cd sdk/dev && uv run longlink dev


# Recreate the local sample files, deployed Solution, database, and attachments after the Platform API starts.
seed:
	# Remove the generated sample, including any local edits, before rebuilding it.
	rm -rf sdk/dev
	$(MAKE) image
	@umask 077; cp --update=none api/.env.sample api/.env
	cd api && uv run --locked python ../dev/scripts/seed.py
