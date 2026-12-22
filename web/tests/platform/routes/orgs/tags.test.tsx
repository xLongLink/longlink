// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { zOrganizationTagResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';
import TabsSection from '@/platform/routes/orgs/tags';

import { withMounted } from '../../../render';
import { membership } from '../../render';
import { tags } from './tag-fixture';

/** Connects the section to the same shared query refreshed by tab moves. */
function SharedTabs({ base }: { base: string }) {
    const [rows] = useApi(`${base}/tags`, zOrganizationTagResponse.array());

    return <TabsSection base={base} tags={rows} canMaintain />;
}

const base = `/api/v1/organizations/${membership.organization.id}`;
function tabOrder(id: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });
    client.setQueryData(['api', `${base}/tags`], tags);
    const events = userEvent.setup();
    const requests: { method: string; path: string; body?: unknown }[] = [];
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;

        if (request.method === 'POST' && path === `${base}/tags/${id}/move`) {
            requests.push({ method: request.method, path, body: await request.json() });
            return new Response(null, { status: 204 });
        }

        if (request.method === 'GET' && path === `${base}/tags`) {
            requests.push({ method: request.method, path });
            return await refresh;
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        client,
        events,
        requests,
        finishRefresh,
        [Symbol.dispose]() {
            finishRefresh(Response.json(tags));
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof tabOrder>;

function rowActions(output: HTMLElement, { events }: Session) {
    /** Opens a real row menu and returns its requested action. */
    async function action(name: string, label: string) {
        const trigger = output.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${name}"]`);

        if (!trigger) throw new Error(`Expected actions for ${name}`);
        await act(async () => events.click(trigger));
        const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
            (candidate) => candidate.textContent === label
        );

        if (!item) throw new Error(`Expected ${label}`);
        return item;
    }
    return action;
}

type Action = ReturnType<typeof rowActions>;

async function checkLimits(action: Action, { requests, events }: Session) {
    const firstUp = await action('Purchases', 'Move Up');
    expect(firstUp.getAttribute('aria-disabled')).toBe('true');
    await act(async () => events.click(firstUp));
    expect(requests).toEqual([]);
    await act(async () => events.keyboard('{Escape}'));
    const lastDown = await action('All Solutions', 'Move Down');
    expect(lastDown.getAttribute('aria-disabled')).toBe('true');
    await act(async () => events.click(lastDown));
    expect(requests).toEqual([]);
    await act(async () => events.keyboard('{Escape}'));
}

function expectPending(output: HTMLElement) {
    expect([...output.querySelectorAll('tbody tr')].map((row) => row.textContent)).toEqual([
        'Purchases',
        'Operations',
        'All Solutions'
    ]);
    const triggers = [...output.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')];
    expect(triggers).toHaveLength(3);
    expect(triggers.every((trigger) => trigger.disabled)).toBe(true);
    return triggers;
}

async function refreshOrder(output: HTMLElement, action: Action, { finishRefresh }: Session) {
    const triggers = expectPending(output);
    await act(async () => finishRefresh(Response.json([tags[1], tags[0], tags[2]])));
    await vi.waitFor(() => expect(triggers.every((trigger) => !trigger.disabled)).toBe(true));
    expect([...output.querySelectorAll('tbody tr')].map((row) => row.textContent)).toEqual([
        'Operations',
        'Purchases',
        'All Solutions'
    ]);
    const newFirstUp = await action('Operations', 'Move Up');
    expect(newFirstUp.getAttribute('aria-disabled')).toBe('true');
}

it.each([
    { direction: 'up', target: 'Operations', id: tags[1].id, label: 'Move Up' },
    { direction: 'down', target: 'Purchases', id: tags[0].id, label: 'Move Down' }
] as const)('moves a tab $direction and stays pending until the shared order refreshes', async (move) => {
    // Arrange
    using session = tabOrder(move.id);
    const { client, events, requests } = session;
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                throw error;
            }}
        >
            <SharedTabs base={base} />
        </ApiErrorContext>,
        async (output) => {
            const action = rowActions(output, session);
            await checkLimits(action, session);
            const item = await action(move.target, move.label);
            await act(async () => events.click(item));
            await vi.waitFor(() =>
                expect(requests).toEqual([
                    { method: 'POST', path: `${base}/tags/${move.id}/move`, body: { direction: move.direction } },
                    { method: 'GET', path: `${base}/tags` }
                ])
            );
            await refreshOrder(output, action, session);
        },
        { client }
    );
});
