// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

async function restoreHistory(runtime: Runtime, search: string) {
    await vi.waitFor(() => expect(runtime.mount.querySelector('[role="tab"]')).not.toBeNull());
    runtime.send({ type: 'url-state', keys: ['section'], search });
    await vi.waitFor(() => expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel'));
    await vi.waitFor(() => expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '1' : '0'));
    const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
    if (!overview) throw new Error('Expected overview tab');
    return overview;
}

it.each(['', 'section=history'])(
    'keeps controlled tab ownership and reports restored selections once for %s',
    async (search) => {
        // Arrange
        using runtime = await initializeRuntime(
            `export default function View() {
        const [value, setValue] = useState('${search ? 'overview' : 'history'}');
        const [changes, setChanges] = useState(0);
        return <><output>{changes}</output><Tabs id="section" value={value} onValueChange={next => {
            setChanges(count => count + 1);
            setValue(next);
        }} items={[
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' }
        ]} /></>;
    }`
        );

        const overview = await restoreHistory(runtime, search);
        // Act
        await userEvent.setup().click(overview);
        runtime.send({ type: 'url-state', keys: ['section'], search: '' });

        // Assert
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Overview panel')
        );
        expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '2' : '1');
        runtime.send({ type: 'url-state', keys: ['section'], search: 'section=history' });
        await vi.waitFor(() =>
            expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel')
        );
        expect(runtime.mount.querySelector('output')?.textContent).toBe(search ? '3' : '2');
    }
);

async function removeFirst(runtime: Runtime, subscriptions: () => unknown[]) {
    await vi.waitFor(() => expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(2));
    expect(subscriptions()).toEqual([{ type: 'url-subscribe', keys: ['section'] }]);
    const buttons = runtime.mount.querySelectorAll('button');

    // Act
    await userEvent.setup().click(buttons[0]);

    // Assert
    expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(1);
    expect(subscriptions()).toEqual([{ type: 'url-subscribe', keys: ['section'] }]);
    return buttons[1];
}

it('updates host subscriptions only when the first or last control for a URL key changes', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [first, setFirst] = useState(true);
        const [second, setSecond] = useState(true);
        const items = [
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' }
        ];
        return <>
            <button onClick={() => setFirst(false)}>Remove first</button>
            <button onClick={() => setSecond(false)}>Remove second</button>
            {first && <Tabs id="section" items={items} />}
            {second && <Tabs id="section" items={items} />}
        </>;
    }`);
    const send = vi.spyOn(runtime.channel.port1, 'postMessage');
    const subscriptions = () =>
        send.mock.calls
            .map(([message]) => commandSchema.parse(message))
            .filter((message) => message.type === 'url-subscribe');

    try {
        const last = await removeFirst(runtime, subscriptions);
        // Act
        await userEvent.setup().click(last);

        // Assert
        expect(runtime.mount.querySelectorAll('[role="tablist"]')).toHaveLength(0);
        expect(subscriptions()).toEqual([
            { type: 'url-subscribe', keys: ['section'] },
            { type: 'url-subscribe', keys: [] }
        ]);
    } finally {
        runtime[Symbol.dispose]();
        send.mockRestore();
    }
});

function observeSelections(runtime: Runtime) {
    const commands: unknown[] = [];
    runtime.listen((event) => {
        commands.push(commandSchema.parse(event.data));
    });
    const send = vi.spyOn(runtime.channel.port1, 'postMessage');
    const changes = (): unknown => JSON.parse(runtime.mount.querySelector('output')?.textContent ?? '[]');
    return { commands, send, changes };
}

type Selections = ReturnType<typeof observeSelections>;

async function selectOverview(runtime: Runtime, { commands, changes }: Selections) {
    await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['section'] }));

    // Act
    await act(async () => {
        runtime.send({ type: 'url-state', keys: ['inventory'], search: 'section=overview' });
    });
    expect(changes()).toEqual([]);
    await act(async () => {
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: '' });
    });
    expect(changes()).toEqual([]);
    const overview = runtime.mount.querySelector<HTMLButtonElement>('[role="tab"]');
    if (!overview) throw new Error('Expected overview tab');
    await userEvent.setup().click(overview);
    await act(async () => {
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: '' });
    });
}

async function changeInventory(runtime: Runtime, { changes, send }: Selections) {
    // Assert
    await vi.waitFor(() => expect(changes()).toEqual(['overview']));
    expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel');
    await act(async () => {
        runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: 'inventory=changed' });
    });
    expect(send.mock.calls.some(([message]) => commandSchema.parse(message).type === 'url-select')).toBe(false);
    expect(changes()).toEqual(['overview']);
}

async function switchGroupId(runtime: Runtime, { changes, commands }: Selections) {
    // Act
    runtime.send({ type: 'url-state', keys: ['section', 'inventory'], search: 'section=overview' });
    await vi.waitFor(() => expect(changes()).toEqual(['overview', 'overview']));
    await act(async () => {
        runtime.send({
            type: 'url-state',
            keys: ['section', 'inventory'],
            search: 'section=overview&inventory=changed'
        });
    });
    const switchGroup = runtime.mount.querySelector('button');
    if (!switchGroup) throw new Error('Expected group switch');
    await userEvent.setup().click(switchGroup);
    await vi.waitFor(() => expect(commands).toContainEqual({ type: 'url-subscribe', keys: ['billing'] }));
    runtime.send({ type: 'url-state', keys: ['billing'], search: '' });
}

async function clearBilling(runtime: Runtime, { changes }: Selections) {
    // Assert
    await vi.waitFor(() => expect(runtime.mount.querySelector('[data-slot="tabs"]')?.id).toBe('billing'));
    expect(changes()).toEqual(['overview', 'overview']);
    await act(async () => {
        runtime.send({ type: 'url-state', keys: ['billing'], search: 'billing=history' });
    });
    runtime.send({ type: 'url-state', keys: ['billing'], search: '' });
    await vi.waitFor(() => expect(changes()).toEqual(['overview', 'overview', 'overview']));
    expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('History panel');
}

it('restores controlled tabs only when their ready URL key changes, including ID changes and removal', async () => {
    // Arrange
    const runtime = await initializeRuntime(`export default function View() {
        const [id, setId] = useState('section');
        const [changes, setChanges] = useState([]);
        return <><output>{JSON.stringify(changes)}</output>
            <button onClick={() => setId('billing')}>Switch group</button>
            <Tabs id={id} value="history" onValueChange={next => setChanges(values => [...values, next])}
                items={[
                    { value: 'overview', label: 'Overview', content: 'Overview panel' },
                    { value: 'history', label: 'History', content: 'History panel' }
                ]} /></>;
    }`);
    const selections = observeSelections(runtime);
    try {
        await selectOverview(runtime, selections);
        await changeInventory(runtime, selections);
        await switchGroupId(runtime, selections);
        await clearBilling(runtime, selections);
    } finally {
        runtime[Symbol.dispose]();
        selections.send.mockRestore();
    }
});
