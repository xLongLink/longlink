// @vitest-environment happy-dom
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { useForm } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';

const orderSchema = z.object({ tag: z.array(z.string()), decision: z.string(), attachment: z.instanceof(File) });

function invoice() {
    const file = new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' });
    const data = new FormData();
    data.append('tag', 'red');
    data.append('tag', 'blue');
    data.append('tag', 'green');
    data.append('decision', 'save');
    data.append('attachment', file);
    return { file, data };
}

it.each([{ method: 'POST' }, { method: 'PUT', schema: orderSchema }] as const)(
    'submits $method through the scoped bridge without flattening multipart entries',
    async (options) => {
        // Arrange
        const { file, data } = invoice();
        const request = vi.fn().mockResolvedValue(null);
        let submit: ((data: FormData) => Promise<void>) | null = null;

        function Example() {
            ({ submit } = useForm('/api/orders', options));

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
                    method: options.method,
                    form: [
                        ['tag', 'red'],
                        ['tag', 'blue'],
                        ['tag', 'green'],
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
    const { promise: completion, resolve: complete }: PromiseWithResolvers<void> = Promise.withResolvers();
    const onSuccess = vi.fn(async () => {
        await completion;
    });
    let submit: ((data: FormData) => Promise<void>) | null = null;

    function Example() {
        ({ submit } = useForm('/api/orders', { onSuccess }));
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
            await act(async () => noop());

            // Assert
            expect(onSuccess).toHaveBeenCalledTimes(1);
            expect(submit(new FormData())).toBe(submission);
            expect(request).toHaveBeenCalledTimes(1);
            complete();
            await submission;
            await submit(new FormData());
        }
    );
    expect(request).toHaveBeenCalledTimes(2);
});

it('rejects unsupported runtime write methods before reaching scoped transport', async () => {
    // Arrange
    const request = vi.fn().mockResolvedValue(null);
    const onError = vi.fn();
    let submit: ((data: FormData) => Promise<void>) | null = null;

    function Example() {
        // @ts-expect-error Authored JavaScript can supply a disallowed method.
        ({ submit } = useForm('/api/orders', { method: 'GET', onError }));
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
    let submit: ((data: FormData) => Promise<void>) | null = null;

    function Example() {
        // @ts-expect-error Callback submissions are not part of the public Views API.
        ({ submit } = useForm(action, { onError }));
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
