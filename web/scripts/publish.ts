import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';

export async function publish(source: string, destination: string): Promise<void> {
    await mkdir(path.dirname(destination), { recursive: true });
    await replace(destination, (next) => rename(source, next));
}

/** Retains the previous build until staged assets can replace it. */
async function replace(destination: string, prepare: (next: string) => Promise<void>): Promise<void> {
    const directory = await mkdtemp(path.join(path.dirname(destination), '.publish-'));
    const next = path.join(directory, 'next');
    const previous = path.join(directory, 'previous');
    let backedUp = false;
    try {
        await prepare(next);
        backedUp = await backup(destination, previous);
        await rename(next, destination);
    } catch (error) {
        if (backedUp) {
            try {
                await rename(previous, destination);
            } catch (rollbackError) {
                throw new AggregateError(
                    [error, rollbackError],
                    `Asset publication and rollback failed; previous build retained at ${previous}`,
                    { cause: rollbackError }
                );
            }
        }
        await rm(directory, { recursive: true, force: true });
        throw error;
    }
    await rm(directory, { recursive: true, force: true });
}

async function backup(destination: string, previous: string) {
    try {
        await rename(destination, previous);
        return true;
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
        throw error;
    }
}
