// @vitest-environment happy-dom
import { act, createRef } from 'react';
import { expect, it, vi } from 'vitest';

import { ReportedError } from '@/lib/reported';
import { Link } from '@/views';
import { LinkNavigationContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { scriptUrl } from '../urls';

function downloadControl(output: HTMLElement) {
    const control = output.querySelector('a');

    if (!control) throw new Error('Expected download action');
    expect(control.getAttribute('download')).toBe('invoice.pdf');
    expect(control.getAttribute('href')).toBe('/solutions/orders/invoice.pdf');
    expect(output.querySelector('button')).toBeNull();
    return control;
}

it('allows canceling scoped downloads while preserving refs and handlers', async () => {
    const navigate = vi.fn<(path: string) => void>();
    const download = vi.fn();
    const ref = createRef<HTMLAnchorElement>();
    let activated: HTMLElement | null = null;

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
            const control = downloadControl(output);
            ref.current?.focus();
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            await act(async () => control.dispatchEvent(event));
            expect(ref.current).toBe(control);
            expect(activated).toBe(control);
            expect(document.activeElement).toBe(control);
            expect(event.defaultPrevented).toBe(true);
            expect(control.hasAttribute('aria-busy')).toBe(false);
            expect(navigate).not.toHaveBeenCalled();
        }
    );
    expect(download).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
});

async function startDownload(output: HTMLElement) {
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
    return anchor;
}

async function middleClick(anchor: HTMLAnchorElement) {
    const auxiliary = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
    await act(async () => anchor.dispatchEvent(auxiliary));
    expect(auxiliary.defaultPrevented).toBe(true);
}

it.each([
    ['invoice.pdf', false],
    [true, false],
    ['', true]
] as const)(
    'downloads scoped attachments with pending protection (filename: %s, external: %s)',
    async (filename, isExternalLink) => {
        // Arrange
        const { promise: pending, resolve: release }: PromiseWithResolvers<void> = Promise.withResolvers();
        const download = vi.fn(async () => await pending);
        const navigate = vi.fn<(path: string) => void>();

        try {
            await withMounted(
                <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download }}>
                    <Link href="/invoice.pdf" download={filename} isExternalLink={isExternalLink}>
                        Invoice
                    </Link>
                </LinkNavigationContext>,
                async (output) => {
                    const anchor = await startDownload(output);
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
                    await middleClick(anchor);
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
    scriptUrl,
    'mailto:info@longlink.dev',
    'tel:+41441234567'
])('blocks native fallback for unsupported scoped downloads: %s', async (href) => {
    // Arrange
    const download = vi.fn();
    const navigate = vi.fn<(path: string) => void>();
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
            <LinkNavigationContext
                value={{ baseUrl: '/solutions/orders', navigate: vi.fn<(path: string) => void>(), download }}
            >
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
