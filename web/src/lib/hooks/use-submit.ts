import { useContext } from 'react';

import { ApiErrorContext } from '@/lib/errors';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { ReportedError } from '@/lib/reported';

/** Protects a callback from duplicate activation until its work and error handling finish. */
export function useSubmit<T = void>(
    action: (data: T) => void | Promise<void>,
    onError?: (error: Error) => void | Promise<void>
): (data: T) => Promise<void> {
    const reportError = useContext(ApiErrorContext);

    return useSingleFlight(async (data: T) => {
        try {
            await action(data);
        } catch (error) {
            const failure = error instanceof Error ? error : new Error('Submission failed', { cause: error });

            if (!(failure instanceof ReportedError)) reportError?.(failure);

            await onError?.(failure);
        }
    });
}
