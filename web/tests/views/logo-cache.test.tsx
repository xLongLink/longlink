// @vitest-environment happy-dom
import { QueryClient } from '@tanstack/react-query';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { Logo } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { logoUrls } from './logo-fixture';

async function decode(output: HTMLElement, event: string) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:first');
    });
    const image = output.querySelector('img');
    if (!image) throw new Error('Expected logo');
    const frame = image.parentElement;
    await act(async () => image.dispatchEvent(new Event(event)));
    expect(output.querySelector('[role="status"]')).toBeNull();
    if (event === 'load') expect(image.classList.contains('invisible')).toBe(false);
    else expect(output.querySelector('img')).toBeNull();
    return { image, frame, output, event };
}

type Decoded = Awaited<ReturnType<typeof decode>>;

async function replaceBlob(client: QueryClient, { image, frame, output, event }: Decoded) {
    // Act
    await act(async () => {
        client.setQueryData(['api', '/logo', 'binary'], new Blob(['replacement'], { type: 'image/svg+xml' }));
    });
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:replacement');
    });

    // Assert
    const replacement = output.querySelector('img');
    if (!replacement) throw new Error('Expected replacement logo');
    if (event === 'load') expect(replacement).toBe(image);
    expect(replacement.parentElement).toBe(frame);
    expect(replacement.classList.contains('invisible')).toBe(true);
    expect(replacement.classList.contains('p-1.5')).toBe(true);
    expect(output.querySelector('[role="status"]')).not.toBeNull();
    return replacement;
}

it.each(['load', 'error'])('decodes a new Blob at the same URL after the previous image emits %s', async (event) => {
    // Arrange
    using urls = logoUrls('blob:first', 'blob:replacement');
    const { create, revoke } = urls;
    const request = vi.fn(async () => new Blob(['first'], { type: 'image/svg+xml' }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    await withMounted(
        <RequestContext value={request}>
            <Logo src="/logo" alt="Supplier" padding="default" />
        </RequestContext>,
        async (output) => {
            const decoded = await decode(output, event);

            // Act
            await act(async () => {
                client.setQueryData(['api', '/logo', 'binary'], (body: Blob) => body);
            });

            // Assert
            expect(output.querySelector('img')).toBe(event === 'load' ? decoded.image : null);
            expect(create).toHaveBeenCalledTimes(1);
            expect(revoke).not.toHaveBeenCalled();
            const replacement = await replaceBlob(client, decoded);
            expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:first');

            // Act
            await act(async () => replacement.dispatchEvent(new Event('load')));

            // Assert
            expect(replacement.classList.contains('invisible')).toBe(false);
            expect(output.querySelector('[role="status"]')).toBeNull();
        },
        { client }
    );
    expect(revoke).toHaveBeenCalledWith('blob:replacement');
});
