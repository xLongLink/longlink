// @vitest-environment happy-dom
import { tick } from 'svelte';
import { expect, it, vi } from 'vitest';

import { navigation } from '@/site/layouts/navigation';
import type { SidebarModel } from '@/site/layouts/sidebar';
import Sidebar from '@/site/layouts/Sidebar.svelte';
import { resolveRoute } from '@/site/paths';
import { view } from '@/site/view';

it('keeps the current admin directory distinct from a same-named destination with a relative URL', async () => {
    const route = resolveRoute({ pathname: '/admin/users', search: '', hash: '' });
    const user = {
        id: '1',
        name: 'Test',
        email: 'test@example.org',
        avatar: '',
        fallbackAvatar: '',
        administrator: true
    };
    const model: SidebarModel = {
        ...navigation(route, user, []),
        route,
        user,
        organizations: [],
        navigate: vi.fn(),
        createOrganization: vi.fn(),
        settings: vi.fn(),
        signIn: vi.fn(),
        signOut: vi.fn(async () => {}),
        directory(target) {
            target.textContent = 'User directory';
            return () => target.replaceChildren();
        }
    };
    const [current, other] = model.groups;
    other.label = current.label;
    other.entries[0].href = './organizations';
    const root = document.createElement('div');
    const dispose = view(Sidebar, { model })(root);
    try {
        await tick();
        const [users, organizations] = root.querySelectorAll<HTMLButtonElement>('[aria-controls="editor-options"]');
        organizations.click();
        await tick();

        expect(model.navigate).toHaveBeenCalledWith('./organizations');
        expect(organizations.getAttribute('aria-expanded')).toBe('false');
        expect(root.querySelector('#editor-options')?.textContent).toContain('User directory');

        users.click();
        await tick();
        expect(root.querySelector<HTMLElement>('#editor-options')?.hidden).toBe(true);
        expect(model.navigate).toHaveBeenCalledTimes(1);
    } finally {
        dispose();
    }
});
