// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { Logo } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { logoUrls } from './logo-fixture';

function fixedFrame(output: HTMLElement) {
    const frame = output.querySelector('span');
    expect(frame?.classList.contains('size-10')).toBe(true);
    expect(frame?.classList.contains('rounded-lg')).toBe(true);
    expect(frame?.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading Supplier');
    return frame;
}

async function failImage(frame: HTMLSpanElement | null, resolve: (blob: Blob) => void) {
    // Act
    await act(async () => resolve(new Blob(['logo'], { type: 'image/svg+xml' })));
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(frame?.querySelector('img')?.getAttribute('src')).toBe('blob:logo');
    });
    const image = frame?.querySelector('img');
    if (!image) throw new Error('Missing supplier logo');
    expect(image.classList.contains('invisible')).toBe(true);
    expect(frame?.querySelector('[role="status"]')).not.toBeNull();
    await act(async () => image.dispatchEvent(new Event('error')));
}

async function recoverImage(output: HTMLElement, frame: HTMLSpanElement | null) {
    // Assert
    expect(output.querySelector('svg')?.parentElement).toBe(frame);
    expect(output.querySelector('img')).toBeNull();
    expect(output.querySelector('[role="status"]')).toBeNull();
    expect(output.textContent).not.toContain('Photo unavailable');

    // Act
    await act(async () => output.querySelectorAll('button')[0]?.click());

    // Assert
    const replacement = output.querySelector('img');
    expect(replacement?.getAttribute('src')).toBe('blob:replacement');
    expect(replacement?.parentElement).toBe(frame);
}

it('keeps the fixed frame through loading, decode failure, recovery, and removal', async () => {
    // Arrange
    using urls = logoUrls('blob:logo');
    const { promise, resolve } = Promise.withResolvers<Blob>();
    const request = vi.fn(async () => await promise);
    const { revoke } = urls;

    function Supplier() {
        const [src, setSrc] = useState<string | undefined>('/logo');
        return (
            <RequestContext value={request}>
                <button type="button" onClick={() => setSrc('blob:replacement')}>
                    Replace
                </button>
                <button type="button" onClick={() => setSrc(undefined)}>
                    Remove
                </button>
                <Logo src={src} alt="Supplier" />
            </RequestContext>
        );
    }

    await withMounted(<Supplier />, async (output) => {
        const frame = fixedFrame(output);
        await failImage(frame, resolve);
        await recoverImage(output, frame);
        expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:logo');

        // Act
        await act(async () => output.querySelectorAll('button')[1]?.click());

        // Assert
        expect(output.querySelector('svg')?.parentElement).toBe(frame);
        expect(request).toHaveBeenCalledExactlyOnceWith('/logo', { binary: true });
    });
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:logo');
});

function pendingLogos() {
    const pending = new Map<string, (body: Blob) => void>();
    const request = vi.fn(async (path: string) => {
        const { promise, resolve } = Promise.withResolvers<Blob>();
        pending.set(path, resolve);
        return await promise;
    });
    return { pending, request, ...logoUrls('blob:owned-logo') };
}

type Sources = ReturnType<typeof pendingLogos>;

async function loadOwned(output: HTMLElement, { pending, revoke }: Sources) {
    // Act
    await act(async () => pending.get('/logo')?.(new Blob(['logo'], { type: 'image/svg+xml' })));
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:owned-logo');
    });
    await act(async () => output.querySelectorAll('button')[0]?.click());

    // Assert
    expect(output.querySelector('img')).toBeNull();
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:owned-logo');
}

async function replacePending(output: HTMLElement, { pending, request, create }: Sources) {
    // Act
    await act(async () => output.querySelectorAll('button')[1]?.click());
    await act(async () => pending.get('/pending')?.(new Blob(['stale'], { type: 'image/svg+xml' })));
    const image = output.querySelector('img');
    if (!image) throw new Error('Missing caller logo');
    await act(async () => image.dispatchEvent(new Event('load')));

    // Assert
    expect(image.getAttribute('src')).toBe('blob:caller-logo');
    expect(image.classList.contains('invisible')).toBe(false);
    expect(output.querySelector('[role="status"]')).toBeNull();
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/logo', '/pending']);
    expect(create).toHaveBeenCalledTimes(1);
}

it('trims sources, ignores stale scoped responses, and only releases owned URLs', async () => {
    // Arrange
    using sources = pendingLogos();
    const { request, revoke } = sources;
    function Supplier() {
        const [src, setSrc] = useState(' /logo ');
        return (
            <RequestContext value={request}>
                <button type="button" onClick={() => setSrc('/pending')}>
                    Pending
                </button>
                <button type="button" onClick={() => setSrc(' blob:caller-logo ')}>
                    Replace
                </button>
                <Logo src={src} alt="Supplier" />
            </RequestContext>
        );
    }

    await withMounted(<Supplier />, async (output) => {
        await loadOwned(output, sources);
        await replacePending(output, sources);
    });
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:owned-logo');
});
