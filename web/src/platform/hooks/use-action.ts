import { useRef, useState } from 'react';

import { useApiError } from '@/lib/errors';

export function useAction<Args extends unknown[]>(action: (...args: Args) => Promise<void>) {
    const reportError = useApiError();
    const inFlight = useRef(false);
    const [isPending, setPending] = useState(false);

    async function execute(...args: Args) {
        if (inFlight.current) return;
        inFlight.current = true;
        setPending(true);
        try {
            await action(...args);
        } catch (error) {
            reportError(error);
        } finally {
            inFlight.current = false;
            setPending(false);
        }
    }

    return { isPending, inFlight, run: (...args: Args) => void execute(...args) };
}
