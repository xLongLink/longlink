import { expect, test } from 'bun:test';
import { t } from 'elysia';
import { environment } from 'longlink';

test('backend modules receive converted settings and defaults without exposing unrelated values', () => {
    const fields = { LIMIT: t.Integer(), TIMEOUT: t.Integer({ default: 30 }) };

    const env = environment(fields, { LIMIT: '12', OTHER_SECRET: 'private' });

    expect(env).toEqual({ LIMIT: 12, TIMEOUT: 30 });
});

test('invalid environment values report the field without exposing secrets', () => {
    const variables = { API_KEY: t.String({ minLength: 12 }) };
    const load = () => environment(variables, { API_KEY: 'private' });

    expect(load).toThrow(/^Missing or invalid environment: API_KEY$/u);
});

test('image inspection exports required and defaulted fields without loading secrets', async () => {
    const script = `
        import { environment, longlink } from 'longlink';
        import { t } from 'elysia';
        environment({
            API_KEY: t.String({ description: 'Service key' }),
            LIMIT: t.Integer({ default: 10 }),
            REGION: t.Optional(t.String())
        }, {});
        await longlink().start();
    `;

    const output: unknown = await Bun.$`bun -e ${script} solution environments`.json();

    expect(output).toEqual([
        { name: 'API_KEY', required: true, description: 'Service key' },
        { name: 'LIMIT', required: false },
        { name: 'REGION', required: false }
    ]);
});
