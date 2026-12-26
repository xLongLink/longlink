import * as fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { publish, publishSolution } from '../scripts/publish';

await vi.mock('node:fs/promises', async (original) => {
    const originalFs = await original<typeof import('node:fs/promises')>();
    return { ...originalFs, rename: vi.fn(originalFs.rename) };
});

let directory = '';
let source = '';
let destination = '';

async function prepareInstalledAssets(root: string) {
    await fs.mkdir(destination, { recursive: true });
    await fs.writeFile(path.join(destination, 'index.html'), 'Working build');
    await fs.mkdir(path.join(root, 'jsx'));
    await fs.writeFile(path.join(root, 'jsx', 'frontend.d.ts'), 'Working declarations');
    await fs.writeFile(path.join(root, 'jsx', 'components.json'), 'Working registry');
}

async function stageAssets() {
    await fs.mkdir(path.join(source, 'web'));
    await fs.rename(path.join(source, 'index.html'), path.join(source, 'web', 'index.html'));
    await fs.mkdir(path.join(source, 'jsx'));
    await fs.writeFile(path.join(source, 'jsx', 'frontend.d.ts'), 'New declarations');
    await fs.writeFile(path.join(source, 'jsx', 'components.json'), 'New registry');
}

it.each(['success', 'staging', 'promotion'])('publishes matching SDK assets and declarations: %s', async (outcome) => {
    // Arrange
    const root = path.dirname(destination);
    await prepareInstalledAssets(root);

    await stageAssets();

    await fs.mkdir(path.join(root, 'sample'));
    await fs.writeFile(path.join(root, 'sample', 'main.ts'), 'Project template');
    if (outcome === 'staging') await fs.rm(source, { recursive: true });
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    const failure = new Error('Promotion failed');

    await vi.mocked(fs.rename).withImplementation(
        async (from, to) => {
            if (outcome === 'promotion' && to === root && path.basename(String(from)) === 'next') throw failure;
            await actual.rename(from, to);
        },
        async () => {
            // Act
            const publication = publishSolution(source, root);

            // Assert
            if (outcome === 'success') {
                await publication;
            } else if (outcome === 'staging') {
                await expect(publication).rejects.toMatchObject({ code: 'ENOENT' });
            } else {
                await expect(publication).rejects.toBe(failure);
            }
            expect(await fs.readFile(path.join(destination, 'index.html'), 'utf8')).toBe(
                outcome === 'success' ? 'New build' : 'Working build'
            );
            expect(await fs.readFile(path.join(root, 'jsx', 'frontend.d.ts'), 'utf8')).toBe(
                outcome === 'success' ? 'New declarations' : 'Working declarations'
            );
            expect(await fs.readFile(path.join(root, 'jsx', 'components.json'), 'utf8')).toBe(
                outcome === 'success' ? 'New registry' : 'Working registry'
            );
            expect(await fs.readFile(path.join(root, 'sample', 'main.ts'), 'utf8')).toBe('Project template');
        }
    );
});

beforeEach(async () => {
    const cache = path.resolve('node_modules/.cache');
    await fs.mkdir(cache, { recursive: true });
    directory = await fs.mkdtemp(path.join(cache, 'publish-test-'));
    source = path.join(directory, 'client');
    destination = path.join(directory, 'package', 'web');
    await fs.mkdir(source);
    await fs.writeFile(path.join(source, 'index.html'), 'New build');
});

afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
});

it.each([false, true])('publishes a complete build with an existing destination=%s', async (existing) => {
    // Arrange
    if (existing) {
        await fs.mkdir(destination, { recursive: true });
        await fs.writeFile(path.join(destination, 'obsolete.js'), 'Old build');
    }

    // Act
    await publish(source, destination);

    // Assert
    expect(await fs.readFile(path.join(destination, 'index.html'), 'utf8')).toBe('New build');
    expect(await fs.readdir(destination)).toEqual(['index.html']);
    expect(await fs.readdir(path.dirname(destination))).toEqual(['web']);
});

it.each(['staging', 'promotion', 'rollback'])('preserves the previous build after a %s failure', async (stage) => {
    // Arrange
    await fs.mkdir(destination, { recursive: true });
    await fs.writeFile(path.join(destination, 'index.html'), 'Working build');
    const actual = await vi.importActual<typeof fs>('node:fs/promises');
    const failure = new Error('Filesystem unavailable');

    await vi.mocked(fs.rename).withImplementation(
        async (from, to) => {
            if (
                (stage === 'staging' && from === source) ||
                (stage !== 'staging' && path.basename(String(from)) === 'next') ||
                (stage === 'rollback' && path.basename(String(from)) === 'previous')
            )
                throw failure;
            await actual.rename(from, to);
        },
        async () => {
            // Act
            const result = publish(source, destination);

            // Assert
            if (stage === 'rollback') {
                await expect(result).rejects.toThrow('Asset publication and rollback failed');
                const parent = path.dirname(destination);
                const [backup] = await fs.readdir(parent);
                expect(await fs.readFile(path.join(parent, backup, 'previous', 'index.html'), 'utf8')).toBe(
                    'Working build'
                );
            } else {
                await expect(result).rejects.toBe(failure);
                expect(await fs.readFile(path.join(destination, 'index.html'), 'utf8')).toBe('Working build');
                expect(await fs.readdir(path.dirname(destination))).toEqual(['web']);
            }
        }
    );
});
