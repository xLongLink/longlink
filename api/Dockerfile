FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS web-builder

WORKDIR /repo/web
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --chown=bun:bun web/editor/package.json web/editor/bun.lock web/editor/bunfig.toml ./editor/
RUN bun install --cwd editor --frozen-lockfile
COPY --chown=bun:bun web/package.json web/bun.lock ./
COPY --chown=bun:bun web/patches/ ./patches/
RUN bun install --frozen-lockfile
COPY --chown=bun:bun web/ ./
COPY --chown=bun:bun LICENSE.editor /repo/LICENSE.editor
COPY --chown=bun:bun ide/install.sh /repo/ide/install.sh
COPY --chown=bun:bun sdk/jsx/ /repo/sdk/jsx/
RUN bun run --bun tsc
ARG VERSION=v0.0.0
ENV VERSION=${VERSION}
ARG SITE_URL=https://www.longlink.dev
RUN bun run build:api

FROM ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv

FROM python:3.14.11-slim@sha256:6d1ef73b35eb9aa9e2e268517bc82e2e8ec7a74dbac397b46c70b020331084d0 AS runtime

LABEL org.opencontainers.image.title="longlink-api"
LABEL org.opencontainers.image.description="LongLink backend API"
LABEL org.opencontainers.image.source="https://github.com/xLongLink/longlink"

WORKDIR /app
ENV PATH="/app/.venv/bin:${PATH}"
ENV HOME="/tmp"
ENV PYTHONDONTWRITEBYTECODE="1"

# Refresh certificate trust and runtime libraries, then remove unused system utilities.
RUN /usr/local/bin/python -m pip uninstall --yes pip \
    && apt-get update \
    && apt-get install --yes --no-install-recommends \
        ca-certificates libc6 libc-bin libssl3t64 libzstd1 login.defs openssl openssl-provider-legacy passwd zlib1g \
    && apt-get remove --yes --no-auto-remove --allow-remove-essential \
        libblkid1 liblastlog2-2 libmount1 libsmartcols1 mount ncurses-bin util-linux \
    && rm -rf /var/lib/apt/lists/*

COPY api/pyproject.toml api/uv.lock /app/
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
    --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project \
    && groupadd --system --gid 10001 longlink \
    && useradd --system --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin longlink
COPY api/ /app/
COPY --chown=10001:10001 --from=web-builder /repo/api/src/.static/web /app/src/.static/web

# Embedded Compute chart packaged by the release workflows.
ARG COMPUTE_ARCHIVE
COPY ${COMPUTE_ARCHIVE} /app/compute/

EXPOSE 8000

USER 10001:10001

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
