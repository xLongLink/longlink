// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { commandSchema } from '@/views/protocol';

import { initializeRuntime } from './runtime-fixture';

type Runtime = Awaited<ReturnType<typeof initializeRuntime>>;
type User = ReturnType<typeof userEvent.setup>;

function observeLinks(runtime: Runtime) {
    const navigation = vi.fn();
    const downloads = vi.fn();

    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);

        if (command.type === 'navigate') navigation(command.path);

        if (command.type === 'download') {
            downloads(command.path, command.filename);
            runtime.send({ id: command.id, ok: true, data: null });
        }
    });

    return { navigation, downloads };
}

async function authoredLinks(runtime: Runtime) {
    await vi.waitFor(() =>
        expect(runtime.mount.querySelector('[role="status"]')?.textContent).toBe('undefined,undefined,undefined')
    );
    const orders = runtime.mount.querySelector<HTMLAnchorElement>('a[aria-label="Orders"]');

    const report = [...runtime.mount.querySelectorAll('a')].find((anchor) => anchor.textContent === 'Download report');

    if (!orders || !report) throw new Error('Expected the authored navigation and attachment links');

    return { orders, report };
}

async function openItems(runtime: Runtime, user: User) {
    const items = [...runtime.mount.querySelectorAll('a')].find((anchor) => anchor.textContent === 'Items');
    if (!items) throw new Error('Expected the authored navigation link');
    await user.click(items);
}

async function downloadReport(user: User, report: HTMLAnchorElement, events: ReturnType<typeof observeLinks>) {
    expect(events.downloads).not.toHaveBeenCalled();
    expect(report.getAttribute('download')).toBe('reports/report.pdf');
    await user.click(report);
    await vi.waitFor(() =>
        expect(events.downloads).toHaveBeenCalledExactlyOnceWith('/api/report', 'reports_report.pdf')
    );
    expect(events.navigation).toHaveBeenCalledTimes(1);
}

it('keeps navigation and attachment downloads on distinct scoped capabilities in authored Views', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        return <>
            <p role="status">{[typeof request, typeof download, typeof navigate].join(',')}</p>
            <Link href="/orders" aria-label="Orders"><span>Orders</span></Link>
            <Link href="/items">Items</Link>
            <Link href="/api/report" download="reports/report.pdf">Download report</Link>
        </>;
    }`);

    const events = observeLinks(runtime);
    const { orders, report } = await authoredLinks(runtime);
    const user = userEvent.setup();

    // Act
    await user.click(orders);
    await vi.waitFor(() => expect(events.navigation).toHaveBeenCalledExactlyOnceWith('/orders'));
    await downloadReport(user, report, events);
    await openItems(runtime, user);

    // Assert
    await vi.waitFor(() => expect(events.navigation).toHaveBeenLastCalledWith('/items'));
});

function observeDialogs(runtime: Runtime) {
    const modal = vi.fn();
    const request = vi.fn();
    runtime.listen((event) => {
        const command = commandSchema.parse(event.data);
        if (command.type === 'modal') modal(command.open);
        if (command.type === 'request') {
            request(command.path, command.method);
            runtime.send({ id: command.id, ok: true, data: null });
        }
    });

    return { modal, request };
}

async function confirmDeletion(runtime: Runtime, modal: ReturnType<typeof observeDialogs>['modal']) {
    const user = userEvent.setup();
    await vi.waitFor(() => expect(runtime.mount.querySelector('button')).not.toBeNull());
    const opener = runtime.mount.querySelector('button');
    if (!opener) throw new Error('Missing confirmation opener');

    await user.click(opener);
    await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true]]));
    const submit = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(1);
    if (!submit) throw new Error('Missing confirmation action');
    await user.click(submit);
}

it('provides authored confirmations without an element or wrapper and balances host modal activity', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const confirm = useConfirm();
        const [deleted, setDeleted] = useState(false);
        const form = useForm('/api/item', { method: 'DELETE', onSuccess: () => setDeleted(true) });
        return <>
            <Button onClick={() => confirm({ title: 'Delete item?', actionLabel: 'Delete', onAction: () => form.submit() })}>Open</Button>
            <Text>{deleted ? 'Deleted' : 'Ready'}</Text>
        </>;
    }`);

    const { modal, request } = observeDialogs(runtime);

    // Act
    await confirmDeletion(runtime, modal);

    // Assert
    await vi.waitFor(() => expect(runtime.mount.textContent).toContain('Deleted'));
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/item', 'DELETE');
    await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
    await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true], [false]]));
});

async function previewTrigger(modal: ReturnType<typeof observeDialogs>['modal']) {
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');

    if (!dialog) throw new Error('Missing standard dialog');
    await vi.waitFor(() => expect(modal).toHaveBeenCalledExactlyOnceWith(true));
    const trigger = dialog.querySelector<HTMLButtonElement>('[data-slot="dialog-trigger"]');

    if (!trigger) throw new Error('Missing fullscreen trigger');

    return trigger;
}

async function previewAttachment(user: User, trigger: HTMLButtonElement) {
    await user.click(trigger);
    await vi.waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2));
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1));

    expect(document.activeElement).toBe(trigger);
}

it('keeps the host modal active until the last nested dialog closes', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        return <div style={{height: 6000}}>
            <Dialog title="Order details" defaultOpen>
                <Dialog title="Attachment" size="full" trigger={<Button>Preview</Button>} />
            </Dialog>
        </div>;
    }`);

    const { modal } = observeDialogs(runtime);
    const user = userEvent.setup();

    // Act
    const trigger = await previewTrigger(modal);
    await previewAttachment(user, trigger);

    // Assert
    expect(modal.mock.calls).toEqual([[true]]);
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    await vi.waitFor(() => expect(modal.mock.calls).toEqual([[true], [false]]));
});
