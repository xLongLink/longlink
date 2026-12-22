// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { noop } from 'es-toolkit';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import Usage from '@/platform/routes/orgs/usage';

import { withMounted } from '../../../render';

const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
const available = schemas.zOrganizationUsage.parse({
    status: 'running',
    database_state: 'available',
    solutions: 1,
    max_solutions: 10,
    stripe_enabled: true,
    has_payment_method: false,
    compute_cpu_millicores: 1000,
    compute_ram_bytes: 1_073_741_824,
    storage_bytes: 1_073_741_824,
    database_cpu_millicores: 1000,
    database_ram_bytes: 1_073_741_824,
    database_storage_bytes: 1_073_741_824
});

async function databaseEditor(output: HTMLElement) {
    await vi.waitFor(() => expect(output.textContent).toContain('Database usage unavailable.'));
    const edit = [...output.querySelectorAll('button')].find((button) => button.textContent === 'Edit');
    if (!edit) throw new Error('Expected database editor');
    return edit;
}

async function cancelDatabase(output: HTMLElement) {
    const edit = await databaseEditor(output);
    // Act
    await act(async () => edit.click());
    const dialog = document.querySelector('[role="dialog"]');
    const cpu = dialog?.querySelector<HTMLInputElement>('#capacity-database_cpu');
    if (!cpu) throw new Error('Expected database CPU field');
    const events = userEvent.setup();
    await act(async () => {
        await events.clear(cpu);
        await events.type(cpu, '4');
    });
    const cancel = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Cancel');
    await act(async () => cancel?.click());
    return edit;
}

async function reopenDatabase(edit: HTMLButtonElement) {
    await act(async () => edit.click());
    expect(document.querySelector<HTMLInputElement>('#capacity-database_cpu')?.value).toBe('1');
    const reopenedCancel = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === 'Cancel'
    );
    await act(async () => reopenedCancel?.click());
}

function metricsSession() {
    const usage = available;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    client.setQueryData(['api', `${base}/usage`], usage);
    let metricsAvailable = false;
    const patches = vi.fn();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (request.method === 'PATCH') patches();
        return metricsAvailable
            ? Response.json({ space_used: 0, quota_bytes: 1_073_741_824 })
            : Response.json({ detail: 'Metrics unavailable' }, { status: 503 });
    });
    return {
        client,
        patches,
        restore: () => {
            metricsAvailable = true;
        },
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}

it('keeps database editing available with failed metrics and cancels without saving', async () => {
    // Arrange
    using session = metricsSession();
    const { client, patches } = session;
    await withMounted(
        <ApiErrorContext value={noop}>
            <Usage base={base} canManage />
        </ApiErrorContext>,
        async (output) => {
            const edit = await cancelDatabase(output);
            await reopenDatabase(edit);
            session.restore();
            const retry = [...output.querySelectorAll('button')].find(
                (button) => button.textContent === 'Retry database usage'
            );
            await act(async () => retry?.click());

            // Assert
            await vi.waitFor(() => expect(output.textContent).not.toContain('Database usage unavailable.'));
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(patches).not.toHaveBeenCalled();
            expect(client.getQueryData(['api', `${base}/usage`])).toEqual(available);
        },
        { client }
    );
});

const usage = schemas.zOrganizationUsage.parse({
    status: 'running',
    database_state: 'sleeping',
    solutions: 1,
    max_solutions: 10,
    stripe_enabled: true,
    has_payment_method: false,
    compute_cpu_millicores: 1000,
    compute_ram_bytes: 1_073_741_824,
    storage_bytes: 10_737_418_240,
    database_cpu_millicores: 1000,
    database_ram_bytes: 1_073_741_824,
    database_storage_bytes: 2_147_483_648
});
function sleepingDatabase() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    client.setQueryData(['api', `${base}/usage`], usage);
    client.setQueryData(['api', `${base}/storage`], { space_used: 1_073_741_824, quota_bytes: 10_737_418_240 });
    const measurements = vi.fn();
    const polls = vi.fn();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (request.method !== 'GET') throw new Error('Unexpected method');
        if (path === `${base}/usage`) {
            polls();
            return Response.json({ ...usage, database_state: 'available' });
        }
        if (path !== `${base}/database`) throw new Error('Unexpected request');
        measurements();
        return Response.json({ space_used: 536_870_912, quota_bytes: 2_147_483_648 });
    });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    return {
        client,
        measurements,
        polls,
        [Symbol.dispose]() {
            vi.useRealTimers();
            transport.mockRestore();
        }
    };
}

function sleepingCard(output: HTMLElement) {
    const database = [...output.querySelectorAll('[data-slot="card"]')].find((card) =>
        card.textContent?.includes('Database')
    );
    expect(database?.textContent).toContain('Database sleeping.');
    expect(database?.textContent).toContain('- / 2 GiB');
    expect(output.textContent).toContain('1 / 10 GiB');
    return database;
}

type Database = ReturnType<typeof sleepingCard>;
type Session = ReturnType<typeof sleepingDatabase>;

async function wakeDatabase(database: Database, { client, measurements }: Session) {
    expect(measurements).not.toHaveBeenCalled();

    // Act
    await act(async () => {
        client.setQueryData(['api', `${base}/usage`], { ...usage, database_state: 'waking' });
    });

    // Assert
    await vi.waitFor(() => expect(database?.textContent).toContain('Database waking…'));
    expect(database?.textContent).toContain('- / 2 GiB');
    expect(measurements).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    await vi.waitFor(() => expect(database?.textContent).toContain('0.5 / 2 GiB'));
    expect(measurements).toHaveBeenCalled();
    expect(database?.textContent).not.toContain('Database waking…');
}

async function expectPollingStopped({ polls }: Session) {
    const completedPolls = polls.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(polls).toHaveBeenCalledTimes(completedPolls);
}

async function failDatabase(database: Database, { client }: Session) {
    await act(async () => {
        client.setQueryData(['api', `${base}/usage`], { ...usage, database_state: 'failed' });
    });
    await vi.waitFor(() =>
        expect(database?.querySelector('[role="alert"]')?.textContent).toBe('Database unavailable.')
    );
    expect(database?.textContent).toContain('- / 2 GiB');
    expect(database?.textContent).not.toContain('0.5 / 2 GiB');
}

it('waits for a sleeping database to wake before measuring disk usage and stops polling when available', async () => {
    // Arrange
    using session = sleepingDatabase();
    const { client } = session;
    await withMounted(
        <ApiErrorContext value={noop}>
            <Usage base={base} canManage={false} />
        </ApiErrorContext>,
        async (output) => {
            const database = sleepingCard(output);
            await wakeDatabase(database, session);
            await expectPollingStopped(session);
            await failDatabase(database, session);
        },
        { client }
    );
});
