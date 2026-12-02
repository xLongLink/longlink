import { viewsSchema } from '@/views/manifest';
import { describe, expect, it } from 'vite-plus/test';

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
