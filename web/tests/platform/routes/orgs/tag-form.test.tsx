// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { TagForm } from '@/platform/routes/orgs/dialogs/tag-form';

import { withMounted } from '../../../render';
import { membership } from '../../render';
import { tags } from './tag-fixture';

function tabDraft(mode: string) {
    const writes: unknown[] = [];
    const completed = vi.fn<() => Promise<void>>().mockResolvedValue();
    const events = userEvent.setup();
    const tag = mode === 'edit' ? tags[1] : null;
    const path = `/api/v1/organizations/${membership.organization.id}/tags`;
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (
            request.method !== (mode === 'edit' ? 'PATCH' : 'POST') ||
            new URL(request.url).pathname !== (tag ? `${path}/${tag.id}` : path)
        ) {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        writes.push(await request.json());
        return writes.length === 1
            ? Response.json({ detail: 'Unavailable' }, { status: 503 })
            : new Response(null, { status: 204 });
    });
    return {
        tag,
        writes,
        completed,
        events,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof tabDraft>;

function tabControls(mode: string) {
    const dialog = document.querySelector('[role="dialog"]');
    const input = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const submit = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!input || !submit) throw new Error('Expected the tab name and submit action');
    expect(input.value).toBe(mode === 'edit' ? 'Operations' : '');
    return { input, submit, dialog };
}

type Controls = ReturnType<typeof tabControls>;

async function validateName({ input, submit, dialog }: Controls, { events, writes, completed }: Session) {
    await act(async () => {
        await events.clear(input);
        await events.click(submit);
    });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(dialog?.querySelector('[role="alert"]')).not.toBeNull();
    expect(writes).toEqual([]);
    expect(completed).not.toHaveBeenCalled();
}

async function selectIcon(events: ReturnType<typeof userEvent.setup>) {
    const icon = document.querySelector<HTMLElement>('#tag-icon');

    if (!icon) throw new Error('Expected the tab icon picker');
    await act(async () => {
        await events.clear(icon);
        await events.type(icon, 'Tools');
    });
    const tools = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === 'Tools'
    );

    if (!tools) throw new Error('Expected the searched Tools icon');
    await act(async () => events.click(tools));
}

async function submitDraft({ input, dialog, submit }: Controls, { writes, events, completed }: Session, mode: string) {
    await act(async () => events.type(input, '  Finance  '));
    if (mode === 'create') await selectIcon(events);
    await act(async () => events.click(submit));
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Could not save the tab.'));
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.value).toBe('  Finance  ');
    const payload = { name: 'Finance', icon: 'wrench' };
    expect(writes).toEqual([payload]);
    expect(completed).not.toHaveBeenCalled();
    return payload;
}

it.each(['create', 'edit'] as const)(
    'validates and retries a %s tab name without losing the draft or icon',
    async (mode) => {
        using session = tabDraft(mode);
        const { tag, completed, writes, events } = session;
        const close = vi.fn<() => void>();
        await withMounted(
            <TagForm
                path={`/api/v1/organizations/${membership.organization.id}/tags`}
                tag={tag}
                onSaved={completed}
                onClose={close}
            />,
            async () => {
                const controls = tabControls(mode);
                await validateName(controls, session);
                const payload = await submitDraft(controls, session, mode);
                expect(close).not.toHaveBeenCalled();
                await act(async () => events.click(controls.submit));
                await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
                expect(completed).toHaveBeenCalledOnce();
                expect(writes).toEqual([payload, payload]);
            }
        );
    }
);
