// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { FileViewer } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { createWorker, getDocument, workerPorts } from './pdf';

type ResizeCallback = (entries: { contentRect: { width: number; height: number } }[]) => void;
function observePages() {
    const observers: { onResize: ResizeCallback; disconnect: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal(
        'ResizeObserver',
        class {
            public disconnect = vi.fn();
            public observe = vi.fn();
            public constructor(onResize: ResizeCallback) {
                observers.push({ onResize, disconnect: this.disconnect });
            }
        }
    );
    async function resize(width: number, height: number) {
        const observer = observers.at(-1);
        if (!observer) throw new Error('Missing PDF page observer');
        await act(async () => observer.onResize([{ contentRect: { width, height } }]));
    }
    return { resize, observers };
}

function renderPages() {
    workerPorts();
    const renders: { width: number; height: number }[] = [];
    const getPage = vi.fn(async (page: number) => ({
        getViewport: ({ scale }: { scale: number }) => ({
            width: (page === 1 ? 600 : 800) * scale,
            height: (page === 1 ? 800 : 600) * scale
        }),
        render: ({ viewport }: { viewport: { width: number; height: number } }) => {
            renders.push(viewport);
            return { promise: Promise.resolve(), cancel: vi.fn() };
        },
        getTextContent: async () => ({ items: [{ str: `Page ${page}` }] })
    }));
    createWorker.mockReturnValueOnce({ destroy: vi.fn<() => void>() });
    getDocument.mockReturnValueOnce({
        promise: Promise.resolve({ numPages: 2, getPage }),
        destroy: vi.fn<() => void>()
    });
    return { renders, getPage };
}

type Layout = ReturnType<typeof observePages> & ReturnType<typeof renderPages> & { fit?: 'page' };

async function checkPortrait(output: HTMLElement, { resize, renders, fit }: Layout) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.querySelector('[role="group"]')).not.toBeNull();
    });

    // Act
    await resize(600, 320);

    // Assert
    await vi.waitFor(() =>
        expect(renders.at(-1)).toMatchObject(fit === 'page' ? { width: 240, height: 320 } : { width: 600, height: 800 })
    );
    const canvas = output.querySelector('canvas');
    expect(canvas?.style.width).toBe(fit === 'page' ? '240px' : '600px');
    expect(canvas?.style.height).toBe(fit === 'page' ? '320px' : '800px');
    expect(output.querySelector('[role="group"]')?.contains(canvas)).toBe(true);
}

async function resizePortrait({ resize, renders, fit }: Layout) {
    // Act
    await resize(300, 200);

    // Assert
    await vi.waitFor(() =>
        expect(renders.at(-1)).toMatchObject(fit === 'page' ? { width: 150, height: 200 } : { width: 300, height: 400 })
    );

    // Act
    await resize(300, 160);

    // Assert
    await vi.waitFor(() =>
        expect(renders.at(-1)).toMatchObject(fit === 'page' ? { width: 120, height: 160 } : { width: 300, height: 400 })
    );
}

async function checkLandscape(output: HTMLElement, { resize, renders, fit, getPage, observers }: Layout) {
    // Act
    await act(async () => output.querySelector<HTMLButtonElement>('[aria-label="Next page"]')?.click());
    await resize(300, 160);

    // Assert
    await vi.waitFor(() =>
        expect(renders.at(-1)).toMatchObject(
            fit === 'page' ? { width: (160 * 800) / 600, height: 160 } : { width: 300, height: 225 }
        )
    );
    expect(getPage).toHaveBeenLastCalledWith(2);
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
}

it.each([undefined, 'page'] as const)(
    'fits PDF pages with fit=%s after resize and orientation changes',
    async (fit) => {
        // Arrange
        const layout = { fit, ...observePages(), ...renderPages() };
        try {
            await withMounted(
                <RequestContext value={async () => new Blob(['pdf'], { type: 'application/pdf' })}>
                    <FileViewer src="/api/report" title="Report" fit={fit} />
                </RequestContext>,
                async (output) => {
                    await checkPortrait(output, layout);
                    await resizePortrait(layout);
                    await checkLandscape(output, layout);
                }
            );
            expect(layout.observers.at(-1)?.disconnect).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllGlobals();
            getDocument.mockClear();
            createWorker.mockReset();
        }
    }
);

it('keeps PDF bytes out of text rendering and embedded documents despite a text filename', async () => {
    // Arrange
    const body = new Blob(['%PDF', new Uint8Array([255])], { type: 'application/pdf' });

    // Act
    await withMounted(
        <RequestContext value={async () => body}>
            <FileViewer src="/api/report" title="report.txt" />
        </RequestContext>,
        async (output) => {
            // Assert
            await vi.waitFor(async () => {
                await act(async () => noop());
                expect(output.querySelector('[role="status"]')?.textContent).toBe('Unable to display this PDF.');
            });
            expect(output.querySelector('pre, iframe, object, embed')).toBeNull();
            expect(output.textContent).not.toContain('%PDF');
        }
    );
});
