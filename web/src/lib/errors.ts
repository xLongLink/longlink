import { ApiError } from '@/lib/api';
import { ReportedError } from '@/lib/reported';
import { createContext, useContext } from 'react';
import { isNetworkError, isTimeoutError } from 'ky';
import { isCancelledError } from '@tanstack/react-query';

type ErrorReporter = (cause: unknown) => void;

export const ApiErrorContext = createContext<ErrorReporter | null>(null);

/** Preserves Error identity while normalizing thrown submission values. */
export function submissionError(cause: unknown): Error {
    return cause instanceof Error ? cause : new Error('Submission failed', { cause });
}

/** Reports a submission failure and rejects unless the caller handles it. */
export async function handleSubmissionError(
    error: Error,
    reportError: ErrorReporter | null,
    onError?: (error: Error) => void | Promise<void>
): Promise<Error> {
    if (!(error instanceof ReportedError)) reportError?.(error);
    if (!onError) throw error;
    await onError(error);
    return error;
}

/** Returns the root-owned reporter for requests outside TanStack Query. */
export function useApiError(): ErrorReporter {
    const reportError = useContext(ApiErrorContext);

    if (reportError === null) throw new Error('API error reporting requires Root');

    return reportError;
}

/** Ignores canceled work without hiding timeouts or other transport failures. */
export function isCanceledRequest(cause: unknown): boolean {
    return isCancelledError(cause) || (cause instanceof Error && cause.name === 'AbortError');
}

/** Creates isolated notification deduplication for one application root. */
export function createErrorReporter(notify: (message: string) => void): ErrorReporter {
    const reported = new WeakSet<object>();
    let lastMessage = '';
    let lastReportedAt = 0;

    return (cause) => {
        // The same failure may cross both request and workflow boundaries.
        if (isCanceledRequest(cause)) return;

        // Object identity is useful even when a transport throws something other than an Error.
        if (typeof cause === 'object' && cause !== null) {
            if (reported.has(cause)) return;
            reported.add(cause);
        }

        // Only backend-authored messages are suitable for direct display.
        const message =
            cause instanceof ApiError
                ? cause.message
                : isTimeoutError(cause)
                  ? 'The request timed out. Please try again.'
                  : isNetworkError(cause)
                    ? 'Unable to reach the server. Please try again.'
                    : 'The request could not be completed. Please try again.';

        const now = Date.now();

        if (message === lastMessage && now - lastReportedAt < 5000) return;
        lastMessage = message;
        lastReportedAt = now;
        notify(message);
    };
}
