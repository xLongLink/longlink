import { describe, expect, it } from 'vitest';

import { manifestSchema, viewsSchema } from '@/views/manifest';

describe('viewsSchema', () => {
    it.each(['home', '/%2e%2e/admin', '/items/../admin', '/items/*', '/items?view=all'])(
        'rejects unsafe or ambiguous routes: %s',
        (route) => {
            expect(viewsSchema.safeParse([{ path: 'home.jsx', route }]).success).toBe(false);
        }
    );

    it.each(['https://example.com/home.jsx', '/%2e%2e/admin.jsx'])('rejects unsafe view paths: %s', (path) => {
        expect(viewsSchema.safeParse([{ path, route: '/home' }]).success).toBe(false);
    });

    it.each([
        { first: '/home', second: '/HOME' },
        { first: '/issues/:issueId', second: '/issues/:otherId' }
    ])('rejects colliding routes $first and $second', ({ first, second }) => {
        // Arrange
        const views = [
            { path: 'home.jsx', route: first },
            { path: 'other.jsx', route: second }
        ];

        // Act
        const result = viewsSchema.safeParse(views);

        // Assert
        expect(result).toMatchObject({
            success: false,
            error: { issues: [{ path: [1, 'route'], message: 'Routes must be unique' }] }
        });
    });
});

describe('manifestSchema', () => {
    it.each([
        { tabs: [{ route: '/missing' }], index: 0 },
        { tabs: [{ route: '/home' }, { route: '/home' }], index: 1 }
    ])('rejects an unresolved or repeated tab at index $index', ({ tabs, index }) => {
        const views = [{ path: 'home.jsx', route: '/home' }];
        const runtime = { version: 'a'.repeat(64), modules: {} };

        const result = manifestSchema.safeParse({ views, runtime, tabs });

        expect(result).toMatchObject({ success: false, error: { issues: [{ path: ['tabs', index, 'route'] }] } });
    });

    it.each([
        { runtime: { version: 'a'.repeat(64) }, tabs: [] },
        { runtime: { version: 'a'.repeat(64), modules: {} } }
    ])('rejects a catalog missing required runtime or navigation metadata: %j', (metadata) => {
        // Arrange
        const manifest = { views: [{ path: 'home.jsx', route: '/home' }], ...metadata };

        // Act
        const result = manifestSchema.safeParse(manifest);

        // Assert
        expect(result.success).toBe(false);
    });
});
