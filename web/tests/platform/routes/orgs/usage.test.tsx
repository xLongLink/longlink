// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { base, capacitySession, usage } from '@web/tests/platform/routes/orgs/capacity-fixture';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import Usage from '@/platform/routes/orgs/usage';

type Session = ReturnType<typeof capacitySession>;

function usageCards(output: HTMLElement) {
    const cards = [...output.querySelectorAll('[data-slot="card"]')];
    const compute = cards.find((card) => card.textContent?.includes('Compute'));
    const database = cards.find((card) => card.textContent?.includes('Database'));
    const storage = cards.find((card) => card.textContent?.includes('Files'));
    const edit = compute?.querySelector('button');
    if (!edit) throw new Error('Expected compute editor');
    expect(compute?.textContent).toContain('- / 1 vCPU');
    expect(database?.textContent).toContain('0.5 / 1 GiB');
    expect(storage?.textContent).toContain('1 / 10 GiB');
    return { compute, database, storage, edit };
}

type Cards = ReturnType<typeof usageCards>;

async function openCompute({ edit }: Cards) {
    await act(async () => edit.click());
    const dialog = document.querySelector('[role="dialog"]');
    const cpu = dialog?.querySelector<HTMLInputElement>('#capacity-compute_cpu');
    const ram = dialog?.querySelector<HTMLInputElement>('#capacity-compute_ram');
    const save = dialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!cpu || !ram || !save) throw new Error('Expected compute fields');
    expect(dialog?.querySelectorAll('input')).toHaveLength(2);
    return { cpu, ram, save, dialog };
}
type Compute = Awaited<ReturnType<typeof openCompute>>;

async function validateCompute({ cpu, ram, save, dialog }: Compute, { requests, events }: Session) {
    await act(async () => {
        await events.clear(cpu);
        await events.type(cpu, '0.3');
        save.click();
    });

    // Assert
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Enter CPU in increments of 0.25 vCPU.'));
    expect(requests).toEqual([]);
    await act(async () => {
        await events.clear(cpu);
        await events.type(cpu, '0.5');
        await events.clear(ram);
        await events.type(ram, '192');
        save.click();
    });
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Minimum 256 MiB.'));
    await act(async () => {
        await events.clear(ram);
        await events.type(ram, '257');
        save.click();
    });
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Enter RAM in increments of 64 MiB.'));
}

async function saveCompute({ ram, save, dialog }: Compute, { requests, events }: Session) {
    await act(async () => {
        await events.clear(ram);
        await events.type(ram, '256');
        save.click();
    });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(save.disabled).toBe(true);
    expect(dialog?.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
    const cancel = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Cancel');
    await act(async () => cancel?.click());
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
}

async function failCompute({ dialog, cpu }: Compute, session: Session, { compute }: Cards) {
    await act(async () => session.releaseFailure(Response.json({ detail: 'Unavailable' }, { status: 503 })));
    await vi.waitFor(() => expect(dialog?.textContent).toContain('Unavailable'));
    expect(cpu.value).toBe('0.5');
    expect(session.reportError).toHaveBeenCalledOnce();
    await session.updateCapacity();
    await waitForRender(() => expect(compute?.textContent).toContain('- / 2 vCPU'));
    expect(cpu.value).toBe('0.5');
}

async function retryCompute({ save, dialog }: Compute, session: Session) {
    await act(async () => save.click());
    await vi.waitFor(() => expect(session.refresh.resolve).toBeTypeOf('function'));
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    expect(save.disabled).toBe(true);
    await act(async () => session.refresh.resolve?.(Response.json(session.saved)));
    await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    const { saved, requests } = session;
    const computeUpdate = {
        compute_cpu_millicores: 500,
        compute_ram_bytes: 268_435_456,
        storage_bytes: saved.storage_bytes,
        database_cpu_millicores: usage.database_cpu_millicores,
        database_ram_bytes: usage.database_ram_bytes,
        database_storage_bytes: usage.database_storage_bytes
    };
    expect(requests).toEqual([{ ...computeUpdate, storage_bytes: usage.storage_bytes }, computeUpdate]);
    return computeUpdate;
}

async function editCompute(cards: Cards, session: Session) {
    const controls = await openCompute(cards);
    await validateCompute(controls, session);
    await saveCompute(controls, session);
    await failCompute(controls, session, cards);
    return await retryCompute(controls, session);
}

type Update = Awaited<ReturnType<typeof retryCompute>>;

async function openDatabase({ database }: Cards) {
    const editDatabase = database?.querySelector('button');
    if (!editDatabase) throw new Error('Expected database editor');
    await act(async () => editDatabase.click());
    return databaseFields();
}

function databaseFields() {
    const databaseDialog = document.querySelector('[role="dialog"]');
    const databaseCpu = databaseDialog?.querySelector<HTMLInputElement>('#capacity-database_cpu');
    const databaseRam = databaseDialog?.querySelector<HTMLInputElement>('#capacity-database_ram');
    const databaseDisk = databaseDialog?.querySelector<HTMLInputElement>('#capacity-database_storage');
    const saveDatabase = databaseDialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!databaseCpu || !databaseRam || !databaseDisk || !saveDatabase) {
        throw new Error('Expected database fields');
    }
    return { databaseCpu, databaseRam, databaseDisk, saveDatabase, databaseDialog };
}

async function updateDatabase(cards: Cards, { events, requests }: Session, computeUpdate: Update) {
    const { databaseCpu, databaseRam, databaseDisk, saveDatabase, databaseDialog } = await openDatabase(cards);
    expect(databaseRam.value).toBe('1088');
    expect(databaseCpu.max).toBe('');
    expect(databaseDialog?.querySelector('input[type="range"]')).toBeNull();
    await act(async () => {
        await events.clear(databaseCpu);
        await events.type(databaseCpu, '4');
        await events.clear(databaseRam);
        await events.type(databaseRam, '2048');
        await events.clear(databaseDisk);
        await events.type(databaseDisk, '20');
        saveDatabase.click();
    });
    await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(requests[2]).toEqual({
        ...computeUpdate,
        database_cpu_millicores: 4000,
        database_ram_bytes: 2_147_483_648,
        database_storage_bytes: 21_474_836_480
    });
}

async function openStorage({ storage }: Cards) {
    const editStorage = storage?.querySelector('button');
    if (!editStorage) throw new Error('Expected storage editor');
    await act(async () => editStorage.click());
    const storageDialog = document.querySelector('[role="dialog"]');
    const files = storageDialog?.querySelector<HTMLInputElement>('#capacity-storage_storage');
    const saveStorage = storageDialog?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!files || !saveStorage) throw new Error('Expected file capacity field');
    expect(storageDialog?.querySelectorAll('input')).toHaveLength(1);
    expect(files.min).toBe('1');
    return { files, saveStorage, storageDialog };
}
type StorageFields = Awaited<ReturnType<typeof openStorage>>;

async function validateStorage({ files, saveStorage, storageDialog }: StorageFields, { events, requests }: Session) {
    await act(async () => {
        await events.clear(files);
        saveStorage.click();
    });
    await vi.waitFor(() => expect(storageDialog?.textContent).toContain('Enter a valid storage amount.'));
    expect(requests).toHaveLength(3);
    await act(async () => {
        await events.type(files, '0');
        saveStorage.click();
    });
    await vi.waitFor(() => expect(storageDialog?.textContent).toContain('Minimum 1 GiB.'));
    expect(requests).toHaveLength(3);
}

async function roundStorage({ files, saveStorage, storageDialog }: StorageFields, { events }: Session) {
    await act(async () => {
        await events.clear(files);
        await events.type(files, '2.1');
        saveStorage.click();
    });
    await vi.waitFor(() => expect(storageDialog?.textContent).toContain('increments of 1 GiB'));
    await act(async () => {
        await events.tab();
    });
    expect(files.value).toBe('3');
}

async function updateStorage(cards: Cards, session: Session, computeUpdate: Update) {
    const fields = await openStorage(cards);
    await validateStorage(fields, session);
    await roundStorage(fields, session);
    const { saveStorage } = fields;
    const { requests } = session;
    await act(async () => saveStorage.click());
    await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(requests[3]).toEqual({
        ...computeUpdate,
        storage_bytes: 3_221_225_472,
        database_cpu_millicores: 4000,
        database_ram_bytes: 2_147_483_648,
        database_storage_bytes: 21_474_836_480
    });
}

it('edits independent pools atomically, validates steps, and preserves failed edits for retry', async () => {
    // Arrange
    using session = capacitySession();
    const { client, reportError } = session;
    await withMounted(
        <ApiErrorContext value={reportError}>
            <Usage base={base} canManage />
        </ApiErrorContext>,
        async (output) => {
            const cards = usageCards(output);
            const update = await editCompute(cards, session);
            await updateDatabase(cards, session, update);
            await updateStorage(cards, session, update);
        },
        { client }
    );
});
