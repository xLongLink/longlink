// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryCache, QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiBoundary } from '@/components/api';
import { ApiErrorContext } from '@/lib/errors';
import { zRegistryResponse } from '@/lib/generated/platform-api-v1/zod.gen';
import Registries from '@/platform/routes/orgs/registries';

import { withMounted } from '../../../render';
import { renderPlatform } from '../../render';

const connection = zRegistryResponse.parse({
    id: '00000000-0000-4000-8000-000000000003',
    provider: 'ghcr',
    host: 'ghcr.io',
    username: 'acme'
});
const path = '/api/v1/organizations/acme/registries';
it('shows connection identity without maintenance actions for readers', () => {
    // Arrange
    // Act
    const output = renderPlatform(<Registries base="/api/v1/organizations/acme" canMaintain={false} />, {
        resources: [['/api/v1/organizations/acme/registries', [connection]]]
    });

    // Assert
    expect(output.textContent).toContain('ghcr.io');
    expect(output.textContent).toContain('acme');
    expect(output.textContent).not.toContain('Add registry');
    expect(output.textContent).not.toContain('Delete');
});

function registryClient(errors: unknown[]) {
    const client = new QueryClient({
        queryCache: new QueryCache({
            onError: (error) => {
                errors.push(error);
            }
        }),
        defaultOptions: { queries: { retry: false, gcTime: 0, refetchOnMount: false } }
    });

    client.setQueryData(['api', path], []);
    return client;
}

function registrySession() {
    const errors: unknown[] = [];
    const credentials: unknown[] = [];

    const { promise: pendingSave, resolve: finishSave } = Promise.withResolvers<Response>();
    const { promise: pendingRefresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const reads: string[] = [];
    const client = registryClient(errors);
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const { pathname } = new URL(request.url);

        if (request.method === 'POST' && pathname === path) {
            credentials.push(await request.json());

            return pendingSave;
        }

        if (request.method === 'GET' && pathname === path) {
            reads.push(pathname);
            return pendingRefresh;
        }

        throw new Error(`Unexpected request: ${request.method} ${pathname}`);
    });
    return {
        client,
        errors,
        credentials,
        reads,
        finishSave,
        finishRefresh,
        [Symbol.dispose]() {
            finishSave(new Response(null, { status: 204 }));
            finishRefresh(Response.json([connection]));
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof registrySession>;

async function connect(output: HTMLElement, { credentials }: Session) {
    const events = userEvent.setup();

    const open = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Add registry');

    if (!open) throw new Error('Expected the registry action');
    // Act
    await act(async () => open.click());

    const credential = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="credential"]');

    const submit = document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');

    if (!credential || !submit) throw new Error('Expected the registry form');

    await act(async () => {
        await events.type(credential, 'ghp_credential_A');
        await events.click(submit);
    });
    await vi.waitFor(() => expect(credentials).toEqual([{ provider: 'ghcr', credential: 'ghp_credential_A' }]));
    return { events, open };
}

async function cancelPending() {
    expect(document.querySelector('[role="dialog"] form')?.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[role="dialog"] fieldset')?.getAttribute('aria-busy')).toBe('true');
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === 'Cancel'
    );
    if (!cancel) throw new Error('Expected the registry cancel action');
    expect(cancel.disabled).toBe(true);
    await act(async () => cancel.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
}

async function replaceCredential({ open, events }: Awaited<ReturnType<typeof connect>>) {
    const close = document.querySelector<HTMLButtonElement>('[role="dialog"] [data-slot="dialog-close"]');

    if (!close) throw new Error('Expected the pending form to remain dismissible');

    await act(async () => close.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    await act(async () => open.click());

    const replacementCredential = document.querySelector<HTMLInputElement>('[role="dialog"] input[name="credential"]');

    if (!replacementCredential) throw new Error('Expected the replacement credential form');

    expect(replacementCredential.value).toBe('');
    await act(async () => events.type(replacementCredential, 'ghp_credential_B'));
}

async function refreshRegistry(output: HTMLElement, { finishRefresh, credentials }: Session) {
    await act(async () => finishRefresh(Response.json([connection])));

    // Assert
    await vi.waitFor(() => expect(output.querySelector('tbody')?.textContent).toContain('ghcr.io'));
    expect(output.querySelector('tbody')?.textContent).toContain('acme');

    const replacement = document.querySelector('[role="dialog"]');
    expect(replacement).not.toBeNull();
    expect(replacement?.textContent).toContain('Connect a registry');
    expect(replacement?.querySelector<HTMLInputElement>('input[name="credential"]')?.value).toBe('ghp_credential_B');
    expect(replacement?.querySelector('fieldset')?.disabled).toBe(false);
    expect(credentials).toEqual([{ provider: 'ghcr', credential: 'ghp_credential_A' }]);
    return replacement;
}

async function cancelReplacementDraft(replacement: Element | null, { credentials }: Session) {
    const cancelReplacement = [...(replacement?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent === 'Cancel'
    );
    if (!cancelReplacement) throw new Error('Expected the replacement cancel action');
    await act(async () => cancelReplacement.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(credentials).toHaveLength(1);
}

async function submitRegistry(output: HTMLElement, session: Session) {
    const { finishSave, reads } = session;
    const controls = await connect(output, session);
    await cancelPending();
    await act(async () => finishSave(new Response(null, { status: 204 })));
    await vi.waitFor(() => expect(reads).toEqual([path]));
    expect(document.querySelector('[role="dialog"] form')?.getAttribute('aria-busy')).toBe('true');
    expect(output.querySelector('tbody')?.textContent).not.toContain('ghcr.io');
    await replaceCredential(controls);
    const replacement = await refreshRegistry(output, session);
    await cancelReplacementDraft(replacement, session);
}

it('preserves a replacement credential draft when an earlier registry save completes', async () => {
    // Arrange
    using session = registrySession();
    const { client, errors, finishSave, finishRefresh } = session;
    await withMounted(
        <ApiErrorContext
            value={(error) => {
                errors.push(error);
            }}
        >
            <ApiBoundary>
                <Registries base="/api/v1/organizations/acme" canMaintain />
            </ApiBoundary>
        </ApiErrorContext>,
        async (output) => {
            try {
                await submitRegistry(output, session);
            } finally {
                await act(async () => finishSave(new Response(null, { status: 204 })));
                await act(async () => finishRefresh(Response.json([connection])));
            }
        },
        { client }
    );
    expect(errors).toEqual([]);
});
