# Building

Package your Solution as a container image. Run the build on Linux x64 with Docker.

```bash
image=ghcr.io/my-team/orders:v1.2.0
bun run build --image "$image"
docker login ghcr.io
docker push "$image"
docker tag "$image" ghcr.io/my-team/orders:latest
docker push ghcr.io/my-team/orders:latest
```

## Metadata

Set the version in `package.json` or pass `--version 1.2.0` when building.
The default image tag is `longlink-solution:local`. Use `bun run build --compile-only` to produce only `dist/solution`.

| Metadata           | Image label                          |
| ------------------ | ------------------------------------ |
| version            | org.opencontainers.image.version     |
| description        | org.opencontainers.image.description |
| longlink.banner    | dev.longlink.banner                  |
| Route permissions  | dev.longlink.permissions             |
| Environment schema | dev.longlink.environments            |

## GitHub Actions

The project's workflow in `.github/workflows/solution.yml` runs the type check, the tests, and the image build for pull requests and pushes to `main`.

To publish, tag a commit on the default branch in the form `v1.2.0` and push the tag.

```bash
git tag v1.2.0
git push origin v1.2.0
```

The workflow builds the image with version `1.2.0` and pushes it to `ghcr.io/<owner>/<repository>` as `v1.2.0` and `latest`. The image name is lowercase.
