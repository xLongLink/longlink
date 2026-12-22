import { useRef, useTransition } from 'react';

import { useApiError } from '@/lib/errors';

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
            } catch (error) {
                reportError(error);
            } finally {
                inFlight.current = false;
            }
        });
    }

    return { isPending, inFlight, run: runAction };
}
