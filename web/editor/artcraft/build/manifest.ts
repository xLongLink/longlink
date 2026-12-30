/* SPDX-License-Identifier: MIT */

type Release = { version: string; sha256: string };

const manifest = Bun.TOML.parse(await Bun.file(`${import.meta.dir}/../Cargo.toml`).text()) as {
    package: { metadata: { upstream: Record<string, Release> } };
};

export const engines = manifest.package.metadata.upstream;
