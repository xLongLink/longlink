// @vitest-environment happy-dom
import * as workers from 'node:worker_threads';

import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { JsxView } from '@/views/host/jsx-view';

import { withMounted } from '../render';
import { connectFrame, prepareFrame } from './sandbox-fixture';

function previewTransport() {
    const text = '<script>window.previewExecuted = true</script><img src=x onerror="alert(1)">';
    const postMessage = vi.spyOn(workers.MessagePort.prototype, 'postMessage');
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;

        if (path === '/proxy/report') {
            return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 255]), {
                headers: { 'Content-Type': 'application/pdf' }
            });
        }
        if (path === '/proxy/source') return new Response(text, { headers: { 'Content-Type': 'text/html' } });
        throw new Error(`Unexpected request: ${path}`);
    });
    const reportError = vi.fn<(error: unknown) => void>();
    return {
        text,
        postMessage,
        reportError,
        [Symbol.dispose]() {
            fetch.mockRestore();
            postMessage.mockRestore();
        }
    };
}

type Preview = ReturnType<typeof previewTransport>;

async function requestPdf(port: workers.MessagePort, { postMessage }: Preview) {
    // Act
    const pdfReply = Promise.withResolvers<unknown>();
    port.once('message', pdfReply.resolve);

    await act(async () => {
        port.postMessage({ id: 0, type: 'request', path: 'report', method: 'GET', binary: true });
        await pdfReply.promise;
    });
    // Assert
    const pdf: unknown = postMessage.mock.lastCall?.[0];

    if (pdf === null || typeof pdf !== 'object' || !('data' in pdf) || !(pdf.data instanceof Blob)) {
        throw new Error('Expected PDF Blob reply');
    }
    expect(postMessage).toHaveBeenLastCalledWith({ id: 0, ok: true, data: pdf.data });
    expect(pdf.data.type).toBe('application/pdf');
    expect(new Uint8Array(await pdf.data.arrayBuffer())).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46, 255]));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
}

async function requestText(port: workers.MessagePort, { postMessage, text }: Preview) {
    const textReply = Promise.withResolvers<unknown>();
    port.once('message', textReply.resolve);

    await act(async () => {
        port.postMessage({ id: 1, type: 'request', path: 'source', method: 'GET', binary: true });
        await textReply.promise;
    });
    const source: unknown = postMessage.mock.lastCall?.[0];

    if (source === null || typeof source !== 'object' || !('data' in source) || !(source.data instanceof Blob)) {
        throw new Error('Expected HTML Blob reply');
    }
    expect(postMessage).toHaveBeenLastCalledWith({ id: 1, ok: true, data: source.data });
    expect(source.data.type).toBe('text/html');
    expect(await source.data.text()).toBe(text);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
}

it('returns binary file replies without opening a host preview', async () => {
    // Arrange
    const script = '/* Preview bootstrap */';
    const version = 'a'.repeat(64);
    using preview = previewTransport();
    await withMounted(
        <ApiErrorContext value={preview.reportError}>
            <JsxView
                source=""
                params={{}}
                requestBaseUrl="/proxy/"
                navigationBaseUrl="/"
                runtime={{ version, modules: {} }}
                kernel={{ script, styles: '', modules: new Map() }}
            />
        </ApiErrorContext>,
        async (mounted) => {
            using frame = await prepareFrame(mounted);
            const { port } = await connectFrame(frame);
            await requestPdf(port, preview);
            await requestText(port, preview);
            expect(preview.reportError).not.toHaveBeenCalled();
        }
    );
});
