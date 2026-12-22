// @vitest-environment happy-dom
import * as timers from 'node:timers/promises';

import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

function historyRequests(runtime: Runtime) {
    const requests: number[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'request' && command.path === '/api/order-history') requests.push(command.id);
    });
    return requests;
}

async function orderShell(runtime: Runtime, requests: number[]) {
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Order summary'));
    expect(requests).toHaveLength(0);
    const heading = runtime.mount.querySelector('h1');
    if (!heading) throw new Error('Expected order heading');
    const navigation = runtime.mount.querySelector('[role="tablist"]');
    if (!navigation) throw new Error('Expected order tab navigation');
    const tabs = runtime.mount.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    if (tabs.length < 2) throw new Error('Expected order tabs');
    return { heading, navigation, tabs };
}

type OrderShell = Awaited<ReturnType<typeof orderShell>>;

async function loadHistory(runtime: Runtime, requests: number[], { heading, navigation, tabs }: OrderShell) {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await vi.waitFor(() => {
        const progress = runtime.mount.querySelector('[role="tabpanel"] [role="status"]');
        expect(progress?.getAttribute('aria-label')).toBe('Loading tab content');
        expect(runtime.mount.querySelector('h1')).toBe(heading);
        expect(runtime.mount.querySelector('[role="tablist"]')).toBe(navigation);
        expect(heading.checkVisibility()).toBe(true);
        expect(navigation.checkVisibility()).toBe(true);
        expect(runtime.mount.querySelector('[aria-label="Loading View"]')).toBeNull();
    });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    runtime.send({ id: requests[0], ok: true, data: { message: 'Order created yesterday' } });
    await vi.waitFor(() =>
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Order created yesterday')
    );
    expect(runtime.mount.querySelector('[aria-label="Loading tab content"]')).toBeNull();
}

async function revisitHistory(runtime: Runtime, { heading, navigation, tabs }: OrderShell, requests: number[]) {
    const user = userEvent.setup();
    await user.click(tabs[0]);
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Order summary'));
    await user.click(tabs[1]);
    expect(runtime.mount.querySelector('[aria-label="Loading View"]')).toBeNull();
    await vi.waitFor(() =>
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Order created yesterday')
    );
    expect(requests).toHaveLength(1);
    expect(runtime.mount.querySelector('[role="status"]')).toBeNull();
    expect(heading.checkVisibility()).toBe(true);
    expect(navigation.checkVisibility()).toBe(true);
}

it('loads tab data locally without hiding the View shell and reuses it on return', async () => {
    // Arrange
    using runtime = await initializeRuntime(`function History() {
        const [data] = useApi('/api/order-history');
        return <p>{data.message}</p>;
    }
    export default function View() {
        return <>
            <h1>Order details</h1>
            <Tabs aria-label="Order" items={[
                { value: 'details', label: 'Details', content: 'Order summary' },
                { value: 'history', label: 'History', content: <History /> }
            ]} />
        </>;
    }`);
    const requests = historyRequests(runtime);
    const shell = await orderShell(runtime, requests);

    // Act
    await userEvent.setup().click(shell.tabs[1]);

    // Assert
    await loadHistory(runtime, requests, shell);
    await revisitHistory(runtime, shell, requests);
});

async function restoreGroups(runtime: Runtime) {
    await vi.waitFor(() => expect(runtime.mount.querySelectorAll('[role="tabpanel"]')).toHaveLength(2));
    runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=overview&billing=history' });
    await vi.waitFor(() =>
        expect(runtime.mount.querySelector('[role="tabpanel"]')?.textContent).toBe('Overview panel')
    );
    const groups = runtime.mount.querySelectorAll('[data-slot="tabs"]');
    const input = runtime.mount.querySelector('input');
    const history = [...groups[0].querySelectorAll<HTMLButtonElement>('[role="tab"]')].at(1);
    if (!input || !history) throw new Error('Expected authored tabs and draft');
    expect(groups[0]?.textContent).toContain('Overview panel');
    expect(groups[1]?.textContent).toContain('History panel');
    return { groups, input, history };
}

async function followHistory(runtime: Runtime, groups: NodeListOf<Element>) {
    runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=overview&billing=history' });
    await vi.waitFor(() => expect(groups[0]?.textContent).toContain('Overview panel'));
    expect(groups[1]?.textContent).toContain('History panel');
    runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: 'orders=blocked&billing=unknown' });
    await vi.waitFor(() => {
        expect(groups[0]?.textContent).toContain('History panel');
        expect(groups[1]?.textContent).toContain('Overview panel');
    });
    runtime.send({ type: 'url-state', keys: ['orders', 'billing'], search: '' });
    await vi.waitFor(() => expect(groups[0]?.textContent).toContain('History panel'));
}

async function selectHistory(runtime: Runtime) {
    const commands: unknown[] = [];
    runtime.listen((event) => {
        if (commandSchema.parse(event.data).type === 'url-select') commands.push(event.data);
    });
    const { groups, input, history } = await restoreGroups(runtime);
    const user = userEvent.setup();
    await user.type(input, ' draft');

    // Act
    await user.click(history);

    // Assert
    await vi.waitFor(() => expect(commands).toEqual([{ type: 'url-select', key: 'orders', value: null }]));
    expect(history.getAttribute('aria-selected')).toBe('true');
    return { commands, groups, input };
}

it('restores independent tab groups and follows history without losing authored drafts', async () => {
    // Arrange
    using runtime = await initializeRuntime(
        `export default function View() {
        const items = [
            { value: 'overview', label: 'Overview', content: 'Overview panel' },
            { value: 'history', label: 'History', content: 'History panel' },
            { value: 'blocked', label: 'Blocked', disabled: true, content: 'Blocked panel' }
        ];
        return <><input aria-label="Draft" defaultValue="Unsaved" />
            <Tabs id="orders" defaultValue="history" items={items} />
            <Tabs id="billing" items={items} /></>;
    }`
    );
    const { commands, groups, input } = await selectHistory(runtime);
    await followHistory(runtime, groups);
    expect(runtime.mount.querySelector('input')).toBe(input);
    expect(input.value).toBe('Unsaved draft');
    expect(commands).toHaveLength(1);
});

async function selectMenu(runtime: Runtime) {
    const commands: unknown[] = [];
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'menu') commands.push(command);
    });

    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Approval settings'));
    const draft = runtime.mount.querySelector('input');
    const general = runtime.mount.querySelector('a[href="#general"]');
    if (!draft || !general) throw new Error('Expected settings menu and draft');
    draft.value = 'Unsaved draft';

    // Act
    await userEvent.setup().click(general);
    return { commands, draft, general };
}

async function checkMenuSelection(
    runtime: Runtime,
    selection: Awaited<ReturnType<typeof selectMenu>>,
    sandboxUrl: string
) {
    const { commands, general } = selection;
    expect(runtime.mount.textContent).toContain('General settings');
    await vi.waitFor(() => expect(commands).toEqual([{ type: 'menu', slug: 'general' }]));
    await userEvent.setup().click(general);
    await timers.setImmediate();
    expect(commands).toEqual([{ type: 'menu', slug: 'general' }]);
    expect(window.location.href).toBe(sandboxUrl);
}

async function restoreMenu(runtime: Runtime) {
    runtime.send({ type: 'menu', hash: '#approvals' });
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Approval settings'));
    runtime.send({ type: 'menu', hash: '#unknown' });
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('General settings'));
    runtime.send({ type: 'menu', hash: '' });
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('General settings'));
}

it('restores host menu fragments and selects optimistically without navigating the sandbox', async () => {
    // Arrange
    const sandboxUrl = window.location.href;
    using runtime = await initializeRuntime(
        `export default function View() {
            return <><input aria-label="Draft" defaultValue="Keep this" />
                <Menu items={[{ type: 'group', label: 'Settings', items: [
                    { value: 'general', label: 'General', content: <p>General settings</p> },
                    { value: 'approvals', label: 'Approvals', content: <p>Approval settings</p> }
                ]}]} /></>;
        }`,
        '#approvals'
    );
    const selection = await selectMenu(runtime);

    // Assert
    await checkMenuSelection(runtime, selection, sandboxUrl);
    await restoreMenu(runtime);
    const { commands, draft } = selection;
    expect(runtime.mount.querySelector('input')).toBe(draft);
    expect(draft.value).toBe('Unsaved draft');
    expect(commands).toHaveLength(1);
    expect(window.location.href).toBe(sandboxUrl);
});
