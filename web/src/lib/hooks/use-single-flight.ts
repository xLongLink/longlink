import { useRef } from 'react';

/** Shares the active promise until the admitted operation has fully settled. */
export function useSingleFlight<Args extends unknown[]>(
    action: (...args: Args) => Promise<void>
): (...args: Args) => Promise<void> {
    const pending = useRef<Promise<void> | null>(null);

    async function run(...args: Args) {
        // Publish the shared promise before the action can reenter.
        await Promise.resolve();
        try {
            await action(...args);
        } finally {
            pending.current = null;
        }
    }

    // oxlint-disable-next-line typescript/promise-function-async -- An async wrapper would return a different promise to each caller.
    return (...args: Args) => {
        pending.current ??= run(...args);
        return pending.current;
    };
}
