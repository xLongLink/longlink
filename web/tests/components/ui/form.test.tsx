// @vitest-environment happy-dom
import * as host from '@/views/host';
import { withMounted } from '../../render';
import { act, type ContextType } from 'react';
import { it, expect, vi } from 'vite-plus/test';
import { requestSchema } from '@/views/protocol';
import { useForm } from '@xlonglink/core/views/hooks/use-form';
import { RequestContext } from '@xlonglink/core/views/lib/view-capabilities';

it('preserves multipart values and filenames when object submissions reach the host', async () => {
    // Arrange
    const attachment = new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' });
    const preview = new Blob(['preview'], { type: 'image/png' });
    let received: FormData | undefined;
    let serialized: string | undefined;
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
    let form: ReturnType<typeof useForm> | undefined;

    function Example() {
        form = useForm('/api/orders');
        return null;
    }

    try {
        await withMounted(
            <RequestContext value={request}>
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
                expect(received.getAll('tag')).toEqual(['red', 'blue']);
                expect(received.get('count')).toBe('0');
                expect(received.get('enabled')).toBe('false');
                expect(serialized).toContain('name="empty"\r\n\r\n\r\n');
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
        );
    } finally {
        fetch.mockRestore();
    }
});
