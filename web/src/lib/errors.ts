import { CancelledError } from '@tanstack/react-query';
import { isNetworkError, isTimeoutError } from 'ky';
import { createContext, useContext } from 'react';

import { ApiError } from '@/lib/api';

export const ApiErrorContext = createContext<ErrorReporter | null>(null);

export function isCanceledRequest(cause: unknown) {
    return (
        cause instanceof CancelledError ||
        ((cause instanceof Error || cause instanceof DOMException) && cause.name === 'AbortError')
    );
}

export function useApiError() {
    const reportError = useContext(ApiErrorContext);
    if (!reportError) throw new Error('API error reporting requires Root');
    return reportError;
}

type ErrorReporter = (cause: unknown, shouldNotify?: boolean) => void;

// Only backend-authored messages are suitable for direct display.
function errorMessage(cause: unknown) {
    if (cause instanceof ApiError) return cause.message;
    if (isTimeoutError(cause)) return 'The request timed out. Please try again.';
    if (isNetworkError(cause)) return 'Unable to reach the server. Please try again.';
    return 'The request could not be completed. Please try again.';
}

/** Creates isolated notification deduplication for one application root. */
export function createErrorReporter(notify: (message: string) => void): ErrorReporter {
    const reported = new WeakSet<object>();
    let lastMessage = '';
    let lastReportedAt = 0;

    return (cause, shouldNotify = true) => {
        // The same failure may cross both request and workflow boundaries.
        if (!shouldNotify || isCanceledRequest(cause)) return;

        // Object identity is useful even when a transport throws something other than an Error.
        if (typeof cause === 'object' && cause !== null) {
            if (reported.has(cause)) return;
            reported.add(cause);
        }

        const message = errorMessage(cause);
        const now = Date.now();

        if (message === lastMessage && now - lastReportedAt < 5000) return;
        lastMessage = message;
        lastReportedAt = now;
        notify(message);
    };
}
