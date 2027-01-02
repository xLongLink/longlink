// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost/"}
import { render } from 'lit';
import { afterEach, expect, it, vi } from 'vitest';

import { profile } from '@/site/dialogs/profile';
import { openSettings } from '@/site/dialogs/settings';
import { Preferences } from '@/site/preferences';
import { auth } from '@/site/routes/auth';
import { people } from '@/site/routes/orgs/people';
import { type Page, settings } from '@/site/routes/settings';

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

function mount() {
    const root = document.createElement('div');
    document.body.append(root);
    return root;
}

afterEach(() => {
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
    size.dispatchEvent(new Event('change'));

    // Assert
    expect(dialog.querySelector('iframe')).toBeNull();
    expect(preferences.values['editor.tabSize']).toBe(4);
    size.value = '';
    size.dispatchEvent(new Event('change'));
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
    render(await settings('/user/organizations', context), root);

    // Act
    root.querySelector('button')!.click();

    // Assert
    expect(context.createOrganization).toHaveBeenCalledTimes(1);
});

it('prevents an administrator from changing the owner role', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#members`);
    vi.stubGlobal('fetch', async (path: string) =>
        Response.json(
            path === base
                ? { organization, role: 'admin' }
                : [
                      { user, role: 'owner' },
                      { user: { ...user, id: other, name: 'Member' }, role: 'read' }
                  ]
        )
    );
    const root = mount();
    // Act
    render(await settings(location.pathname, page()), root);
    // Assert
    expect(root.querySelector('h1')!.textContent).toBe(user.name);
    expect(root.querySelector('button')).toBeNull();
    history.replaceState(null, '', `/orgs/${id}/settings#members/${other}`);
    render(await settings(location.pathname, page()), root);
    expect(root.querySelector('h1')!.textContent).toBe('Member');
    expect(root.querySelector('button')).not.toBeNull();
});

it('opens and cancels an invitation from People', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#members`);
    vi.stubGlobal('fetch', async (path: string) => {
        if (path === base) return Response.json({ organization, role: 'owner' });
        if (path === `${base}/members`) return Response.json([{ user, role: 'owner' }]);
        return Response.json([]);
    });
    const root = mount();
    render(await people(id, page().signal, vi.fn()), root);
    expect(root.querySelector('a')?.getAttribute('href')).toBe(`/orgs/${id}/settings#members/${user.id}`);

    // Act
    root.querySelector<HTMLButtonElement>('button[aria-label="Invite member"]')!.click();
    const dialog = root.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    dialog.querySelector<HTMLButtonElement>('button[type=button]')!.click();

    // Assert
    expect(dialog.open).toBe(false);
});

it('shows only the user selected from the administration sidebar', async () => {
    // Arrange
    history.replaceState(null, '', '/admin/users?search=test');
    const context = page();
    context.user = { ...user, administrator: true };
    const sidebar = mount();
    context.showDirectory = (directory) => render(directory, sidebar);
    const main = mount();
    const first = { ...user, created_at: '2025-01-01T00:00:00Z' };
    const second = { ...first, id: other, name: 'Second', email: 'second@example.org' };
    vi.stubGlobal('fetch', async () => Response.json({ items: [first, second], total: 2 }));
    render(await settings(location.pathname, context), main);

    // Act
    const link = sidebar.querySelectorAll('a')[1];
    history.pushState(null, '', link.href);
    render(await settings(location.pathname, context), main);

    // Assert
    expect(location.search).toBe('?search=test');
    expect(sidebar.querySelector('[aria-current=page]')?.textContent).toContain(second.name);
    expect(main.textContent).toContain(second.email);
    expect(main.textContent).not.toContain(first.email);
});

it('targets the selected organization when opening its settings from administration', async () => {
    // Arrange
    history.replaceState(null, '', `/admin/organizations#${other}`);
    const context = page();
    context.user = { ...user, administrator: true };
    const sidebar = mount();
    context.showDirectory = (directory) => render(directory, sidebar);
    const main = mount();
    const second = { ...organization, id: other, name: 'Second' };
    vi.stubGlobal('fetch', async () => Response.json({ items: [organization, second], total: 2 }));

    // Act
    render(await settings(location.pathname, context), main);

    // Assert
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
    render(await settings(location.pathname, page()), root);
    // Assert
    expect(root.textContent).toContain('Page not found');
    expect(fetch).not.toHaveBeenCalled();
});

it('edits compute capacity in display units while preserving database and storage allocations', async () => {
    // Arrange
    history.replaceState(null, '', `/orgs/${id}/settings#usage`);
    const allocation = {
        compute_cpu_millicores: 500,
        compute_ram_bytes: 536870912,
        database_cpu_millicores: 250,
        database_ram_bytes: 268435456,
        database_storage_bytes: 1073741824,
        storage_bytes: 2147483648
    };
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
            return Response.json({
                ...allocation,
                solutions: 0,
                max_solutions: 2,
                status: 'running',
                database_state: 'available',
                stripe_enabled: true,
                has_payment_method: true
            });
        }
        return Response.json({ space_used: 10, quota_bytes: 100 });
    });
    render(await settings(location.pathname, context), root);
    // Act
    const input = root.querySelector<HTMLInputElement>('input[name=compute_cpu_millicores]')!;
    input.value = '1.25';
    input.form!.querySelector('button')!.click();
    // Assert
    await vi.waitFor(() => expect(context.refresh).toHaveBeenCalledOnce());
    expect(update).toEqual({ ...allocation, compute_cpu_millicores: 1250 });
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
        render(await settings(location.pathname, page()), root);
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
    render(profile(user, saved), root);
    const input = root.querySelector('input')!;
    input.value = ' New ';
    const submit = root.querySelector('button')!;
    // Act
    submit.click();
    await vi.waitFor(() => expect(root.textContent).toContain('Name unavailable'));
    expect(input.value).toBe(' New ');
    expect(saved).not.toHaveBeenCalled();
    submit.click();
    // Assert
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith({ ...user, name: 'New' }));
    expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/me',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'New', theme: 'system' }) })
    );
});
