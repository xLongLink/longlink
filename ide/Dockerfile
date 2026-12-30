FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY src src
COPY protocol.json LICENSE ./
RUN bun run build

FROM oven/bun:1.5.0
RUN apt-get update && apt-get install -y --no-install-recommends git ripgrep && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/dist ./dist
USER bun
ENTRYPOINT ["bun", "dist/server.js"]
CMD ["/workspace"]
