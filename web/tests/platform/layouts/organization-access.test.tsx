// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import { ApiErrorContext } from '@/lib/errors';
import Organization from '@/platform/layouts/organization';
import Layout from '@/platform/layouts/organization-access';

import { withMounted } from '../../render';
import { membership, TestAccountProvider } from '../render';

function ProtectedContent({ onMount, label }: { onMount: () => void; label: string }) {
    useEffect(onMount, [onMount]);

    return <h1>{label}</h1>;
}

function expectSolutionLoading(output: HTMLElement) {
    expect(output.querySelector('[aria-label="Loading solution"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelector('nav a')).toBeNull();
}

function expectSolutionBlocked(output: HTMLElement) {
    expect(output.textContent).not.toContain('Protected solution content');
    expect(output.textContent).not.toContain("We couldn't load this organization.");
    expect(output.querySelector('nav[aria-label="Section navigation"]')).toBeNull();
}

function solutionRequest() {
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
    return { transport, respond };
}

it.each([
    { status: 403, title: 'Unable to load solution' },
    { status: 404, title: "We can't find that page" }
])('blocks nested solution content when membership returns $status', async ({ status, title }) => {
    // Arrange
    const errors: unknown[] = [];
    const mounted = vi.fn<() => void>();
    const { transport, respond } = solutionRequest();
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
                expectSolutionLoading(output);
                expect(mounted).not.toHaveBeenCalled();
                // Act
                await act(async () => respond(Response.json({ detail: 'Denied' }, { status })));

                // Assert
                await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe(title));
                expect(mounted).not.toHaveBeenCalled();
                expectSolutionBlocked(output);
                expect(errors).toHaveLength(1);
                expect(errors[0]).toMatchObject({ status });
            },
            { path: `/orgs/${membership.organization.id}/solutions/solution/nested` }
        );
    } finally {
        transport.mockRestore();
    }
});

function membershipRequest() {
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
    return { base, requests, errors, mounted, respond, transport };
}

function expectLoading(output: HTMLElement) {
    expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
    expect(
        output.querySelector(
            '[data-sidebar="header"] [role="status"][aria-label="Loading organization"] [data-slot="skeleton"]'
        )
    ).not.toBeNull();
    expect(output.querySelector('[data-sidebar="header"] button')).toBeNull();
    expect(output.querySelector('nav[aria-label="Section navigation"] [data-slot="skeleton"]')).not.toBeNull();
    expect(output.textContent).not.toContain('Protected organization content');
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
}

function expectBlocked(output: HTMLElement, description: string) {
    expect(output.textContent).toContain(description);
    expect(output.textContent).not.toContain('Protected organization content');
    expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
    expect(output.querySelector('button[aria-label="Organization"]')).toBeNull();
    expect(output.querySelector('[data-sidebar="header"] [data-slot="skeleton"]')).toBeNull();
    expect(output.querySelector('nav[aria-label="Section navigation"] [data-slot="skeleton"]')).toBeNull();
    expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
}

async function denyAccess(status: number, respond: (response: Response) => void) {
    await act(async () =>
        respond(Response.json({ detail: status === 403 ? 'Access denied' : 'Organization not found' }, { status }))
    );
}

it.each([
    { status: 403, title: 'Unable to load organization', description: "We couldn't load this organization." },
    { status: 404, title: "We can't find that page", description: "This page doesn't exist or isn't available." }
])('blocks nested organization content when membership returns $status', async ({ status, title, description }) => {
    // Arrange
    const { base, requests, errors, mounted, respond, transport } = membershipRequest();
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
                expectLoading(output);
                expect(mounted).not.toHaveBeenCalled();
                await denyAccess(status, respond);
                // Assert
                await vi.waitFor(() => expect(output.querySelector('h1')?.textContent).toBe(title));
                expect(mounted).not.toHaveBeenCalled();
                expectBlocked(output, description);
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
    const { transport, respond } = solutionRequest();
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
