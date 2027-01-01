/* SPDX-License-Identifier: MIT */

import { $ } from 'bun';

import { engines } from '@web/editor/artcraft/build/manifest.ts';

const root = `${import.meta.dir}/..`;
const { wordcraft, ...editors } = engines;

function source(id: string, pin: typeof wordcraft, archive = id) {
    return `ADD --checksum=sha256:${pin.sha256} https://codeload.github.com/storytold/${id}/tar.gz/refs/tags/v${pin.version} /tmp/${archive}.tar.gz`;
}

function editor(id: string) {
    return `COPY editors/${id}/ /patches/${id}/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \\
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh ${id}`;
}

const template = await Bun.file(`${import.meta.dir}/Dockerfile.in`).text();
const dockerfile = template
    .replace('{{wordcraftVersion}}', wordcraft.version)
    .replace('{{wordcraftSource}}', source('wordcraft', wordcraft, 'source'))
    .replace(
        '{{editorSources}}',
        Object.entries(editors)
            .map(([id, pin]) => source(id, pin))
            .join('\n')
    )
    .replace('{{editors}}', Object.keys(editors).map(editor).join('\n'));

await $`docker buildx build -f - --output type=local,dest=dist ${Bun.argv.slice(2)} . < ${Buffer.from(dockerfile)}`.cwd(
    root
);
