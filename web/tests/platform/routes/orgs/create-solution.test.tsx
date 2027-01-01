// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import CreateSolution from '@/platform/routes/orgs/dialogs/create-solution';

import { mockFetch } from '../../../http';
import { waitForRender, withMounted } from '../../../render';

const image = 'ghcr.io/xlonglink/sample:latest';
const metadata = { image, description: 'Sample Solution', environments: [{ name: 'API_KEY', required: true }] };
const path = '/api/v1/organizations/organization/solutions';

function creation() {
    const onClose = vi.fn<() => void>();
    const requests: Request[] = [];
    const submissions: unknown[] = [];
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<void>();
    const onSaved = vi.fn(async () => await refresh);
    const { promise: inspectionResponse, resolve: resolveInspection } = Promise.withResolvers<Response>();

    const transport = mockFetch(async (request, pathname) => {
        requests.push(request);
        if (request.method === 'GET' && pathname === '/api/v1/organizations/organization/image') {
            return inspectionResponse;
        }

        if (request.method === 'POST' && pathname === path) {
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
        onClose,
        onSaved,
        finishRefresh,
        resolveInspection,
        [Symbol.dispose]() {
            resolveInspection(Response.json(metadata));
            finishRefresh();
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof creation>;

async function inspectImage() {
    const events = userEvent.setup();
    const dialog = document.querySelector('[role="dialog"]');

    const input = dialog?.querySelector<HTMLInputElement>('input[placeholder="ghcr.io/longlink/dashboard:latest"]');

    const inspect = [...(dialog?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === 'Inspect'
    );

    if (!input || !inspect) throw new Error('Expected image inspection controls');

    // Act
    await act(async () => events.type(input, image));
    await act(async () => events.click(inspect));
    return { events, dialog, input };
}

type Inspection = Awaited<ReturnType<typeof inspectImage>>;

async function expectInspecting({ input, dialog }: Inspection, { requests, onClose }: Session) {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
        'GET /api/v1/organizations/organization/image'
    ]);
    expect([...new URL(requests[0]?.url ?? '').searchParams]).toEqual([['image', image]]);
    expect(input.disabled || input.closest('fieldset')?.disabled).toBe(true);
    expect(dialog?.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(dialog?.querySelector('input[name="name"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
}

async function finishInspection({ dialog }: Inspection, { resolveInspection, requests, onClose }: Session) {
    await act(async () => resolveInspection(Response.json(metadata)));

    // Assert
    await waitForRender(() => expect(dialog?.querySelector('input[name="name"]')).not.toBeNull());
    expect(dialog?.querySelector('[aria-busy="true"]')).toBeNull();
    expect(dialog?.querySelector('input[name="image"]')).toBeNull();
    expect(dialog?.querySelector<HTMLInputElement>('input[name="description"]')?.value).toBe('Sample Solution');
    expect(requests).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
}

function controls({ dialog }: Inspection) {
    const name = dialog?.querySelector<HTMLInputElement>('input[name="name"]');
    const description = dialog?.querySelector<HTMLInputElement>('input[name="description"]');
    const secret = dialog?.querySelector<HTMLInputElement>('input[name="envs.API_KEY"]');
    const create = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    const back = [...(dialog?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent?.trim() === 'Back'
    );

    if (!name || !description || !secret || !create || !back) throw new Error('Expected configuration controls');
    expect(secret.type).toBe('password');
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
    { onClose, onSaved, submissions }: Session
) {
    await act(async () => events.click(retry));
    await waitForRender(() => expect(dialog?.textContent).toContain('Could not create the Solution.'));
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(retainedName.value).toBe('Sample');
    expect(retainedSecret.value).toBe('fixture-api-key');
    expect(submissions).toEqual([
        { image, name: 'Sample', description: 'Approvals dashboard', envs: { API_KEY: 'fixture-api-key' } }
    ]);
}

async function retryDraft({ dialog }: Inspection, { retry }: Draft, { onSaved, onClose }: Session) {
    const { form } = retry;
    if (!form) throw new Error('Expected the creation form');
    await act(async () => {
        form.requestSubmit(retry);
        form.requestSubmit(retry);
    });
    await waitForRender(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();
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
    const { onSaved, onClose, finishRefresh, submissions } = session;
    await withMounted(
        <CreateSolution organizationId="organization" onSaved={onSaved} onClose={onClose} />,
        async () => {
            await createSolution(session);
            await act(async () => finishRefresh());
            expect(onClose).toHaveBeenCalledOnce();
            expect(submissions).toHaveLength(2);
        }
    );
});

it('never submits secrets from a previously inspected image after switching images', async () => {
    // Arrange
    const nextImage = `${image}-v2`;
    const submissions: unknown[] = [];
    using transport = mockFetch(async (request, pathname) => {
        if (request.method === 'GET' && pathname === '/api/v1/organizations/organization/image') {
            const source = new URL(request.url).searchParams.get('image');
            return Response.json(source === image ? metadata : { image: nextImage });
        }
        if (request.method !== 'POST' || pathname !== path) throw new Error(`Unexpected request: ${request.url}`);
        submissions.push(await request.json());
        return new Response(null, { status: 204 });
    });
    await withMounted(
        <CreateSolution organizationId="organization" onSaved={async () => noop()} onClose={noop} />,
        async () => {
            const inspection = await inspectImage();
            const { events, dialog } = inspection;
            const { name, secret, back } = controls(inspection);
            await act(async () => events.type(name, 'Sample'));
            await act(async () => events.type(secret, 'old-secret'));

            // Act
            await act(async () => events.click(back));
            const input = dialog?.querySelector<HTMLInputElement>('input[name="image"]');
            if (!input) throw new Error('Expected the image field');
            await act(async () => events.type(input, '-v2{Enter}'));
            const create = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (!create) throw new Error('Expected the creation action');
            await act(async () => events.click(create));

            // Assert
            expect(submissions).toEqual([{ image: nextImage, name: 'Sample', description: null, envs: {} }]);
        }
    );
});
