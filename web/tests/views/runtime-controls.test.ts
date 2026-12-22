// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { initializeRuntime } from './runtime-fixture';

type User = ReturnType<typeof userEvent.setup>;

async function findControl<Tag extends keyof HTMLElementTagNameMap>(mount: HTMLElement, tag: Tag) {
    return await vi.waitFor(() => {
        const element = mount.querySelector(tag);
        if (!element) throw new Error(`Expected authored ${tag}`);
        return element;
    });
}

async function selectTab(user: User, tab: HTMLButtonElement) {
    await user.click(tab);
    await vi.waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'));
}

it('keeps a draft in a retained authored tab while selecting another panel', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        return <Tabs aria-label="Order" items={[
            {
                value: 'details', label: 'Details', keepMounted: true,
                content: <input aria-label="Order draft" defaultValue="Draft" />
            },
            { value: 'history', label: 'History', content: 'Order history' }
        ]} />;
    }`);
    const input = await findControl(runtime.mount, 'input');
    const tabs = runtime.mount.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const user = userEvent.setup();
    if (tabs.length < 2) throw new Error('Expected order tabs');

    // Act
    await user.type(input, ' order');
    await selectTab(user, tabs[1]);
    await selectTab(user, tabs[0]);

    // Assert
    expect(runtime.mount.querySelector('input')).toBe(input);
    expect(input.value).toBe('Draft order');
});

async function sortOrders(mount: HTMLElement, user: User) {
    await vi.waitFor(() => expect(mount.querySelector('tbody tr')?.textContent).toBe('Zebra'));
    const sort = mount.querySelector<HTMLButtonElement>('thead button');

    if (!sort) throw new Error('Expected order sorting control');

    await user.click(sort);
    await vi.waitFor(() => expect(mount.querySelector('tbody tr')?.textContent).toBe('Alpha'));
}

it('sorts authored grid results and reports row actions', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const [selected, setSelected] = useState('');
        const columns = useMemo(() => [{
            header: 'Orders',
            columns: [{
                accessorKey: 'name',
                header: ({ column }) => <DataGridColumnHeader column={column} title="Order" />
            }]
        }], []);
        const table = useTable({
            features: dataGridFeatures,
            data: [{ name: 'Zebra' }, { name: 'Alpha' }],
            columns
        });
        return <>
            <DataGrid table={table}
                onRowClick={(row) => setSelected(row.name)}>
                <DataGridContainer>
                    <DataGridTable />
                </DataGridContainer>
            </DataGrid>
            <output>{selected}</output>
        </>;
    }`);
    const user = userEvent.setup();

    // Act
    await sortOrders(runtime.mount, user);
    const first = runtime.mount.querySelector<HTMLElement>('tbody tr');

    if (!first) throw new Error('Expected sorted order');
    await user.click(first);

    // Assert
    await vi.waitFor(() => expect(runtime.mount.querySelector('output')?.textContent).toBe('Alpha'));
});

async function selectClosed(form: HTMLFormElement, user: User) {
    const select = form.querySelector('[aria-label="Status"]');

    if (!select) throw new Error('Expected exported Select trigger');
    await user.click(select);
    await vi.waitFor(() => expect(document.querySelector('[role="option"][data-slot="select-item"]')).not.toBeNull());

    const closed = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent === 'Closed');

    if (!closed) throw new Error('Expected composed Select option');
    await user.click(closed);
}

async function chooseAssignee(form: HTMLFormElement, user: User) {
    const input = form.querySelector<HTMLInputElement>('input[aria-label="Assignee"]');

    if (!input) throw new Error('Expected exported Combobox input');
    await user.clear(input);
    await user.type(input, 'Gra');
    await vi.waitFor(() => expect(document.querySelector('[data-slot="combobox-item"]')?.textContent).toBe('Grace'));
    const grace = document.querySelector('[data-slot="combobox-item"]');

    if (!grace) throw new Error('Expected filtered Combobox option');

    await user.click(grace);
}

it('submits options-based Select and Combobox controls exported to authored JSX as selected form values', async () => {
    // Missing public exports or accidental adapter semantics must not break authored native form controls.
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        return <form>
            <Field name="status"><Select aria-label="Status" defaultValue="open" options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} /></Field>
            <Field name="assignee"><Combobox aria-label="Assignee" defaultValue="Ada" options={[{ value: 'Ada', label: 'Ada' }, { value: 'Grace', label: 'Grace' }]} /></Field>
        </form>;
    }`);
    const form = await findControl(runtime.mount, 'form');
    const user = userEvent.setup();

    // Act
    await selectClosed(form, user);
    await chooseAssignee(form, user);

    // Assert
    await vi.waitFor(() => {
        const data = new FormData(form);
        expect(data.get('status')).toBe('closed');
        expect(data.get('assignee')).toBe('Grace');
    });
});

async function orderControls(mount: HTMLElement) {
    const form = await findControl(mount, 'form');
    const input = mount.querySelector<HTMLInputElement>('#draft');
    const notes = mount.querySelector('textarea');
    const approval = [...mount.querySelectorAll('label')].find((label) => label.textContent === 'Approved');
    const reset = mount.querySelector('button[type="reset"]');

    if (!input || !notes || !approval || !reset) throw new Error('Expected the authored form controls');

    return { mount, form, input, notes, approval, reset };
}

type OrderControls = Awaited<ReturnType<typeof orderControls>>;

function expectEdits({ mount, form, input }: OrderControls) {
    expect(mount.querySelector('output')?.textContent).toBe('Edited');
    expect(mount.querySelector<HTMLElement>('[data-slot="box"]')?.style.width).toBe('480px');
    expect(mount.querySelector('#draft')).toBe(input);
    expect(new FormData(form).get('draft')).toBe('Edited');
    expect(new FormData(form).get('notes')).toBe('New notes');
    expect(new FormData(form).getAll('approved')).toEqual(['on']);
}

async function expectReset({ mount, input, notes, form }: OrderControls) {
    await vi.waitFor(() => expect(input.value).toBe('Initial'));
    expect(notes.value).toBe('Original notes');
    await vi.waitFor(() => expect(new FormData(form).getAll('approved')).toEqual(['on']));
    expect(mount.querySelector('output')?.textContent).toBe('Initial');
    expect(mount.querySelector<HTMLElement>('[data-slot="box"]')?.style.width).toBe('320px');
}

async function editOrder({ input, notes }: OrderControls, user: User) {
    await user.clear(input);
    await user.type(input, 'Edited');
    await user.clear(notes);
    await user.type(notes, 'New notes');
}

it('edits and resets native form fields through the authored View boundary', async () => {
    // Arrange
    using runtime = await initializeRuntime(`export default function View() {
        const [draft, setDraft] = useState('Initial');
        const [checked, setChecked] = useState(true);
        return <Box width={draft === 'Initial' ? 320 : 480} background="outline" onResetCapture={() => { setDraft('Initial'); setChecked(true); }}>
        <form>
            <Field id="draft" name="draft" label="Draft"><Input value={draft} onChange={setDraft} /></Field>
            <Field name="notes"><Textarea aria-label="Notes" defaultValue="Original notes" /></Field>
            <Field name="approved" label="Approved"><Checkbox value={checked} onChange={setChecked} /></Field>
            <output>{draft}</output>
            <button type="reset">Reset</button>
        </form>
        </Box>;
    }`);
    const controls = await orderControls(runtime.mount);
    const user = userEvent.setup();

    // Act
    await editOrder(controls, user);
    expectEdits(controls);
    await user.click(controls.approval);
    expect(new FormData(controls.form).has('approved')).toBe(false);
    await user.click(controls.reset);

    // Assert
    await expectReset(controls);
});
