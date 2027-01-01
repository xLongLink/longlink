// @vitest-environment happy-dom
import { withMounted } from '@web/tests/render';
import { act } from 'react';
import { expect, it } from 'vitest';

import { useDialog, useSelection } from '@/lib/hooks/use-selection';

it('keeps replacement attempts open when an older render closes, including an empty render', async () => {
    // Arrange
    const view: { selection?: ReturnType<typeof useSelection<{ kind: 'create' }>> } = {};

    function Selection() {
        view.selection = useSelection<{ kind: 'create' }>();

        return null;
    }

    await withMounted(<Selection />, async () => {
        if (!view.selection) throw new Error('Expected mounted selection');
        const [, selectFirst, closeEmpty] = view.selection;
        await act(async () => selectFirst({ kind: 'create' }));
        const [, replace, closeFirst] = view.selection;

        // Act
        const replacement = { kind: 'create' } as const;
        await act(async () => replace(replacement));
        await act(async () => {
            closeEmpty();
            closeFirst();
        });

        // Assert
        expect(view.selection[0]).toBe(replacement);
        await act(async () => view.selection?.[2]());
        expect(view.selection[0]).toBeNull();
    });
});

it('ignores repeated opens but protects a reopened dialog from the previous close callback', async () => {
    // Arrange
    const view: { dialog?: ReturnType<typeof useDialog> } = {};

    function Dialog() {
        view.dialog = useDialog();
        return null;
    }

    await withMounted(<Dialog />, async () => {
        await act(async () => view.dialog?.open());
        if (!view.dialog) throw new Error('Expected mounted dialog');
        const { open, close } = view.dialog;
        expect(view.dialog.isOpen).toBe(true);

        // Act
        await act(async () => open());
        await act(async () => close());

        // Assert
        expect(view.dialog.isOpen).toBe(false);
        await act(async () => open());
        await act(async () => close());
        expect(view.dialog.isOpen).toBe(true);
    });
});
