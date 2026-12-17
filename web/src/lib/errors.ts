import { ApiError } from '@/lib/api';
import { isNetworkError, isTimeoutError } from 'ky';
import { isCanceledRequest } from '@xlonglink/core/views/lib/errors';
export { isCanceledRequest, ApiErrorContext, useApiError } from '@xlonglink/core/views/lib/errors';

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
