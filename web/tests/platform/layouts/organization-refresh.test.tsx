// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}

import { QueryClient } from '@tanstack/react-query';
import { mockFetch } from '@web/tests/http';
import { membership, TestAccountProvider } from '@web/tests/platform/render';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { Route, Routes, useNavigate } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import Layout from '@/platform/layouts/organization-access';
import Settings from '@/platform/routes/orgs/settings';

const other = '00000000-0000-4000-8000-000000000005';
const base = `/api/v1/organizations/${membership.organization.id}`;
function Navigation() {
    const navigate = useNavigate();
    return (
        <button
            type="button"
            onClick={() => {
                void navigate(`/editor/orgs/${other}/settings`);
            }}
        >
            Switch test organization
        </button>
    );
}

function organizationRequests() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const pending = new Map<string, (response: Response) => void>();
    const transport = mockFetch((_, path) => {
        const { promise, resolve } = Promise.withResolvers<Response>();
        pending.set(path, resolve);
        return promise;
    });
    async function respond(path: string, data: object) {
        await waitForRender(() => expect(pending.has(path)).toBe(true));
        await act(async () => {
            pending.get(path)?.(Response.json(data));
            pending.delete(path);
        });
    }
    return {
        client,
        pending,
        respond,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof organizationRequests>;

async function loadShell(output: HTMLElement, { respond }: Session) {
    const main = output.querySelector('main');

    // Assert
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();

    // Act
    await respond(base, membership);
    await waitForRender(() => expect(output.textContent).toContain('Acme'));

    // Assert
    expect(output.querySelector('main')).toBe(main);
    expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
    return main;
}

async function refreshMembership(output: HTMLElement, { client }: Session, main: HTMLElement | null) {
    // Act
    await act(async () => {
        void client.invalidateQueries({ queryKey: ['api', base] });
    });

    // Assert
    await waitForRender(() => expect(output.querySelector('[aria-label="Refreshing organization"]')).not.toBeNull());
    expect(output.textContent).toContain('Acme');
    expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
    expect(output.querySelector('main')).toBe(main);
}

async function switchOrganization(output: HTMLElement, { respond, pending }: Session) {
    // Act
    await respond(base, { ...membership, organization: { ...membership.organization, name: 'Updated company' } });
    await waitForRender(() => expect(output.textContent).toContain('Updated company'));
    await act(async () =>
        [...output.querySelectorAll('button')]
            .find((button) => button.textContent === 'Switch test organization')
            ?.click()
    );

    // Assert
    await waitForRender(() => expect(pending.has(`/api/v1/organizations/${other}`)).toBe(true));
    expect(output.textContent).not.toContain('Updated company');
    expect(output.textContent).not.toContain('Acme');
    expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
}

async function loadOther(output: HTMLElement, { respond }: Session) {
    // Act
    await respond(`/api/v1/organizations/${other}`, {
        ...membership,
        organization: { ...membership.organization, id: other, name: 'Other company' }
    });
    // Assert
    await waitForRender(() => expect(output.textContent).toContain('Other company'));
    expect(output.textContent).not.toContain('Updated company');
}

it('keeps the shell and current content during refresh, but clears content when switching organizations', async () => {
    // Arrange
    using session = organizationRequests();
    const { client } = session;
    // Act
    await withMounted(
        <ApiErrorContext value={vi.fn<() => void>()}>
            <TestAccountProvider>
                <Navigation />
                <Routes>
                    <Route element={<Layout />}>
                        <Route path="/editor/orgs/:organization/settings" element={<Settings />} />
                    </Route>
                </Routes>
            </TestAccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const main = await loadShell(output, session);
            await refreshMembership(output, session, main);
            await switchOrganization(output, session);
            await loadOther(output, session);
        },
        { path: `/editor/orgs/${membership.organization.id}/settings`, client }
    );
});
