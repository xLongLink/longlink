// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { Outlet, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import Organization from '@/platform/routes/orgs/organization';
import SolutionSettings from '@/platform/routes/orgs/solution-settings';

import { mockFetch } from '../../../http';
import { waitForRender, withMounted } from '../../../render';
import { membership } from '../../render';
import { solution } from './solution-fixture';

function creation() {
    const events = userEvent.setup();
    const base = `/api/v1/organizations/${membership.organization.id}`;
    let requests = 0;
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const transport = mockFetch((request, path) => {
        if (request.method === 'GET' && path === `${base}/solutions`) {
            requests += 1;
            return requests === 1 ? Response.json([solution]) : refresh;
        }
        if (request.method === 'GET' && path === `${base}/image`) {
            return Response.json({ image: 'ghcr.io/xlonglink/sample:latest' });
        }
        if (request.method === 'POST' && path === `${base}/solutions`) {
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        events,
        finishRefresh,
        get requests() {
            return requests;
        },
        [Symbol.dispose]() {
            finishRefresh(Response.json([solution]));
            transport.mockRestore();
        }
    };
}

type User = ReturnType<typeof userEvent.setup>;

async function inspectImage(output: HTMLElement, events: User) {
    await waitForRender(() => expect(output.textContent).toContain('New Solution'));
    const open = [...output.querySelectorAll('button')].find((button) => button.textContent === 'New Solution');
    if (!open) throw new Error('Missing creation action');

    // Act
    await act(async () => events.click(open));
    const image = document.querySelector<HTMLInputElement>('input[name="image"]');
    const inspect = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    if (!image || !inspect) throw new Error('Missing image inspection controls');
    await act(async () => events.type(image, 'ghcr.io/xlonglink/sample:latest'));
    await act(async () => events.click(inspect));
}

async function createSolution(events: User) {
    await waitForRender(() => expect(document.querySelector('input[name="name"]')).not.toBeNull());
    const name = document.querySelector<HTMLInputElement>('input[name="name"]');
    const create = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    if (!name || !create) throw new Error('Missing creation controls');
    await act(async () => events.type(name, 'New solution'));
    await act(async () => events.click(create));
    return { name, create };
}

it.each(['overview', 'settings'])(
    'keeps %s creation open until the solution list refresh completes',
    async (section) => {
        // Arrange
        using session = creation();
        const { events, finishRefresh } = session;
        await withMounted(
            <ApiProvider platformSession>
                <Suspense fallback={<p>Loading solutions</p>}>
                    {section === 'overview' ? (
                        <Routes>
                            <Route element={<Outlet context={{ ...membership, tags: [], activeTag: undefined }} />}>
                                <Route index element={<Organization />} />
                            </Route>
                        </Routes>
                    ) : (
                        <SolutionSettings membership={{ ...membership, tags: [], activeTag: undefined }} />
                    )}
                </Suspense>
            </ApiProvider>,
            async (output) => {
                await inspectImage(output, events);
                const { name, create } = await createSolution(events);
                // Assert
                await vi.waitFor(() => expect(session.requests).toBe(2));
                expect(document.querySelector('[role="dialog"]')).not.toBeNull();
                expect(name.value).toBe('New solution');
                expect(create.disabled).toBe(true);

                // Act
                await act(async () => finishRefresh(Response.json([solution])));

                // Assert
                await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
            }
        );
    }
);

it.each([
    { status: 'creating', deployment_pending: false },
    { status: 'running', deployment_pending: true }
])('refreshes $status/$deployment_pending deployments and stops once running', async (pending) => {
    // Arrange
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let requests = 0;
    const transport = mockFetch((request, path) => {
        if (request.method !== 'GET' || path !== `/api/v1/organizations/${membership.organization.id}/solutions`) {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }
        requests += 1;
        return Response.json([requests === 1 ? { ...solution, ...pending, deployed_version: null } : solution]);
    });

    try {
        await withMounted(
            <ApiProvider platformSession>
                <Suspense fallback={<p>Loading solutions</p>}>
                    <SolutionSettings membership={{ ...membership, role: 'read', tags: [], activeTag: undefined }} />
                </Suspense>
            </ApiProvider>,
            async (output) => {
                await waitForRender(() =>
                    expect(output.querySelector('tbody tr')?.textContent).toContain(solution.name)
                );
                expect(output.querySelector('tbody tr')?.textContent).not.toContain('1.2.0');

                // Act
                await act(async () => vi.advanceTimersByTimeAsync(5000));

                // Assert
                await waitForRender(() => expect(output.querySelector('tbody tr')?.textContent).toContain('1.2.0'));
                expect(requests).toBe(2);
                await act(async () => vi.advanceTimersByTimeAsync(15_000));
                expect(requests).toBe(2);
                expect(output.querySelector('tbody tr')?.textContent).toContain('1.2.0');
            }
        );
    } finally {
        transport.mockRestore();
        vi.useRealTimers();
    }
});
