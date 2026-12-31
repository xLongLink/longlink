FROM oven/bun:1.5.0-distroless@sha256:68cb4fac8a13b70a8f4921ef471fef7978959debf5b7381210665a873b354df2
WORKDIR /app
COPY solution.json ./solution.json
COPY dist/solution.js ./solution.js
COPY src/views ./src/views
COPY src/assets ./src/assets
COPY migrations ./migrations
ENV LONGLINK_ENV=production
USER 10001:10001
EXPOSE 8000
ENTRYPOINT ["/usr/local/bin/bun", "--no-env-file", "--no-install", "/app/solution.js"]
