// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { useSubmit } from '@/lib/hooks/use-submit';
import { ReportedError } from '@/lib/reported';
import { RequestContext } from '@/views/capabilities';
import { compileView } from '@/views/compiler';

import { referencedElement, withMounted } from '../render';

const AttachmentForm = await compileView(`
const schema = z.object({
    title: z.string().trim().min(1, 'Enter a title.'),
    attachment: z.instanceof(File).nullable()
        .refine((file) => file !== null, 'Choose an attachment.')
        .refine((file) => file === null || file.size <= 10485760, 'Choose a file smaller than 10 MB.')
});

function Draft({ onSuccess }) {
    const form = useForm('/api/items', {
        schema,
        defaultValues: { title: '', attachment: null },
        onSuccess
    });
    return (
        <Form form={form}>
            <Field name="title" label="Title"><Input /></Field>
            <Field name="attachment" label="Attachment"><Input type="file" /></Field>
            <Button type="submit">Create item</Button>
            {form.formState.errors.root?.message && <Text role="alert">{form.formState.errors.root.message}</Text>}
        </Form>
    );
}

export default function AttachmentForm() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button onClick={() => setOpen(true)}>Add item</Button>
            <Dialog title="Add item" open={open} onOpenChange={setOpen}>
                {open && <Draft onSuccess={() => setOpen(false)} />}
            </Dialog>
        </>
    );
}
`);

type User = ReturnType<typeof userEvent.setup>;

async function openItem(output: HTMLElement, user: User) {
    const add = [...output.querySelectorAll('button')].find((button) => button.textContent?.includes('Add item'));

    if (!add) throw new Error('Expected the item action');

    // Act
    await act(async () => user.click(add));

    const form = document.querySelector('form');
    const title = document.querySelector<HTMLInputElement>('input[name="title"]');
    const upload = document.querySelector<HTMLInputElement>('input[type="file"]');

    if (!form || !title || !upload) throw new Error('Expected the item dialog form');
    return { form, title, upload, user };
}

type Item = Awaited<ReturnType<typeof openItem>>;

async function validateAttachment({ form, title, upload, user }: Item, writes: unknown[]) {
    await act(async () => form.requestSubmit());

    // Assert
    expect(writes).toEqual([]);
    expect(document.querySelectorAll('[role="alert"]').length).toBeGreaterThan(0);

    await act(async () => user.type(title, 'Review invoice'));

    // Native file inputs leave size validation to the form schema before any scoped write.
    await act(async () => user.upload(upload, new File([new Uint8Array(10_485_761)], 'oversized.pdf')));
    await act(async () => form.requestSubmit());
    expect(writes).toEqual([]);
    expect(form.textContent).toContain('Choose a file smaller than 10 MB.');
}

async function submitAttachment({ form, title, upload, user }: Item, writes: unknown[], file: File) {
    await act(async () => user.upload(upload, file));
    await act(async () => form.requestSubmit());
    expect(writes).toEqual([
        [
            ['title', 'Review invoice'],
            ['attachment', file]
        ]
    ]);
    expect(document.contains(form)).toBe(true);
    expect(title.value).toBe('Review invoice');
    expect(upload.files?.[0]).toBe(file);
    expect(form.textContent).toContain('Unavailable');
}

async function saveOrder({ point, save }: Order, user: ReturnType<typeof userEvent.setup>) {
    // Act
    await act(async () => user.click(point));
    await act(async () => user.click(save));
}

function failedSubmission() {
    const { promise: handling, resolve: finishHandling }: PromiseWithResolvers<void> = Promise.withResolvers();
    const { promise: started, resolve: startedHandling }: PromiseWithResolvers<void> = Promise.withResolvers();
    const cause = new Error('Unavailable');
    const action = vi.fn<(value: string) => Promise<void>>().mockRejectedValueOnce(cause).mockResolvedValue();
    const reportError = vi.fn<(error: unknown) => void>();
    const onError = vi.fn(async () => {
        startedHandling();
        await handling;
    });
    return { started, finishHandling, cause, action, reportError, onError };
}

it('validates a compiled form, retains the file and draft on failure, and closes only after a successful retry', async () => {
    // Arrange
    const user = userEvent.setup();
    const file = new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' });
    const writes: [string, string | Blob][][] = [];

    await withMounted(
        <RequestContext
            value={async (path, options) => {
                if (!options?.form) throw new Error('Expected a write request');
                expect(path).toBe('/api/items');
                expect(options.method).toBe('POST');
                writes.push(options.form);

                if (writes.length === 1) throw new ReportedError('Unavailable');

                return null;
            }}
        >
            <Suspense>
                <AttachmentForm params={{}} />
            </Suspense>
        </RequestContext>,
        async (output) => {
            const item = await openItem(output, user);
            await validateAttachment(item, writes);
            await submitAttachment(item, writes, file);
            await act(async () => item.form.requestSubmit());
            expect(writes).toEqual([
                [
                    ['title', 'Review invoice'],
                    ['attachment', file]
                ],
                [
                    ['title', 'Review invoice'],
                    ['attachment', file]
                ]
            ]);
            expect(document.querySelector('[role="dialog"]')).toBeNull();
        }
    );
});

const Editor = await compileView(`
        export default function Editor() {
            const form = useForm('/api/orders', {
                defaultValues: { title: '', point: { x: 0 }, active: false, status: 'draft' },
                schema: z.object({
                    title: z.string().trim(),
                    point: z.object({ x: z.number().min(2, 'Move further') }),
                    active: z.boolean(),
                    status: z.string()
                }),
                serialize(values) {
                    const data = new FormData();
                    data.set('order', JSON.stringify(values));
                    return data;
                }
            });
            return <Form form={form}>
                <Field name="title" label="Title"><Input /></Field>
                <Field name="active" label="Active"><Checkbox /></Field>
                <Field name="status" label="Status"><Select options={[{ value: 'draft', label: 'Draft' }, { value: 'ready', label: 'Ready' }]} /></Field>
                <Field name="point" label="Point">
                    {({ value, onChange, ...control }) =>
                        <button type="button" {...control} onClick={() => onChange({ x: value.x + 1 })}>{value.x}</button>}
                </Field>
                <button type="button" id="fill" onClick={() => form.setValues({ point: { x: 1 }, status: 'ready' })}>Fill</button>
                <button type="reset">Reset</button>
                <Button type="submit">Save</Button>
            </Form>;
        }
    `);

function orderControls(output: HTMLElement) {
    const title = output.querySelector<HTMLInputElement>('input[name="title"]');
    const active = output.querySelector<HTMLElement>('[role="checkbox"]');
    const point = output.querySelector<HTMLButtonElement>('button[name="point"]');
    const fill = output.querySelector('#fill');
    const save = output.querySelector('button[type="submit"]');
    const reset = output.querySelector('button[type="reset"]');
    if (!title || !active || !point || !fill || !save || !reset) throw new Error('Missing order controls');
    return { title, active, point, fill, save, reset, output };
}

type Order = ReturnType<typeof orderControls>;

async function fillOrder({ title, active, fill, save }: Order, user: User) {
    // Act
    await act(async () => user.type(title, ' Order '));
    await act(async () => user.click(active));
    await act(async () => user.click(fill));
    await act(async () => user.click(save));
}

function expectInvalid({ point, output }: Order) {
    expect(point.textContent).toBe('1');
    expect(point.getAttribute('aria-invalid')).toBe('true');
    expect(referencedElement(point.getAttribute('aria-describedby'))?.textContent).toContain('Move further');
    expect(output.querySelector('[role="combobox"]')?.textContent).toContain('Ready');
}

async function resetOrder({ reset, point, title, active, output }: Order, user: User) {
    await act(async () => user.click(reset));
    expect(point.textContent).toBe('0');
    expect(title.value).toBe('');
    expect(active.getAttribute('aria-checked')).toBe('false');
    expect(output.querySelector('[role="combobox"]')?.textContent).toContain('Draft');
}

it('shares draft updates, validation and reset between custom and named controls', async () => {
    // Arrange
    const user = userEvent.setup();
    const { promise: pending, resolve: complete } = Promise.withResolvers<null>();
    const request = vi.fn(async () => await pending);
    await withMounted(
        <RequestContext value={request}>
            <Suspense>
                <Editor params={{}} />
            </Suspense>
        </RequestContext>,
        async (output) => {
            const controls = orderControls(output);
            await fillOrder(controls, user);
            // Assert
            expect(request).not.toHaveBeenCalled();
            expectInvalid(controls);
            await saveOrder(controls, user);

            // Assert
            expect(request).toHaveBeenCalledExactlyOnceWith('/api/orders', {
                method: 'POST',
                form: [['order', '{"title":"Order","point":{"x":2},"active":true,"status":"ready"}']]
            });
            expect(controls.save.hasAttribute('disabled')).toBe(true);
            await act(async () => complete(null));
            expect(controls.save.hasAttribute('disabled')).toBe(false);
            await resetOrder(controls, user);
        }
    );
});

it('shares callback submissions until asynchronous error handling finishes and admits a retry', async () => {
    // Arrange
    const { started, finishHandling, cause, action, reportError, onError } = failedSubmission();

    let submit: ((value: string) => Promise<void>) | null = null;

    function Example() {
        submit = useSubmit(action, onError);
        return null;
    }

    await withMounted(
        <ApiErrorContext value={reportError}>
            <Example />
        </ApiErrorContext>,
        async () => {
            if (!submit) throw new Error('Expected callback submission');

            // Act
            const first = submit('First');
            expect(submit('Duplicate')).toBe(first);
            await started;
            expect(submit('Still duplicate')).toBe(first);
            finishHandling();
            await first;
            await submit('Retry');
        }
    );
    // Assert
    expect(action.mock.calls).toEqual([['First'], ['Retry']]);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(cause);
    expect(onError).toHaveBeenCalledExactlyOnceWith(cause);
});
