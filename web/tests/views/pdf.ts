import { jest } from 'bun:test';

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { vi } from 'vitest';

export type TestDocument = Pick<PDFDocumentProxy, 'numPages'>;

interface Destroyable {
    destroy: () => void;
}

export const getDocument = vi.fn<() => Destroyable & { promise: Promise<TestDocument> }>(() => {
    throw new Error('Invalid PDF');
});
export const createWorker = vi.fn<() => Destroyable>();

jest.mock('pdfjs-dist', () => ({ getDocument, PDFWorker: { create: createWorker } }));
jest.mock('pdfjs-dist/build/pdf.worker.min.mjs?raw', () => ({ default: '' }));

export function workerPorts() {
    const ports: (EventTarget & { terminate: ReturnType<typeof vi.fn> })[] = [];
    vi.stubGlobal(
        'Worker',
        class extends EventTarget {
            public terminate = vi.fn();
            public constructor() {
                super();
                ports.push(this);
            }
        }
    );
    return ports;
}
