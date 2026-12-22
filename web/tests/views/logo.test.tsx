// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { Logo } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { logoUrls } from './logo-fixture';

async function loadSupplier(output: HTMLElement, variant: 'table' | 'detail') {
    const image = output.querySelector('img');
    if (!image) throw new Error('Missing supplier logo');
    const frame = image.parentElement;
    expect(image.classList.contains('invisible')).toBe(true);
    expect(image.classList.contains(variant === 'detail' ? 'p-3' : 'p-1.5')).toBe(false);
    expect(output.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading Supplier');

    // Act
    await act(async () => image.dispatchEvent(new Event('load')));

    // Assert
    expect(image.classList.contains('invisible')).toBe(false);
    expect(output.querySelector('[role="status"]')).toBeNull();
    return { image, frame, output, variant };
}
type SupplierFrame = Awaited<ReturnType<typeof loadSupplier>>;

async function padSupplier({ image, variant, output }: SupplierFrame) {
    // Act
    await act(async () => output.querySelectorAll('button')[1]?.click());

    // Assert
    expect(output.querySelector('img')).toBe(image);
    expect(image.classList.contains(variant === 'detail' ? 'p-3' : 'p-1.5')).toBe(true);
    expect(image.classList.contains('invisible')).toBe(false);
    expect(image.classList.contains('object-contain')).toBe(true);
    expect(output.querySelector('[role="status"]')).toBeNull();
}

async function replaceSupplier(output: HTMLElement) {
    // Act
    await act(async () => output.querySelector('button')?.click());

    // Assert
    const replacement = output.querySelector('img');
    if (!replacement) throw new Error('Missing replacement logo');
    expect(replacement.classList.contains('invisible')).toBe(true);
    expect(output.querySelector('[role="status"]')).not.toBeNull();

    // Act
    await act(async () => replacement.dispatchEvent(new Event('error')));
    return replacement;
}

it.each(['table', 'detail'] as const)(
    'preserves loaded %s images when padding changes and hides a new source until it loads',
    async (variant) => {
        // Arrange
        const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);

        function Supplier() {
            const [src, setSrc] = useState('blob:first');
            const [padding, setPadding] = useState<'none' | 'default'>();
            return (
                <>
                    <button type="button" onClick={() => setSrc('blob:broken')}>
                        Replace
                    </button>
                    <button type="button" onClick={() => setPadding('default')}>
                        Pad
                    </button>
                    <Logo src={src} alt="Supplier" variant={variant} padding={padding} />
                </>
            );
        }

        try {
            await withMounted(<Supplier />, async (output) => {
                const supplier = await loadSupplier(output, variant);
                await padSupplier(supplier);
                const replacement = await replaceSupplier(output);
                // Assert
                expect(replacement.classList.contains('invisible')).toBe(true);
                expect(output.querySelector('img')).toBeNull();
                expect(output.querySelector('[role="status"]')).toBeNull();
                expect(output.querySelector('svg')?.getAttribute('aria-label')).toBe('Supplier: Logo unavailable');
                expect(output.querySelector('svg')?.parentElement).toBe(supplier.frame);
            });
        } finally {
            complete.mockRestore();
        }
    }
);

it.each([undefined, null, '', '   '])(
    'renders an unavailable logo for missing source %s without requests',
    async (src) => {
        // Arrange
        const request = vi.fn(async () => new Blob());

        // Act
        await withMounted(
            <RequestContext value={request}>
                <Logo src={src} alt="Supplier" />
            </RequestContext>,
            async (output) => {
                // Assert
                const fallback = output.querySelector('svg');
                expect(fallback?.getAttribute('aria-label')).toBe('Supplier: Logo unavailable');
                expect(fallback?.parentElement?.classList.contains('size-10')).toBe(true);
                expect(output.querySelector('img')).toBeNull();
                expect(output.querySelector('[role="status"]')).toBeNull();
                expect(output.textContent).toBe('');
                expect(request).not.toHaveBeenCalled();
            }
        );
    }
);

it('detects an image that failed before attachment and recovers with a new source', async () => {
    // Arrange
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    const naturalWidth = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0);
    const request = vi.fn(async () => new Blob());

    function Supplier() {
        const [src, setSrc] = useState('data:image/png;base64,broken');
        return (
            <RequestContext value={request}>
                <button type="button" onClick={() => setSrc('data:image/png;base64,AA==')}>
                    Replace
                </button>
                <Logo src={src} alt="Supplier" />
            </RequestContext>
        );
    }

    try {
        // Act
        await withMounted(<Supplier />, async (output) => {
            // Assert
            expect(output.querySelector('svg')?.getAttribute('aria-label')).toBe('Supplier: Logo unavailable');
            expect(output.querySelector('img')).toBeNull();

            // Act
            naturalWidth.mockReturnValue(40);
            await act(async () => output.querySelector('button')?.click());

            // Assert
            expect(output.querySelector('svg')).toBeNull();
            expect(output.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AA==');
            expect(output.querySelector('img')?.classList.contains('invisible')).toBe(false);
            expect(output.querySelector('[role="status"]')).toBeNull();
            expect(request).not.toHaveBeenCalled();
        });
    } finally {
        complete.mockRestore();
        naturalWidth.mockRestore();
    }
});

it('loads dark artwork through the scoped request and releases its object URL', async () => {
    // Arrange
    using urls = logoUrls('blob:dark');
    const request = vi.fn(async () => new Blob(['logo'], { type: 'image/svg+xml' }));

    // Act
    await withMounted(
        <RequestContext value={request}>
            <Logo src="blob:light" darkSrc="/dark.svg" alt="Supplier" />
        </RequestContext>,
        async (output) => {
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('img[src="blob:dark"]')).not.toBeNull();
            });
            expect(output.querySelector('img[src="blob:light"]')).not.toBeNull();
        }
    );

    // Assert
    expect(request).toHaveBeenCalledExactlyOnceWith('/dark.svg', { binary: true });
    expect(urls.revoke).toHaveBeenCalledExactlyOnceWith('blob:dark');
});

it('uses a decorative unavailable fallback without exposing scoped file contents', async () => {
    // Arrange
    const request = vi.fn(async () => new Blob(['private attachment'], { type: 'text/html' }));

    // Act
    await withMounted(
        <RequestContext value={request}>
            <Logo src="https://untrusted.example/logo.svg" alt="" />
        </RequestContext>,
        async (output) => {
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('svg:not([data-slot="spinner"])')).not.toBeNull();
            });

            // Assert
            expect(output.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
            expect(output.querySelector('img')).toBeNull();
            expect(output.querySelector('[role="status"]')).toBeNull();
            expect(output.textContent).toBe('');
            expect(request).toHaveBeenCalledExactlyOnceWith('https://untrusted.example/logo.svg', { binary: true });
        }
    );
});
