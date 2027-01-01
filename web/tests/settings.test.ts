// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost/editor/"}
import { render } from 'lit';
import { afterEach, expect, it, vi } from 'vitest';

import { auth } from '@/platform/routes/auth';
import { type Page, settings } from '@/platform/routes/settings';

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
            'http://localhost/api/v1/auth/oauth/github?return_to=%2Feditor%2F'
        )
    );
});

it('prevents an administrator from changing the owner role', async () => {
    // Arrange
    history.replaceState(null, '', `/editor/orgs/${id}/settings#members`);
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
    render(await settings(page()), root);
    // Assert
    const [owner, member] = root.querySelectorAll('section');
    expect(owner.textContent).toContain(user.name);
    expect(owner.querySelector('button')).toBeNull();
    expect(member.querySelector('button')).not.toBeNull();
});

it('deletes a grant when the last checked Solution is removed and confirmed', async () => {
    // Arrange
    history.replaceState(null, '', '/editor/user/settings#connections');
    const path = '/api/v1/mcp/tokens';
    const context = page();
    const fetch = vi.fn(async (url: string) => {
        if (url === path)
            return Response.json([
                {
                    id,
                    client_id: id,
                    client_name: 'Client',
                    expires_at: '2030-01-01T00:00:00Z',
                    solution_ids: [other],
                    organization_id: id
                }
            ]);
        if (url.includes('well-known'))
            return Response.json({ resource: 'https://example.org/', scopes_supported: [], authorization_servers: [] });
        return Response.json([]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('confirm', () => true);
    const root = mount();
    render(await settings(context), root);
    // Act
    const checkbox = root.querySelector('input')!;
    checkbox.click();
    checkbox.form!.querySelector('button')!.click();
    // Assert
    await vi.waitFor(() => expect(context.refresh).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenLastCalledWith(`${path}/${id}`, expect.objectContaining({ method: 'DELETE' }));
});

it('blocks administration before making a privileged request', async () => {
    // Arrange
    history.replaceState(null, '', '/editor/admin/users');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const root = mount();
    // Act
    render(await settings(page()), root);
    // Assert
    expect(root.textContent).toContain('Page not found');
    expect(fetch).not.toHaveBeenCalled();
});

it('edits compute capacity in display units while preserving database and storage allocations', async () => {
    // Arrange
    history.replaceState(null, '', `/editor/orgs/${id}/settings#usage`);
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
    render(await settings(context), root);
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
        history.replaceState(null, '', `/editor/orgs/${id}/settings#${panel}`);
        const fetch = vi.fn(() => Response.json({ organization, role: 'read' }));
        vi.stubGlobal('fetch', fetch);
        const root = mount();
        // Act
        render(await settings(page()), root);
        // Assert
        expect(root.textContent).toContain('owner');
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(fetch).toHaveBeenCalledWith(base, expect.anything());
    }
);

it('keeps a rejected account edit and retries it without sending unrelated user data', async () => {
    // Arrange
    history.replaceState(null, '', '/editor/user/settings');
    const context = page();
    const root = mount();
    const fetch = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ detail: 'Name unavailable' }, { status: 409 }))
        .mockResolvedValueOnce(Response.json({ ...user, name: 'New' }));
    vi.stubGlobal('fetch', fetch);
    render(await settings(context), root);
    const input = root.querySelector('input')!;
    input.value = ' New ';
    const submit = root.querySelector('button')!;
    // Act
    submit.click();
    await vi.waitFor(() => expect(root.textContent).toContain('Name unavailable'));
    expect(input.value).toBe(' New ');
    expect(context.refresh).not.toHaveBeenCalled();
    submit.click();
    // Assert
    await vi.waitFor(() => expect(context.refresh).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/me',
        expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'New', theme: 'system' }) })
    );
});

it('drops checked grants when changing organizations in an MCP request', async () => {
    // Arrange
    history.replaceState(null, '', '/mcp/authorize');
    const root = mount();
    const solutions = [id, other].map((value, index) => ({
        id: value,
        name: `Project ${index}`,
        organization_id: value,
        organization_name: `Team ${index}`
    }));
    vi.stubGlobal('fetch', async () =>
        Response.json({ client_name: 'Client', redirect_uri: 'https://example.org/', expires_in: 86400, solutions })
    );
    render(await auth('/mcp/authorize', new AbortController().signal, true), root);
    const select = root.querySelector('select')!;
    select.value = id;
    select.dispatchEvent(new Event('change'));
    root.querySelector('input')!.click();
    expect(root.querySelector('input')!.checked).toBe(true);
    // Act
    select.value = other;
    select.dispatchEvent(new Event('change'));
    // Assert
    expect(root.textContent).not.toContain('Project 0');
    expect(root.querySelector('input')!.value).toBe(other);
    expect(root.querySelector('input')!.checked).toBe(false);
});
