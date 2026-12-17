// @vitest-environment happy-dom
import * as React from 'react';
import { compileView } from '@/views/compiler';
import { it, expect, vi } from 'vite-plus/test';
import { withMounted } from '../../../../../render';
import userEvent from '@testing-library/user-event';
import UseConfirmPage from '@/platform/routes/docs/sdk/views/use-confirm';
import { RequestContext } from '@xlonglink/core/views/lib/view-capabilities';

it('runs the documented deletion and replaces the action with a return link after success', async () => {
    // Arrange
    const source: unknown = UseConfirmPage().props.children.props.code;
    if (typeof source !== 'string') throw new Error('Expected the confirmation example source');
    const DeleteItem = compileView(source);
    const request = vi.fn(async () => null);
    const user = userEvent.setup();

    await withMounted(
        <RequestContext value={request}>
            <DeleteItem params={{ item: '42' }} />
        </RequestContext>,
        async (output) => {
            const trigger = output.querySelector('button');
            if (!trigger) throw new Error('Expected the delete action');

            // Act
            await React.act(async () => user.click(trigger));
            const dialog = document.querySelector('[role="alertdialog"]');
            const confirm = Array.from(dialog?.querySelectorAll('button') ?? []).find(
                (button) => button.textContent === 'Delete'
            );
            if (!confirm) throw new Error('Expected the confirmation action');
            await React.act(async () => user.click(confirm));

            // Assert
            expect(request).toHaveBeenCalledWith('/api/items/42', expect.objectContaining({ method: 'DELETE' }));
            expect(output.querySelector('a')?.textContent?.trim()).toBeTruthy();
            expect(output.querySelector('a')?.getAttribute('href')).toBe('/items');
            expect(output.querySelector('button')).toBeNull();
            expect(document.querySelector('[role="alertdialog"]')).toBeNull();
        }
    );
});
