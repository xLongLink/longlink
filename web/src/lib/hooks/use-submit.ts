import { useContext } from 'react';
import { ApiErrorContext } from '@/lib/errors';
import { ReportedError } from '@xlonglink/core/views/lib/reported';
import { useSingleFlight } from '@xlonglink/core/views/lib/hooks/use-single-flight';

/** Protects a callback from duplicate activation until its work and error handling finish. */
export function useSubmit<T>(
    action: (data: T) => void | Promise<void>,
    onError: (error: Error) => void | Promise<void>
): (data: T) => Promise<void> {
    const reportError = useContext(ApiErrorContext);

    return useSingleFlight(async (data: T) => {
        try {
            await action(data);
        } catch (cause) {
            const error = cause instanceof Error ? cause : new Error('Submission failed', { cause });

            if (!(error instanceof ReportedError)) reportError?.(error);

            await onError(error);
        }
    });
}
