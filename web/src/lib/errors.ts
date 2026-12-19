import { ApiError } from '@/lib/api';
import { createContext, useContext } from 'react';
import { isNetworkError, isTimeoutError } from 'ky';
import { isCancelledError } from '@tanstack/react-query';

export const ApiErrorContext = createContext<ErrorReporter | null>(null);

export function isCanceledRequest(cause: unknown) {
    return (
        isCancelledError(cause) ||
        ((cause instanceof Error || cause instanceof DOMException) && cause.name === 'AbortError')
    );
}

export function useApiError() {
    const reportError = useContext(ApiErrorContext);
    if (!reportError) throw new Error('API error reporting requires Root');
    return reportError;
}

type ErrorReporter = (cause: unknown) => void;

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
