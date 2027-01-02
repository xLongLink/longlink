// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';

import '@/site/workspaces/viewer';

it('switches from an audio preview to plain text for an unsupported audio subtype', async () => {
    // Arrange
    const viewer = document.createElement('x-document-viewer');
    document.body.append(viewer);
    await vi.waitFor(() => expect(viewer.querySelector('main')).not.toBeNull());
    const choose = (type: string) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['notes'], 'sample', { type }));
        const input = viewer.querySelector('input')!;
        input.files = dataTransfer.files;
        input.dispatchEvent(new Event('change'));
    };

    // Act
    choose('audio/ogg');
    await vi.waitFor(() => expect(viewer.querySelector('audio')?.controls).toBe(true));
    choose('audio/');

    // Assert
    await vi.waitFor(() => expect(viewer.querySelector('pre')?.textContent).toBe('notes'));
    expect(viewer.querySelector('audio')).toBeNull();
    viewer.remove();
});
