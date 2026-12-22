// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

const nested = {
    id: 'root',
    type: 'group',
    combinator: 'or',
    rules: [
        { id: 'a', type: 'rule', path: ['city'], operator: 'contains', value: 'Rome', negated: true },
        {
            id: 'nested',
            type: 'group',
            combinator: 'and',
            rules: [{ id: 'b', type: 'rule', path: ['city'], operator: '', value: ['Paris', 'Berlin'] }]
        }
    ]
};
const restoredSearch = new URLSearchParams({ section: 'activity', inventory: JSON.stringify(nested) }).toString();

async function prepareDraft(runtime: Runtime) {
    const commands: ReturnType<typeof commandSchema.parse>[] = [];
    runtime.listen((event) => {
        commands.push(commandSchema.parse(event.data));
    });
    await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['section', 'inventory'] }));
    const draft = runtime.mount.querySelector('input');
    if (!draft) throw new Error('Expected draft');
    draft.value = 'Keep this';
    return { commands, draft };
}

async function restoreFilters(runtime: Runtime) {
    runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: restoredSearch });

    // Assert
    await vi.waitFor(() => {
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Activity panel');
        expect(runtime.mount.querySelector('output')?.textContent).toContain('Rome');
        expect(JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '{}')).toEqual({
            query: nested,
            reason: 'restore'
        });
    });
}

async function selectOverview(runtime: Runtime, commands: unknown[]) {
    const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
    if (!overview) throw new Error('Expected overview');
    await userEvent.setup().click(overview);
    await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-select', key: 'section', value: null }));
}

async function expectEmptyFilters(runtime: Runtime, search: string) {
    runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search });
    await vi.waitFor(() => {
        const state: unknown = JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '{}');
        expect(state).toHaveProperty('query.rules', []);
    });
}

it('restores ID-keyed filters and tabs without losing drafts or controlled ownership', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const [query, setQuery] = useState(createFilterQuery());
        const [reason, setReason] = useState('');
        return <><input aria-label="Draft" defaultValue="Unsaved" />
            <Tabs id="section" items={[
                { value: 'overview', label: 'Overview', content: 'Overview panel' },
                { value: 'activity', label: 'Activity', content: 'Activity panel' }
            ]} />
            <Filters id="inventory" fields={[{ id: 'city', label: 'City' }]}
                query={query} onQueryChange={(next, details) => { setQuery(next); setReason(details.reason); }} />
            <output>{JSON.stringify({ query, reason })}</output></>;
    }`);
    const { commands, draft } = await prepareDraft(runtime);

    // Act
    await restoreFilters(runtime);
    await selectOverview(runtime, commands);
    await expectEmptyFilters(runtime, '');
    await restoreFilters(runtime);
    await expectEmptyFilters(runtime, 'inventory=%7Binvalid');

    // Assert
    expect(runtime.mount.querySelector('input')).toBe(draft);
    expect(draft.value).toBe('Keep this');
    expect(commands.filter((command) => command.type === 'url-select')).toHaveLength(1);
});
