import { useLocation } from 'react-router';
import { PageError } from '@/components/ui/utils';
import { Toaster } from '@/components/shadcn/sonner';
import { createQueryRuntime } from '@/lib/react-query';
import { ViewLoading } from '@/components/layouts/loading';
import { ApiErrorContext, useApiError } from '@/lib/errors';
import { Button } from '@/components/longlink/action/button';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { createNotifications, NotificationContext } from '@/lib/notifications';
import { QueryClientProvider, QueryErrorResetBoundary } from '@tanstack/react-query';
import { Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Connects cache and direct-request failures to the notification layer. */
export function ApiProvider({ children, platformSession }: { children: ReactNode; platformSession: boolean }) {
    const toasterId = useId();
    const mounted = useRef(false);

    // Keep notifications and deduplication local to this document's API runtime.
    const [runtime] = useState(() => {
        const notifications = createNotifications(toasterId);
        const query = createQueryRuntime(notifications.notify, platformSession, notifications.dismiss);

        return { ...query, notifications };
    });

    // Late direct requests must not publish after this provider unmounts.
    useEffect(() => {
        mounted.current = true;
        runtime.notifications.activate();

        return () => {
            mounted.current = false;
            runtime.notifications.dispose();
            queueMicrotask(() => {
                if (!mounted.current) runtime.client.clear();
            });
        };
    }, [runtime]);

    return (
        <ApiErrorContext value={runtime.reportError}>
            <NotificationContext value={runtime.notifications.showMessage}>
                <QueryClientProvider client={runtime.client}>{children}</QueryClientProvider>
            </NotificationContext>
            <Toaster id={toasterId} closeButton />
        </ApiErrorContext>
    );
}

/** Shares loading and recoverable errors, resetting failed reads on retry or navigation. */
export function ApiBoundary({
    children,
    fallback = <ViewLoading />,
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
                    <Suspense fallback={fallback}>{children}</Suspense>
                </ErrorBoundary>
            )}
        </QueryErrorResetBoundary>
    );
}
