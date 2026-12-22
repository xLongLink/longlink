// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it } from 'vitest';

import { useSelection } from '@/lib/hooks/use-selection';

import { withMounted } from '../../render';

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

it('retains attempt identity through functional updates and closes it from an earlier render', async () => {
    // Arrange
    const view: { selection?: ReturnType<typeof useSelection<symbol>> } = {};

    function Selection() {
        view.selection = useSelection<symbol>();

        return null;
    }

    await withMounted(<Selection />, async () => {
        const attempt = Symbol('selection');
        await act(async () => view.selection?.[1](attempt));
        if (!view.selection) throw new Error('Expected mounted selection');
        const [, update, closeAttempt] = view.selection;

        // Act
        await act(async () => update((current) => current ?? Symbol('selection')));

        // Assert
        expect(view.selection[0]).toBe(attempt);
        await act(async () => closeAttempt());
        expect(view.selection[0]).toBeNull();
    });
});
