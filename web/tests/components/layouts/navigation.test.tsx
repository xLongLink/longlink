import userEvent from '@testing-library/user-event';
import { Dashboard } from '@xlonglink/core/layouts';
import { SidebarProvider } from '@xlonglink/core/ui';
// @vitest-environment happy-dom
import { Users } from 'lucide-react';
import { act, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { expect, it } from 'vitest';

import { Home, Navigation } from '@/components/ui/navigation';

import { withMounted } from '../../render';
import { setupViewport } from './viewport';

const viewport = setupViewport();

it('keeps the desktop sidebar collapsed when a new route mounts its own dashboard', async () => {
    viewport.setViewport({ width: 1280 });
    const tabs = [{ href: '/admin/users', label: 'Users' }];

    await withMounted(
        <SidebarProvider>
            <Routes>
                <Route path="/admin" element={<Dashboard key="admin" navigation={<Navigation tabs={tabs} />} />} />
                <Route
                    path="/admin/users"
                    element={
                        <Dashboard key="users" navigation={<Navigation tabs={tabs} />}>
                            <h1>Users</h1>
                        </Dashboard>
                    }
                />
            </Routes>
        </SidebarProvider>,
        async (output) => {
            await act(async () =>
                output.querySelector<HTMLButtonElement>('button[aria-label="Collapse sidebar"]')?.click()
            );
            await focusUsers(output);

            expect(output.querySelector('h1')?.textContent).toBe('Users');
            expect(output.querySelector('button[aria-label="Expand sidebar"]')).not.toBeNull();
        },
        { path: '/admin' }
    );
});

async function editDraft(output: HTMLElement) {
    const draft = output.querySelector<HTMLInputElement>('input[aria-label="Unsaved name"]');
    if (!draft) throw new Error('Missing draft input');
    const user = userEvent.setup();

    await act(async () => {
        await user.clear(draft);
        await user.type(draft, 'Unsaved edit');
    });
    return draft;
}

async function focusUsers(output: HTMLElement) {
    const users = output.querySelector<HTMLAnchorElement>('a[href="/admin/users"]');

    if (!users) throw new Error('Missing Users link');
    const user = userEvent.setup();
    await act(async () => {
        users.focus();
        await user.keyboard('{Enter}');
    });
    return users;
}

function expectUsers(output: HTMLElement, users: HTMLAnchorElement) {
    expect(output.querySelector('output')?.textContent).toBe('/admin/users');
    expect(output.querySelector('a[aria-current="page"]')).toBe(users);
    expect(document.activeElement).toBe(users);
}

async function openUsers(output: HTMLElement) {
    await act(async () => output.querySelector<HTMLButtonElement>('button[aria-controls]')?.click());
    const users = document.querySelector<HTMLAnchorElement>('[role="dialog"] a[href="/admin/users"]');

    if (!users) throw new Error('Missing Users link');

    await act(async () => users.click());
    expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
    expect(output.querySelector('output')?.textContent).toBe('/admin');
    await act(async () => output.querySelector<HTMLButtonElement>('main button:not([aria-controls])')?.click());
    return users;
}

async function modifiedClicks(output: HTMLElement, users: HTMLAnchorElement) {
    for (const gesture of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        await act(async () =>
            users.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...gesture }))
        );
        expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
        expect(output.querySelector('output')?.textContent).toBe('/admin');
    }
}

it('uses the sidebar and selects the longest nested route with a trailing slash', async () => {
    // Arrange
    viewport.setViewport({ width: 1280 });

    // Act
    await withMounted(
        <Dashboard
            sidebarFooter={<button type="button">Account</button>}
            navigation={
                <Navigation
                    tabs={[
                        { href: '/admin', label: 'Overview' },
                        { href: '/admin/users', label: 'Users' },
                        { href: '/admin/users/active/', label: 'Active users' }
                    ]}
                />
            }
        >
            <h1>User details</h1>
        </Dashboard>,
        async (output) => {
            // Assert
            expect(output.querySelector('nav[aria-label="Section navigation"]')).not.toBeNull();
            expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
            expect(Array.from(output.querySelectorAll('a[aria-current]'), (link) => link.getAttribute('href'))).toEqual(
                ['/admin/users/active/']
            );
            expect(Array.from(output.querySelectorAll('button'), (button) => button.textContent)).toContain('Account');
        },
        { path: '/admin/users/active/42/' }
    );
});

it('keeps mobile and desktop collapse preferences independent across viewport changes', async () => {
    // Arrange
    viewport.setViewport({ width: 1280 });

    // Act
    await withMounted(
        <Dashboard sidebarHeader={<Home />} navigation={<Navigation tabs={[{ href: '/admin', label: 'Overview' }]} />}>
            <h1>Overview</h1>
        </Dashboard>,
        async (output) => {
            async function toggle(action: 'Expand' | 'Collapse') {
                const button = output.querySelector<HTMLButtonElement>(`button[aria-label="${action} sidebar"]`);
                if (!button) throw new Error(`Expected ${action} sidebar button`);
                await act(async () => button.click());
            }

            // Act
            await toggle('Collapse');
            expect(output.querySelector('[aria-label="LongLink home"] svg')?.getAttribute('width')).toBe('32');
            await act(async () => viewport.setViewport({ width: 767 }));
            await toggle('Expand');
            expect(document.querySelector('[aria-label="LongLink home"] svg')?.getAttribute('width')).toBe('100%');
            await act(async () => viewport.setViewport({ width: 1280 }));
            await toggle('Expand');
            await act(async () => viewport.setViewport({ width: 767 }));

            // Assert
            expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
        }
    );
});

it('retains focused content drafts when crossing the standard desktop breakpoint', async () => {
    viewport.setViewport({ width: 768 });

    await withMounted(
        <Dashboard
            sidebarFooter={<input aria-label="Sidebar draft" defaultValue="Account note" />}
            sidebarHeader={<button type="button">Workspace switcher</button>}
            navigation={<Navigation tabs={[{ href: '/admin', label: 'Overview' }]} />}
        >
            <input aria-label="Unsaved name" defaultValue="Original" />
        </Dashboard>,
        async (output) => {
            const draft = await editDraft(output);

            await act(async () => viewport.setViewport({ width: 767 }));
            expect(output.querySelector('button[aria-label="Expand sidebar"]')).not.toBeNull();
            expect(document.activeElement).toBe(draft);
            await act(async () => viewport.setViewport({ width: 768 }));
            expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
            await act(async () => output.querySelector<HTMLButtonElement>('button[aria-controls]')?.click());
            expect(output.querySelector('input[aria-label="Unsaved name"]')).toBe(draft);
            expect(draft.value).toBe('Unsaved edit');
            expect(output.textContent).toContain('Workspace switcher');
        }
    );
});

/** Exposes actual router transitions without a View-specific link provider. */
function NavigationPage() {
    const { pathname } = useLocation();
    const navigate = useNavigate();

    return (
        <Dashboard
            navigation={
                <Navigation
                    tabs={[
                        { href: '/admin', label: 'Overview' },
                        { href: '/admin/users', label: 'Users' }
                    ]}
                />
            }
        >
            <output>{pathname}</output>
            <button
                type="button"
                onClick={() => {
                    void navigate(-1);
                }}
            >
                Back
            </button>
        </Dashboard>
    );
}

it('supports keyboard SPA navigation and restores selection after router back', async () => {
    viewport.setViewport({ width: 1280 });

    await withMounted(
        <NavigationPage />,
        async (output) => {
            const users = await focusUsers(output);

            expectUsers(output, users);

            await act(async () => output.querySelector<HTMLButtonElement>('main button:not([aria-controls])')?.click());
            expect(output.querySelector('output')?.textContent).toBe('/admin');
            expect(output.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('/admin');
        },
        { path: '/admin' }
    );
});

/** Allows a parent to cancel navigation just as an unsaved-changes guard would. */
function GuardedNavigation() {
    const [guarded, setGuarded] = useState(true);
    const { pathname } = useLocation();

    return (
        <section
            onClickCapture={(event) => {
                if (guarded && event.target instanceof Element && event.target.closest('a')) event.preventDefault();
            }}
        >
            <Dashboard navigation={<Navigation tabs={[{ href: '/admin/users', label: 'Users' }]} />}>
                <output>{pathname}</output>
                <button type="button" onClick={() => setGuarded(false)}>
                    Allow navigation
                </button>
            </Dashboard>
        </section>
    );
}

it('closes only mobile navigation and only after an unmodified, uncanceled route click', async () => {
    viewport.setViewport({ width: 1280 });

    await withMounted(
        <GuardedNavigation />,
        async (output) => {
            await act(async () => viewport.setViewport({ width: 767 }));
            const users = await openUsers(output);

            await modifiedClicks(output, users);

            await act(async () => users.click());
            expect(output.querySelector('button[aria-label="Expand sidebar"]')).not.toBeNull();
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(output.querySelector('output')?.textContent).toBe('/admin/users');

            await act(async () => viewport.setViewport({ width: 1280 }));
            expect(output.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
        },
        { path: '/admin' }
    );
});

it('opens mobile navigation by keyboard and restores focus after Escape', async () => {
    // Arrange
    viewport.setViewport({ width: 767 });
    const user = userEvent.setup();

    await withMounted(
        <Dashboard
            sidebarHeader={<Home />}
            navigation={
                <Navigation
                    tabs={[
                        { href: '/solution', label: 'Solution view' },
                        { href: '/admin/users', icon: <Users aria-hidden="true" size={16} />, label: 'Users' }
                    ]}
                />
            }
        >
            <input aria-label="Draft" defaultValue="Unsaved" />
        </Dashboard>,
        async (output) => {
            const trigger = output.querySelector<HTMLButtonElement>('button[aria-controls]');
            if (!trigger) throw new Error('Missing sidebar trigger');

            // Act
            await act(async () => {
                trigger.focus();
                await user.keyboard('{Enter}');
            });

            // Assert
            const dialog = document.querySelector('[role="dialog"]');
            expect(dialog?.querySelector('a[href="/solution"]')?.textContent).toBe('Solution view');
            expect(dialog?.querySelector('a[href="/admin/users"]')?.textContent).toBe('Users');
            expect(dialog?.contains(document.activeElement)).toBe(true);

            // Act
            await act(async () => user.keyboard('{Escape}'));

            // Assert
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(document.activeElement).toBe(trigger);
        }
    );
});
