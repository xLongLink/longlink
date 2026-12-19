import { useApiError } from '@/lib/errors';
import { useRef, useTransition } from 'react';

export function useAction() {
    const reportError = useApiError();
    const inFlight = useRef(false);
    const [isPending, startTransition] = useTransition();

    function runAction(action: () => void | Promise<void>) {
        if (inFlight.current) return;
        inFlight.current = true;
        startTransition(async () => {
            try {
                await action();
            } catch (cause) {
                reportError(cause);
            } finally {
                inFlight.current = false;
            }
        });
    }

    return { isPending, inFlight, run: runAction };
}
