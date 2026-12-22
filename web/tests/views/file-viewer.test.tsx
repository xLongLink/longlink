// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { FileViewer, Image } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { RefreshableFile } from './refreshable-file';

it.each(['missing', 'rejected'] as const)('reports a %s file capability without remaining pending', async (result) => {
    // Arrange
    const request = async () => {
        throw new Error('File request denied');
    };

    // Act
    await withMounted(
        <RequestContext value={result === 'missing' ? null : request}>
            <FileViewer src="/api/report" title="Report" />
        </RequestContext>,
        async (output) => {
            // Assert
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('[role="status"]')?.textContent).toBe(
                    result === 'missing' ? 'File preview unavailable' : 'File request denied'
                );
            });
            expect(output.querySelector('[role="progressbar"], img, iframe, object, embed')).toBeNull();
        }
    );
});

it('ignores a pending response after replacing the file and releases the displayed URL', async () => {
    const { promise: first, resolve: finish } = Promise.withResolvers<Blob>();

    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:replacement');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(noop);

    function Example() {
        const [src, setSrc] = useState('/api/first');

        return (
            <>
                <FileViewer src={src} title="Image" />
                <button type="button" onClick={() => setSrc('/api/replacement')}>
                    Replace
                </button>
            </>
        );
    }

    try {
        await withMounted(
            <RequestContext
                value={async (path) => (path === '/api/first' ? first : new Blob(['new'], { type: 'image/png' }))}
            >
                <Example />
            </RequestContext>,
            async (output) => {
                expect(output.querySelector('[role="progressbar"]')).not.toBeNull();
                await act(async () => output.querySelector('button')?.click());
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:replacement');
                });
                await act(async () => {
                    finish(new Blob(['stale'], { type: 'image/png' }));
                    await first;
                });
                expect(output.querySelector('img')?.getAttribute('src')).toBe('blob:replacement');
                expect(create).toHaveBeenCalledTimes(1);
            }
        );
        expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:replacement');
    } finally {
        create.mockRestore();
        revoke.mockRestore();
    }
});

it('displays active text documents as inert text without creating nested frames', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');

    try {
        for (const type of ['application/xml', 'text/html']) {
            const body = new Blob(['<script>active()</script>'], { type });
            const request = vi.fn(async () => body);
            await withMounted(
                <RequestContext value={request}>
                    <Image src="/api/report" alt="Report image" />
                    <FileViewer src="/api/report" title="Report" />
                </RequestContext>,
                async (output) => {
                    await vi.waitFor(async () => {
                        await act(async () => noop());
                        expect(output.querySelector('pre')?.textContent).toBe('<script>active()</script>');
                    });
                    expect(output.querySelector('iframe, script, object, embed, button')).toBeNull();
                    expect(output.querySelector('img')).toBeNull();
                    expect(output.textContent).toContain('Photo unavailable');
                    expect(request).toHaveBeenCalledTimes(1);
                    expect(create).not.toHaveBeenCalled();
                }
            );
        }
    } finally {
        create.mockRestore();
    }
});

it('does not embed or interpret unsupported SVG files', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');

    try {
        await withMounted(
            <RequestContext value={async () => new Blob(['<script>active()</script>'], { type: 'image/svg+xml' })}>
                <FileViewer src="/api/file" title="Attachment" />
            </RequestContext>,
            async (output) => {
                await vi.waitFor(async () => {
                    await act(async () => noop());
                    expect(output.querySelector('[role="status"]')?.textContent).toContain('Preview unavailable');
                });
                expect(output.querySelector('img, script, iframe, object, embed')).toBeNull();
                expect(create).not.toHaveBeenCalled();
            }
        );
    } finally {
        create.mockRestore();
    }
});

it('resets text on same-source replacement and ignores a superseded decoder completion', async () => {
    // Arrange
    const pending = Promise.withResolvers<string>();
    const first = new Blob(['first'], { type: 'text/plain' });
    const second = new Blob(['second'], { type: 'text/plain' });
    const third = new Blob(['<script>replacement()</script>'], { type: 'text/html' });
    const decode = vi.spyOn(second, 'text').mockReturnValue(pending.promise);
    const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValue(third);

    await withMounted(
        <RequestContext value={request}>
            <RefreshableFile />
        </RequestContext>,
        async (output) => {
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('pre')?.textContent).toBe('first');
            });

            // Act
            const refresh = output.querySelector('button');
            if (!refresh) throw new Error('Missing refresh control');
            await act(async () => refresh.click());
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(decode).toHaveBeenCalledTimes(1);
                expect(output.querySelector('pre')).toBeNull();
                expect(output.querySelector('[role="progressbar"]')).not.toBeNull();
            });
            await act(async () => refresh.click());
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('pre')?.textContent).toBe('<script>replacement()</script>');
            });
            await act(async () => pending.resolve('obsolete'));

            // Assert
            expect(output.querySelector('pre')?.textContent).toBe('<script>replacement()</script>');
            expect(output.querySelector('script, iframe, object, embed')).toBeNull();
        }
    );
});
