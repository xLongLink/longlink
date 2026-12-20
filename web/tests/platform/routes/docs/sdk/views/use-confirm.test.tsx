// @vitest-environment happy-dom
import * as React from 'react';
import { it, expect, vi } from 'vitest';
import { compileView } from '@/views/compiler';
import { withMounted } from '../../../../../render';
import userEvent from '@testing-library/user-event';
import { RequestContext } from '@/views/capabilities';
import UseConfirmPage from '@/platform/routes/docs/sdk/views/use-confirm';

it('runs the documented deletion and replaces the action with a return link after success', async () => {
    // Arrange
    const page: React.ReactElement<{ children: unknown }> = UseConfirmPage();
    const example = page.props.children;
    if (!React.isValidElement<{ code: unknown }>(example)) throw new Error('Missing confirmation example');
    const source = example.props.code;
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
