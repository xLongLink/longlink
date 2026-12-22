// @vitest-environment happy-dom
import { useQueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { FileViewer, Image } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';

function Invoice() {
    const [title, setTitle] = useState('Invoice');
    const client = useQueryClient();

    return (
        <>
            <FileViewer src="/api/image" title={title} />
            <button type="button" onClick={() => setTitle('Updated invoice')}>
                Rename
            </button>
            <button
                type="button"
                onClick={() => {
                    void client.refetchQueries();
                }}
            >
                Refresh
            </button>
        </>
    );
}

function mediaResponses(type: string) {
    const body = new Blob(['media'], { type });
    const replacement = new Blob(['replacement'], { type });
    const load = vi.fn().mockResolvedValueOnce(body).mockResolvedValueOnce(body).mockResolvedValue(replacement);
    const create = vi
        .spyOn(URL, 'createObjectURL')
        .mockReturnValueOnce('blob:image')
        .mockReturnValue('blob:replacement');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);
    return { load, create, revoke };
}

type Media = ReturnType<typeof mediaResponses>;

async function renameInvoice(output: HTMLElement, tag: string, { load }: Media) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector(tag)?.getAttribute('src')).toBe('blob:image');
    });
    const image = output.querySelector(tag);

    if (!image) throw new Error('Missing loaded image');

    expect(image.getAttribute('src')).toBe('blob:image');
    await act(async () => output.querySelector('button')?.click());
    expect(output.querySelector(tag)).toBe(image);
    expect(image.getAttribute(tag === 'img' ? 'alt' : 'aria-label')).toBe('Updated invoice');
    expect(output.querySelector('[aria-label="Updated invoice"]')).not.toBeNull();
    expect(load).toHaveBeenCalledExactlyOnceWith('/api/image', { binary: true });
    return { output, tag, image };
}

type InvoicePreview = Awaited<ReturnType<typeof renameInvoice>>;

async function refreshInvoice({ output, tag, image }: InvoicePreview, { load, create, revoke }: Media) {
    await act(async () => output.querySelectorAll('button')[1]?.click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(load).toHaveBeenCalledTimes(2);
    });
    expect(output.querySelector(tag)).toBe(image);
    expect(image.getAttribute('src')).toBe('blob:image');
    expect(create).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
}

async function replaceMedia({ output, tag, image }: InvoicePreview, { create, revoke }: Media) {
    await act(async () => output.querySelectorAll('button')[1]?.click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(image.getAttribute('src')).toBe('blob:replacement');
    });
    expect(output.querySelector(tag)).toBe(image);
    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:image');
}

it.each([
    ['image/png', 'img'],
    ['audio/mpeg', 'audio'],
    ['video/mp4', 'video']
])('preserves %s media on rename and same-Blob refresh, replacing its URL only for new content', async (type, tag) => {
    const media = mediaResponses(type);
    try {
        await withMounted(
            <RequestContext value={media.load}>
                <Invoice />
            </RequestContext>,
            async (output) => {
                const preview = await renameInvoice(output, tag, media);
                await refreshInvoice(preview, media);
                await replaceMedia(preview, media);
            }
        );
        expect(media.revoke.mock.calls).toEqual([['blob:image'], ['blob:replacement']]);
    } finally {
        media.create.mockRestore();
        media.revoke.mockRestore();
    }
});

function SharedImage() {
    const [visible, setVisible] = useState(true);
    return (
        <>
            <button type="button" onClick={() => setVisible(!visible)}>
                Toggle
            </button>
            {visible && (
                <>
                    <Image src="/api/image" alt="First" />
                    <FileViewer src="/api/image" title="Second" />
                </>
            )}
        </>
    );
}

async function showSharedImage(output: HTMLElement, finish: (body: Blob) => void) {
    // Act
    await act(async () => finish(new Blob(['image'], { type: 'image/png' })));
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelectorAll('img')).toHaveLength(2);
    });
    const toggle = output.querySelector('button');
    if (!toggle) throw new Error('Expected toggle');
    return toggle;
}

it('shares a pending binary request across images and files and reloads after both close, releasing their URLs', async () => {
    // Arrange
    const { promise: pending, resolve: finish } = Promise.withResolvers<Blob>();
    const request = vi
        .fn()
        .mockReturnValueOnce(pending)
        .mockResolvedValue(new Blob(['replacement'], { type: 'image/png' }));
    const create = vi
        .spyOn(URL, 'createObjectURL')
        .mockReturnValueOnce('blob:first')
        .mockReturnValueOnce('blob:second')
        .mockReturnValue('blob:replacement');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);
    const user = userEvent.setup();
    try {
        await withMounted(
            <RequestContext value={request}>
                <SharedImage />
            </RequestContext>,
            async (output) => {
                expect(request).toHaveBeenCalledTimes(1);
                expect(output.querySelectorAll('[role="progressbar"]')).toHaveLength(1);

                const toggle = await showSharedImage(output, finish);
                await act(async () => user.click(toggle));

                // Assert
                expect(revoke.mock.calls).toEqual([['blob:first'], ['blob:second']]);
                await act(async () => user.click(toggle));
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(output.querySelectorAll('img[src="blob:replacement"]')).toHaveLength(2);
                });
                expect(request).toHaveBeenCalledTimes(2);
            }
        );
        expect(revoke).toHaveBeenCalledTimes(4);
    } finally {
        create.mockRestore();
        revoke.mockRestore();
    }
});
