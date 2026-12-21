// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../render';
import PlatformRoot from '@/platform/root';
import { Route, Routes } from 'react-router';
import Page from '@/platform/routes/public-solution';

function publicMetadata(solutionId: string) {
    return Response.json({
        id: solutionId,
        name: 'Public orders',
        description: null,
        status: 'running',
        public: true,
        deployed_version: null,
        organization: { id: '00000000-0000-4000-8000-000000000004', name: 'Acme' }
    });
}

function publicRequests() {
    const solutionId = '00000000-0000-4000-8000-000000000003';
    let available = false;
    const requests: string[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        requests.push(path);

        if (path === '/api/v1/me') return Response.json({ detail: 'Not authenticated' }, { status: 401 });
        if (path === `/api/v1/public/solutions/${solutionId}`) {
            if (!available) return Response.json({ detail: 'Unavailable' }, { status: 503 });

            return publicMetadata(solutionId);
        }
        if (path === `/api/v1/public/solutions/${solutionId}/proxy/views.json`) {
            return Response.json({ views: [], tabs: [], runtime: { version: 'a'.repeat(64), modules: {} } });
        }

        throw new Error(`Unexpected request: ${path}`);
    });
    return {
        solutionId,
        requests,
        transport,
        publish: () => {
            available = true;
        }
    };
}

it('recovers a failed public metadata read through the root boundary without requiring an account', async () => {
    // Arrange
    const { solutionId, requests, transport, publish } = publicRequests();

    try {
        await withMounted(
            <Routes>
                <Route element={<PlatformRoot />}>
                    <Route path="/:organization/:solution/*" element={<Page />} />
                </Route>
            </Routes>,
            async (output) => {
                await vi.waitFor(() => expect(output.textContent).toContain('Unable to load this page.'));
                const retry = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
                if (!retry) throw new Error('Expected a retry action');

                // Act
                publish();
                await act(async () => retry.click());

                // Assert
                await vi.waitFor(() => {
                    expect(output.textContent).toContain('Public orders');
                    expect(output.querySelector('a[href="/login/"]')?.textContent).toContain('Sign In');
                    expect(output.textContent).toContain('The solution did not expose any views to render.');
                    expect(output.querySelector('a[href="/solutions/"]')?.textContent).toContain('Solutions');
                    expect(
                        output.querySelector(`a[href="/00000000-0000-4000-8000-000000000004/${solutionId}"]`)
                    ).not.toBeNull();
                });
                expect(requests.some((path) => path.includes('/organizations'))).toBe(false);
            },
            { path: `/00000000-0000-4000-8000-000000000004/${solutionId}` }
        );
    } finally {
        transport.mockRestore();
    }
});

it.each(['missing', 'wrong organization', 'invalid UUID'])(
    'shows not-found for %s without requesting solution views',
    async (failure) => {
        // Arrange
        const solutionId = '00000000-0000-4000-8000-000000000003';
        const organizationId = '00000000-0000-4000-8000-000000000004';
        const requests: string[] = [];
        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
            const request = input instanceof Request ? input : new Request(input, options);
            const path = new URL(request.url).pathname;
            requests.push(path);

            if (path === `/api/v1/public/solutions/${solutionId}`) {
                if (failure === 'missing') return Response.json({ detail: 'Not found' }, { status: 404 });

                return Response.json({
                    id: solutionId,
                    name: 'Public orders',
                    description: null,
                    status: 'running',
                    public: true,
                    deployed_version: null,
                    organization: { id: '00000000-0000-4000-8000-000000000005', name: 'Other organization' }
                });
            }

            throw new Error(`Unexpected request: ${path}`);
        });

        try {
            // Act
            await withMounted(
                <Routes>
                    <Route path="/:organization/:solution/*" element={<Page />} />
                </Routes>,
                async (output) => {
                    // Assert
                    await vi.waitFor(() => expect(output.textContent).toContain("We can't find that page"));
                    expect(requests.some((path) => path.includes('/proxy/'))).toBe(false);
                    if (failure === 'invalid UUID') {
                        expect(requests.some((path) => path.includes('/public/solutions/'))).toBe(false);
                    }
                },
                { path: `/${failure === 'invalid UUID' ? 'not-a-uuid' : organizationId}/${solutionId}/orders/123` }
            );
        } finally {
            transport.mockRestore();
        }
    }
);
