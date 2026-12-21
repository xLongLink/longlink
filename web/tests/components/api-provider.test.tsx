// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { z } from 'zod';
import { Toaster, toast } from 'sonner';
import { it, vi, expect } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import { Dialog } from '@xlonglink/core/ui';
import { ApiProvider } from '@/components/api';
import { mountRoot, withMounted } from '../render';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import { act, StrictMode, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

async function post(path: string, reportError: (cause: unknown) => void) {
    try {
        await api.post(path);
    } catch (error) {
        reportError(error);
    }
}

const orderSchema = z.object({ name: z.string() });

it('keeps pending feedback and its dismissal when document appearance and direction change', async () => {
    const html = document.documentElement;
    const initialTheme = html.dataset.theme;
    const initialDirection = html.getAttribute('dir');

    function Failure() {
        const reportError = useApiError();

        useEffect(() => {
            reportError(new ApiError('Update rejected', 403));
        }, [reportError]);

        return null;
    }

    try {
        html.dataset.theme = 'light';
        html.dir = 'ltr';

        await withMounted(
            <ApiProvider platformSession>
                <Failure />
            </ApiProvider>,
            async () => {
                await vi.waitFor(() =>
                    expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Update rejected')
                );
                const notification = document.querySelector('[data-sonner-toast]');

                for (const theme of ['dark', 'light', 'system']) {
                    await act(async () => {
                        html.dataset.theme = theme;
                        html.dir = theme === 'dark' ? 'rtl' : 'ltr';
                    });
                    await vi.waitFor(() => {
                        expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
                    });
                }

                await act(async () =>
                    notification?.querySelector<HTMLButtonElement>('[aria-label="Close toast"]')?.click()
                );
                await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
            }
        );
    } finally {
        if (initialTheme === undefined) delete html.dataset.theme;
        else html.dataset.theme = initialTheme;

        if (initialDirection === null) html.removeAttribute('dir');
        else html.setAttribute('dir', initialDirection);
    }
});

it('keeps initial direct-error feedback through the document StrictMode effect replay', async () => {
    const failure = new ApiError('Initial write rejected', 403);
    const root = mountRoot();

    /** Reports a workflow failure discovered by an initial mounted effect. */
    function InitialFailure() {
        const reportError = useApiError();

        useEffect(() => {
            reportError(failure);
        }, [reportError]);

        return null;
    }

    try {
        await root.render(
            <StrictMode>
                <ApiProvider platformSession>
                    <InitialFailure />
                </ApiProvider>
            </StrictMode>
        );
        await vi.waitFor(() => {
            expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
            expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Initial write rejected');
        });
    } finally {
        await root.unmount();
    }

    await vi.waitFor(() => expect(toast.getToasts()).toHaveLength(0));
});

it('retains its query runtime through StrictMode replay and clears it after unmount', async () => {
    // Arrange
    const root = mountRoot();
    const signals: AbortSignal[] = [];
    let effects = 0;
    const observed: { client?: ReturnType<typeof useQueryClient> } = {};
    const { promise: response, resolve: finish } = Promise.withResolvers<null>();

    function PendingQuery() {
        const queryClient = useQueryClient();
        useEffect(() => {
            effects += 1;
            observed.client = queryClient;
            queryClient.setQueryData(['api', 'retained'], 'Cached document');
            const pending = queryClient.query({
                queryKey: ['api', 'pending'],
                queryFn: async (context) => {
                    signals.push(context.signal);
                    return response;
                }
            });
            void Promise.allSettled([pending]);
        }, [queryClient]);
        return null;
    }

    try {
        // Act
        await root.render(
            <StrictMode>
                <ApiProvider platformSession={false}>
                    <PendingQuery />
                </ApiProvider>
            </StrictMode>
        );
        await Promise.resolve();

        // Assert
        expect(effects).toBe(2);
        expect(signals).toHaveLength(1);
        expect(signals[0].aborted).toBe(false);
        expect(observed.client?.getQueryData(['api', 'retained'])).toBe('Cached document');

        // Act
        await root.render(null);
        await Promise.resolve();

        // Assert
        expect(signals[0].aborted).toBe(true);
        expect(observed.client?.getQueryCache().getAll()).toEqual([]);
    } finally {
        await root.unmount();
        finish(null);
    }
});

it('keeps API failures in Sonner’s live region while a real dialog opens and closes', async () => {
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ detail: 'Membership change rejected' }, { status: 403 }));

    /** Opens the same modal primitives used by the account and settings workflows. */
    function MembershipDialog() {
        const reportError = useApiError();
        const [open, setOpen] = useState(false);

        const content = (
            <>
                <button
                    type="button"
                    onClick={() => {
                        void post('/api/v1/membership', reportError);
                    }}
                >
                    Change membership
                </button>
                <button type="button" onClick={() => setOpen(false)}>
                    Keep membership
                </button>
            </>
        );

        return (
            <>
                <button type="button" onClick={() => setOpen(true)}>
                    Open membership
                </button>
                <Dialog title="Membership" open={open} onOpenChange={setOpen}>
                    {content}
                </Dialog>
            </>
        );
    }

    try {
        await withMounted(
            <ApiProvider platformSession>
                <MembershipDialog />
            </ApiProvider>,
            async (output) => {
                const events = userEvent.setup();
                const opener = output.querySelector('button');

                if (!opener) throw new Error('Missing modal opener');
                await act(async () => events.click(opener));

                const modal = document.querySelector('[role="dialog"]');

                if (!modal) throw new Error('Missing active membership dialog');

                const change = [...modal.querySelectorAll('button')].find(
                    (button) => button.textContent === 'Change membership'
                );

                if (!change) throw new Error('Missing membership action');
                await act(async () => events.click(change));
                await vi.waitFor(() =>
                    expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain(
                        'Membership change rejected'
                    )
                );

                const notification = document.querySelector('[data-sonner-toast]');
                expect(notification?.closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
                expect(notification?.closest('[aria-hidden="true"], [inert]')).toBeNull();

                const keep = [...modal.querySelectorAll('button')].find(
                    (button) => button.textContent === 'Keep membership'
                );

                if (!keep) throw new Error('Missing modal close action');
                await act(async () => events.click(keep));
                await vi.waitFor(() => {
                    expect(document.querySelector('[role="dialog"][data-open]')).toBeNull();
                    expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
                });
                await act(async () => events.click(opener));
                await vi.waitFor(() => {
                    const activeModal = document.querySelector('[role="dialog"]');

                    expect(activeModal).not.toBeNull();
                    expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
                    expect(notification?.closest('[aria-hidden="true"], [inert]')).toBeNull();
                });

                await act(async () => events.keyboard('{Escape}'));
                await vi.waitFor(() => {
                    expect(document.querySelector('[role="dialog"][data-open]')).toBeNull();
                    expect(document.activeElement).toBe(opener);
                });

                const dismiss = document.querySelector<HTMLButtonElement>('[aria-label="Close toast"]');

                if (!dismiss) throw new Error('Missing notification dismissal');
                await act(async () => dismiss.focus());
                expect(document.activeElement).toBe(dismiss);
                await act(async () => events.keyboard('{Enter}'));
                await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
                expect(transport).toHaveBeenCalledTimes(1);
            }
        );
    } finally {
        transport.mockRestore();
    }
});

it('reports one failed GET shared by observers, supports dismissal, and recovers through refetch', async () => {
    // Arrange
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected request'))
        .mockResolvedValueOnce(Response.json({ detail: 'Orders unavailable' }, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ name: 'Recovered orders' }));

    const root = mountRoot();
    const { output } = root;

    /** Reads the same resource from independent observers. */
    function Orders() {
        const orders = useQuery(apiQueryOptions('/api/v1/orders', orderSchema));

        return (
            <>
                <p>{orders.data?.name ?? (orders.error ? 'Read failed' : 'Loading')}</p>
                <button
                    type="button"
                    onClick={() => {
                        void orders.refetch();
                    }}
                >
                    Reload orders
                </button>
            </>
        );
    }

    try {
        // Act
        await root.render(
            <ApiProvider platformSession>
                <Orders />
                <Orders />
            </ApiProvider>
        );

        // Assert
        await vi.waitFor(() => {
            expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
            expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Orders unavailable');
            expect(Array.from(output.querySelectorAll('p'), (element) => element.textContent)).toEqual([
                'Read failed',
                'Read failed'
            ]);
        });
        expect(transport).toHaveBeenCalledTimes(1);
        expect(document.querySelector('[data-sonner-toast][data-type="error"] [data-icon] svg')).not.toBeNull();
        expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Orders unavailable');

        // Act
        await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close toast"]')?.click());

        // Assert
        await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());

        // Act
        await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());

        // Assert
        await vi.waitFor(() => {
            expect(Array.from(output.querySelectorAll('p'), (element) => element.textContent)).toEqual([
                'Recovered orders',
                'Recovered orders'
            ]);
        });
        expect(transport).toHaveBeenCalledTimes(2);
        expect(document.querySelector('[data-sonner-toast]')).toBeNull();
    } finally {
        await root.unmount();
        transport.mockRestore();
    }
});

it('reports direct API failures without a legacy toast provider and clears prior-account notifications', async () => {
    // Arrange
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ detail: 'Change rejected' }, { status: 403 }));

    const root = mountRoot();
    const { output } = root;

    /** Exercises the reporter used by imperative API workflows. */
    function ChangeOrder() {
        const reportError = useApiError();
        const client = useQueryClient();

        return (
            <>
                <button
                    type="button"
                    onClick={() => {
                        client.setQueryData(['api', '/api/v1/me'], { id: 'account-a' });
                        void post('/api/v1/orders', reportError);
                    }}
                >
                    Change order
                </button>
                <button
                    type="button"
                    onClick={() => {
                        client.setQueryData(['api', '/api/v1/me'], { id: 'account-b' });
                    }}
                >
                    Switch account
                </button>
            </>
        );
    }

    try {
        // Act
        await root.render(
            <ApiProvider platformSession>
                <ChangeOrder />
            </ApiProvider>
        );
        await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());

        // Assert
        await vi.waitFor(() =>
            expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Change rejected')
        );
        expect(transport).toHaveBeenCalledTimes(1);

        // Act
        await act(async () => output.querySelectorAll('button')[1]?.click());

        // Assert
        await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
    } finally {
        await root.unmount();
        transport.mockRestore();
    }
});

it('dismisses only its own notifications and prevents late direct failures from reaching the next provider', async () => {
    // Arrange

    const { promise: response, resolve: finishRequest } = Promise.withResolvers<Response>();

    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ detail: 'Old account failure' }, { status: 403 }))
        .mockReturnValueOnce(response);

    const root = mountRoot();
    const { output } = root;
    const observed: { request?: Promise<void> } = {};
    let unrelatedId: string | number | null = null;

    /** Starts a direct request which can outlive its provider. */
    function DirectRequest() {
        const reportError = useApiError();

        return (
            <button
                type="button"
                onClick={() => {
                    observed.request = post('/api/v1/orders', reportError);
                }}
            >
                Change order
            </button>
        );
    }

    try {
        // Act
        await root.render(
            <>
                <Toaster id="other-owner" />
                <ApiProvider platformSession>
                    <DirectRequest />
                </ApiProvider>
            </>
        );
        unrelatedId = toast('Unrelated notice', { toasterId: 'other-owner', duration: Infinity });
        await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());

        // Assert
        await vi.waitFor(() => {
            expect(document.body.textContent).toContain('Unrelated notice');
            expect(document.body.textContent).toContain('Old account failure');
        });

        // Act
        await act(async () => output.querySelector<HTMLButtonElement>('button')?.click());
        await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
        await root.render(<Toaster id="other-owner" />);
        await root.render(
            <>
                <Toaster id="other-owner" />
                <ApiProvider platformSession>
                    <p>Next account</p>
                </ApiProvider>
            </>
        );
        finishRequest(Response.json({ detail: 'Late old-account failure' }, { status: 403 }));
        await observed.request;

        // Assert
        await vi.waitFor(() => {
            expect(document.body.textContent).toContain('Unrelated notice');
            expect(document.body.textContent).toContain('Next account');
            expect(document.body.textContent).not.toContain('Old account failure');
            expect(document.body.textContent).not.toContain('Late old-account failure');
            expect(toast.getToasts().map((notification) => notification.id)).toEqual([unrelatedId]);
        });
    } finally {
        await root.unmount();

        if (unrelatedId !== null) toast.dismiss(unrelatedId);
        finishRequest(Response.json({}));
        await observed.request;
        transport.mockRestore();
    }
});
