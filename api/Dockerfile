FROM ghcr.io/voidzero-dev/vite-plus:1.10.0@sha256:957b6ca9cd859e902b1f7ad41fc280dfeb9b7756f7c994fc7e75474cfa7c69bc AS web-builder

WORKDIR /repo/web
COPY --chown=vp:vp web/package.json web/bun.lock ./
COPY --chown=vp:vp web/patches/ ./patches/
RUN vp install --frozen-lockfile
COPY --chown=vp:vp web/ ./
COPY --chown=vp:vp sdk/ /repo/sdk/
ARG VERSION=v0.0.0
ENV VERSION=${VERSION}
ARG VITE_SITE_URL=https://www.longlink.dev
ENV VITE_SITE_URL=${VITE_SITE_URL}
RUN vp run build:api

FROM python:3.14.10-slim@sha256:f57c4c23b985d95deea5bc5249e2f9c8a512b4cc9d5d3fd31900cbd2f5f0a604 AS runtime

ARG VERSION=v0.0.0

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
        ca-certificates libc6 libc-bin libssl3t64 libzstd1 openssl openssl-provider-legacy zlib1g \
    && apt-get remove --yes --no-auto-remove --allow-remove-essential \
        libblkid1 liblastlog2-2 libmount1 libsmartcols1 mount ncurses-bin util-linux \
    && rm -rf /var/lib/apt/lists/*

COPY api/pyproject.toml api/uv.lock /app/
COPY sdk/pyproject.toml sdk/README.md sdk/LICENSE /sdk/
RUN --mount=from=ghcr.io/astral-sh/uv:0.13.4@sha256:9f130421e930bfbdc563c00740466603f8723158e90297d07957c2294640262b,source=/uv,target=/usr/local/bin/uv \
    --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-editable --no-install-local --no-install-project \
    && groupadd --system --gid 10001 longlink \
    && useradd --system --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin longlink
COPY sdk/ /sdk/
RUN --mount=from=ghcr.io/astral-sh/uv:0.13.4@sha256:9f130421e930bfbdc563c00740466603f8723158e90297d07957c2294640262b,source=/uv,target=/usr/local/bin/uv \
    --mount=type=cache,target=/root/.cache/uv SETUPTOOLS_SCM_PRETEND_VERSION_FOR_LONGLINK=${VERSION} uv sync --frozen --no-dev --no-editable --no-install-project
COPY api/ /app/
COPY --chown=10001:10001 --from=web-builder /repo/api/src/.static/web /app/src/.static/web

# Embedded Compute chart packaged by the release workflows.
ARG COMPUTE_ARCHIVE
COPY ${COMPUTE_ARCHIVE} /app/compute/

EXPOSE 8000

USER 10001:10001

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
