// @vitest-environment happy-dom
import * as host from '@/views/host';
import { withMounted } from '../../render';
import { act, type ContextType } from 'react';
import { it, expect, vi } from 'vite-plus/test';
import { requestSchema } from '@/views/protocol';
import { useForm } from '@xlonglink/core/views/hooks/use-form';
import type { FormOptions } from '@xlonglink/core/views/hooks/use-form';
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

it.each(['POST', 'PUT'] as const)(
    'submits %s through the scoped bridge without flattening multipart entries',
    async (method) => {
        // Arrange
        const file = new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' });
        const data = new FormData();
        data.append('tag', 'red');
        data.append('tag', 'blue');
        data.append('decision', 'save');
        data.append('attachment', file);
        const request = vi.fn().mockResolvedValue(null);
        let submit: ((data: FormData) => Promise<void>) | undefined;

        function Example() {
            submit = useForm('/api/orders', { method }).submit;

            return null;
        }

        await withMounted(
            <RequestContext value={request}>
                <Example />
            </RequestContext>,
            async () => {
                // Act
                await act(async () => {
                    if (!submit) throw new Error('Expected scoped submission');
                    await submit(data);
                });

                // Assert
                expect(request).toHaveBeenCalledExactlyOnceWith('/api/orders', {
                    method,
                    form: [
                        ['tag', 'red'],
                        ['tag', 'blue'],
                        ['decision', 'save'],
                        ['attachment', file]
                    ]
                });
            }
        );
    }
);

it('keeps a scoped submission guarded until its success callback completes', async () => {
    // Arrange
    const request = vi.fn().mockResolvedValue(null);
    let complete: () => void = () => {};
    const completion = new Promise<void>((resolve) => {
        complete = resolve;
    });
    const onSuccess = vi.fn(async () => {
        await completion;
    });
    let submit: ((data: FormData) => Promise<void>) | undefined;

    function Example() {
        submit = useForm('/api/orders', { onSuccess }).submit;
        return null;
    }

    await withMounted(
        <RequestContext value={request}>
            <Example />
        </RequestContext>,
        async () => {
            if (!submit) throw new Error('Expected scoped submission');

            // Act
            const submission = submit(new FormData());
            expect(submit(new FormData())).toBe(submission);
            await act(async () => {});

            // Assert
            expect(onSuccess).toHaveBeenCalledTimes(1);
            expect(submit(new FormData())).toBe(submission);
            expect(request).toHaveBeenCalledTimes(1);
            complete();
            await submission;
            await submit(new FormData());
            expect(request).toHaveBeenCalledTimes(2);
        }
    );
});

it('rejects unsupported runtime write methods before reaching scoped transport', async () => {
    // Arrange
    const request = vi.fn().mockResolvedValue(null);
    const onError = vi.fn();
    let submit: ((data: FormData) => Promise<void>) | undefined;

    function Example() {
        submit = useForm('/api/orders', { method: 'GET' as FormOptions['method'], onError }).submit;
        return null;
    }

    await withMounted(
        <RequestContext value={request}>
            <Example />
        </RequestContext>,
        async () => {
            if (!submit) throw new Error('Expected scoped submission');

            // Act
            await submit(new FormData());

            // Assert
            expect(request).not.toHaveBeenCalled();
            expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('Unsupported write method'));
        }
    );
});

it('rejects callback endpoints without invoking them or reaching scoped transport', async () => {
    // Arrange
    const request = vi.fn().mockResolvedValue(null);
    const action = vi.fn();
    const onError = vi.fn();
    let submit: ((data: FormData) => Promise<void>) | undefined;

    function Example() {
        // @ts-expect-error Callback submissions are not part of the public Views API.
        submit = useForm(action, { onError }).submit;
        return null;
    }

    await withMounted(
        <RequestContext value={request}>
            <Example />
        </RequestContext>,
        async () => {
            if (!submit) throw new Error('Expected scoped submission');

            // Act
            await submit(new FormData());

            // Assert
            expect(action).not.toHaveBeenCalled();
            expect(request).not.toHaveBeenCalled();
            expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('Scoped submissions require an endpoint path'));
        }
    );
});
