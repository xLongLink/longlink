// @vitest-environment happy-dom
import { useQueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary, ApiProvider } from '@/components/api';
import { zSolutionResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import Organizations from '@/platform/routes/admin/organizations';
import Solutions from '@/platform/routes/admin/solutions';

import { withMounted } from '../../../render';
import { membership, TestAccountProvider, user } from '../../render';

const { organization } = membership;
const solution = zSolutionResponse.parse({
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Orders',
    description: null,
    status: 'running',
    deployment_pending: false,
    desired_revision_id: null,
    deployed_revision_id: null,
    organization,
    image_desired: 'registry.example.com/orders:latest',
    created_at: '2026-10-16T12:00:00Z'
});

function Refresh() {
    const client = useQueryClient();

    return (
        <button
            type="button"
            onClick={() => {
                void client.invalidateQueries({ queryKey: ['api'] });
            }}
        >
            Refresh rows
        </button>
    );
}

for (const { name, Page, item } of [
    { name: 'organizations', Page: Organizations, item: organization },
    { name: 'solutions', Page: Solutions, item: solution }
]) {
    function listing() {
        const actor = userEvent.setup();
        const deletions: string[] = [];
        let present = true;

        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
            const request = input instanceof Request ? input : new Request(input, options);
            const path = new URL(request.url).pathname;

            if (request.method === 'DELETE') {
                deletions.push(path);
                if (deletions.length === 1) return Response.json({ detail: 'Deletion unavailable' }, { status: 503 });
                present = false;

                return new Response(null, { status: 204 });
            }

            expect(path).toBe(`/api/v1/${name}`);

            return Response.json({ items: present ? [item] : [], total: present ? 1 : 0 });
        });
        return {
            actor,
            deletions,
            setPresent(value: boolean) {
                present = value;
            },
            [Symbol.dispose]() {
                transport.mockRestore();
            }
        };
    }

    type Listing = ReturnType<typeof listing>;

    async function openMetadata(output: HTMLElement, { actor }: Listing) {
        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).toContain(item.name));
        if (name === 'organizations') {
            expect(output.querySelector(`a[href="/orgs/${item.id}"]`)?.textContent).toBe(item.name);
        }
        const metadata = output.querySelector<HTMLButtonElement>('button[aria-label="Metadata"]');
        const refresh = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Refresh rows');

        if (!metadata || !refresh) throw new Error('Expected metadata and refresh actions');
        await act(async () => actor.click(metadata));
        return refresh;
    }

    function expectMetadata() {
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain(item.id);
        expect(document.querySelector('[role="dialog"] [data-slot="badge"]')?.textContent).toBe(item.status);
        if (name === 'solutions') {
            expect(document.querySelector('[role="dialog"] time')?.getAttribute('datetime')).toBe(
                '2026-10-16T12:00:00.000Z'
            );
        }
    }

    async function restoreRow(output: HTMLElement, session: Listing, refresh: HTMLButtonElement) {
        const { actor } = session;
        session.setPresent(false);
        await act(async () => actor.click(refresh));
        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).not.toContain(item.name));
        await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());

        session.setPresent(true);
        await act(async () => actor.click(refresh));
        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).toContain(item.name));
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    }

    async function startDeletion(output: HTMLElement, { actor }: Listing) {
        const restoredMetadata = output.querySelector<HTMLButtonElement>('button[aria-label="Metadata"]');

        if (!restoredMetadata) throw new Error('Expected restored metadata action');
        await act(async () => actor.click(restoredMetadata));
        const begin = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
            (button) => button.textContent === 'Delete'
        );

        if (!begin) throw new Error('Expected metadata deletion action');
        await act(async () => actor.click(begin));
    }

    async function removeRow(output: HTMLElement, session: Listing, refresh: HTMLButtonElement) {
        const { actor } = session;
        session.setPresent(false);
        await act(async () => actor.click(refresh));
        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).not.toContain(item.name));
        const dialog = document.querySelector('[role="alertdialog"]');
        const confirm = [...(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
            (button) => button.textContent === 'Delete'
        );

        if (!confirm) throw new Error('Expected deletion confirmation');
        expect(dialog?.textContent).toContain(item.name);
        return { dialog, confirm };
    }

    async function denyDeletion(
        { actor, deletions }: Listing,
        { dialog, confirm }: Awaited<ReturnType<typeof removeRow>>
    ) {
        await act(async () => actor.click(confirm));
        await vi.waitFor(() =>
            expect(dialog?.querySelector('[role="alert"]')?.textContent).toContain('Deletion unavailable')
        );
        expect(document.querySelector('[role="alertdialog"]')).toBe(dialog);
        expect(deletions).toEqual([`/api/v1/${name}/${item.id}`]);
    }

    async function retryDeletion(
        output: HTMLElement,
        session: Listing,
        controls: { confirm: HTMLButtonElement; refresh: HTMLButtonElement }
    ) {
        const { actor, deletions } = session;
        session.setPresent(true);
        await act(async () => actor.click(controls.refresh));
        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).toContain(item.name));
        await act(async () => actor.click(controls.confirm));

        await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).not.toContain(item.name));
        await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
        expect(deletions).toEqual([`/api/v1/${name}/${item.id}`, `/api/v1/${name}/${item.id}`]);
    }

    it(`forgets missing ${name} metadata but retries deletion using the captured identity`, async () => {
        using session = listing();
        await withMounted(
            <ApiProvider platformSession>
                <TestAccountProvider account={{ ...user, administrator: true }}>
                    <Refresh />
                    <ApiBoundary>
                        <Page />
                    </ApiBoundary>
                </TestAccountProvider>
            </ApiProvider>,
            async (output) => {
                const refresh = await openMetadata(output, session);
                expectMetadata();
                await restoreRow(output, session, refresh);
                await startDeletion(output, session);
                const deletion = await removeRow(output, session, refresh);
                await denyDeletion(session, deletion);
                await retryDeletion(output, session, { refresh, confirm: deletion.confirm });
            },
            { path: `/admin/${name}` }
        );
    });
}
