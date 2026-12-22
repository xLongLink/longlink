import { act, type ContextType } from 'react';
import { expect, it, vi } from 'vitest';

import { useForm } from '@/views';
import { RequestContext } from '@/views/capabilities';
// @vitest-environment happy-dom
import * as host from '@/views/host';
import { requestSchema } from '@/views/protocol';

import { withMounted } from '../../render';

async function expectFiles(received: FormData) {
    const uploaded = received.get('attachment');
    const thumbnail = received.get('preview');
    if (!(uploaded instanceof File) || !(thumbnail instanceof File)) {
        throw new Error('Expected uploaded attachments');
    }
    expect(uploaded.name).toBe('invoice.pdf');
    expect(await uploaded.text()).toBe('invoice');
    expect(thumbnail.name).toBe('blob');
    expect(thumbnail.type).toBe('image/png');
    expect(await thumbnail.text()).toBe('preview');
}

function invoiceFiles() {
    const attachment = new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' });
    const preview = new Blob(['preview'], { type: 'image/png' });
    return { attachment, preview };
}

function expectFields(received: FormData) {
    expect(received.getAll('tag')).toEqual(['red', 'blue']);
    expect(received.get('count')).toBe('0');
    expect(received.get('enabled')).toBe('false');
}

function captureRequest() {
    let received: FormData | null = null;
    let serialized: string | null = null;
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (!(input instanceof Request)) throw new Error('Expected an HTTP request');
        serialized = await input.clone().text();
        received = await input.formData();
        return new Response(null, { status: 204 });
    });
    const request = vi.fn<NonNullable<ContextType<typeof RequestContext>>>(async (path, options) => {
        const command = requestSchema.parse({ ...options, type: 'request', id: 0, path });
        return await host.request('https://solution.example/', command, new AbortController().signal);
    });
    return {
        request,
        get received() {
            return received;
        },
        get serialized() {
            return serialized;
        },
        [Symbol.dispose]() {
            fetch.mockRestore();
        }
    };
}

it('preserves multipart values and filenames when object submissions reach the host', async () => {
    // Arrange
    const { attachment, preview } = invoiceFiles();

    using capture = captureRequest();
    let form: ReturnType<typeof useForm> | null = null;

    function Example() {
        form = useForm('/api/orders');
        return null;
    }

    await withMounted(
        <RequestContext value={capture.request}>
            <Example />
        </RequestContext>,
        async () => {
            // Act
            await act(async () => {
                if (!form) throw new Error('Expected scoped submission');
                await form.submit({
                    tag: ['red', null, 'blue', undefined],
                    count: 0,
                    enabled: false,
                    empty: '',
                    missing: null,
                    attachment,
                    preview
                });
            });

            // Assert
            const { received, serialized, request } = capture;
            if (!received) throw new Error('Expected submitted multipart data');
            expect(request.mock.calls[0]?.[1]?.form).toEqual([
                ['tag', 'red'],
                ['tag', 'blue'],
                ['count', '0'],
                ['enabled', 'false'],
                ['empty', ''],
                ['attachment', attachment],
                ['preview', preview]
            ]);
            expectFields(received);
            expect(serialized).toContain('name="empty"\r\n\r\n\r\n');
            await expectFiles(received);
        }
    );
});
