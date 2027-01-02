// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost/"}
import sinon from 'sinon';
import { tick } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';

import Profile from '@/site/dialogs/Profile.svelte';
import { openSettings } from '@/site/dialogs/settings';
import { navigation } from '@/site/layouts/navigation';
import type { SidebarModel } from '@/site/layouts/sidebar';
import Sidebar from '@/site/layouts/Sidebar.svelte';
import { resolveRoute } from '@/site/paths';
import { Preferences } from '@/site/preferences';
import { auth } from '@/site/routes/auth';
import Cards from '@/site/routes/orgs/Cards.svelte';
import { people } from '@/site/routes/orgs/people';
import { type Page, settings } from '@/site/routes/settings';
import { type View, view } from '@/site/view';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const user = {
    id,
    name: 'Test',
    email: 'user@example.org',
    avatar: '',
    theme: 'system',
    administrator: false
} as const;
const organization = { id, name: 'Example', status: 'running' };
const base = `/api/v1/organizations/${id}`;

function page(): Page {
    return {
        user,
        organizations: [],
        createOrganization: vi.fn(),
        signal: new AbortController().signal,
        navigate: vi.fn(),
        refresh: vi.fn(async () => {})
    };
}

const mounted = new Map<HTMLElement, () => void>();

function render(page: View | undefined, target: HTMLElement) {
    mounted.get(target)?.();
    if (page) mounted.set(target, page(target));
    else mounted.delete(target);
}

function mount() {
    const root = document.createElement('div');
    document.body.append(root);
    return root;
}

function sidebarFor(context: Page, sidebar = mount(), directory?: View) {
    const route = resolveRoute(location);
    const model: SidebarModel = {
        ...navigation(route, context.user, [organization]),
        user: { ...context.user, fallbackAvatar: '' },
        directory,
        route,
        organizations: [organization],
        navigate: context.navigate,
        createOrganization: context.createOrganization,
        settings: vi.fn(),
        signIn: vi.fn(),
        signOut: vi.fn(async () => {})
    };
    render(view(Sidebar, { model }), sidebar);
    return sidebar;
}

async function renderSettings(context: Page, root: HTMLElement, sidebar?: HTMLDivElement) {
    const { content, directory } = await settings(resolveRoute(location), context);
    if (sidebar) sidebarFor(context, sidebar, directory);
    render(content, root);
    await tick();
}

afterEach(() => {
    for (const dispose of mounted.values()) dispose();
    mounted.clear();
    document.body.replaceChildren();
    sessionStorage.clear();
    vi.unstubAllGlobals();
});

it('applies and resets an editor preference without starting a workspace', () => {
    // Arrange
    const preferences = new Preferences(id, { 'editor.tabSize': 2 });
    const account = Object.assign(new EventTarget(), {
        user: { ...user, fallbackAvatar: '' },
        preferences,
        signIn: vi.fn(),
        signOut: vi.fn(async () => {}),
        showMenu: vi.fn(),
        renderProfile: vi.fn()
    });
    const changed = vi.fn();
    preferences.addEventListener('change', changed);

    // Act
    openSettings(account);
    const dialog = document.querySelector('dialog')!;
    const size = Array.from(dialog.querySelectorAll('label'))
        .find((label) => label.textContent.includes('Tab size'))!
        .querySelector('input')!;
    size.value = '4';
    size.dispatchEvent(new Event('change', { bubbles: true }));

    // Assert
    expect(dialog.querySelector('iframe')).toBeNull();
    expect(preferences.values['editor.tabSize']).toBe(4);
    size.value = '';
    size.dispatchEvent(new Event('change', { bubbles: true }));
    expect(preferences.values['editor.tabSize']).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(2);
    dialog.close();
    preferences.dispose();
});

it('removes a registration token from the address bar and retries a failed exchange', async () => {
    // Arrange
    history.replaceState(null, '', '/auth/verify-email#token=one-use');
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ email: user.email }))
        .mockResolvedValueOnce(Response.json({ email: user.email }));
    vi.stubGlobal('fetch', fetch);
    const root = mount();
    const verify = async () => await auth('/auth/verify-email', new AbortController().signal, false);
    // Act
    await expect(verify()).rejects.toMatchObject({ status: 503 });
    expect(location.hash).toBe('');
    render(await verify(), root);
    // Assert
    expect(root.textContent).toContain(user.email);
    expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/auth/verify',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'one-use' }) })
    );
    await verify();
    expect(fetch).toHaveBeenLastCalledWith('/api/v1/auth/register/setup', expect.objectContaining({ method: 'GET' }));
});

it('rejects external return URLs for provider login', async () => {
    // Arrange
    history.replaceState(null, '', '/login?return_to=https://example.org/');
    vi.stubGlobal('fetch', async () => Response.json({ github: true, google: false }));
    const root = mount();
    // Act
    render(await auth('/login', new AbortController().signal, false), root);
    // Assert
    await vi.waitFor(() =>
        expect(root.querySelector<HTMLAnchorElement>('a[href*="oauth/github"]')?.href).toBe(
            'http://localhost/api/v1/auth/oauth/github'
        )
    );
});

it('opens the host creation dialog from the organizations page', async () => {
    // Arrange
    const context = page();
    const root = mount();
    vi.stubGlobal('fetch', async () => Response.json([]));
    history.replaceState(null, '', '/user/organizations');
    await renderSettings(context, root);

    // Act
    root.querySelector('button')!.click();

    // Assert
    expect(context.createOrganization).toHaveBeenCalledTimes(1);
});

it.each([
    ['#connected', false, undefined, 'Projects'],
    ['#connect', true, undefined, 'Open project'],
    ['#connect/', true, '', 'Manage servers'],
    ['#connect/example', true, 'example', 'Manage servers']
] as const)('keeps the active link consistent with the workspace for %s', (hash, connecting, server, label) => {
    // Arrange
    const route = resolveRoute(new URL(`/?organization=${id}${hash}`, location.href));

    // Act
    const model = navigation(route, user, [organization]);

    // Assert
    expect(model.id).toBe(id);
    expect(route.connecting).toBe(connecting);
    expect(route.server).toBe(server);
    expect(model.groups.flatMap((group) => group.entries).filter((entry) => entry.current)).toMatchObject([{ label }]);
});

it('opens Organizations and marks its account link current with a trailing slash', async () => {
    // Arrange
    history.replaceState(null, '', '/user/organizations/');

    // Act
    const sidebar = sidebarFor(page());
    await tick();

    // Assert
    expect(sidebar.querySelector('[aria-label="Organizations"]')?.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.querySelector('#editor-account [aria-current]')?.textContent).toContain('Organizations');
});

it('loads administrator settings for a nonmember without selecting that workspace', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings/?organization=${other}#general`);
    const context = page();
    context.user = { ...user, administrator: true };
    const fetch = vi.fn(async () => Response.json({ organization, role: 'admin' }));
    vi.stubGlobal('fetch', fetch);
    const route = resolveRoute(location);

    // Act
    const model = navigation(route, context.user, context.organizations);
    await settings(route, context);

    // Assert
    expect(model.id).toBe('');
    expect(fetch).toHaveBeenCalledWith(base, expect.anything());
});

it.each(['/orgs/invalid/settings', `/orgs/${id}/other`, `/?organization=${id}`])(
    'skips organization settings requests for %s',
    async (path) => {
        // Arrange
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const root = mount();

        // Act
        history.replaceState(null, '', path);
        await renderSettings(page(), root);

        // Assert
        expect(root.textContent).toContain('Page not found');
        expect(fetch).not.toHaveBeenCalled();
    }
);

it('allows organization deletion only after membership confirms ownership', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#general`);
    const context = page();
    const root = mount();
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ organization, role: 'admin' }))
        .mockResolvedValueOnce(Response.json({ organization, role: 'owner' }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('confirm', () => true);
    await renderSettings(context, root);
    expect(root.querySelector('button')).toBeNull();

    // Act
    await renderSettings(context, root);
    root.querySelector('button')!.click();

    // Assert
    await vi.waitFor(() => expect(context.navigate).toHaveBeenCalledWith('/user/organizations', { refresh: true }));
    expect(fetch).toHaveBeenLastCalledWith(base, expect.objectContaining({ method: 'DELETE' }));
});

it('lets an administrator remove a reader but protects the owner', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#members`);
    const context = page();
    vi.stubGlobal('confirm', () => true);
    const fetch = vi.fn(async (path: string, { method }: RequestInit) => {
        if (method === 'DELETE') return new Response(null, { status: 204 });
        return Response.json(
            path === base
                ? { organization, role: 'admin' }
                : [
                      { user, role: 'owner' },
                      { user: { ...user, id: other, name: 'Member' }, role: 'read' }
                  ]
        );
    });
    vi.stubGlobal('fetch', fetch);
    const root = mount();
    await renderSettings(context, root);
    expect(root.querySelector('h1')!.textContent).toBe(user.name);
    expect(root.querySelector('button')).toBeNull();

    // Act
    history.replaceState(null, '', `/orgs/${id}/settings#members/${other}`);
    await renderSettings(context, root);
    root.querySelector<HTMLButtonElement>('form:last-of-type button')!.click();

    // Assert
    expect(root.querySelector('h1')!.textContent).toBe('Member');
    await vi.waitFor(() => expect(context.navigate).toHaveBeenCalledWith(`/orgs/${id}/settings#members`));
    expect(fetch).toHaveBeenLastCalledWith(`${base}/members/${other}`, expect.objectContaining({ method: 'DELETE' }));
});

it('loads one member list for the People sidebar and detail on navigation', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#members`);
    const fetch = vi.fn(async (path: string) => {
        if (path === base) return Response.json({ organization, role: 'read' });
        return Response.json([
            { user, role: 'owner' },
            { user: { ...user, id: other, name: 'Second' }, role: 'read' }
        ]);
    });
    vi.stubGlobal('fetch', fetch);
    const context = page();
    const sidebar = mount();
    const root = mount();
    await renderSettings(context, root, sidebar);
    expect(sidebar.querySelector('#editor-options [aria-current]')?.textContent).toContain(user.name);
    expect(root.querySelector('h1')?.textContent).toBe(user.name);

    // Act
    const link = sidebar.querySelectorAll<HTMLAnchorElement>('#editor-options a')[1];
    history.pushState(null, '', link.href);

    await renderSettings(context, root, sidebar);

    // Assert
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([base, `${base}/members`, base, `${base}/members`]);
    expect(sidebar.querySelector('#editor-options [aria-current]')?.textContent).toContain('Second');
    expect(root.querySelector('h1')?.textContent).toBe('Second');
});

it('leaves sidebar link navigation to the root click handler', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#general`);
    const context = page();
    const sidebar = sidebarFor(context);
    await tick();
    const root = mount();
    root.append(sidebar);
    const links: string[] = [];
    root.addEventListener('click', (event) => {
        if (event.defaultPrevented || !(event.target instanceof Element)) return;
        const anchor = event.target.closest('a');
        if (!anchor) return;
        event.preventDefault();
        links.push(anchor.hash);
    });

    // Act
    sidebar.querySelector<HTMLElement>('#editor-options a[href$="#private-registries"] i')!.click();
    sidebar.querySelector<HTMLButtonElement>('button[aria-label=Projects]')!.click();
    await tick();
    sidebar.querySelector<HTMLAnchorElement>('a[aria-label="Open project"]')!.click();

    // Assert
    expect(links).toEqual(['#private-registries', '#connect']);
    expect(context.navigate).not.toHaveBeenCalled();
});

it('retries standalone People and reloads pending invitations on each open', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#general`);
    let failed = true;
    const pending = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ detail: 'Invitations unavailable' }, { status: 503 }))
        .mockResolvedValueOnce(
            Response.json([
                { id: other, email: 'invite@example.org', role: 'read', created_at: '2026-01-01T00:00:00Z' }
            ])
        );
    vi.stubGlobal('fetch', async (path: string) => {
        if (path === `${base}/invitations`) return pending();
        if (failed) return new Response(null, { status: 503 });
        if (path === base) return Response.json({ organization, role: 'owner' });
        if (path === `${base}/members`) return Response.json([{ user, role: 'owner' }]);
        return Response.json([]);
    });
    const sidebar = sidebarFor(page());
    await tick();
    sidebar.querySelector<HTMLButtonElement>('button[aria-label=People]')!.click();
    const root = sidebar.querySelector('#editor-options')!;
    await vi.waitFor(() => expect(root.querySelector('[role=alert]')).not.toBeNull());

    // Act
    failed = false;
    root.querySelector('button')!.click();
    await vi.waitFor(() => expect(root.querySelector('a')).not.toBeNull());
    expect(root.querySelector('a')?.getAttribute('href')).toBe(`/orgs/${id}/settings#members/${user.id}`);
    expect(root.querySelector('[aria-current]')).toBeNull();

    expect(pending).not.toHaveBeenCalled();
    const invite = root.querySelector<HTMLButtonElement>('button[aria-label="Invite member"]')!;
    invite.click();
    await tick();
    const dialog = root.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    await vi.waitFor(() => expect(dialog.textContent).toContain('Invitations unavailable'));
    dialog.querySelector<HTMLButtonElement>('button[type=button]')!.click();
    expect(dialog.open).toBe(false);
    invite.click();
    await tick();

    // Assert
    expect(root.textContent).not.toContain('Invitations unavailable');
    await vi.waitFor(() => expect(root.textContent).toContain('invite@example.org'));
    expect(pending).toHaveBeenCalledTimes(2);
});

it.each(['members', 'general'])(
    'sends and revokes invitations from #%s without reloading membership',
    async (panel) => {
        // Arrange
        history.replaceState(null, '', `/orgs/${id}/settings#${panel}`);
        const invitations = `${base}/invitations`;
        const email = 'invite@example.org';
        const pending = { id: other, email, role: 'write', created_at: '2026-01-01T00:00:00Z' };
        const requests: string[] = [];
        const accounts = new Set<string | null>();
        const mutationSignals: RequestInit['signal'][] = [];
        let sent = false;
        vi.stubGlobal('confirm', () => true);
        vi.stubGlobal('fetch', async (path: string, { method, headers, signal }: RequestInit) => {
            requests.push(`${method} ${path}`);
            accounts.add(new Headers(headers).get('X-LongLink-Account'));
            if (method !== 'GET') mutationSignals.push(signal);
            if (path === base) return Response.json({ organization, role: 'owner' });
            if (path === `${base}/members`) return Response.json([{ user, role: 'owner' }]);
            if (method === 'GET') return Response.json(sent ? [pending] : []);
            if (method === 'POST') sent = true;
            return new Response(null, { status: 204 });
        });
        const context = page();
        context.user = { ...user, id: other };
        const sidebar = mount();
        if (panel === 'members') await renderSettings(context, mount(), sidebar);
        else {
            sidebarFor(context, sidebar);
            await tick();
            sidebar.querySelector<HTMLButtonElement>('button[aria-label=People]')!.click();
        }
        const invite = await vi.waitFor(() => {
            const button = sidebar.querySelector<HTMLButtonElement>('button[aria-label="Invite member"]');
            expect(button).not.toBeNull();
            return button!;
        });

        // Act
        invite.click();
        await tick();
        const send = sidebar.querySelector('dialog')!;
        send.querySelector('input')!.value = email;
        send.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
        await vi.waitFor(() => expect(send.open).toBe(false));
        invite.click();
        await tick();
        const revoke = sidebar.querySelector('dialog')!;
        await vi.waitFor(() => expect(revoke.textContent).toContain(email));
        revoke.querySelector<HTMLButtonElement>('section button')!.click();

        // Assert
        await vi.waitFor(() => expect(revoke.open).toBe(false));
        expect(accounts).toEqual(new Set([other]));
        expect(mutationSignals).toEqual([undefined, undefined]);
        expect(context.refresh).not.toHaveBeenCalled();
        expect(requests).toEqual([
            `GET ${base}`,
            `GET ${base}/members`,
            `GET ${invitations}`,
            `POST ${invitations}`,
            `GET ${invitations}`,
            `DELETE ${invitations}/${other}`
        ]);
    }
);

it('cancels pending invitations on close without cancelling a rapid reopen', async () => {
    // Arrange
    const parent = new AbortController();
    const signals: AbortSignal[] = [];
    const pending = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', async (path: string, { signal }: { signal: AbortSignal }) => {
        if (path === base) return Response.json({ organization, role: 'owner' });
        if (path === `${base}/members`) return Response.json([]);
        signals.push(signal);
        return pending.promise;
    });
    const root = mount();
    const { directory } = await people(id, parent.signal, user.id);
    render(directory, root);
    const invite = root.querySelector<HTMLButtonElement>('button[aria-label="Invite member"]')!;
    invite.click();
    await tick();
    const first = root.querySelector('dialog')!;
    expect(signals[0].aborted).toBe(false);

    // Act
    first.querySelector<HTMLButtonElement>('button[type=button]')!.click();
    invite.click();
    await tick();
    first.dispatchEvent(new Event('close'));

    // Assert
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    parent.abort();
    expect(signals[1].aborted).toBe(true);
    pending.reject(new DOMException('Cancelled', 'AbortError'));
});

it('shows only the user selected from the administration sidebar', async () => {
    // Arrange
    history.replaceState(null, '', '/admin/users?search=test');
    const context = page();
    context.user = { ...user, administrator: true };
    const sidebar = mount();
    const main = mount();
    const first = { ...user, created_at: '2025-01-01T00:00:00Z' };
    const second = { ...first, id: other, name: 'Second', email: 'second@example.org' };
    vi.stubGlobal('fetch', async () => Response.json({ items: [first, second], total: 2 }));
    await renderSettings(context, main, sidebar);

    // Act
    const link = sidebar.querySelectorAll<HTMLAnchorElement>('#editor-options a')[1];
    history.pushState(null, '', link.href);
    await renderSettings(context, main, sidebar);

    // Assert
    expect(location.search).toBe('?search=test');
    expect(sidebar.querySelector('#editor-options [aria-current=page]')?.textContent).toContain(second.name);
    expect(main.textContent).toContain(second.email);
    expect(main.textContent).not.toContain(first.email);
});

it('keeps the captured member and panel when the URL changes before settings load', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings?from=admin#members/${other}`);
    const route = resolveRoute(location);
    const root = mount();
    vi.stubGlobal('fetch', async (path: string) =>
        Response.json(
            path === base
                ? { organization, role: 'read' }
                : [
                      { user, role: 'owner' },
                      { user: { ...user, id: other, name: 'Second' }, role: 'read' }
                  ]
        )
    );

    // Act
    history.replaceState(null, '', `/orgs/${id}/settings#general`);
    const model = navigation(route, user, [organization]);
    render((await settings(route, page())).content, root);

    // Assert
    expect(model.groups.flatMap((group) => group.entries).find((entry) => entry.current)?.href).toBe(
        `/orgs/${id}/settings?from=admin#members`
    );
    expect(root.querySelector('h1')?.textContent).toBe('Second');
});

it('offers a second administration page only when results exceed the first page', async () => {
    // Arrange
    history.replaceState(null, '', '/admin/organizations?search=example');
    const route = resolveRoute(location);
    const context = page();
    context.user = { ...user, administrator: true };
    const sidebar = mount();
    const items = Array.from({ length: 25 }, () => organization);
    let total = 25;
    vi.stubGlobal('fetch', async () => Response.json({ items, total }));

    // Act
    render((await settings(route, context)).directory!, sidebar);
    const firstPageButtons = sidebar.querySelectorAll('button');
    total = 26;
    render((await settings(route, context)).directory!, sidebar);
    const [previous, next] = sidebar.querySelectorAll('button');
    next.click();

    // Assert
    expect(firstPageButtons).toHaveLength(0);
    expect(previous.disabled).toBe(true);
    expect(context.navigate).toHaveBeenCalledWith('/admin/organizations?search=example&page=2');
});

it('keeps administration selection and pagination on the captured route during a delayed load', async () => {
    // Arrange
    history.replaceState(null, '', `/admin/organizations/?search=example&page=2#${other}`);
    const route = resolveRoute(location);
    const context = page();
    context.user = { ...user, administrator: true };
    const sidebar = mount();
    const main = mount();
    const second = { ...organization, id: other, name: 'Second' };
    const pending = Promise.withResolvers<Response>();
    const fetch = vi.fn(() => pending.promise);
    vi.stubGlobal('fetch', fetch);

    // Act
    history.replaceState(null, '', `/admin/organizations#${other}`);
    const loading = settings(route, context);
    history.replaceState(null, '', `/admin/users#${id}`);
    pending.resolve(Response.json({ items: [organization, second], total: 27 }));
    const { content, directory } = await loading;
    render(content, main);
    render(directory!, sidebar);
    const [previous, next] = sidebar.querySelectorAll('button');
    previous.click();

    // Assert
    expect(fetch).toHaveBeenCalledWith('/api/v1/organizations?page=2&page_size=25&search=example', expect.anything());
    expect(context.navigate).toHaveBeenCalledWith('/admin/organizations/?search=example&page=1');
    expect(next.disabled).toBe(true);
    expect(sidebar.querySelectorAll('a')).toHaveLength(2);
    expect(main.querySelector('h1')?.textContent).toBe(second.name);
    expect(main.querySelector('a')?.pathname).toBe(`/orgs/${other}/settings`);
    expect(main.textContent).not.toContain(organization.name);
});

it('blocks administration before making a privileged request', async () => {
    // Arrange
    history.replaceState(null, '', '/admin/users');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const root = mount();
    // Act
    await renderSettings(page(), root);
    // Assert
    expect(root.textContent).toContain('Page not found');
    expect(fetch).not.toHaveBeenCalled();
});

const allocation = {
    compute_cpu_millicores: 500,
    compute_ram_bytes: 536870912,
    database_cpu_millicores: 250,
    database_ram_bytes: 268435456,
    database_storage_bytes: 1073741824,
    storage_bytes: 2147483648
};
const usage = {
    ...allocation,
    solutions: 0,
    max_solutions: 2,
    status: 'running',
    database_state: 'available',
    stripe_enabled: true,
    has_payment_method: true
};

it.each([{ status: 'creating' }, { database_state: 'waking' }])(
    'refreshes pending usage %j only while mounted on the active route',
    async (pending) => {
        // Arrange
        history.replaceState(null, '', `/orgs/${id}/settings#usage`);
        const controller = new AbortController();
        const context = { ...page(), signal: controller.signal };
        const root = mount();
        vi.stubGlobal('fetch', (url: string) => {
            if (url === base) return Response.json({ organization, role: 'owner' });
            if (url === `${base}/usage`) return Response.json({ ...usage, ...pending });
            return Response.json({ space_used: 10, quota_bytes: 100 });
        });
        const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            // Act
            await renderSettings(context, root);
            clock.tick(4999);
            expect(context.refresh).not.toHaveBeenCalled();
            clock.tick(1);
            expect(context.refresh).toHaveBeenCalledWith();

            await renderSettings(context, root);
            render(undefined, root);
            clock.tick(5000);
            await renderSettings(context, root);
            controller.abort();
            clock.tick(5000);
            // Assert
            expect(context.refresh).toHaveBeenCalledOnce();
        } finally {
            clock.restore();
        }
    }
);

it('retries only failed database usage with the active route signal and keeps the capacity draft', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#usage`);
    const context = page();
    const root = mount();
    const fetch = vi.fn((url: string) => {
        if (url === base) return Response.json({ organization, role: 'owner' });
        if (url === `${base}/usage`) return Response.json(usage);
        if (url === `${base}/database`) return new Response(null, { status: 503 });
        return Response.json({ space_used: 0, quota_bytes: 2147483648 });
    });
    vi.stubGlobal('fetch', fetch);
    await renderSettings(context, root);
    await vi.waitFor(() => expect(root.textContent).toContain('Usage unavailable. Retry'));
    const selector = 'input[name=database_cpu_millicores]';
    root.querySelector<HTMLInputElement>(selector)!.value = '1.25';
    fetch.mockClear().mockReturnValueOnce(Response.json({ space_used: 0, quota_bytes: 1073741824 }));

    // Act
    root.querySelector<HTMLButtonElement>('section > button')!.click();

    // Assert
    await vi.waitFor(() => expect(root.textContent).toContain('0.000 / 1 GiB used'));
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(`${base}/database`, expect.objectContaining({ signal: context.signal }));
    expect(context.refresh).not.toHaveBeenCalled();
    expect(root.querySelector<HTMLInputElement>(selector)!.value).toBe('1.25');
});

it('edits compute capacity in display units while preserving database and storage allocations', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#usage`);
    const context = page();
    const root = mount();
    let update: unknown;
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
        if (url === base) return Response.json({ organization, role: 'owner' });
        if (url === `${base}/usage`) {
            if (options.method === 'PATCH') {
                update = JSON.parse(String(options.body));
                return new Response(null, { status: 204 });
            }
            return Response.json(usage);
        }
        return Response.json({ space_used: 10, quota_bytes: 100 });
    });
    await renderSettings(context, root);
    // Act
    const input = root.querySelector<HTMLInputElement>('input[name=compute_cpu_millicores]')!;
    input.value = '1.25';
    input.form!.querySelector('button')!.click();
    // Assert
    await vi.waitFor(() => expect(context.refresh).toHaveBeenCalledOnce());
    expect(update).toEqual({ ...allocation, compute_cpu_millicores: 1250 });
});

it('binds payment method reads to the account that opened settings', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#payment-methods`);
    const context = page();
    context.user = { ...user, id: other };
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ organization, role: 'owner' }))
        .mockResolvedValueOnce(Response.json(usage))
        .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetch);

    // Act
    await renderSettings(context, mount());

    // Assert
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([base, `${base}/usage`, `${base}/cards`]);
    for (const [, options] of fetch.mock.calls) {
        expect(new Headers(options.headers).get('X-LongLink-Account')).toBe(other);
        expect(options.signal).toBe(context.signal);
    }
});

it('retries blocked card checkout in a separate tab and leaves the editor open', async () => {
    // Arrange
    const root = mount();
    const context = page();
    context.user = { ...user, id: other };
    const original = location.href;
    const url = 'https://checkout.stripe.com/session';
    const tab = { opener: window, location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal('open', vi.fn().mockReturnValueOnce(null).mockReturnValueOnce(tab));
    const fetch = vi.fn(async () => Response.json({ url }));
    vi.stubGlobal('fetch', fetch);
    render(view(Cards, { base, page: context, owner: true, cards: [] }), root);
    const button = root.querySelector('button')!;
    // Act
    button.click();
    await vi.waitFor(() => expect(root.textContent).toContain('Allow pop-ups'));
    expect(fetch).not.toHaveBeenCalled();
    button.click();
    // Assert
    expect(tab.opener).toBeNull();
    expect(fetch).toHaveBeenCalledWith(
        `${base}/cards/checkout`,
        expect.objectContaining({
            method: 'POST',
            signal: context.signal,
            body: undefined,
            headers: expect.objectContaining({ 'X-LongLink-Account': other })
        })
    );
    await vi.waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(url));
    expect(location.href).toBe(original);
    expect(root.textContent).not.toContain('Allow pop-ups');
    expect(context.refresh).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('focus'));
    expect(context.refresh).toHaveBeenCalledOnce();
});

it('leaves redirected checkout open and cancels the return refresh when leaving settings', async () => {
    // Arrange
    const root = mount();
    const controller = new AbortController();
    const context = { ...page(), signal: controller.signal };
    const tab = { location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal('open', () => tab);
    vi.stubGlobal('fetch', async () => Response.json({ url: 'https://example.org/settings#payment-methods' }));
    render(view(Cards, { base, page: context, owner: true, cards: [] }), root);
    // Act
    root.querySelector('button')!.click();
    await vi.waitFor(() => expect(tab.location.replace).toHaveBeenCalledOnce());
    controller.abort();
    window.dispatchEvent(new Event('focus'));
    // Assert
    expect(context.refresh).not.toHaveBeenCalled();
    expect(tab.close).not.toHaveBeenCalled();
});

it.each(['abort', 'failure'])('closes the pending checkout tab on %s', async (reason) => {
    // Arrange
    const root = mount();
    const controller = new AbortController();
    const context = { ...page(), signal: controller.signal };
    const tab = { location: { replace: vi.fn() }, close: vi.fn() };
    vi.stubGlobal('open', () => tab);
    const request = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', () => request.promise);
    render(view(Cards, { base, page: context, owner: true, cards: [] }), root);
    // Act
    root.querySelector('button')!.click();
    await tick();
    if (reason === 'abort') {
        controller.abort();
        expect(tab.close).toHaveBeenCalledOnce();
        request.resolve(Response.json({ url: 'https://checkout.stripe.com/late' }));
    } else {
        request.resolve(Response.json({ detail: 'Checkout unavailable' }, { status: 503 }));
    }
    // Assert
    await vi.waitFor(() => expect(root.querySelector('fieldset')!.disabled).toBe(false));
    expect(tab.close).toHaveBeenCalledOnce();
    expect(tab.location.replace).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    expect(context.refresh).not.toHaveBeenCalled();
    expect(root.querySelector('[role=alert]')!.textContent).toBe(reason === 'abort' ? '' : 'Checkout unavailable');
});

it.each(['invoices', 'payment-methods'])(
    'keeps %s records private when membership has been downgraded',
    async (panel) => {
        // Arrange
        history.replaceState(null, '', `/orgs/${id}/settings#${panel}`);
        const fetch = vi.fn(() => Response.json({ organization, role: 'read' }));
        vi.stubGlobal('fetch', fetch);
        const root = mount();
        // Act
        await renderSettings(page(), root);
        // Assert
        expect(root.textContent).toContain('owner');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch).toHaveBeenCalledWith(base, expect.anything());
    }
);

it('keeps a rejected account edit and retries it without sending unrelated user data', async () => {
    // Arrange
    const saved = vi.fn();
    const root = mount();
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ detail: 'Name unavailable' }, { status: 409 }))
        .mockResolvedValueOnce(Response.json({ ...user, name: 'New' }));
    vi.stubGlobal('fetch', fetch);
    render(view(Profile, { user, saved }), root);
    const input = root.querySelector('input')!;
    expect(root.querySelector('button')).toBeNull();
    // Act
    input.value = ' New ';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(root.textContent).toContain('Name unavailable'));
    expect(input.value).toBe(' New ');
    expect(saved).not.toHaveBeenCalled();
    const retry = root.querySelector('button')!;
    expect(retry.textContent).toBe('Retry');
    retry.click();
    // Assert
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ ...user, name: 'New' }));
    expect(root.querySelector('button')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/me',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'New', theme: 'system' }) })
    );
});
