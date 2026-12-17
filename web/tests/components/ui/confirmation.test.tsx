// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { expect, it, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { useConfirm } from '@xlonglink/core/views/hooks/use-confirm';
import { ConfirmationProvider } from '@xlonglink/core/views/action/confirmation';
import { DialogActivityContext } from '@xlonglink/core/views/lib/view-capabilities';

it('keeps keyboard focus usable during a pending destructive confirmation and restores the opener', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const operation = vi.fn(() => pending);
    const activity = vi.fn();

    /** Runs the real confirmation owner. */
    function Probe() {
        const confirm = useConfirm();
        return (
            <button
                type="button"
                onClick={() =>
                    confirm({
                        title: 'Delete order?',
                        actionLabel: 'Delete',
                        actionVariant: 'destructive',
                        onAction: operation
                    })
                }
            >
                Open
            </button>
        );
    }

    await withMounted(
        <DialogActivityContext value={activity}>
            <ConfirmationProvider>
                <Probe />
            </ConfirmationProvider>
        </DialogActivityContext>,
        async (output) => {
            const events = userEvent.setup();
            const trigger = output.querySelector('button');

            if (!trigger) throw new Error('Missing opener');

            await act(async () => events.click(trigger));
            const modal = document.querySelector('[role="alertdialog"]');

            if (!modal) throw new Error('Missing confirmation');
            expect(activity.mock.calls).toEqual([[true]]);

            const [cancel] = modal.querySelectorAll('button');

            if (!cancel) throw new Error('Missing cancel button');

            expect(document.activeElement).toBe(cancel);
            const submit = modal.querySelectorAll('button')[1];

            if (!submit) throw new Error('Missing submit button');

            await act(async () => events.click(submit));
            expect(document.activeElement).toBe(submit);
            expect(submit.getAttribute('aria-disabled')).toBe('true');
            await act(async () => events.keyboard('{Escape}'));
            expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
            await act(async () => events.tab({ shift: true }));

            expect(document.activeElement).toBe(cancel);
            expect(cancel.getAttribute('aria-disabled')).toBe('true');
            await act(async () => events.keyboard('{Enter}'));
            expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
            await act(async () => events.tab());
            expect(document.activeElement).toBe(submit);
            await act(async () => events.keyboard('{Enter} '));
            expect(operation).toHaveBeenCalledOnce();
            await act(async () => finish());
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
            expect(document.activeElement).toBe(trigger);
            expect(activity.mock.calls).toEqual([[true], [false]]);
        }
    );
});

it('retains synchronous failures for retry and commits caller state while the retry is pending', async () => {
    // Arrange
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const operation = vi
        .fn<() => Promise<void>>()
        .mockImplementationOnce(() => {
            throw new Error('Try again');
        })
        .mockReturnValue(pending);

    function Probe() {
        const confirm = useConfirm();
        const [attempts, setAttempts] = useState(0);

        return (
            <>
                <output>{attempts}</output>
                <button
                    onClick={() =>
                        confirm({
                            title: 'Delete order?',
                            actionLabel: 'Delete',
                            onAction: () => {
                                setAttempts((count) => count + 1);

                                return operation();
                            }
                        })
                    }
                >
                    Open
                </button>
                <button onClick={() => confirm({ title: 'Replacement', actionLabel: 'Replace', onAction: operation })}>
                    Replace
                </button>
            </>
        );
    }

    try {
        await withMounted(<Probe />, async (output) => {
            await act(async () => output.querySelector('button')?.click());
            const dialog = document.querySelector('[role="alertdialog"]');
            const submit = dialog?.querySelectorAll('button')[1];
            if (!submit) throw new Error('Missing submit button');

            // Act
            await act(async () => submit.click());

            // Assert
            expect(dialog?.textContent).toContain('Try again');
            expect(submit.hasAttribute('aria-busy')).toBe(false);

            await act(async () => {
                submit.click();
                submit.click();
            });
            expect(operation).toHaveBeenCalledTimes(2);
            expect(dialog?.textContent).not.toContain('Try again');
            expect(output.querySelector('output')?.textContent).toBe('2');
            expect(submit.getAttribute('aria-busy')).toBe('true');

            await act(async () => output.querySelectorAll('button')[1]?.click());
            expect(dialog?.textContent).toContain('Delete order?');
            expect(dialog?.textContent).not.toContain('Replacement');

            await act(async () => finish());
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        });
    } finally {
        finish();
    }
});

it('discards page confirmations without letting an old action close the next page dialog', async () => {
    // Arrange
    let finish = () => {};
    const pending = new Promise<void>((resolve) => {
        finish = resolve;
    });
    const firstAction = vi.fn(() => pending);
    const secondAction = vi.fn();

    function Page({ name }: { name: string }) {
        const confirm = useConfirm();
        return (
            <button
                data-open
                onClick={() =>
                    confirm({
                        title: `Delete ${name}`,
                        actionLabel: 'Delete',
                        onAction: name === 'first' ? firstAction : secondAction
                    })
                }
            >
                Open
            </button>
        );
    }

    function Scope() {
        const [page, setPage] = useState('first');
        return (
            <>
                <input aria-label="Shell draft" defaultValue="Retained" />
                <button data-next onClick={() => setPage('second')}>
                    Next page
                </button>
                <ConfirmationProvider key={page}>
                    <Page name={page} />
                </ConfirmationProvider>
            </>
        );
    }

    try {
        await withMounted(<Scope />, async (output) => {
            const draft = output.querySelector('input');
            await act(async () => output.querySelector<HTMLButtonElement>('[data-open]')?.click());
            const submit = document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1];
            if (!submit) throw new Error('Missing first confirmation');
            await act(async () => submit.click());
            expect(firstAction).toHaveBeenCalledOnce();

            // Act
            await act(async () => output.querySelector<HTMLButtonElement>('[data-next]')?.click());

            // Assert
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
            expect(output.querySelector('input')).toBe(draft);
            expect(draft?.value).toBe('Retained');

            await act(async () => output.querySelector<HTMLButtonElement>('[data-open]')?.click());
            expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Delete second');
            await act(async () => finish());
            expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('Delete second');
            expect(secondAction).not.toHaveBeenCalled();
        });
    } finally {
        finish();
    }
});
