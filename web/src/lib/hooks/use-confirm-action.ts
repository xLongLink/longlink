import { useRef, useTransition } from 'react';

export function useConfirmAction() {
    const inFlight = useRef(false);
    const [isPending, startTransition] = useTransition();

    function run(action: () => Promise<void>) {
        if (inFlight.current) return;
        inFlight.current = true;
        const result = action();

        startTransition(async () => {
            try {
                await result;
            } finally {
                inFlight.current = false;
            }
        });
    }

    return { isPending, inFlight, run };
}
