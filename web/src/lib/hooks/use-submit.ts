import { useContext } from 'react';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { ApiErrorContext, handleSubmissionError, submissionError } from '@/lib/errors';

export type SubmitOptions = { onError?: (error: Error) => void | Promise<void> };

/** Protects a callback from duplicate activation until its work and error handling finish. */
export function useSubmit<T>(
    action: (data: T) => void | Promise<void>,
    options?: SubmitOptions
): (data: T) => Promise<void> {
    const reportError = useContext(ApiErrorContext);
    const onError = options?.onError;

    return useSingleFlight(async (data: T) => {
        try {
            await action(data);
        } catch (cause) {
            await handleSubmissionError(submissionError(cause), reportError, onError);
        }
    });
}
