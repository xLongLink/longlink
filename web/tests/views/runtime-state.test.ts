// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;

async function editDraft(runtime: Runtime, user: ReturnType<typeof userEvent.setup>) {
    await vi.waitFor(() => expect(runtime.mount.querySelector('input')).not.toBeNull());
    const input = runtime.mount.querySelector('input');

    if (!input) throw new Error('Expected authored draft input');
    const button = runtime.mount.querySelector('button');

    if (!button) throw new Error('Expected authored counter button');
    await user.type(input, 'Unsaved note');
    await user.click(button);

    return { input, button };
}

function cycleThemes(runtime: Runtime, { input, button }: Awaited<ReturnType<typeof editDraft>>) {
    for (const theme of ['dark', 'light', 'system']) {
        runtime.send({ type: 'appearance', appearance: { theme } });
        expect(document.documentElement.dataset.theme).toBe(theme === 'system' ? undefined : theme);
        expect(runtime.mount.querySelector('input')).toBe(input);
        expect(input.value).toBe('Unsaved note');
        expect(runtime.mount.querySelector('button')).toBe(button);
        expect(button.textContent).toBe('Count 1');
    }
}

it('keeps authored state and unsaved input through live appearance updates and returning to system mode', async () => {
    // A theme provider replacement must not discard View state or an uncontrolled draft.
    using runtime = await initializeRuntime(`export default function View() {
        if (typeof Fragment !== 'undefined' || typeof useContext !== 'undefined' ||
            typeof bindViewCapabilities !== 'undefined' || typeof RequestContext !== 'undefined' ||
            typeof FileRequestContext !== 'undefined' || typeof Root !== 'undefined') {
            throw new Error('Internal APIs must not be exposed to Views');
        }
        const [count, setCount] = useState(0);
        return <Stack><input aria-label="Draft" defaultValue="" />
            <button onClick={() => setCount(count + 1)}>Count {count}</button></Stack>;
    }`);

    const user = userEvent.setup();

    const draft = await editDraft(runtime, user);
    expect(draft.button.textContent).toBe('Count 1');
    expect(document.documentElement.dataset.theme).toBe('light');

    // Act
    cycleThemes(runtime, draft);
    runtime.send({ type: 'appearance', appearance: { theme: 'invalid' } });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    await user.click(draft.button);
    expect(draft.button.textContent).toBe('Count 2');
});

function recoverOnRetry(runtime: Runtime) {
    const requests: number[] = [];

    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type !== 'request') return;
        requests.push(command.id);

        if (requests.length > 1) {
            runtime.send({ id: command.id, ok: true, data: { message: 'Recovered records' } });
        }
    });

    return requests;
}

async function rejectInitialRequest(runtime: Runtime, requests: number[], failure: string) {
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const progress = runtime.mount.querySelector('[data-slot="spinner"]');

    if (!progress) throw new Error('Expected pending View progress');
    expect(progress.getAttribute('aria-label')).toBe('Loading View');
    runtime.send({ id: requests[0], ok: false, error: failure });
}

async function retryFailedView(runtime: Runtime, failure: string) {
    await vi.waitFor(() => expect(runtime.mount.querySelector('h2')?.textContent).toBe('View could not be loaded'));
    expect(runtime.mount.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(runtime.mount.querySelector('[role="region"], section')?.getAttribute('aria-label')).toBe('Solution View');
    expect(runtime.mount.querySelector('[role="status"] [data-slot="empty-description"]')?.textContent).toBe(
        failure.slice(0, 1024)
    );
    expect(runtime.mount.querySelector('script')).toBeNull();
    const retry = runtime.mount.querySelector('button');

    if (!retry) throw new Error('Expected runtime Retry button');
    await userEvent.setup().click(retry);
}

it('bounds request failures and retries the failed query instead of leaving its cached error in place', async () => {
    // Retry must reset both the React boundary and the actual failed query.
    using runtime = await initializeRuntime(`export default function View() {
        const [data] = useApi('/api/recoverable');
        return <p>{data.message}</p>;
    }`);

    const failure = `<script>untrusted diagnostic</script>${'x'.repeat(1500)}`;

    const requests = recoverOnRetry(runtime);

    // Act
    await rejectInitialRequest(runtime, requests, failure);
    await retryFailedView(runtime, failure);

    // Assert
    await vi.waitFor(() => expect(runtime.mount.textContent).toBe('Recovered records'));
    expect(requests).toHaveLength(2);
    expect(requests[1]).not.toBe(requests[0]);
});

it('keeps evaluation diagnostics bounded and inert in the same Solution View region', async () => {
    const failure = `<img src=x onerror=alert(1)>${'y'.repeat(1500)}`;
    using runtime = await initializeRuntime(`throw new Error(${JSON.stringify(failure)});`);

    await vi.waitFor(() => expect(runtime.mount.querySelector('h2')?.textContent).toBe('View compilation failed'));
    expect(runtime.mount.querySelector('section')?.getAttribute('aria-label')).toBe('Solution View');
    expect(runtime.mount.querySelector('[role="status"] [data-slot="empty-description"]')?.textContent).toBe(
        failure.slice(0, 1024)
    );
    expect(runtime.mount.querySelector('img')).toBeNull();
    expect(runtime.mount.querySelector('button')).toBeNull();
});
