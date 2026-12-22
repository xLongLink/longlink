import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** Publishes matching SDK declarations and browser assets while retaining other packaged templates. */
export async function publishSolution(source: string, destination: string): Promise<void> {
    await mkdir(destination, { recursive: true });
    const web = path.join(destination, 'web');
    const jsx = path.join(destination, 'jsx');

    await replace(destination, async (next) => {
        await cp(destination, next, { recursive: true, filter: (file) => file !== web && file !== jsx });
        await cp(source, next, { recursive: true });
    });
}

export async function publish(source: string, destination: string): Promise<void> {
    await replace(destination, async (next) => await rename(source, next));
}

/** Retains the previous build until staged assets can replace it. */
async function replace(destination: string, prepare: (next: string) => Promise<void>): Promise<void> {
    const parent = path.dirname(destination);
    await mkdir(parent, { recursive: true });
    const directory = await mkdtemp(path.join(parent, '.publish-'));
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
