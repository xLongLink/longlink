import { type QueryClient, QueryClientProvider, QueryErrorResetBoundary } from '@tanstack/react-query';
import { Button } from '@xlonglink/core/ui';
import { type ReactNode, Suspense, useEffect, useId, useMemo, useRef } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useLocation } from 'react-router';
import { Toaster } from 'sonner';

import { ViewLoading } from '@/components/layouts/loading';
import { PageError } from '@/components/ui/utils';
import { ApiErrorContext, useApiError } from '@/lib/errors';
import { createNotifications, NotificationContext } from '@/lib/notifications';
import { createQueryRuntime } from '@/lib/react-query';

function createRuntime(toasterId: string, platformSession: boolean) {
    const notifications = createNotifications(toasterId);
    const query = createQueryRuntime(notifications.notify, platformSession, notifications.dismiss);
    return { ...query, notifications };
}

/** Connects cache and direct-request failures to the notification layer. */
export function ApiProvider({ children, platformSession }: { children: ReactNode; platformSession: boolean }) {
    const toasterId = useId();
    const active = useRef<QueryClient | null>(null);

    // Keep notifications and deduplication local to this document's API runtime.
    const { client, notifications, reportError } = useMemo(
        () => createRuntime(toasterId, platformSession),
        [toasterId, platformSession]
    );

    // Late direct requests must not publish after this provider unmounts.
    useEffect(() => {
        active.current = client;
        notifications.activate();

        return () => {
            active.current = null;
            notifications.dispose();
            queueMicrotask(() => {
                if (active.current !== client) client.clear();
            });
        };
    }, [client, notifications]);

    return (
        <ApiErrorContext value={reportError}>
            <NotificationContext value={notifications.showMessage}>
                <QueryClientProvider client={client}>{children}</QueryClientProvider>
            </NotificationContext>
            <Toaster id={toasterId} closeButton />
        </ApiErrorContext>
    );
}

/** Shares loading and recoverable errors, resetting failed reads on retry or navigation. */
export function ApiBoundary({
    children,
    fallback,
    fallbackRender
}: {
    children: ReactNode;
    fallback?: ReactNode;
    fallbackRender?: (props: FallbackProps) => ReactNode;
}) {
    const location = useLocation();
    const reportError = useApiError();

    return (
        <QueryErrorResetBoundary>
            {({ reset }) => (
                <ErrorBoundary
                    onError={reportError}
                    onReset={reset}
                    resetKeys={[location.key]}
                    fallbackRender={
                        fallbackRender ??
                        (({ resetErrorBoundary }) => (
                            <PageError title="Unable to load this page.">
                                <Button type="button" variant="primary" onClick={resetErrorBoundary}>
                                    Retry
                                </Button>
                            </PageError>
                        ))
                    }
                >
                    <Suspense fallback={fallback === undefined ? <ViewLoading /> : fallback}>{children}</Suspense>
                </ErrorBoundary>
            )}
        </QueryErrorResetBoundary>
    );
}
