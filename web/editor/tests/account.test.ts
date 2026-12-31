import { expect, test } from 'bun:test';

import { PlatformAccount } from '../src/account';

test('a failed sign-out keeps the profile until the platform confirms logout', async () => {
    const user = { name: 'Alex Kim', email: 'alex@example.com', avatar: 'https://example.com/photo.jpg' };
    let status = 503;
    using server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        routes: {
            '/api/v1/me': { GET: () => Response.json(user) },
            '/api/v1/auth/logout': { POST: () => new Response(null, { status }) }
        }
    });
    const account = new PlatformAccount(server.url.origin);
    const changes: unknown[] = [];
    account.addEventListener('change', () => changes.push(account.user));
    await account.refresh();

    await expect(account.signOut()).rejects.toThrow();
    expect(account.user).toEqual(user);
    status = 204;
    await account.signOut();

    expect(changes).toEqual([user, undefined]);
    expect(account.user).toBeUndefined();
});

test('an invalid avatar leaves initials available and an expired session clears the account', async () => {
    const user = { name: 'Alex Kim', email: 'alex@example.com', avatar: 'javascript:void(0)' };
    let signedIn = true;
    using server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () => (signedIn ? Response.json(user) : new Response(null, { status: 401 }))
    });
    const account = new PlatformAccount(server.url.origin);

    await account.refresh();
    expect(account.user).toEqual({ ...user, avatar: '' });
    signedIn = false;
    await account.refresh();

    expect(account.user).toBeUndefined();
});
