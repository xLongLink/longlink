# Contributing to LongLink

The LongLink Platform owns authentication, authorization, orchestration, storage, and routing for Solutions.

The web package owns native TypeScript Platform pages and the isolated JSX Solution View runtime used by both Platform and SDK bundles.

The Bun SDK provides the Solution runtime, Drizzle migrations, image build tools, and JSX declarations. The API sends signed user profiles with authenticated requests. Each Solution stores the latest profiles in its own `users` table.

<br />

## Theme

Use the application theme primitives rather than custom color or spacing values. Edit the owned CSS imported by `web/src/index.css`; the normal web build includes those styles without a separate theme-generation step:

```text
background  # Page background color
primary     # Default text color
accent      # Interactive and emphasized content color
muted       # Secondary content color
radius      # none | small | medium | large
```

## Images

```xml
<style>
  Minimalist monochrome technical sketch matching the reference. Thin white pencil lines, slightly rough and grainy, with imperfect hand-drawn contours, sparse construction lines, and very light hatching. Simple geometric forms, strong silhouettes, lots of negative space. Fully transparent background. No color, text, gradients, shadows, photorealism, or dense detail.
</style>
```

## Release

```bash
git fetch origin main
git tag vX.Y.Z origin/main
git push origin vX.Y.Z
```
