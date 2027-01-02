// @vitest-environment happy-dom
import { mount, unmount } from 'svelte';
import { expect, it, vi } from 'vitest';

import Viewer from '@/site/workspaces/Viewer.svelte';

it('switches from an audio preview to plain text for an unsupported audio subtype', async () => {
    // Arrange
    const viewer = document.createElement('x-document-viewer');
    document.body.append(viewer);
    const instance = mount(Viewer, { target: viewer, props: { signIn: vi.fn() } });
    await vi.waitFor(() => expect(viewer.querySelector('main')).not.toBeNull());
    const choose = (type: string) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['notes'], 'sample', { type }));
        const input = viewer.querySelector('input')!;
        input.files = dataTransfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    // Act
    choose('audio/ogg');
    await vi.waitFor(() => expect(viewer.querySelector('audio')?.controls).toBe(true));
    choose('audio/');

    // Assert
    await vi.waitFor(() => expect(viewer.querySelector('pre')?.textContent).toBe('notes'));
    expect(viewer.querySelector('audio')).toBeNull();
    await unmount(instance);
    viewer.remove();
});
