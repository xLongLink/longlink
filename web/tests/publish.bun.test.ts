import * as fs from 'node:fs/promises';
import path from 'node:path';

import { publish } from '@web/scripts/publish';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

await vi.mock('node:fs/promises', async (original) => {
    const originalFs = await original<typeof import('node:fs/promises')>();
    return { ...originalFs, rename: vi.fn(originalFs.rename) };
});

let directory = '';
let source = '';
let destination = '';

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
