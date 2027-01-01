// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { mockFetch } from '@web/tests/http';
import { membership, TestAccountProvider } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act, useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api';
import { ApiErrorContext } from '@/lib/errors';
import Layout from '@/platform/layouts/organization-access';

function ProtectedContent({ onMount, label }: { onMount: () => void; label: string }) {
    useEffect(onMount, [onMount]);

    return <h1>{label}</h1>;
}

function membershipRequest() {
    const base = `/api/v1/organizations/${membership.organization.id}`;
    const requests: string[] = [];
    const errors: unknown[] = [];
    const { promise: response, resolve: respond } = Promise.withResolvers<Response>();

    const transport = mockFetch(async (request, path) => {
        requests.push(`${request.method} ${path}`);

        if (request.method === 'GET' && path === base) {
            return await response;
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return { base, requests, errors, respond, transport };
}

function expectLoading(output: HTMLElement) {
    expect(output.querySelector('main [role="status"][aria-label="Loading organization"] svg')).not.toBeNull();
    expect(output.querySelector('[data-sidebar="header"] button')).toBeNull();
    expect(output.querySelector('nav a')).toBeNull();
    expect(output.textContent).not.toContain('Private settings');
    expect(output.querySelectorAll('main')).toHaveLength(1);
}

function expectBlocked(output: HTMLElement, description: string) {
    expect(output.textContent).toContain(description);
    expect(output.textContent).not.toContain('Private settings');
    expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
    expect(output.querySelector('button[aria-label="Organization"]')).toBeNull();
    expect(output.querySelector('nav a')).toBeNull();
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
    const { base, requests, errors, respond, transport } = membershipRequest();
    const mounted = vi.fn<() => void>();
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
                                path="/editor/orgs/:organization/settings"
                                element={<ProtectedContent onMount={mounted} label="Private settings" />}
                            />
                        </Route>
                    </Routes>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                // Assert
                expectLoading(output);
                expect(requests).toEqual([`GET ${base}`]);
                await denyAccess(status, respond);
                // Assert
                await waitForRender(() => expect(output.querySelector('h1')?.textContent).toBe(title));
                expectBlocked(output, description);
                expect(mounted).not.toHaveBeenCalled();
                expect(requests).toEqual([`GET ${base}`]);
                expect(errors).toHaveLength(1);
                expect(errors[0]).toBeInstanceOf(ApiError);
                expect(errors[0]).toMatchObject({ status, url: `http://localhost${base}` });
            },
            { path: `/editor/orgs/${membership.organization.id}/settings` }
        );
    } finally {
        transport.mockRestore();
    }
});
