FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
WORKDIR /app
COPY dist/solution ./solution
COPY dist/web ./dist/web
COPY template/src/views ./template/src/views
COPY template/migrations ./template/migrations
ENV LONGLINK_ENV=production
USER 10001:10001
EXPOSE 8000
ENTRYPOINT ["/app/solution"]
