// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}

import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { Route, Routes, useNavigate } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import Layout from '@/platform/layouts/organization-access';
import Solutions from '@/platform/routes/orgs/organization';

import { mockFetch } from '../../http';
import { waitForRender, withMounted } from '../../render';
import { membership, TestAccountProvider } from '../render';

const other = '00000000-0000-4000-8000-000000000005';
const base = `/api/v1/organizations/${membership.organization.id}`;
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
    return main;
}

async function refreshOrders(output: HTMLElement, { respond, client }: Session, main: HTMLElement | null) {
    // Act
    await respond(`${base}/solutions`, [solution]);
    await waitForRender(() => expect(output.textContent).toContain('Orders'));
    await act(async () => {
        void client.invalidateQueries({ queryKey: ['api', `${base}/solutions`] });
    });

    // Assert
    await waitForRender(() => expect(output.querySelector('[aria-label="Refreshing organization"]')).not.toBeNull());
    expect(output.textContent).toContain('Orders');
    expect(output.querySelector('[aria-label="Loading organization"]')).toBeNull();
    expect(output.querySelector('main')).toBe(main);
}

async function switchOrganization(output: HTMLElement, { respond, pending }: Session) {
    // Act
    await respond(`${base}/solutions`, [{ ...solution, name: 'Updated orders' }]);
    await waitForRender(() => expect(output.textContent).toContain('Updated orders'));
    await act(async () =>
        [...output.querySelectorAll('button')]
            .find((button) => button.textContent === 'Switch test organization')
            ?.click()
    );

    // Assert
    await waitForRender(() => expect(pending.has(`/api/v1/organizations/${other}`)).toBe(true));
    expect(output.textContent).not.toContain('Updated orders');
    expect(output.textContent).not.toContain('Acme');
    expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
}

async function loadOther(output: HTMLElement, { respond, pending }: Session) {
    // Act
    await respond(`/api/v1/organizations/${other}`, {
        ...membership,
        organization: { ...membership.organization, id: other, name: 'Other company' }
    });
    await waitForRender(() => expect(pending.has(`/api/v1/organizations/${other}/tags`)).toBe(true));
    await respond(`/api/v1/organizations/${other}/solutions`, []);
    expect(output.querySelector('[aria-label="Loading organization"]')).not.toBeNull();
    expect(output.textContent).not.toContain('No tabs configured');
    await respond(`/api/v1/organizations/${other}/tags`, tags);

    // Assert
    await waitForRender(() => expect(output.textContent).toContain('Your Solutions'));
    expect(output.textContent).not.toContain('Updated orders');
    expect(output.textContent).toContain('Other company');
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
                        <Route path="/orgs/:organization" element={<Solutions />} />
                    </Route>
                </Routes>
            </TestAccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const main = await loadShell(output, session);
            await refreshOrders(output, session, main);
            await switchOrganization(output, session);
            await loadOther(output, session);
        },
        { path: `/orgs/${membership.organization.id}`, client }
    );
});
