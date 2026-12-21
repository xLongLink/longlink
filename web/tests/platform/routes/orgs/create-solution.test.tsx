// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { z } from 'zod';
import { act } from 'react';
import { noop } from 'es-toolkit';
import { it, expect, vi } from 'vitest';
import { withMounted } from '../../../render';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

const image = 'ghcr.io/xlonglink/sample:latest';
const metadata = { image, description: 'Sample Solution', environments: [{ name: 'API_KEY', required: true }] };
const path = '/api/v1/organizations/organization/solutions';
function observeSolutions() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    client.setQueryData(['api', path], []);
    const query = apiQueryOptions(path, z.array(z.unknown()));
    const observer = new QueryObserver(client, { ...query, refetchOnMount: false });
    const unsubscribe = observer.subscribe(noop);
    return { client, observer, unsubscribe };
}

function creation() {
    const completions: string[] = [];
    const requests: Request[] = [];
    const submissions: unknown[] = [];
    const { client, observer, unsubscribe } = observeSolutions();
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();

    const { promise: inspectionResponse, resolve: resolveInspection } = Promise.withResolvers<Response>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        requests.push(request);
        if (request.method === 'GET' && new URL(request.url).pathname === path) return refresh;

        if (request.method === 'GET' && new URL(request.url).pathname === '/api/v1/organizations/organization/image') {
            return inspectionResponse;
        }

        if (request.method === 'POST' && new URL(request.url).pathname === path) {
            submissions.push(await request.json());
            return submissions.length === 1
                ? Response.json({ detail: 'Unavailable' }, { status: 503 })
                : new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        requests,
        submissions,
        completions,
        client,
        observer,
        finishRefresh,
        resolveInspection,
        [Symbol.dispose]() {
            resolveInspection(Response.json(metadata));
            finishRefresh(Response.json([]));
            unsubscribe();
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof creation>;

async function inspectImage() {
    const events = userEvent.setup();
    const dialog = document.querySelector('[role="dialog"]');

    const input = dialog?.querySelector<HTMLInputElement>('input[placeholder="ghcr.io/longlink/dashboard:latest"]');

    const inspect = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Inspect');

    if (!input || !inspect) throw new Error('Expected image inspection controls');

    // Act
    await act(async () => events.type(input, image));
    await act(async () => events.click(inspect));
    return { events, dialog, input };
}

type Inspection = Awaited<ReturnType<typeof inspectImage>>;

async function expectInspecting({ input, dialog }: Inspection, { requests, completions }: Session) {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
        'GET /api/v1/organizations/organization/image'
    ]);
    expect([...new URL(requests[0]?.url ?? '').searchParams]).toEqual([['image', image]]);
    expect(input.disabled || input.closest('fieldset')?.disabled).toBe(true);
    expect(dialog?.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(dialog?.querySelector('input[name="name"]')).toBeNull();
    expect(completions).toEqual([]);
}

async function finishInspection({ dialog }: Inspection, { resolveInspection, requests, completions }: Session) {
    await act(async () => resolveInspection(Response.json(metadata)));

    // Assert
    await vi.waitFor(() => expect(dialog?.querySelector('input[name="name"]')).not.toBeNull());
    expect(dialog?.querySelector('[aria-busy="true"]')).toBeNull();
    expect(dialog?.querySelector('input[name="image"]')).toBeNull();
    expect(dialog?.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe('Sample Solution');
    expect(requests).toHaveLength(1);
    expect(completions).toEqual([]);
}

function controls({ dialog }: Inspection) {
    const name = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const description = dialog?.querySelector<HTMLInputElement>('input[name="description"]');
    const secret = dialog?.querySelector<HTMLInputElement>('input[name="envs.API_KEY"]');
    const create = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    const back = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Back');

    if (!name || !description || !secret || !create || !back) throw new Error('Expected configuration controls');
    expect(secret.type).toBe('text');
    expect(secret.autocomplete).toBe('off');
    expect(secret.dataset.masked).toBe('true');
    return { name, description, secret, create, back };
}

async function validateDraft(
    { events }: Inspection,
    { name, secret, create }: ReturnType<typeof controls>,
    { submissions }: Session
) {
    await act(async () => events.click(create));
    expect(submissions).toEqual([]);
    expect(document.activeElement).toBe(name);
    await act(async () => events.type(name, 'Sample'));
    await act(async () => events.click(create));
    expect(submissions).toEqual([]);
    expect(document.activeElement).toBe(secret);
}

async function reviseDraft({ events, dialog }: Inspection, { secret, description, back }: ReturnType<typeof controls>) {
    await act(async () => events.type(secret, 'fixture-api-key'));
    await act(async () => {
        await events.clear(description);
        await events.type(description, 'Approvals dashboard');
    });
    await act(async () => events.click(back));

    const resume = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!resume) throw new Error('Expected the inspection action');
    await act(async () => events.click(resume));
}

function retainedDraft({ dialog }: Inspection, { requests }: Session) {
    const retainedName = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const retainedSecret = dialog?.querySelector<HTMLInputElement>('input[name="envs.API_KEY"]');
    const retry = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!retainedName || !retainedSecret || !retry) throw new Error('Expected retained configuration');
    expect(retainedName.value).toBe('Sample');
    expect(dialog?.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe('Approvals dashboard');
    expect(retainedSecret.value).toBe('fixture-api-key');
    expect(requests).toHaveLength(1);
    return { retry, retainedName, retainedSecret };
}

type Draft = ReturnType<typeof retainedDraft>;
async function submitDraft(
    { events, dialog }: Inspection,
    { retry, retainedName, retainedSecret }: Draft,
    { completions, submissions }: Session
) {
    await act(async () => events.click(retry));
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Could not create the Solution.'));
    expect(completions).toEqual([]);
    expect(retainedName.value).toBe('Sample');
    expect(retainedSecret.value).toBe('fixture-api-key');
    expect(submissions).toEqual([
        { image, name: 'Sample', description: 'Approvals dashboard', envs: { API_KEY: 'fixture-api-key' } }
    ]);
}

async function retryDraft({ dialog }: Inspection, { retry }: Draft, { observer, completions }: Session) {
    const { form } = retry;
    if (!form) throw new Error('Expected the creation form');
    await act(async () => {
        form.requestSubmit(retry);
        form.requestSubmit(retry);
    });
    await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(true));
    expect(completions).toEqual([]);
    expect(dialog?.querySelector('fieldset')?.disabled).toBe(true);
}

async function createSolution(session: Session) {
    const inspection = await inspectImage();
    await expectInspecting(inspection, session);
    await finishInspection(inspection, session);
    const fields = controls(inspection);
    await validateDraft(inspection, fields, session);
    await reviseDraft(inspection, fields);
    const draft = retainedDraft(inspection, session);
    await submitDraft(inspection, draft, session);
    await retryDraft(inspection, draft, session);
}

it('gates creation on inspection and validation, retaining configuration through Back and a failed submission', async () => {
    // Arrange
    using session = creation();
    const { client, completions, finishRefresh, submissions } = session;
    await withMounted(
        <CreateSolution
            organizationId="organization"
            onSaved={async () => {
                await client.invalidateQueries({ queryKey: ['api', path], exact: true });
            }}
            onClose={() => {
                completions.push('created');
            }}
        />,
        async () => {
            await createSolution(session);
            await act(async () => finishRefresh(Response.json([{ id: 'created' }])));
            await vi.waitFor(() => expect(completions).toEqual(['created']));
            expect(client.getQueryData(['api', path])).toEqual([{ id: 'created' }]);
            expect(submissions).toHaveLength(2);
        },
        { client }
    );
});
