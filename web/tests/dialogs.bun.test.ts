// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost/"}
import { mount, tick, unmount } from 'svelte';
import { expect, it, vi } from 'vitest';

import { resolveRoute } from '@/site/paths';
import Shell from '@/site/Shell.svelte';

it('keeps failed organization drafts and isolates a rapid reopen from a late success', async () => {
    // Arrange
    const target = document.createElement('div');
    document.body.append(target);
    const unauthorized = vi.fn();
    target.addEventListener('unauthorized', unauthorized);
    const refresh = vi.fn(async () => {});
    const account = Object.assign(new EventTarget(), {
        signIn: vi.fn(),
        signOut: vi.fn(async () => {}),
        showMenu: vi.fn(),
        renderProfile: vi.fn()
    });
    const navigate = vi.fn();
    const model = {
        id: '',
        route: resolveRoute(location),
        groups: [],
        organizations: [],
        user: {
            id: '1',
            name: 'Test',
            email: 'user@example.org',
            avatar: '',
            fallbackAvatar: '',
            administrator: false
        },
        navigate,
        settings: vi.fn(),
        createOrganization: vi.fn(),
        signIn: account.signIn,
        signOut: account.signOut
    };
    const host = { home: false, connecting: false, organization: '', account, user: '1', dismiss: vi.fn(), navigate };
    const shell = mount(Shell, { target, props: { initial: { model, host, error: false }, refresh, retry: vi.fn() } });
    const pending = Promise.withResolvers<Response>();
    const request = vi
        .fn(async () => pending.promise)
        .mockResolvedValueOnce(Response.json({ detail: 'Expired' }, { status: 401 }));
    vi.stubGlobal('fetch', request);
    try {
        // Act
        shell.createOrganization();
        await tick();
        const first = target.querySelector('dialog[open]') as HTMLDialogElement;
        const input = first.querySelector('input')!;
        input.value = ' Example ';
        const form = first.querySelector('form')!;
        const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
        submit.click();
        submit.click();
        await vi.waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));

        // Assert
        expect(request).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledWith(
            '/api/v1/organizations',
            expect.objectContaining({ body: '{"name":"Example"}' })
        );
        expect(input.value).toBe(' Example ');
        expect(first.querySelector('[role=alert]')?.textContent).toBe('Expired');
        expect(form.querySelector('fieldset')!.disabled).toBe(false);

        // Act
        submit.click();
        await tick();
        expect(form.querySelector('fieldset')!.disabled).toBe(true);
        expect(first.querySelector('[role=alert]')?.textContent).toBe('');
        first.close();
        shell.createOrganization();
        await tick();
        first.dispatchEvent(new Event('close'));
        const second = target.querySelector('dialog[open]') as HTMLDialogElement;
        const draft = second.querySelector('input')!;
        expect(draft.value).toBe('');
        draft.value = 'Next';
        pending.resolve(new Response(null, { status: 204 }));
        await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));

        // Assert
        expect(second.isConnected && second.open).toBe(true);
        expect(draft.value).toBe('Next');
        expect(second.querySelector('fieldset')!.disabled).toBe(false);
        shell.lock();
        await tick();
        expect(target.querySelector('dialog[open]')).toBeNull();
    } finally {
        await unmount(shell);
        target.remove();
        vi.unstubAllGlobals();
    }
});
