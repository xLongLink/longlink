// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { expect, it, vi } from 'vitest';

import UseConfirmPage from '@/platform/routes/docs/sdk/views/use-confirm.mdx';
import { RequestContext } from '@/views/capabilities';
import { compileView } from '@/views/compiler';

import { withMounted } from '../../../../../render';

async function confirmDeletion(output: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
    const trigger = output.querySelector('button');
    if (!trigger) throw new Error('Expected the delete action');

    // Act
    await React.act(async () => user.click(trigger));
    const dialog = document.querySelector('[role="alertdialog"]');
    const confirm = [...(dialog?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Delete');
    if (!confirm) throw new Error('Expected the confirmation action');
    await React.act(async () => user.click(confirm));
}

it('runs the documented deletion and replaces the action with a return link after success', async () => {
    // Arrange
    let source = '';
    await withMounted(<UseConfirmPage />, async (output) => {
        source = output.querySelector('pre code.language-jsx')?.textContent ?? '';
    });
    if (!source) throw new Error('Missing confirmation example');
    const DeleteItem = await compileView(source);
    const request = vi.fn(async () => null);
    const user = userEvent.setup();

    await withMounted(
        <RequestContext value={request}>
            <DeleteItem params={{ item: '42' }} />
        </RequestContext>,
        async (output) => {
            await confirmDeletion(output, user);

            // Assert
            expect(request).toHaveBeenCalledWith('/api/items/42', expect.objectContaining({ method: 'DELETE' }));
            expect(output.querySelector('a')?.textContent?.trim()).toBeTruthy();
            expect(output.querySelector('a')?.getAttribute('href')).toBe('/items');
            expect(output.querySelector('button')).toBeNull();
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        }
    );
});
