// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { SolutionTags } from '@/platform/routes/orgs/dialogs/solution-tags';

import { withMounted } from '../../../render';
import { membership } from '../../render';
import { tags } from './tag-fixture';

function assignments() {
    const writes: unknown[] = [];
    const completed = vi.fn<() => void>();
    const user = userEvent.setup();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (
            request.method !== 'PATCH' ||
            new URL(request.url).pathname !==
                `/api/v1/organizations/${membership.organization.id}/solutions/00000000-0000-4000-8000-000000000004/tags`
        ) {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        writes.push(await request.json());

        return new Response(null, { status: 204 });
    });
    return {
        writes,
        user,
        completed,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

function tagPicker(edit: string) {
    const dialog = document.querySelector('[role="dialog"]');

    const label = [...(dialog?.querySelectorAll('label') ?? [])].find(
        (candidate) => candidate.textContent?.trim() === 'Tags'
    );

    const picker = label?.control;

    if (!dialog || !(picker instanceof HTMLInputElement)) throw new Error('Expected the tag editor');

    expect(picker.closest('[data-slot="combobox-chips"]')?.textContent).toContain('Purchases');
    if (edit === 'unknown') {
        expect(picker.closest('[data-slot="combobox-chips"]')?.textContent).toContain(
            '00000000-0000-4000-8000-000000000099'
        );
    }
    return { dialog, picker };
}

type Picker = ReturnType<typeof tagPicker>;

async function addOperations({ picker }: Picker, user: ReturnType<typeof userEvent.setup>) {
    await act(async () => user.click(picker));
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    const operations = options.find((option) => option.textContent?.includes('Operations'));

    if (!operations) throw new Error('Expected the Operations option');

    expect(options.some((option) => option.textContent?.includes('All Solutions'))).toBe(false);
    await act(async () => user.click(operations));
    await act(async () => user.keyboard('{Escape}'));
}

async function clearTags({ dialog, picker }: Picker) {
    const clear = dialog.querySelector<HTMLButtonElement>('button[data-slot="combobox-chip-remove"]');

    if (!clear) throw new Error('Expected the clear selection action');

    await act(async () => clear.click());
    expect(picker.placeholder).toBe('Select tags');
    expect(dialog.querySelector('[data-slot="combobox-chip"]')).toBeNull();
}

async function submitTags({ dialog }: Picker) {
    const form = dialog.querySelector('form');
    const submit = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!form || !submit) throw new Error('Expected the tag form');

    await act(async () => form.requestSubmit(submit));
}

function expectedTags(edit: string) {
    let expectedIds = [tags[0].id];
    if (edit === 'cleared') {
        expectedIds = [];
    } else if (edit === 'unknown') {
        expectedIds = [tags[0].id, '00000000-0000-4000-8000-000000000099', tags[1].id];
    }
    return expectedIds;
}

it.each(['unchanged', 'cleared', 'unknown'] as const)('submits only explicit tag edits: %s', async (edit) => {
    // Arrange an existing assignment and observe only the external write boundary.
    using session = assignments();
    const { writes, user, completed } = session;
    await withMounted(
        <SolutionTags
            base={`/api/v1/organizations/${membership.organization.id}`}
            tags={tags}
            solution={{
                id: '00000000-0000-4000-8000-000000000004',
                name: 'Purchase approvals',
                tag_ids: edit === 'unknown' ? [tags[0].id, '00000000-0000-4000-8000-000000000099'] : [tags[0].id]
            }}
            onSaved={async () => noop()}
            onClose={completed}
        />,
        async () => {
            const picker = tagPicker(edit);
            if (edit === 'unknown') await addOperations(picker, user);
            if (edit === 'cleared') await clearTags(picker);
            expect(writes).toEqual([]);
            await submitTags(picker);
            await vi.waitFor(() => expect(completed).toHaveBeenCalledOnce());
            expect(writes).toEqual([{ tag_ids: expectedTags(edit) }]);
        }
    );
});
