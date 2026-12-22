// @vitest-environment happy-dom

import userEvent from '@testing-library/user-event';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { ReportedError } from '@/lib/reported';
import { Button, Link } from '@/views';
import { LinkNavigationContext } from '@/views/capabilities';

import { withMounted } from '../render';

it.each([false, true])(
    'keeps disabled actions discoverable without keyboard or click actions (file: %s)',
    async (file) => {
        const action = vi.fn();
        const user = userEvent.setup();

        await withMounted(
            file ? (
                <LinkNavigationContext
                    value={{
                        baseUrl: '/solutions/orders',
                        navigate: vi.fn<(path: string) => void>(),
                        download: vi.fn()
                    }}
                >
                    <Link href="/invoice.pdf" download="invoice.pdf" disabled onClick={action}>
                        Unavailable
                    </Link>
                </LinkNavigationContext>
            ) : (
                <Button variant="link" focusableWhenDisabled disabled onClick={action}>
                    Unavailable
                </Button>
            ),
            async (output) => {
                const control = output.querySelector<HTMLElement>('a, button');

                if (!control) throw new Error('Expected link control');
                await act(async () => user.tab());
                expect(document.activeElement).toBe(control);
                expect(control.getAttribute('aria-disabled')).toBe('true');
                expect(control.tagName).toBe(file ? 'A' : 'BUTTON');
                expect(control.hasAttribute('href')).toBe(false);
                await act(async () => user.keyboard('{Enter} '));
                await act(async () => control.click());
                expect(action).not.toHaveBeenCalled();
            }
        );
    }
);

async function activateDisabled(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const anchor = output.querySelector('a');

    if (!anchor) throw new Error('Expected navigation link');

    await act(async () => user.tab());
    expect(document.activeElement).toBe(anchor);
    expect(anchor.hasAttribute('href')).toBe(false);
    await act(async () => user.keyboard('{Enter}'));
    await act(async () => anchor.click());
    return anchor;
}

it('blocks disabled navigation and its callback until enabled', async () => {
    const navigate = vi.fn<(path: string) => void>();
    const action = vi.fn();
    const user = userEvent.setup();

    function Navigation() {
        const [disabled, setDisabled] = useState(true);

        return (
            <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download: vi.fn() }}>
                <Link href="/orders" disabled={disabled} onClick={action}>
                    Orders
                </Link>
                <button type="button" onClick={() => setDisabled(false)}>
                    Enable
                </button>
            </LinkNavigationContext>
        );
    }

    await withMounted(<Navigation />, async (output) => {
        const anchor = await activateDisabled(output, user);
        expect(action).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        await act(async () => output.querySelector('button')?.click());
        await act(async () => anchor.click());
        expect(action).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/orders');
    });
});

it.each([false, true])('recovers from an already-reported action failure (async: %s)', async (asynchronous) => {
    // Arrange
    const failure = new ReportedError('Request already reported');
    const action = vi.fn();

    function Action() {
        const [message, setMessage] = useState('Ready');

        return (
            <>
                <output>{message}</output>
                <Button
                    variant="link"
                    onClick={(): void | Promise<void> => {
                        action();
                        if (action.mock.calls.length === 1) {
                            if (asynchronous) return Promise.reject(failure);
                            throw failure;
                        }
                        setMessage('Saved');
                        if (asynchronous) return Promise.resolve();
                    }}
                >
                    Retry
                </Button>
            </>
        );
    }

    const user = userEvent.setup();
    await withMounted(<Action />, async (output) => {
        const control = output.querySelector('button');

        if (!control) throw new Error('Expected retry action');
        // Act
        await act(async () => user.click(control));

        // Assert
        expect(action).toHaveBeenCalledTimes(1);
        expect(output.querySelector('output')?.textContent).toBe('Ready');
        expect(control.hasAttribute('aria-busy')).toBe(false);
        await act(async () => user.click(control));
        expect(action).toHaveBeenCalledTimes(2);
        expect(output.querySelector('output')?.textContent).toBe('Saved');
        expect(control.hasAttribute('aria-busy')).toBe(false);
    });
});
