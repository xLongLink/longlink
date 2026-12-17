// @vitest-environment happy-dom
import { useLocation } from 'react-router';
import { it, expect, vi } from 'vite-plus/test';
import { act, createRef, useState } from 'react';
import userEvent from '@testing-library/user-event';
import { renderStatic, withMounted } from '../../render';
import { Link } from '@xlonglink/core/views/action/link';
import { Button } from '@xlonglink/core/views/action/button';
import { ReportedError } from '@xlonglink/core/views/lib/reported';
import { LinkNavigationContext } from '@xlonglink/core/views/lib/view-capabilities';

it('delegates ordinary solution navigation while preserving canceled, modified and middle clicks', async () => {
    const navigate = vi.fn();
    let cancel = false;

    await withMounted(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download: vi.fn() }}>
            <Link href="/invoices" onClick={(event) => cancel && event.preventDefault()}>
                Invoices
            </Link>
        </LinkNavigationContext>,
        async (output) => {
            const anchor = output.querySelector('a');

            if (!anchor) throw new Error('Expected navigation link');
            expect(anchor.getAttribute('href')).toBe('/solutions/orders/invoices');

            for (const gesture of [
                { ctrlKey: true },
                { metaKey: true },
                { shiftKey: true },
                { altKey: true },
                { button: 1 }
            ]) {
                const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...gesture });
                await act(async () => anchor.dispatchEvent(event));
                expect(event.defaultPrevented).toBe(false);
            }

            cancel = true;
            await act(async () => anchor.click());
            expect(navigate).not.toHaveBeenCalled();
            cancel = false;
            await act(async () => anchor.click());
            expect(navigate).toHaveBeenCalledExactlyOnceWith('/invoices');
        }
    );
});

it.each(['javascript:alert(1)', 'https://user:password@example.com/private', '../users'])(
    'withholds unsafe destination %s without delegating it to the host',
    async (href) => {
        const navigate = vi.fn();

        await withMounted(
            <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download: vi.fn() }}>
                <Link href={href}>Unsafe</Link>
            </LinkNavigationContext>,
            async (output) => {
                const anchor = output.querySelector('a');

                if (!anchor) throw new Error('Expected navigation link');
                expect(anchor.hasAttribute('href')).toBe(false);
                for (const modifiers of [{}, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
                    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers });
                    await act(async () => anchor.dispatchEvent(event));
                    expect(event.defaultPrevented).toBe(true);
                }
                expect(navigate).not.toHaveBeenCalled();
            }
        );
    }
);

it('opens validated external destinations outside the frame without an opener', () => {
    const output = renderStatic(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate: vi.fn(), download: vi.fn() }}>
            <Link href="https://example.com/docs">Docs</Link>
        </LinkNavigationContext>
    );

    const anchor = output.querySelector('a');

    expect(anchor?.getAttribute('href')).toBe('https://example.com/docs');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
});

it.each([
    ['mailto:info@longlink.dev?subject=Hello', false],
    ['tel:+41441234567', false],
    ['mailto:info@longlink.dev?subject=Hello', true],
    ['tel:+41441234567', true]
] as const)('leaves scoped contact navigation to the browser: %s (external: %s)', async (href, isExternalLink) => {
    // Arrange
    const navigate = vi.fn();
    const download = vi.fn();

    await withMounted(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download }}>
            <Link href={href} isExternalLink={isExternalLink}>
                Contact
            </Link>
        </LinkNavigationContext>,
        async (output) => {
            const anchor = output.querySelector('a');
            if (!anchor) throw new Error('Expected contact link');
            let preventedByApp = true;
            output.addEventListener(
                'click',
                (event) => {
                    preventedByApp = event.defaultPrevented;
                    event.preventDefault();
                },
                { once: true }
            );

            // Act
            await act(async () => anchor.click());

            // Assert
            expect(anchor.getAttribute('href')).toBe(href);
            expect(anchor.hasAttribute('target')).toBe(false);
            expect(anchor.textContent).toBe('Contact');
            expect(preventedByApp).toBe(false);
            expect(navigate).not.toHaveBeenCalled();
            expect(download).not.toHaveBeenCalled();
        }
    );
});

it('leaves downloads, mail targets and new tabs to the browser inside the Platform router', async () => {
    function Location() {
        const { pathname } = useLocation();

        return <output>{pathname}</output>;
    }

    await withMounted(
        <>
            <Link href="mailto:info@longlink.dev">Email</Link>
            <Link href="/report.pdf" download="report.pdf">
                Report
            </Link>
            <Link href="/pricing" target="_blank" rel="author">
                Pricing
            </Link>
            <Location />
        </>,
        async (output) => {
            const [email, report, pricing] = output.querySelectorAll('a');
            if (!email || !report || !pricing) throw new Error('Expected native anchors');

            expect(email.getAttribute('href')).toBe('mailto:info@longlink.dev');
            expect(report.download).toBe('report.pdf');
            expect(pricing.target).toBe('_blank');
            expect(pricing.rel.split(' ')).toEqual(expect.arrayContaining(['author', 'noopener', 'noreferrer']));

            for (const link of [email, report, pricing]) {
                let preventedByApp: boolean | undefined;
                const preventNavigation = (event: MouseEvent) => {
                    preventedByApp = event.defaultPrevented;
                    event.preventDefault();
                };

                document.addEventListener('click', preventNavigation, { once: true });
                try {
                    await act(async () => link.click());
                } finally {
                    document.removeEventListener('click', preventNavigation);
                }

                expect(preventedByApp).toBe(false);
                expect(output.querySelector('output')?.textContent).toBe('/');
            }
        }
    );
});

it('allows canceling scoped downloads while preserving refs and handlers', async () => {
    const navigate = vi.fn();
    const download = vi.fn();
    const ref = createRef<HTMLElement>();
    let activated: HTMLElement | undefined;

    await withMounted(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download }}>
            <Link
                ref={ref}
                href="/invoice.pdf"
                download="invoice.pdf"
                onClick={(event) => {
                    activated = event.currentTarget;
                    event.preventDefault();
                }}
            >
                Invoice
            </Link>
        </LinkNavigationContext>,
        async (output) => {
            const control = output.querySelector('a');

            if (!control) throw new Error('Expected download action');
            expect(control.getAttribute('download')).toBe('invoice.pdf');
            expect(control.getAttribute('href')).toBe('/solutions/orders/invoice.pdf');
            expect(output.querySelector('button')).toBeNull();
            ref.current?.focus();
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            await act(async () => control.dispatchEvent(event));
            expect(ref.current).toBe(control);
            expect(activated).toBe(control);
            expect(document.activeElement).toBe(control);
            expect(event.defaultPrevented).toBe(true);
            expect(control.hasAttribute('aria-busy')).toBe(false);
            expect(navigate).not.toHaveBeenCalled();
            expect(download).not.toHaveBeenCalled();
        }
    );
    expect(ref.current).toBeNull();
});

it.each([false, true])(
    'keeps disabled actions discoverable without keyboard or click actions (file: %s)',
    async (file) => {
        const action = vi.fn();
        const user = userEvent.setup();

        await withMounted(
            file ? (
                <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate: vi.fn(), download: vi.fn() }}>
                    <Link href="/invoice.pdf" download="invoice.pdf" disabled onClick={action}>
                        Unavailable
                    </Link>
                </LinkNavigationContext>
            ) : (
                <Link disabled onClick={action}>
                    Unavailable
                </Link>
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

it.each([Link, Button])(
    '%s preserves keyboard focus and blocks duplicate actions without submitting the form',
    async (Action) => {
        let release = () => {};

        const pending = new Promise<void>((resolve) => {
            release = resolve;
        });

        const action = vi.fn(() => pending);
        const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
        const user = userEvent.setup();

        try {
            await withMounted(
                <form onSubmit={submit}>
                    <Action onClick={action}>Save</Action>
                </form>,
                async (output) => {
                    const control = output.querySelector('button');

                    if (!control) throw new Error('Expected action button');

                    await act(async () => user.tab());
                    await act(async () => user.keyboard('{Enter}'));
                    expect(action).toHaveBeenCalledTimes(1);
                    expect(control.getAttribute('aria-busy')).toBe('true');
                    expect(document.activeElement).toBe(control);
                    await act(async () => user.keyboard('{Enter} '));
                    await act(async () => control.click());
                    expect(action).toHaveBeenCalledTimes(1);
                    expect(submit).not.toHaveBeenCalled();

                    await act(async () => {
                        release();
                        await pending;
                    });
                    expect(control.hasAttribute('aria-busy')).toBe(false);
                    expect(document.activeElement).toBe(control);
                    await act(async () => user.keyboard(' '));
                    expect(action).toHaveBeenCalledTimes(2);
                    expect(submit).not.toHaveBeenCalled();
                }
            );
        } finally {
            release();
        }
    }
);

it('blocks disabled navigation and its callback until enabled', async () => {
    const navigate = vi.fn();
    const action = vi.fn();
    const user = userEvent.setup();

    function Navigation() {
        const [disabled, setDisabled] = useState(true);

        return (
            <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download: vi.fn() }}>
                <Link href="/orders" disabled={disabled} onClick={action}>
                    Orders
                </Link>
                <button onClick={() => setDisabled(false)}>Enable</button>
            </LinkNavigationContext>
        );
    }

    await withMounted(<Navigation />, async (output) => {
        const anchor = output.querySelector('a');

        if (!anchor) throw new Error('Expected navigation link');

        await act(async () => user.tab());
        expect(document.activeElement).toBe(anchor);
        expect(anchor.hasAttribute('href')).toBe(false);
        await act(async () => user.keyboard('{Enter}'));
        await act(async () => anchor.click());
        expect(action).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        await act(async () => output.querySelector('button')?.click());
        await act(async () => anchor.click());
        expect(action).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/orders');
    });
});

it('commits callback state updates before the returned promise settles', async () => {
    // Arrange
    let release = () => {};

    const pending = new Promise<void>((resolve) => {
        release = resolve;
    });
    const action = vi.fn();

    function Action() {
        const [message, setMessage] = useState('Ready');

        return (
            <>
                <output>{message}</output>
                <Link
                    onClick={(event) => {
                        action(event.defaultPrevented);
                        setMessage('Saving');

                        return pending;
                    }}
                >
                    Save
                </Link>
            </>
        );
    }

    try {
        await withMounted(<Action />, async (output) => {
            const control = output.querySelector('button');
            if (!control) throw new Error('Expected action button');

            // Act
            await act(async () => {
                control.click();
                control.click();
            });

            // Assert
            expect(action).toHaveBeenCalledExactlyOnceWith(false);
            expect(output.querySelector('output')?.textContent).toBe('Saving');
            expect(output.querySelector('button')?.getAttribute('aria-busy')).toBe('true');
            await act(async () => {
                release();
                await pending;
            });
            expect(output.querySelector('button')?.hasAttribute('aria-busy')).toBe(false);
        });
    } finally {
        release();
    }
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
                <Link
                    onClick={() => {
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
                </Link>
            </>
        );
    }

    await withMounted(<Action />, async (output) => {
        const control = output.querySelector('button');

        if (!control) throw new Error('Expected retry action');
        const user = userEvent.setup();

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

it.each(['invoice.pdf', true] as const)(
    'downloads scoped attachments with pending protection (filename: %s)',
    async (filename) => {
        // Arrange
        let release = () => {};
        const pending = new Promise<void>((resolve) => {
            release = resolve;
        });
        const download = vi.fn(async () => await pending);
        const navigate = vi.fn();

        try {
            await withMounted(
                <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download }}>
                    <Link href="/invoice.pdf" download={filename}>
                        Invoice
                    </Link>
                </LinkNavigationContext>,
                async (output) => {
                    const anchor = output.querySelector('a');
                    if (!anchor) throw new Error('Expected attachment link');
                    const first = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });

                    // Act
                    await act(async () => {
                        anchor.dispatchEvent(first);
                        anchor.click();
                    });

                    // Assert
                    expect(first.defaultPrevented).toBe(true);
                    expect(download).toHaveBeenCalledExactlyOnceWith(
                        '/invoice.pdf',
                        filename === true ? 'attachment' : filename
                    );
                    expect(navigate).not.toHaveBeenCalled();
                    expect(anchor.getAttribute('aria-busy')).toBe('true');
                    await act(async () => {
                        release();
                        await pending;
                    });
                    expect(anchor.hasAttribute('aria-busy')).toBe(false);
                    expect(anchor.getAttribute('href')).toBe('/solutions/orders/invoice.pdf');
                    const auxiliary = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
                    await act(async () => anchor.dispatchEvent(auxiliary));
                    expect(auxiliary.defaultPrevented).toBe(true);
                    expect(download).toHaveBeenCalledTimes(1);
                }
            );
        } finally {
            release();
        }
    }
);

it.each([
    'https://example.com/invoice.pdf',
    '//example.com/invoice.pdf',
    '../invoice.pdf',
    'javascript:alert(1)',
    'mailto:info@longlink.dev',
    'tel:+41441234567'
])('blocks native fallback for unsupported scoped downloads: %s', async (href) => {
    // Arrange
    const download = vi.fn();
    const navigate = vi.fn();
    await withMounted(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download }}>
            <Link href={href} download="invoice.pdf">
                Invoice
            </Link>
        </LinkNavigationContext>,
        async (output) => {
            const anchor = output.querySelector('a');
            if (!anchor) throw new Error('Expected attachment link');
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });

            // Act
            await act(async () => anchor.dispatchEvent(event));

            // Assert
            expect(event.defaultPrevented).toBe(true);
            expect(anchor.hasAttribute('href')).toBe(false);
            expect(download).not.toHaveBeenCalled();
            expect(navigate).not.toHaveBeenCalled();
        }
    );
});

it.each([new ReportedError('Already reported'), new DOMException('Canceled', 'AbortError')])(
    'recovers from a handled scoped download failure: %s',
    async (failure) => {
        // Arrange
        const download = vi.fn().mockRejectedValue(failure);
        await withMounted(
            <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate: vi.fn(), download }}>
                <Link href="/invoice.pdf" download="invoice.pdf">
                    Invoice
                </Link>
            </LinkNavigationContext>,
            async (output) => {
                const anchor = output.querySelector('a');
                if (!anchor) throw new Error('Expected attachment link');

                // Act
                await act(async () => anchor.click());
                await act(async () => anchor.click());

                // Assert
                expect(download).toHaveBeenCalledTimes(2);
                expect(anchor.hasAttribute('aria-busy')).toBe(false);
            }
        );
    }
);

it.each([true, false, 'invoice.pdf'])('preserves native download semantics outside Views: %s', async (download) => {
    // Arrange
    await withMounted(
        <Link href="/invoice.pdf" download={download}>
            Invoice
        </Link>,
        async (output) => {
            const anchor = output.querySelector('a');
            if (!anchor) throw new Error('Expected native attachment link');
            let prevented = true;
            output.addEventListener(
                'click',
                (event) => {
                    prevented = event.defaultPrevented;
                    event.preventDefault();
                },
                { once: true }
            );

            // Act
            await act(async () => anchor.click());

            // Assert
            expect(prevented).toBe(download === false);
            expect(anchor.getAttribute('download')).toBe(download === false ? null : download === true ? '' : download);
            expect(anchor.getAttribute('href')).toBe('/invoice.pdf');
        }
    );
});
