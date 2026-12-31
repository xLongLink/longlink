// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import SolutionSettings from '@/platform/routes/orgs/solution-settings';

import { mockFetch } from '../../../http';
import { referencedElement, waitForRender, withMounted } from '../../../render';
import { membership } from '../../render';
import { base, withOrganizationSettings } from './settings-fixture';
import { solution } from './solution-fixture';

/** Loads a populated settings table through the real query and response schema. */
async function withSolutions(role: OrganizationContext['role'], check: (output: HTMLElement) => Promise<void>) {
    using transport = mockFetch((request, path) => {
        if (request.method === 'GET' && path === `/api/v1/organizations/${membership.organization.id}/solutions`) {
            return Response.json([solution]);
        }

        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    await withMounted(
        <ApiProvider platformSession>
            <Suspense fallback={<p>Loading solutions</p>}>
                <SolutionSettings membership={{ ...membership, role, tags: [], activeTag: undefined }} />
            </Suspense>
        </ApiProvider>,
        async (output) => {
            await waitForRender(() => expect(output.querySelector('tbody tr')?.textContent).toContain(solution.name));
            await check(output);
        }
    );
}

it('shows existing solutions without creation or row actions to readers', async () => {
    // Act
    await withSolutions('read', async (output) => {
        const row = output.querySelector('tbody tr');

        if (!row) throw new Error('Expected the existing solution row');

        // Assert
        expect(output.querySelector('h2')?.textContent).toBe('Solutions');
        expect(row.querySelector('a')?.getAttribute('href')).toBe(
            `/editor/orgs/${membership.organization.id}/solutions/${solution.id}`
        );
        expect(row.textContent).toContain('1.2.0');
        expect(row.querySelector('button[aria-haspopup="menu"]')).toBeNull();
        expect(output.textContent).not.toContain('New Solution');
        expect(output.textContent).not.toContain('Permissions');
    });
});

it('reports a failed publication once and lets the owner retry without changing visibility early', async () => {
    // Arrange
    let published = false;
    let attempts = 0;
    using transport = mockFetch(async (request, path) => {
        if (request.method === 'GET' && path === `${base}/solutions`) {
            return Response.json([{ ...solution, public: published }]);
        }
        if (request.method === 'PATCH' && path === `/api/v1/solutions/${solution.id}/visibility`) {
            attempts += 1;
            if (attempts === 1) throw new Error('Transport details');
            published = (await request.json()).public;
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });

    await withOrganizationSettings(
        { access: membership, memberRows: [], fragment: 'solutions', expectedErrors: [expect.any(Error)] },
        async (output, client) => {
            const path = `/api/v1/public/solutions/${solution.id}`;
            const page = ['api', '/api/v1/public/solutions?page=2'];
            const source = ['api', 'solution-view', `${path}/proxy/views.json`, 'orders.jsx'];
            const unrelated = ['api', 'solution-view', `${path}0/proxy/views.json`, 'orders.jsx'];
            for (const key of [page, source, unrelated]) {
                client.setQueryDefaults(key, { gcTime: Infinity });
                client.setQueryData(key, 'cached');
            }
            await waitForRender(() => expect(output.querySelector('[role="switch"]')).not.toBeNull());
            const toggle = output.querySelector<HTMLElement>('[role="switch"]');
            if (!toggle) throw new Error('Missing visibility switch');

            // Act
            await act(async () => toggle.click());
            const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
                (button) => button.textContent === 'Make public'
            );
            if (!confirm) throw new Error('Missing publication confirmation');
            await act(async () => confirm.click());

            // Assert
            await waitForRender(() => expect(confirm.disabled).toBe(false));
            expect(toggle.getAttribute('aria-checked')).toBe('false');
            expect(document.querySelector('[role="alertdialog"] [role="alert"]')).toBeNull();
            await act(async () => confirm.click());
            await waitForRender(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
            expect(client.getQueryState(page)?.isInvalidated).toBe(true);
            expect(client.getQueryState(source)?.isInvalidated).toBe(true);
            expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
        }
    );
});

const tagId = '00000000-0000-4000-8000-000000000005';

function tagTransport() {
    const events = userEvent.setup();
    const writes: unknown[] = [];
    let tagIds = [tagId];
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const transport = mockFetch(async (request, path) => {
        if (request.method === 'GET' && path === `${base}/solutions`) {
            if (writes.length > 0) return refresh;
            return Response.json([{ ...solution, tag_ids: tagIds }]);
        }
        if (request.method === 'PATCH' && path === `${base}/solutions/${solution.id}/tags`) {
            writes.push(await request.json());
            tagIds = [];
            return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${request.method} ${path}`);
    });
    return {
        events,
        writes,
        refresh() {
            finishRefresh(Response.json([{ ...solution, tag_ids: tagIds }]));
        },
        [Symbol.dispose]() {
            finishRefresh(Response.json([solution]));
            transport.mockRestore();
        }
    };
}

type User = ReturnType<typeof userEvent.setup>;

async function openTags(output: HTMLElement, events: User) {
    await waitForRender(() => expect(output.querySelector('tbody tr')?.textContent).toContain(solution.name));
    const trigger = output.querySelector<HTMLButtonElement>('tbody tr button[aria-haspopup="menu"]');
    if (!trigger) throw new Error('Missing Solution actions');

    // Act
    await act(async () => events.click(trigger));
    const tags = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent?.trim() === 'Tags'
    );
    if (!tags) throw new Error('Missing Tags action');
    await act(async () => events.click(tags));
}

async function removeTags(events: User) {
    // Assert
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(`Tags for ${solution.name}`);
    expect(dialog?.querySelector('[data-slot="combobox-chip"]')?.textContent).toContain(tagId);

    const clear = dialog?.querySelector<HTMLButtonElement>('button[data-slot="combobox-chip-remove"]');
    const save = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Save');
    if (!clear || !save) throw new Error('Missing tag editing controls');

    // Act
    await act(async () => events.click(clear));
    await act(async () => events.click(save));
    return { dialog, save };
}

it('opens row tags with the existing assignment and saves edits before closing', async () => {
    // Arrange
    using session = tagTransport();
    const { events, writes } = session;
    await withMounted(
        <ApiProvider platformSession>
            <Suspense fallback={<p>Loading solutions</p>}>
                <SolutionSettings membership={{ ...membership, tags: [], activeTag: undefined }} />
            </Suspense>
        </ApiProvider>,
        async (output) => {
            await openTags(output, events);
            const { dialog, save } = await removeTags(events);
            // Assert
            await vi.waitFor(() => expect(writes).toEqual([{ tag_ids: [] }]));
            expect(document.querySelector('[role="dialog"]')).toBe(dialog);
            expect(save.disabled).toBe(true);

            // Act
            await act(async () => session.refresh());
            // Assert
            await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        }
    );
});

it('discards the tag editor when a refreshed solution list no longer contains its target', async () => {
    // Arrange
    const client = new QueryClient({ defaultOptions: { queries: { refetchOnMount: false } } });
    const key = ['api', `/api/v1/organizations/${membership.organization.id}/solutions`];
    client.setQueryData(key, [solution]);
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                throw error;
            }}
        >
            <SolutionSettings membership={{ ...membership, tags: [], activeTag: undefined }} />
        </ApiErrorContext>,
        async (output) => {
            await openTags(output, userEvent.setup());
            expect(document.querySelector('[role="dialog"]')?.textContent).toContain(`Tags for ${solution.name}`);

            // Act
            await act(async () => {
                client.setQueryData(key, []);
            });

            // Assert
            await waitForRender(() => expect(output.textContent).not.toContain(solution.name));
            expect(document.querySelector('[role="dialog"]')).toBeNull();
        },
        { client }
    );
});

it.each([
    { role: 'maintain', actions: ['Tags', 'Update', 'Logs', 'Delete'] },
    { role: 'admin', actions: ['Permissions', 'Tags', 'Update', 'Logs', 'Delete'] }
] as const)('offers authorized solution actions to $role callers', async ({ role, actions }) => {
    // Arrange
    await withSolutions(role, async (output) => {
        const row = output.querySelector('tbody tr');
        const trigger = row?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');

        if (!trigger) throw new Error('Expected actions for the existing solution');

        // Act
        await act(async () => trigger.click());

        const menu = referencedElement(trigger.getAttribute('aria-controls'));

        if (!menu) throw new Error('Expected the open solution menu');

        // Assert
        expect(output.textContent).toContain('New Solution');
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        expect(Array.from(menu.querySelectorAll('[role="menuitem"]'), (item) => item.textContent?.trim())).toEqual(
            actions
        );
    });
});
