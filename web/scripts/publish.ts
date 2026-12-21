import path from 'node:path';
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';

/** Publishes matching SDK declarations and browser assets while retaining other packaged templates. */
export async function publishSolution(source: string, destination: string): Promise<void> {
    await mkdir(destination, { recursive: true });
    const directory = await mkdtemp(path.join(path.dirname(destination), '.static-'));
    const web = path.join(destination, 'web');
    const jsx = path.join(destination, 'jsx');

    try {
        await cp(destination, directory, { recursive: true, filter: (file) => file !== web && file !== jsx });
        await cp(source, directory, { recursive: true });
        await publish(directory, destination);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

/** Retains the previous build until staged assets can replace it. */
export async function publish(source: string, destination: string): Promise<void> {
    const parent = path.dirname(destination);
    await mkdir(parent, { recursive: true });
    const directory = await mkdtemp(path.join(parent, '.publish-'));
    const next = path.join(directory, 'next');
    const previous = path.join(directory, 'previous');
    let retainBackup = false;

    try {
        await rename(source, next);
        let replaced = false;

        try {
            await rename(destination, previous);
            replaced = true;
        } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
        }

        try {
            await rename(next, destination);
        } catch (error) {
            if (replaced) {
                try {
                    await rename(previous, destination);
                } catch (rollbackError) {
                    retainBackup = true;
                    throw new AggregateError(
                        [error, rollbackError],
                        `Asset publication and rollback failed; previous build retained at ${previous}`,
                        { cause: rollbackError }
                    );
                }
            }
            throw error;
        }
    } finally {
        if (!retainBackup) await rm(directory, { recursive: true, force: true });
    }
}
