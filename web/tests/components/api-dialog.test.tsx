// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { Dialog } from '@xlonglink/core/ui';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { useApiError } from '@/lib/errors';

import { withMounted } from '../render';
import { post } from './api-request';

/** Opens the same modal primitives used by the account and settings workflows. */
function MembershipDialog() {
    const reportError = useApiError();
    const [open, setOpen] = useState(false);

    const content = (
        <>
            <button
                type="button"
                onClick={() => {
                    void post('/api/v1/membership', reportError);
                }}
            >
                Change membership
            </button>
            <button type="button" onClick={() => setOpen(false)}>
                Keep membership
            </button>
        </>
    );

    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                Open membership
            </button>
            <Dialog title="Membership" open={open} onOpenChange={setOpen}>
                {content}
            </Dialog>
        </>
    );
}

async function openDialog(output: HTMLElement) {
    const events = userEvent.setup();
    const opener = output.querySelector('button');

    if (!opener) throw new Error('Missing modal opener');
    await act(async () => events.click(opener));

    const modal = document.querySelector('[role="dialog"]');

    if (!modal) throw new Error('Missing active membership dialog');
    return { events, opener, modal };
}

type Membership = Awaited<ReturnType<typeof openDialog>>;

async function rejectChange({ events, modal }: Membership) {
    const change = [...modal.querySelectorAll('button')].find((button) => button.textContent === 'Change membership');

    if (!change) throw new Error('Missing membership action');
    await act(async () => events.click(change));
    await vi.waitFor(() =>
        expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Membership change rejected')
    );

    const notification = document.querySelector('[data-sonner-toast]');
    expect(notification?.closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    expect(notification?.closest('[aria-hidden="true"], [inert]')).toBeNull();
    return notification;
}

async function reopenDialog({ events, modal, opener }: Membership, notification: Element | null) {
    const keep = [...modal.querySelectorAll('button')].find((button) => button.textContent === 'Keep membership');

    if (!keep) throw new Error('Missing modal close action');
    await act(async () => events.click(keep));
    await vi.waitFor(() => {
        expect(document.querySelector('[role="dialog"][data-open]')).toBeNull();
        expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
    });
    await act(async () => events.click(opener));
    await vi.waitFor(() => {
        const activeModal = document.querySelector('[role="dialog"]');

        expect(activeModal).not.toBeNull();
        expect(document.querySelector('[data-sonner-toast]')).toBe(notification);
        expect(notification?.closest('[aria-hidden="true"], [inert]')).toBeNull();
    });

    await act(async () => events.keyboard('{Escape}'));
    await vi.waitFor(() => {
        expect(document.querySelector('[role="dialog"][data-open]')).toBeNull();
        expect(document.activeElement).toBe(opener);
    });
}

async function dismissToast({ events }: Membership) {
    const dismiss = document.querySelector<HTMLButtonElement>('[aria-label="Close toast"]');

    if (!dismiss) throw new Error('Missing notification dismissal');
    await act(async () => dismiss.focus());
    expect(document.activeElement).toBe(dismiss);
    await act(async () => events.keyboard('{Enter}'));
    await vi.waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
}

it('keeps API failures in Sonner’s live region while a real dialog opens and closes', async () => {
    const transport = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ detail: 'Membership change rejected' }, { status: 403 }));

    try {
        await withMounted(
            <ApiProvider platformSession>
                <MembershipDialog />
            </ApiProvider>,
            async (output) => {
                const dialog = await openDialog(output);
                const notification = await rejectChange(dialog);
                await reopenDialog(dialog, notification);
                await dismissToast(dialog);
                expect(transport).toHaveBeenCalledTimes(1);
            }
        );
    } finally {
        transport.mockRestore();
    }
});
