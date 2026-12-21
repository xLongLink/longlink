import path from 'node:path';
import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';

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
    const stage = {
        next: path.join(directory, 'next'),
        previous: path.join(directory, 'previous'),
        retainBackup: false
    };
    try {
        await prepare(stage.next);
        await promote(stage, destination);
    } finally {
        if (!stage.retainBackup) await rm(directory, { recursive: true, force: true });
    }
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

async function promote(stage: { next: string; previous: string; retainBackup: boolean }, destination: string) {
    const replaced = await backup(destination, stage.previous);
    try {
        await rename(stage.next, destination);
    } catch (error) {
        if (!replaced) throw error;
        try {
            await rename(stage.previous, destination);
        } catch (rollbackError) {
            stage.retainBackup = true;
            throw new AggregateError(
                [error, rollbackError],
                `Asset publication and rollback failed; previous build retained at ${stage.previous}`,
                { cause: rollbackError }
            );
        }
        throw error;
    }
}
