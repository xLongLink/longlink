// @vitest-environment happy-dom
import { act } from 'react';
import { useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

import { Dropdown, Link } from '@/views';
import { LinkNavigationContext } from '@/views/capabilities';

import { renderStatic, withMounted } from '../render';
import { scriptUrl } from '../urls';

async function modifiedClicks(anchor: HTMLAnchorElement) {
    for (const gesture of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...gesture });
        await act(async () => anchor.dispatchEvent(event));
        expect(event.defaultPrevented).toBe(false);
    }
}

it('scopes dropdown navigation and blocks unsupported destinations', async () => {
    const navigate = vi.fn<(path: string) => void>();
    await withMounted(
        <LinkNavigationContext value={{ baseUrl: '/solutions/orders', navigate, download: vi.fn() }}>
            <Dropdown
                defaultOpen
                trigger="Actions"
                items={[
                    { type: 'link', label: 'Unsafe', href: '../users' },
                    { type: 'link', label: 'Invoices', href: '/invoices' }
                ]}
            />
        </LinkNavigationContext>,
        async () => {
            const links = document.querySelectorAll<HTMLAnchorElement>('a[role="menuitem"]');
            expect(links[0].hasAttribute('href')).toBe(false);
            expect(links[1].getAttribute('href')).toBe('/solutions/orders/invoices');
            await act(async () => links[1].click());
            expect(navigate).toHaveBeenCalledWith('/invoices');
        }
    );
});

it('delegates ordinary solution navigation while preserving canceled, modified and middle clicks', async () => {
    const navigate = vi.fn<(path: string) => void>();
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

            await modifiedClicks(anchor);
            cancel = true;
            await act(async () => anchor.click());
            expect(navigate).not.toHaveBeenCalled();
            cancel = false;
            await act(async () => anchor.click());
            expect(navigate).toHaveBeenCalledExactlyOnceWith('/invoices');
        }
    );
});

it.each([scriptUrl, 'https://user:password@example.com/private', '../users'])(
    'withholds unsafe destination %s without delegating it to the host',
    async (href) => {
        const navigate = vi.fn<(path: string) => void>();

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
        <LinkNavigationContext
            value={{ baseUrl: '/solutions/orders', navigate: vi.fn<(path: string) => void>(), download: vi.fn() }}
        >
            <Link href="https://example.com/docs">Docs</Link>
        </LinkNavigationContext>
    );

    const anchor = output.querySelector('a');

    expect(anchor?.getAttribute('href')).toBe('https://example.com/docs');
    expect(anchor?.getAttribute('target')).toBe('_blank');
    expect(anchor?.getAttribute('rel')).toBe('noopener noreferrer');
});

async function clickNative(anchor: HTMLAnchorElement, scope: Document | HTMLElement) {
    let preventedByApp: boolean | null = null;
    const preventNavigation = (event: Event) => {
        preventedByApp = event.defaultPrevented;
        event.preventDefault();
    };

    scope.addEventListener('click', preventNavigation, { once: true });
    try {
        await act(async () => anchor.click());
    } finally {
        scope.removeEventListener('click', preventNavigation);
    }
    return preventedByApp;
}

it.each([
    ['mailto:info@longlink.dev?subject=Hello', false],
    ['tel:+41441234567', false],
    ['mailto:info@longlink.dev?subject=Hello', true],
    ['tel:+41441234567', true]
] as const)('leaves scoped contact navigation to the browser: %s (external: %s)', async (href, isExternalLink) => {
    // Arrange
    const navigate = vi.fn<(path: string) => void>();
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
            const preventedByApp = await clickNative(anchor, output);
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

            expect(email.getAttribute('href')).toBe('mailto:info@longlink.dev');
            expect(report.download).toBe('report.pdf');
            expect(pricing.target).toBe('_blank');
            expect(pricing.rel.split(' ')).toEqual(expect.arrayContaining(['author', 'noopener', 'noreferrer']));

            for (const link of [email, report, pricing]) {
                const preventedByApp = await clickNative(link, document);
                expect(preventedByApp).toBe(false);
                expect(output.querySelector('output')?.textContent).toBe('/');
            }
        }
    );
});

it.each([
    { download: true, expected: '' },
    { download: false, expected: null },
    { download: 'invoice.pdf', expected: 'invoice.pdf' }
])('preserves native download semantics outside Views: $download', async ({ download, expected }) => {
    // Arrange
    await withMounted(
        <Link href="/invoice.pdf" download={download}>
            Invoice
        </Link>,
        async (output) => {
            const anchor = output.querySelector('a');
            if (!anchor) throw new Error('Expected native attachment link');
            const prevented = await clickNative(anchor, output);
            // Assert
            expect(prevented).toBe(download === false);
            expect(anchor.getAttribute('download')).toBe(expected);
            expect(anchor.getAttribute('href')).toBe('/invoice.pdf');
        }
    );
});
