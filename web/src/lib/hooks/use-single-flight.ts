import { useRef } from 'react';

function useSharedResult<Args extends unknown[], Result>(start: (reset: () => void, ...args: Args) => Result) {
    const pending = useRef<Result | null>(null);
    function reset() {
        pending.current = null;
    }

    return (...args: Args): Result => {
        pending.current ??= start(reset, ...args);
        return pending.current;
    };
}

/** Shares the active promise until the admitted operation has fully settled. */
export function useSingleFlight<Args extends unknown[]>(
    action: (...args: Args) => Promise<void>
): (...args: Args) => Promise<void> {
    return useSharedResult(async (reset, ...args: Args) => {
        // Publish the shared promise before the action can reenter.
        await Promise.resolve();
        try {
            await action(...args);
        } finally {
            reset();
        }
    });
}
