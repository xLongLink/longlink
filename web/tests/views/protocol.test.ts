import { commandSchema } from '@/views/protocol';
import { describe, expect, it } from 'vite-plus/test';

describe('Solution request body admission', () => {
    it.each([
        { method: 'GET' },
        { method: 'POST', form: [] },
        {
            method: 'POST',
            form: [
                ['tag', 'first'],
                ['tag', 'second'],
                ['file', new Blob(['contents'])]
            ]
        }
    ])('accepts a valid request: %j', (request) => {
        // Arrange
        const command = { type: 'request', id: 0, path: '/items', ...request };

        // Act
        const parsed = commandSchema.parse(command);

        // Assert
        expect(parsed).toEqual(command);
    });

    it('rejects an explicit GET form body even when empty', () => {
        // Arrange
        const command = { type: 'request', id: 0, path: '/items', method: 'GET', form: [] };

        // Act
        const result = commandSchema.safeParse(command);

        // Assert
        expect(result).toMatchObject({
            success: false,
            error: { issues: [{ path: ['method'], message: 'GET requests cannot send a body' }] }
        });
    });

    it('rejects the obsolete JSON body option', () => {
        // Arrange
        const command = { type: 'request', id: 0, path: '/items', method: 'POST', json: null };

        // Act
        const result = commandSchema.safeParse(command);

        // Assert
        expect(result).toMatchObject({
            success: false,
            error: { issues: [{ code: 'unrecognized_keys', keys: ['json'] }] }
        });
    });

    it.each([{ headers: { Authorization: 'Bearer attacker' } }, { credentials: 'include' }, { redirect: 'follow' }])(
        'rejects sandbox-supplied host fetch options: %j',
        (options) => {
            // Arrange
            const command = { type: 'request', id: 0, path: '/items', method: 'POST', ...options };

            // Act
            const result = commandSchema.safeParse(command);

            // Assert
            expect(result.success).toBe(false);
        }
    );
});

describe('Solution navigation admission', () => {
    it.each([false, true])('rejects obsolete newTab=%s commands', (newTab) => {
        // Arrange
        const command = { type: 'navigate', path: '/invoices', newTab };

        // Act
        const result = commandSchema.safeParse(command);

        // Assert
        expect(result.success).toBe(false);
    });
});

describe('Solution download filename admission', () => {
    it('preserves a Unicode filename at the length limit', () => {
        // Arrange
        const filename = `${'é'.repeat(252)}.csv`;
        const command = { type: 'download', id: 0, path: '/export', filename };

        // Act
        const parsed = commandSchema.parse(command);

        // Assert
        expect(parsed).toHaveProperty('filename', filename);
    });

    it.each(['', '../report.csv', '..\\report.csv', 'report\n.csv', 'report\u0000.csv', 'x'.repeat(257)])(
        'rejects an invalid filename: %j',
        (filename) => {
            // Arrange
            const command = { type: 'download', id: 0, path: '/export', filename };

            // Act
            const result = commandSchema.safeParse(command);

            // Assert
            expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(['filename']);
        }
    );
});
