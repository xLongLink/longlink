// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act, type ContextType } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { ReportedError } from '@/lib/reported';
import { Field, Form, useForm } from '@/views';
import { RequestContext } from '@/views/capabilities';

import { withMounted } from '../render';

it('submits a controlled field through a public View form', async () => {
    // Arrange
    const request = vi.fn().mockResolvedValue(null);
    const user = userEvent.setup();

    function Example() {
        const form = useForm('/api/tasks', { defaultValues: { title: 'Write release notes' } });
        return (
            <Form aria-label="Task" noValidate form={form}>
                <Field<string> name="title" aria-label="Title">
                    {({ onChange, ...field }) => (
                        <input {...field} onChange={(event) => onChange(event.currentTarget.value)} />
                    )}
                </Field>
                <button type="submit">Save</button>
            </Form>
        );
    }

    await withMounted(
        <RequestContext value={request}>
            <Example />
        </RequestContext>,
        async (output) => {
            const title = output.querySelector<HTMLInputElement>('input[aria-label="Title"]');
            const submit = output.querySelector<HTMLButtonElement>('form[aria-label="Task"] button[type="submit"]');
            if (!title || !submit) throw new Error('Expected a title field and submit button inside the task form');

            // Act
            await act(async () => {
                await user.clear(title);
                await user.type(title, 'Publish release notes');
                await user.click(submit);
            });

            // Assert
            expect(request).toHaveBeenCalledExactlyOnceWith('/api/tasks', {
                method: 'POST',
                form: [['title', 'Publish release notes']]
            });
        }
    );
});

it.each([
    { cause: new ReportedError('Unavailable'), reports: 0 },
    { cause: 'Unavailable', reports: 1 }
])(
    'reports write failures appropriately and permits retry when onError throws ($cause)',
    async ({ cause, reports }) => {
        // Arrange
        const request = vi
            .fn<NonNullable<ContextType<typeof RequestContext>>>()
            .mockRejectedValueOnce(cause)
            .mockResolvedValue(null);
        const reportError = vi.fn<(error: unknown) => void>();
        const callbackError = new Error('Callback failed');
        const onError = vi.fn(async (_error: Error) => {
            throw callbackError;
        });
        let submit: ((data: FormData) => Promise<void>) | null = null;

        function Example() {
            ({ submit } = useForm('/api/tasks', { onError }));
            return null;
        }

        await withMounted(
            <ApiErrorContext value={reportError}>
                <RequestContext value={request}>
                    <Example />
                </RequestContext>
            </ApiErrorContext>,
            async () => {
                if (!submit) throw new Error('Expected form submission');

                // Act
                await expect(submit(new FormData())).rejects.toBe(callbackError);
                await expect(submit(new FormData())).resolves.toBeUndefined();

                // Assert
                expect(request).toHaveBeenCalledTimes(2);
                expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
                expect(reportError).toHaveBeenCalledTimes(reports);
            }
        );
    }
);

it('keeps the admitted form input through error handling, then submits current drafts on retry', async () => {
    // Arrange
    const { promise: handling, resolve: finishHandling }: PromiseWithResolvers<void> = Promise.withResolvers();
    const { promise: started, resolve: startedHandling }: PromiseWithResolvers<void> = Promise.withResolvers();
    const request = vi
        .fn<NonNullable<ContextType<typeof RequestContext>>>()
        .mockRejectedValueOnce(new ReportedError('Unavailable'))
        .mockResolvedValue(null);
    const onError = async () => {
        startedHandling();
        await handling;
    };
    let form: ReturnType<typeof useForm<{ title: string }>> | null = null;

    function Example() {
        form = useForm('/api/tasks', { defaultValues: { title: 'Draft' }, onError });
        return null;
    }

    await withMounted(
        <RequestContext value={request}>
            <Example />
        </RequestContext>,
        async () => {
            if (!form) throw new Error('Expected form submission');

            // Act
            const first = form.submit({ title: 'First' });
            expect(form.submit({ title: 'Duplicate' })).toBe(first);
            await started;
            expect(form.submit({ title: 'Still duplicate' })).toBe(first);
            finishHandling();
            await first;
            await form.submit();

            // Assert
            expect(request.mock.calls).toEqual([
                ['/api/tasks', { method: 'POST', form: [['title', 'First']] }],
                ['/api/tasks', { method: 'POST', form: [['title', 'Draft']] }]
            ]);
            expect(form.getValues()).toEqual({ title: 'Draft' });
        }
    );
});
