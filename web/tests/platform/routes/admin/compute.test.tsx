// @vitest-environment happy-dom
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { mockFetch } from '@web/tests/http';
import { TestAccountProvider } from '@web/tests/platform/render';
import { withMounted } from '@web/tests/render';
import { act } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import Page from '@/platform/routes/admin/compute';

type User = ReturnType<typeof userEvent.setup>;
const yaml = 'apiVersion: v1\nusers:\n  - name: fixture\n    user:\n      token: test-only-token\n\n';

function pendingFile(name: string, type = '') {
    const file = new File([], name, { type });
    const { promise, resolve } = Promise.withResolvers<string>();
    vi.spyOn(file, 'text').mockReturnValue(promise);
    return { file, resolve };
}

function registrationControls(user: User) {
    const textarea = document.querySelector('textarea');
    const upload = document.querySelector<HTMLInputElement>('input[type="file"]');
    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]');

    if (!textarea || !upload || !submit) throw new Error('Expected the kubeconfig controls');
    expect(textarea.getAttribute('spellcheck')).toBe('false');
    expect(textarea.required).toBe(true);
    return { user, textarea, upload, submit };
}

type Controls = ReturnType<typeof registrationControls>;

async function openRegistration(output: HTMLElement, user: User) {
    const register = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Register Compute');

    if (!register) throw new Error('Expected the registration action');
    await act(async () => user.click(register));
    return register;
}

async function dismissUpload(user: User) {
    const pending = pendingFile('dismissed.yaml');
    const dismissedUpload = document.querySelector<HTMLInputElement>('input[type="file"]');
    const cancel = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Cancel');

    if (!dismissedUpload || !cancel) throw new Error('Expected the registration controls');

    // Act: dismiss with the read pending, then reopen before it completes.
    await act(async () => user.upload(dismissedUpload, pending.file));
    await act(async () => user.click(cancel));
    return pending.resolve;
}

async function reopenRegistration(output: HTMLElement, user: User, writes: unknown[]) {
    const register = await openRegistration(output, user);
    const finishDismissed = await dismissUpload(user);
    // Assert that dismissal does not submit or retain the dialog.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(writes).toEqual([]);
    await act(async () => user.click(register));
    expect(document.querySelector('textarea')?.value).toBe('');
    return finishDismissed;
}

async function fillMetadata(user: User) {
    for (const [name, value] of [
        ['name', 'Fixture Compute'],
        ['gateway_url', 'https://gateway.example.com'],
        ['storage_endpoint', 'https://storage.example.com']
    ]) {
        const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);

        if (!input) throw new Error(`Expected the ${name} field`);
        await act(async () => user.type(input, value));
    }
}

async function beginUpload({ user, textarea, upload, submit }: Controls, file: File) {
    await act(async () => user.type(textarea, 'previous draft'));
    await act(async () => user.upload(upload, file));
    expect(textarea.value).toBe('');
    expect(textarea.disabled).toBe(true);
    expect(textarea.getAttribute('aria-busy')).toBe('true');
    expect([...document.querySelectorAll('[role="status"]')].some((status) => status.textContent === 'Loading')).toBe(
        true
    );
    expect(submit.disabled).toBe(true);
    await act(async () => user.type(textarea, 'must not race the file'));
    expect(textarea.value).toBe('');
}

async function finishUpload({ textarea, submit }: Controls, resolveRead: (text: string) => void) {
    // The read result retains indentation and trailing newlines, with spellcheck still suppressed.
    await act(async () => resolveRead(yaml));
    expect(textarea.value).toBe(yaml);
    expect(textarea.disabled).toBe(false);
    expect(textarea.hasAttribute('aria-busy')).toBe(false);
    expect(textarea.getAttribute('spellcheck')).toBe('false');
    expect([...document.querySelectorAll('[role="status"]')].some((status) => status.textContent === 'Loading')).toBe(
        false
    );
    expect(submit.disabled).toBe(false);
}

async function ignoreDismissedRead(controls: Controls, finishDismissed: (text: string) => void) {
    const { textarea, submit } = controls;
    const pending = pendingFile('config.yaml', 'application/yaml');
    await beginUpload(controls, pending.file);
    await act(async () => finishDismissed('dismissed credentials'));
    expect(textarea.value).toBe('');
    expect(textarea.disabled).toBe(true);
    expect(submit.disabled).toBe(true);
    expect(document.querySelector('#compute-file-error')).toBeNull();
    await finishUpload(controls, pending.resolve);
    return pending.file;
}

async function rejectInvalidFormat({ user, upload, textarea, submit }: Controls) {
    const file = new File([], 'config.txt');
    const read = vi.spyOn(file, 'text');
    await act(async () => user.upload(upload, file));
    expect(read).not.toHaveBeenCalled();
    expect(textarea.value).toBe('');
    expect(submit.disabled).toBe(true);
    expect(document.querySelector('#compute-file-error')?.textContent).toContain('config.txt');
}

async function recoverRead({ user, upload, textarea }: Controls, file: File) {
    const broken = new File([], 'broken.yaml');
    vi.spyOn(broken, 'text').mockRejectedValue(new Error('private file contents'));
    await act(async () => user.upload(upload, broken));
    expect(textarea.value).toBe('');
    expect(document.querySelector('#compute-file-error')?.textContent).toBe(
        'Unable to read the kubeconfig file. Choose another file.'
    );
    expect(document.body.textContent).not.toContain('private file contents');
    await act(async () => user.upload(upload, file));
    expect(textarea.value).toBe(yaml);
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
}

async function replacePendingUpload({ user, upload, textarea, submit }: Controls, file: File) {
    const pending = pendingFile('pending.yml');
    await act(async () => user.upload(upload, pending.file));
    expect(textarea.value).toBe('');
    await act(async () => user.upload(upload, file));
    await act(async () => pending.resolve('obsolete credentials'));
    expect(textarea.value).toBe(yaml);
    expect(textarea.disabled).toBe(false);
    expect(submit.disabled).toBe(false);
}

async function submitRegistration({ user, submit }: Controls, writes: unknown[]) {
    // Submit through the footer after recovery, preserving every YAML byte.
    expect(writes).toEqual([]);
    await act(async () => user.click(submit));
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(writes).toEqual([
        {
            name: 'Fixture Compute',
            gateway_url: 'https://gateway.example.com',
            storage_endpoint: 'https://storage.example.com',
            kubeconfig: yaml
        }
    ]);
}

it('submits exact secret YAML and metadata after file-read recovery without accepting obsolete credentials', async () => {
    // A pending file must not submit stale pasted credentials or let a manual edit race its result.
    const user = userEvent.setup({ applyAccept: false });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } } });

    client.setQueryData(['api', '/api/v1/computes?page=1&page_size=25&search='], { items: [], total: 0 });
    const writes: unknown[] = [];
    const transport = mockFetch(async (request, path) => {
        if (path === '/api/v1/computes') {
            if (request.method === 'POST') {
                writes.push(await request.json());
                return new Response(null, { status: 204 });
            }

            if (request.method === 'GET') return Response.json({ items: [], total: 0 });
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    try {
        await withMounted(
            <ApiErrorContext
                value={(error) => {
                    throw error;
                }}
            >
                <TestAccountProvider>
                    <ErrorBoundary fallback="Failed to load compute">
                        <Page />
                    </ErrorBoundary>
                </TestAccountProvider>
            </ApiErrorContext>,
            async (output) => {
                const finishDismissed = await reopenRegistration(output, user, writes);
                await fillMetadata(user);
                const controls = registrationControls(user);

                // Act
                const file = await ignoreDismissedRead(controls, finishDismissed);
                await rejectInvalidFormat(controls);
                await recoverRead(controls, file);
                await replacePendingUpload(controls, file);

                // Assert
                await submitRegistration(controls, writes);
            },
            { path: '/admin/compute', client }
        );
    } finally {
        transport.mockRestore();
    }
});
