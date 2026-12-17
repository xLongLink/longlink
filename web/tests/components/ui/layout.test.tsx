// @vitest-environment happy-dom
import { act, useState } from 'react';
import { withMounted } from '../../render';
import { it, expect } from 'vite-plus/test';
import Content from '@/components/layouts/content';
import userEvent from '@testing-library/user-event';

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
                <Content toolbar={toolbar ? <button type="button">Toolbar action</button> : undefined}>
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
                </Content>
            </>
        );
    }

    await withMounted(<Page />, async (output) => {
        const input = output.querySelector<HTMLInputElement>('input');
        const toggle = output.querySelector('button');

        if (!input || !toggle) throw new Error('Expected draft and toolbar controls');
        await act(async () => user.type(input, 'Retained draft'));

        for (let index = 0; index < 2; index++) {
            await act(async () => user.click(toggle));
            expect(output.querySelector('input')).toBe(input);
        }

        const submit = output.querySelector<HTMLButtonElement>('button[type="submit"]');

        if (!submit) throw new Error('Expected draft submission');
        await act(async () => user.click(submit));
        expect(submissions).toEqual(['Retained draft']);
    });
});
