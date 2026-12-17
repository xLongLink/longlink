import { it, expect } from 'vite-plus/test';
import { load } from '@xlonglink/core/views/lib/icons';

it('loads installed glyphs and rejects inherited catalog names', async () => {
    // Act
    const data = await load('search');

    // Assert
    expect(data.node.length).toBeGreaterThan(0);
    await expect(load('__proto__')).rejects.toThrow('Unknown Lucide icon');
});
