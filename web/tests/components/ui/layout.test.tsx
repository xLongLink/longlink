import userEvent from '@testing-library/user-event';
import { Dashboard } from '@xlonglink/core/layouts';
// @vitest-environment happy-dom
import { act, useState } from 'react';
import { expect, it } from 'vitest';

import { withMounted } from '../../render';

function draftControls(output: HTMLElement) {
    const input = output.querySelector<HTMLInputElement>('input');
    const toggle = output.querySelector('button');

    if (!input || !toggle) throw new Error('Expected draft and toolbar controls');
    return { input, toggle };
}

it('retains an unsaved content draft when its toolbar is removed and restored', async () => {
    const user = userEvent.setup();
    const submissions: FormDataEntryValue[] = [];

    function Page() {
        const [toolbar, setToolbar] = useState(true);

        return (
            <>
                <button type="button" onClick={() => setToolbar((value) => !value)}>
                    Toggle toolbar
                </button>
                <Dashboard actions={toolbar ? <button type="button">Toolbar action</button> : undefined}>
                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            const value = new FormData(event.currentTarget).get('draft');

                            if (value !== null) submissions.push(value);
                        }}
                    >
                        <input aria-label="Draft" name="draft" />
                        <button type="submit">Save draft</button>
                    </form>
                </Dashboard>
            </>
        );
    }

    await withMounted(<Page />, async (output) => {
        const { input, toggle } = draftControls(output);

        await act(async () => user.type(input, 'Retained draft'));

        for (let index = 0; index < 2; index += 1) {
            await act(async () => user.click(toggle));
            expect(output.querySelector('input')).toBe(input);
        }

        const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');

        if (!submit) throw new Error('Expected draft submission');
        await act(async () => user.click(submit));
        expect(submissions).toEqual(['Retained draft']);
    });
});
