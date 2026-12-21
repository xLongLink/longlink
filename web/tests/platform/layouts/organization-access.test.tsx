// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { ApiError } from '@/lib/api';
import { act, useEffect } from 'react';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../render';
import { ApiErrorContext } from '@/lib/errors';
import { QueryClient } from '@tanstack/react-query';
import { Route, Routes, useNavigate } from 'react-router';
import Organization from '@/platform/layouts/organization';
import { membership, TestAccountProvider } from '../render';
import Layout from '@/platform/layouts/organization-access';
import Solutions from '@/platform/routes/orgs/organization';

function ProtectedContent({ onMount, label }: { onMount: () => void; label: string }) {
    useEffect(onMount, [onMount]);

    return <h1>{label}</h1>;
}

it.each([
    { status: 403, title: 'Unable to load solution' },
    { status: 404, title: "We can't find that page" }
])('blocks nested solution content when membership returns $status', async ({ status, title }) => {
    // Arrange
    const errors: unknown[] = [];
    const mounted = vi.fn<() => void>();
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockReturnValue(response);

    try {
        // Act
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <TestAccountProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route
                                path="/orgs/:organization/solutions/:solution/*"
                                element={<ProtectedContent onMount={mounted} label="Protected solution content" />}
                            />
                        </Route>
                    </Routes>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                expect(output.querySelector('[aria-label="Loading solution"]')).not.toBeNull();
                expect(mounted).not.toHaveBeenCalled();
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
                expect(output.querySelector('nav a')).toBeNull();

                // Act
                await act(async () => respond(Response.json({ detail: 'Denied' }, { status })));

                // Assert
                await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe(title));
                expect(mounted).not.toHaveBeenCalled();
                expect(output.textContent).not.toContain('Protected solution content');
                expect(output.textContent).not.toContain("We couldn't load this organization.");
                expect(output.querySelector('nav[aria-label="Section navigation"]')).toBeNull();
                expect(errors).toHaveLength(1);
                expect(errors[0]).toMatchObject({ status });
            },
            { path: `/orgs/${membership.organization.id}/solutions/solution/nested` }
        );
    } finally {
        transport.mockRestore();
    }
});

it('keeps the shell and current content during refresh, but clears content when switching organizations', async () => {
    // Arrange
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const other = '00000000-0000-4000-8000-000000000005';
    const base = `/api/v1/organizations/${membership.organization.id}`;
    const pending = new Map<string, (response: Response) => void>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const { promise, resolve } = Promise.withResolvers<Response>();
        pending.set(new URL(request.url).pathname, resolve);
        return await promise;
    });
    const tags = [{ id: '00000000-0000-4000-8000-000000000003', name: 'Company', kind: 'all', icon: 'app-window' }];
    const solution = {
        id: '00000000-0000-4000-8000-000000000004',
        name: 'Orders',
        status: 'running',
        deployment_pending: false,
        desired_revision_id: null,
        deployed_version: null
    };
    function Navigation() {
        const navigate = useNavigate();
        return (
            <button
                type="button"
                onClick={() => {
                    void navigate(`/orgs/${other}`);
                }}
            >
                Switch test organization
            </button>
        );
    }
    async function respond(path: string, data: object) {
        await vi.waitFor(() => expect(pending.has(path)).toBe(true));
        await act(async () => {
            pending.get(path)?.(Response.json(data));
            pending.delete(path);
        });
    }

    try {
        // Act
        await withMounted(
            <ApiErrorContext value={vi.fn<() => void>()}>
                <TestAccountProvider>
                    <Navigation />
                    <Routes>
                        <Route element={<Layout />}>
                            <Route element={<Organization />}>
                                <Route path="/orgs/:organization" element={<Solutions />} />
                            </Route>
                        </Route>
                    </Routes>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                const main = output.querySelector('main');
                const settings = output.querySelector('button[aria-label="Settings"]');

                // Assert
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();

                // Act
                await respond(base, membership);
                await respond(`${base}/tags`, tags);

                // Assert
                expect(output.querySelector('main')).toBe(main);
                expect(output.querySelector('button[aria-label="Settings"]')).toBe(settings);
                expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();

                // Act
                await respond(`${base}/solutions`, [solution]);
                await vi.waitFor(() => expect(output.textContent).toContain('Orders'));
                await act(async () => {
                    void client.invalidateQueries({ queryKey: ['api', `${base}/solutions`] });
                });

                // Assert
                await vi.waitFor(() =>
                    expect(output.querySelector('[aria-label="Refreshing organization"]')).not.toBeNull()
                );
                expect(output.textContent).toContain('Orders');
                expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
                expect(output.querySelector('main')).toBe(main);

                // Act
                await respond(`${base}/solutions`, [{ ...solution, name: 'Updated orders' }]);
                await vi.waitFor(() => expect(output.textContent).toContain('Updated orders'));
                await act(async () =>
                    [...output.querySelectorAll('button')]
                        .find((button) => button.textContent === 'Switch test organization')
                        ?.click()
                );

                // Assert
                await vi.waitFor(() => expect(pending.has(`/api/v1/organizations/${other}`)).toBe(true));
                expect(output.textContent).not.toContain('Updated orders');
                expect(output.textContent).not.toContain('Acme');
                expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
                expect(output.querySelectorAll('main')).toHaveLength(1);

                // Act
                await respond(`/api/v1/organizations/${other}`, {
                    ...membership,
                    organization: { ...membership.organization, id: other, name: 'Other company' }
                });
                await respond(`/api/v1/organizations/${other}/tags`, tags);
                await respond(`/api/v1/organizations/${other}/solutions`, []);

                // Assert
                await vi.waitFor(() => expect(output.textContent).toContain('Your Solutions'));
                expect(output.textContent).not.toContain('Updated orders');
                expect(output.textContent).toContain('Other company');
            },
            { path: `/orgs/${membership.organization.id}`, client }
        );
    } finally {
        transport.mockRestore();
    }
});

it.each([
    { status: 403, title: 'Unable to load organization', description: "We couldn't load this organization." },
    { status: 404, title: "We can't find that page", description: "This page doesn't exist or isn't available." }
])('blocks nested organization content when membership returns $status', async ({ status, title, description }) => {
    // Arrange
    const base = `/api/v1/organizations/${membership.organization.id}`;
    const requests: string[] = [];
    const errors: unknown[] = [];
    const mounted = vi.fn<() => void>();
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === base) {
            return await response;
        }

        if (request.method === 'GET' && path === `${base}/tags`) return Response.json([]);

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    try {
        // Act
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    errors.push(error);
                }}
            >
                <TestAccountProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route element={<Organization />}>
                                <Route
                                    path="/orgs/:organization"
                                    element={
                                        <ProtectedContent onMount={mounted} label="Protected organization content" />
                                    }
                                />
                            </Route>
                        </Route>
                    </Routes>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
                expect(mounted).not.toHaveBeenCalled();
                expect(
                    output.querySelector(
                        '[data-sidebar="header"] [role="status"][aria-label="Loading organization"] [data-slot="skeleton"]'
                    )
                ).not.toBeNull();
                expect(output.querySelector('[data-sidebar="header"] button')).toBeNull();
                expect(
                    output.querySelector('nav[aria-label="Section navigation"] [data-slot="skeleton"]')
                ).not.toBeNull();
                expect(output.textContent).not.toContain('Protected organization content');
                expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
                expect(output.querySelectorAll('main')).toHaveLength(1);

                // Act
                await act(async () =>
                    respond(
                        Response.json(
                            { detail: status === 403 ? 'Access denied' : 'Organization not found' },
                            { status }
                        )
                    )
                );

                // Assert
                await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe(title));
                expect(mounted).not.toHaveBeenCalled();
                expect(output.textContent).toContain(description);
                expect(output.textContent).not.toContain('Protected organization content');
                expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
                expect(output.querySelector('button[aria-label="Organization"]')).toBeNull();
                expect(output.querySelector('[data-sidebar="header"] [data-slot="skeleton"]')).toBeNull();
                expect(output.querySelector('nav[aria-label="Section navigation"] [data-slot="skeleton"]')).toBeNull();
                expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
                expect(output.querySelectorAll('main')).toHaveLength(1);
                expect(requests).toEqual([`GET ${base}`]);
                expect(errors).toHaveLength(1);
                expect(errors[0]).toBeInstanceOf(ApiError);
                expect(errors[0]).toMatchObject({ status, url: `http://localhost${base}` });
            },
            { path: `/orgs/${membership.organization.id}` }
        );
    } finally {
        transport.mockRestore();
    }
});

it('mounts nested solution content only after membership is admitted', async () => {
    // Arrange
    const mounted = vi.fn<() => void>();
    const reportError = vi.fn<(error: unknown) => void>();
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (
            request.method !== 'GET' ||
            new URL(request.url).pathname !== `/api/v1/organizations/${membership.organization.id}`
        ) {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        return await response;
    });

    try {
        // Act
        await withMounted(
            <ApiErrorContext value={reportError}>
                <TestAccountProvider>
                    <Routes>
                        <Route element={<Layout />}>
                            <Route
                                path="/orgs/:organization/solutions/:solution/*"
                                element={<ProtectedContent onMount={mounted} label="Protected solution content" />}
                            />
                        </Route>
                    </Routes>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                expect(output.querySelector('[aria-label="Loading solution"]')).not.toBeNull();
                expect(mounted).not.toHaveBeenCalled();

                // Act
                await act(async () => respond(Response.json(membership)));

                // Assert
                await vi.waitFor(() => expect(mounted).toHaveBeenCalledOnce());
                expect(output.querySelector('h1')?.textContent).toBe('Protected solution content');
                expect(output.querySelector('[aria-label="Loading solution"]')).toBeNull();
                expect(reportError).not.toHaveBeenCalled();
            },
            { path: `/orgs/${membership.organization.id}/solutions/solution/nested` }
        );
    } finally {
        transport.mockRestore();
    }
});
