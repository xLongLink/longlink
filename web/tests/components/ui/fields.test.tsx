// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { it, expect, vi } from 'vite-plus/test';
import userEvent from '@testing-library/user-event';
import { Controller, useForm } from 'react-hook-form';
import { SliderExample } from '@/platform/routes/docs/sdk/views/slider';
import { Input, Select, Slider, Switch, Checkbox, Combobox, Textarea, RadioGroup } from '@/components/longlink';

it('focuses the invalid text field and preserves its descriptions after correction', async () => {
    function EmailForm() {
        const form = useForm({ defaultValues: { email: '' } });

        return (
            <form noValidate onSubmit={form.handleSubmit(() => {})}>
                <p id="policy">Only work accounts.</p>
                <Input
                    {...form.register('email', { required: 'Enter a work email.' })}
                    id="email"
                    label="Email"
                    description="Your account email."
                    aria-describedby="policy"
                    error={form.formState.errors.email?.message}
                />
                <button type="submit">Save</button>
            </form>
        );
    }

    await withMounted(<EmailForm />, async (output) => {
        const input = output.querySelector('input');
        const save = output.querySelector('button[type="submit"]');

        if (!input || !save) throw new Error('Expected the email form');
        const user = userEvent.setup();
        await act(async () => user.click(save));
        expect(document.activeElement).toBe(input);
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(document.getElementById('email-error')?.textContent).toBe('Enter a work email.');
        expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual([
            'policy',
            'email-description',
            'email-error'
        ]);

        await act(async () => user.type(input, 'mara@example.com'));
        expect(input.getAttribute('aria-invalid')).not.toBe('true');
        expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual(['policy', 'email-description']);
        expect(document.getElementById('email-error')).toBeNull();
    });
});

it.each([Input, Textarea])(
    'preserves explicit accessibility attributes when field feedback changes',
    async (Control) => {
        // Arrange
        function Example() {
            const [value, setValue] = useState('');

            return (
                <>
                    <h2 id="account-heading">Account email</h2>
                    <p id="account-policy">Only work accounts.</p>
                    <Control
                        id="account-email"
                        label="Email"
                        description="Your account email."
                        aria-label="Work email"
                        aria-labelledby="account-heading"
                        aria-describedby="account-policy"
                        aria-invalid="grammar"
                        error={value ? undefined : 'Enter a work email.'}
                        value={value}
                        onChange={(event) => setValue(event.target.value)}
                    />
                </>
            );
        }

        await withMounted(<Example />, async (output) => {
            const control = output.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
            if (!control) throw new Error('Expected an editable email field');
            const user = userEvent.setup();
            expect(control.getAttribute('aria-invalid')).toBe('true');

            // Act
            await act(async () => user.type(control, 'mara@example.com'));

            // Assert
            expect(control.id).toBe('account-email');
            expect(control.labels?.[0]?.textContent).toBe('Email');
            expect(control.getAttribute('aria-label')).toBe('Work email');
            expect(control.getAttribute('aria-labelledby')).toBe('account-heading');
            expect(control.getAttribute('aria-describedby')?.split(' ')).toEqual([
                'account-policy',
                'account-email-description'
            ]);
            expect(control.getAttribute('aria-invalid')).toBe('grammar');
            expect(document.getElementById('account-email-error')).toBeNull();
        });
    }
);

it.each([Select, Combobox, RadioGroup])(
    'focuses the owned control when form validation rejects an empty selection',
    async (Control) => {
        const saved: string[] = [];

        function Example() {
            const form = useForm({ defaultValues: { plan: '' } });

            return (
                <form
                    onSubmit={(event) => {
                        void form.handleSubmit((values) => {
                            saved.push(values.plan);
                        })(event);
                    }}
                    noValidate
                >
                    <Controller
                        name="plan"
                        control={form.control}
                        rules={{ required: 'Choose a plan.' }}
                        render={({ field, fieldState }) => (
                            <Control
                                name={field.name}
                                ref={field.ref}
                                onBlur={field.onBlur}
                                value={field.value}
                                onValueChange={field.onChange}
                                label="Plan"
                                error={fieldState.error?.message}
                                options={[{ value: 'team', label: 'Team' }]}
                            />
                        )}
                    />
                    <button type="submit">Save</button>
                </form>
            );
        }

        await withMounted(<Example />, async (output) => {
            const save = output.querySelector('button[type="submit"]');

            if (!save) throw new Error('Expected submit control');
            const user = userEvent.setup();
            await act(async () => user.click(save));
            expect(saved).toEqual([]);
            expect(output.querySelector('[role="alert"]')?.textContent).toBe('Choose a plan.');
            expect(document.activeElement?.matches('[role="combobox"], [role="radio"], input[type="radio"]')).toBe(
                true
            );
        });
    }
);

it.each([Select, Combobox])(
    'submits multiple values, excludes disabled fields, and restores defaults on reset',
    async (Control) => {
        await withMounted(
            <form>
                <p id="teams-policy">Choose your teams.</p>
                <Control
                    multiple
                    name="teams"
                    label="Teams"
                    description="Teams with access."
                    aria-describedby="teams-policy"
                    defaultValue={['design']}
                    options={[
                        { value: 'design', label: 'Design' },
                        { value: 'engineering', label: 'Engineering' }
                    ]}
                />
                <Control
                    multiple
                    name="excluded"
                    label="Unavailable"
                    defaultValue={['private']}
                    disabled
                    options={[{ value: 'private', label: 'Private' }]}
                />
                <button type="reset">Reset</button>
            </form>,
            async (output) => {
                const form = output.querySelector('form');
                const trigger = output.querySelector<HTMLElement>('[role="combobox"]');
                const reset = output.querySelector<HTMLButtonElement>('button[type="reset"]');

                if (!form || !trigger || !reset) throw new Error('Expected a multiple-selection form');
                const id = trigger.id;
                const labelledBy = trigger.getAttribute('aria-labelledby');
                const describedBy = trigger.getAttribute('aria-describedby');
                const user = userEvent.setup();
                await act(async () => user.click(trigger));
                await vi.waitFor(() =>
                    expect(
                        Array.from(document.querySelectorAll('[role="option"]')).some(
                            (option) => option.textContent === 'Engineering'
                        )
                    ).toBe(true)
                );
                const engineering = Array.from(document.querySelectorAll('[role="option"]')).find(
                    (option) => option.textContent === 'Engineering'
                );

                if (!engineering) throw new Error('Expected Engineering option');
                await act(async () => user.click(engineering));
                await vi.waitFor(() => expect(new FormData(form).getAll('teams')).toEqual(['design', 'engineering']));
                expect(new FormData(form).has('excluded')).toBe(false);
                await act(async () => user.keyboard('{Escape}'));
                form.addEventListener('reset', (event) => event.preventDefault(), { once: true });
                await act(async () => user.click(reset));
                expect(new FormData(form).getAll('teams')).toEqual(['design', 'engineering']);
                await act(async () => user.click(reset));
                await vi.waitFor(() => expect(new FormData(form).getAll('teams')).toEqual(['design']));
                const restored = output.querySelector<HTMLElement>('[role="combobox"]');
                expect(restored?.id).toBe(id);
                expect(restored?.getAttribute('aria-labelledby')).toBe(labelledBy);
                expect(document.getElementById(labelledBy ?? '')?.textContent).toBe('Teams');
                expect(restored?.getAttribute('aria-describedby')).toBe(describedBy);
                expect(describedBy?.split(' ').map((id) => document.getElementById(id)?.textContent)).toEqual([
                    'Choose your teams.',
                    'Teams with access.'
                ]);
                expect(
                    output.querySelector('[data-slot="select-value"]')?.textContent ??
                        output.querySelector('[data-slot="combobox-chip"]')?.textContent
                ).toContain('Design');
            }
        );
    }
);

it.each([Checkbox, Switch])(
    'resets a field associated with an external form without changing its label',
    async (Control) => {
        // Arrange
        await withMounted(
            <>
                <form id="preferences">
                    <button type="reset">Reset</button>
                </form>
                <Control form="preferences" name="updates" label="Updates" defaultChecked />
            </>,
            async (output) => {
                const form = output.querySelector('form');
                const control = output.querySelector<HTMLElement>('[role="checkbox"], [role="switch"]');
                const reset = output.querySelector('button[type="reset"]');
                if (!form || !control || !reset) throw new Error('Expected preferences and an associated control');
                const id = output.querySelector('label')?.htmlFor;
                if (!id) throw new Error('Expected a label associated with the native control');
                const user = userEvent.setup();

                // Act
                await act(async () => user.click(control));
                expect(new FormData(form).has('updates')).toBe(false);
                await act(async () => user.click(reset));

                // Assert
                const restored = output.querySelector<HTMLElement>('[role="checkbox"], [role="switch"]');
                const nativeControl = output.querySelector<HTMLInputElement>('input[name="updates"]');
                expect(new FormData(form).has('updates')).toBe(true);
                expect(output.querySelector('label')?.htmlFor).toBe(id);
                expect(nativeControl?.id).toBe(id);
                expect(nativeControl?.form).toBe(form);
                expect(document.getElementById(restored?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe(
                    'Updates'
                );
            }
        );
    }
);

it('searches option labels, recovers from no results, and submits a value rather than the search text', async () => {
    await withMounted(
        <form>
            <Combobox
                name="assignee"
                label="Assignee"
                emptyText="No matching people"
                options={[
                    { value: 'person-42', label: 'Mara Lind' },
                    { value: 'person-93', label: 'Elena Rossi' }
                ]}
            />
        </form>,
        async (output) => {
            const input = output.querySelector<HTMLInputElement>('[role="combobox"]');
            const form = output.querySelector('form');

            if (!input || !form) throw new Error('Expected searchable selection');
            const user = userEvent.setup();
            await act(async () => user.type(input, 'Unavailable'));
            await vi.waitFor(() =>
                expect(document.querySelector('[data-slot="combobox-empty"]')?.textContent).toBe('No matching people')
            );
            expect(new FormData(form).get('assignee')).not.toBe('Unavailable');
            await act(async () => user.clear(input));
            await act(async () => user.type(input, 'Elena'));
            await vi.waitFor(() =>
                expect(document.querySelector('[data-slot="combobox-item"]')?.textContent).toBe('Elena Rossi')
            );
            await act(async () => user.keyboard('{ArrowDown}{Enter}'));
            await vi.waitFor(() => expect(new FormData(form).get('assignee')).toBe('person-93'));
            expect(input.value).toBe('Elena Rossi');
        }
    );
});

it('keeps controlled radio selection and option labels associated after a caller update', async () => {
    function Preferences() {
        const [plan, setPlan] = useState('solo');

        return (
            <form>
                <RadioGroup
                    name="plan"
                    label="Plan"
                    value={plan}
                    onValueChange={setPlan}
                    options={[
                        { value: 'solo', label: 'Solo' },
                        { value: 'unavailable', label: 'Unavailable', disabled: true },
                        { value: 'team', label: 'Team' }
                    ]}
                />
                <output>{plan}</output>
            </form>
        );
    }

    await withMounted(<Preferences />, async (output) => {
        const form = output.querySelector('form');
        const team = Array.from(output.querySelectorAll('label')).find((label) => label.textContent === 'Team');
        const solo = output.querySelector<HTMLElement>('[role="radio"]');

        if (!form || !team || !solo) throw new Error('Expected labeled plan choices');
        const user = userEvent.setup();
        await act(async () => user.click(team));
        expect(output.querySelector('output')?.textContent).toBe('team');
        expect(new FormData(form).get('plan')).toBe('team');
        await act(async () => user.keyboard('{ArrowLeft}'));
        expect(output.querySelector('output')?.textContent).toBe('solo');
        expect(new FormData(form).get('plan')).toBe('solo');
    });
});

it('keeps the first duplicate combobox option authoritative and refreshes labels when options change', async () => {
    function Example() {
        const [updated, setUpdated] = useState(false);

        return (
            <form>
                <Combobox
                    multiple
                    name="teams"
                    label="Teams"
                    defaultValue={['design', 'retired']}
                    options={[
                        { value: 'design', label: updated ? 'Product design' : 'Design', disabled: true },
                        { value: 'design', label: 'Duplicate design' },
                        { value: 'engineering', label: 'Engineering' }
                    ]}
                />
                <button type="button" onClick={() => setUpdated(true)}>
                    Refresh
                </button>
            </form>
        );
    }

    await withMounted(<Example />, async (output) => {
        const input = output.querySelector<HTMLInputElement>('[role="combobox"]');
        const form = output.querySelector('form');
        const refresh = Array.from(output.querySelectorAll('button')).find(
            (button) => button.textContent === 'Refresh'
        );

        if (!input || !form || !refresh) throw new Error('Expected team selection and refresh control');
        expect(output.querySelector('[data-slot="combobox-chip"][aria-label="Design"]')).not.toBeNull();
        expect(output.querySelector('[data-slot="combobox-chip"][aria-label="retired"]')).not.toBeNull();
        const user = userEvent.setup();
        await act(async () => user.click(input));
        await vi.waitFor(() => {
            const design = Array.from(document.querySelectorAll('[role="option"]')).find(
                (option) => option.textContent === 'Design'
            );
            expect(design).toBeDefined();
            expect(design?.getAttribute('aria-disabled')).toBe('true');
        });
        const listbox = document.querySelector('[role="listbox"]');

        if (!listbox) throw new Error('Expected team options');
        expect(listbox.textContent).not.toContain('Duplicate design');
        const designOptions = Array.from(listbox.querySelectorAll('[role="option"]')).filter(
            (option) => option.textContent === 'Design'
        );

        expect(designOptions.length).toBeGreaterThan(0);
        for (const design of designOptions) {
            expect(design.getAttribute('aria-disabled')).toBe('true');
            await act(async () => user.click(design));
            expect(new FormData(form).getAll('teams')).toEqual(['design', 'retired']);
        }
        await act(async () => user.keyboard('{Escape}'));
        await act(async () => user.click(refresh));
        await vi.waitFor(() =>
            expect(output.querySelector('[data-slot="combobox-chip"][aria-label="Product design"]')).not.toBeNull()
        );
        expect(new FormData(form).getAll('teams')).toEqual(['design', 'retired']);
    });
});

/** Supplies slider layout measurements that Happy DOM cannot calculate. */
function measureSlider(form: HTMLFormElement | null) {
    for (const thumb of form?.querySelectorAll<HTMLElement>('[data-slot="slider-thumb"]') ?? []) {
        thumb.getBoundingClientRect = () => new DOMRect(0, 0, 12, 12);
        if (thumb.parentElement) thumb.parentElement.getBoundingClientRect = () => new DOMRect(0, 0, 200, 20);
    }
}

it('submits one keyboard-edited value from the labeled scalar slider example', async () => {
    await withMounted(
        <form ref={measureSlider}>
            <SliderExample />
        </form>,
        async (output) => {
            const form = output.querySelector('form');
            const input = output.querySelector('input[type="range"]');

            if (!form || !input) throw new Error('Expected a progress slider');
            expect(output.querySelectorAll('input[type="range"]')).toHaveLength(1);
            expect(document.getElementById(input.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Progress');
            expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBeTruthy();

            const user = userEvent.setup();
            await act(async () => {
                await user.tab();
                await user.keyboard('{ArrowRight}');
            });
            expect(new FormData(form).getAll('progress')).toEqual(['61']);
        }
    );
});

it('preserves thumb focus and range values while editing the internally composed slider', async () => {
    function Range() {
        const [value, setValue] = useState([20, 80]);

        return (
            <form ref={measureSlider}>
                <Slider
                    name="range"
                    label="Budget"
                    description="Choose a budget range."
                    value={value}
                    onValueChange={setValue}
                    min={0}
                    max={100}
                    step={5}
                />
                <output>{value.join(',')}</output>
            </form>
        );
    }

    await withMounted(<Range />, async (output) => {
        const input = output.querySelector<HTMLInputElement>('input[type="range"]');

        if (!input) throw new Error('Expected a range slider');
        const user = userEvent.setup();
        await act(async () => user.tab());
        const focused = document.activeElement;
        await act(async () => user.keyboard('{ArrowRight}{ArrowRight}'));
        expect(output.querySelector('output')?.textContent).toBe('30,80');
        expect(document.activeElement).toBe(focused);
        const thumbs = Array.from(output.querySelectorAll<HTMLInputElement>('input[type="range"]'));
        expect(thumbs.map((thumb) => thumb.getAttribute('aria-label'))).toEqual(['Budget 1', 'Budget 2']);
        for (const thumb of thumbs) {
            expect(document.getElementById(thumb.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
                'Choose a budget range.'
            );
        }
        expect(
            Array.from(output.querySelectorAll<HTMLInputElement>('input[type="range"]'), (thumb) => thumb.value)
        ).toEqual(['30', '80']);
    });
});
