// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';
import { createWorker, getDocument, type TestDocument, workerPorts } from './pdf';
import { RefreshableFile } from './refreshable-file';

function pdfRequest() {
    const first = new Blob(['first'], { type: 'application/pdf' });
    const second = new Blob(['second'], { type: 'application/pdf' });
    const third = new Blob(['third'], { type: 'application/pdf' });
    const request = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second)
        .mockResolvedValue(third);
    return request;
}

function pdfDecoders() {
    const pending = Promise.withResolvers<TestDocument>();
    const latest = Promise.withResolvers<TestDocument>();
    const document = { numPages: 3 };
    const replacement = { numPages: 1 };
    const destroy = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    const workers = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    createWorker
        .mockReturnValueOnce({ destroy: workers[0] })
        .mockReturnValueOnce({ destroy: workers[1] })
        .mockReturnValueOnce({ destroy: workers[2] });
    getDocument
        .mockReturnValueOnce({ promise: Promise.resolve(document), destroy: destroy[0] })
        .mockReturnValueOnce({ promise: pending.promise, destroy: destroy[1] })
        .mockReturnValueOnce({ promise: latest.promise, destroy: destroy[2] });
    return { pending, latest, document, replacement, destroy, workers, ports: workerPorts() };
}

type Decoders = ReturnType<typeof pdfDecoders>;

async function pdfControls(output: HTMLElement) {
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(output.textContent).toContain('1 / 3');
    });
    const controls = [...output.querySelectorAll('button')];
    const reload = controls.find((button) => button.textContent === 'Refresh');
    const rename = controls.find((button) => button.textContent === 'Rename');
    const next = output.querySelector<HTMLButtonElement>('[aria-label="Next page"]');
    if (!reload || !rename || !next) throw new Error('Missing file controls');
    return { reload, rename, next };
}

async function renameReport(output: HTMLElement, request: ReturnType<typeof pdfRequest>, decoders: Decoders) {
    const { reload, rename, next } = await pdfControls(output);
    // Act
    await act(async () => next.click());
    const page = output.querySelector('[role="group"]');
    await act(async () => rename.click());
    await act(async () => reload.click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(request).toHaveBeenCalledTimes(2);
    });

    expectRetainedPage(output, page, decoders);
    return reload;
}

function expectRetainedPage(output: HTMLElement, page: Element | null, decoders: Decoders) {
    expect(output.textContent).toContain('2 / 3');
    expect(output.querySelector('[role="group"]')).toBe(page);
    expect(page?.getAttribute('aria-label')).toBe('Renamed report, page 2');
    expect(decoders.destroy[0]).not.toHaveBeenCalled();
    expect(decoders.ports).toHaveLength(1);
}

async function replaceReport(
    output: HTMLElement,
    reload: HTMLButtonElement,
    { ports, pending, document, workers, destroy }: Decoders
) {
    // Act
    await act(async () => reload.click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(ports).toHaveLength(2);
        expect(output.querySelector('[role="group"]')).toBeNull();
    });
    expect(destroy[0]).toHaveBeenCalledTimes(1);
    expect(workers[0]).toHaveBeenCalledTimes(1);
    expect(ports[0].terminate).toHaveBeenCalledTimes(1);
    await act(async () => reload.click());
    await vi.waitFor(async () => {
        await act(async () => noop());
        expect(ports).toHaveLength(3);
    });
    await act(async () => pending.resolve(document));
}

async function finishReplacement(output: HTMLElement, { ports, workers, destroy, latest, replacement }: Decoders) {
    // Assert
    expect(output.querySelector('[role="group"]')).toBeNull();
    expect(output.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(destroy[1]).toHaveBeenCalledTimes(1);
    expect(workers[1]).toHaveBeenCalledTimes(1);
    expect(ports[1].terminate).toHaveBeenCalledTimes(1);
    await act(async () => latest.resolve(replacement));
    expect(output.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Renamed report, page 1');
    expect(output.querySelector('[aria-label="Next page"]')).toBeNull();
}

async function failWorker(output: HTMLElement, { ports }: Decoders) {
    await act(async () => {
        ports[2].dispatchEvent(new Event('error'));
    });
    expect(output.querySelector('[role="status"]')?.textContent).toBe('Unable to display this PDF.');
    expect(ports[2].terminate).toHaveBeenCalledTimes(1);
}

it('preserves PDF pages on rename and same-Blob refresh, but disposes replaced and late decoders', async () => {
    // Arrange
    const request = pdfRequest();
    const decoders = pdfDecoders();
    try {
        await withMounted(
            <RequestContext value={request}>
                <RefreshableFile />
            </RequestContext>,
            async (output) => {
                const reload = await renameReport(output, request, decoders);
                await replaceReport(output, reload, decoders);
                await finishReplacement(output, decoders);
                await failWorker(output, decoders);
            }
        );
        expect(decoders.destroy[2]).toHaveBeenCalledTimes(1);
        expect(decoders.workers[2]).toHaveBeenCalledTimes(1);
        expect(decoders.ports[2].terminate).toHaveBeenCalledTimes(1);
    } finally {
        vi.unstubAllGlobals();
        getDocument.mockClear();
        createWorker.mockReset();
    }
});
