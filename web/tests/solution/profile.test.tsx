// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { SidebarProvider } from '@xlonglink/core/ui/sidebar';
import Cookies from 'js-cookie';
import { act, useEffect } from 'react';
import { expect, it, vi } from 'vitest';

import { developmentCookie, getDevelopmentUser, setDevelopmentUser } from '@/solution/development';
import { DevelopmentProfile } from '@/solution/profile';
import type { DevelopmentUser } from '@/views/manifest';

import { withMounted } from '../render';

const users: DevelopmentUser[] = [
    { role: 'auditor', user: { id: 'audit-1', name: 'Audit user', email: 'audit@example.com', teams: ['finance'] } },
    { role: 'auditor', user: { id: 'audit-2', name: 'Other auditor', email: 'other@example.com' } },
    { role: 'write', user: { id: 'writer', name: 'Write user', email: 'write@example.com' } }
];

const rawCookies = Cookies.withConverter({ read: (value) => value, write: (value) => value });

function observeReload() {
    const previousCookie = rawCookies.get(developmentCookie);
    rawCookies.remove(developmentCookie);
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {
        expect(getDevelopmentUser(users)?.role).toBe('auditor');
        expect(document.cookie).toContain(developmentCookie);
    });
    return {
        reload,
        [Symbol.dispose]() {
            reload.mockRestore();
            if (previousCookie === undefined) rawCookies.remove(developmentCookie);
            else rawCookies.set(developmentCookie, previousCookie, { sameSite: 'strict' });
        }
    };
}

type Events = ReturnType<typeof userEvent.setup>;

async function openProfile(output: HTMLElement, events: Events) {
    const trigger = output.querySelector('button');

    if (!trigger) throw new Error('Missing development trigger');
    await act(async () => await events.click(trigger));
    const popup = document.querySelector('[role="menu"]');
    expect(popup?.querySelector('a[href="/user/settings"]')).toBeNull();
    const docs = popup?.querySelector('a');
    expect(docs?.target).toBe('_blank');
    expect(docs?.relList.contains('noopener')).toBe(true);
    return { popup, trigger };
}

async function reselectProfile(
    output: HTMLElement,
    events: Events,
    reload: ReturnType<typeof observeReload>['reload']
) {
    const { popup, trigger } = await openProfile(output, events);
    const currentUser = popup?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!currentUser) throw new Error('Missing selected persona');
    const { cookie } = document;
    await act(async () => await events.click(currentUser));
    expect(reload).not.toHaveBeenCalled();
    expect(document.cookie).toBe(cookie);
    await act(async () => await events.click(trigger));
}

async function selectAuditor(events: Events) {
    const auditUser = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        item.textContent?.includes('audit@example.com')
    );

    if (!auditUser) throw new Error('Missing auditor persona');
    await act(async () => await events.click(auditUser));
}

it('installs the initial request persona before passive requests and reloads only after persisting a new persona', async () => {
    // Observe the real cookie boundary; replace only terminal document reload.
    using observer = observeReload();
    const observedRoles: (string | undefined)[] = [];
    const events = userEvent.setup();

    /** Models the isolated View's passive business-request startup. */
    function BusinessRequests() {
        useEffect(() => {
            expect(document.cookie).toContain(developmentCookie);
            observedRoles.push(getDevelopmentUser(users)?.role);
        }, []);

        return null;
    }

    await withMounted(
        <>
            <SidebarProvider>
                <DevelopmentProfile users={users} />
            </SidebarProvider>
            <BusinessRequests />
        </>,
        async (output) => {
            expect(observedRoles).toEqual(['write']);
            await reselectProfile(output, events, observer.reload);
            await selectAuditor(events);
            expect(observer.reload).toHaveBeenCalledTimes(1);
            expect(getDevelopmentUser(users)?.user.id).toBe('audit-1');
            expect(readProfile()).toEqual(users[0]);
            expect(observedRoles).toEqual(['write']);
        }
    );
});

it('repairs stale identity details by ID before business requests and marks only the selected user', async () => {
    // Arrange
    setDevelopmentUser({
        role: 'obsolete',
        user: { id: 'audit-2', name: 'Old name', email: 'old@example.com', teams: ['removed'] }
    });
    const events = userEvent.setup();
    const observedUsers: unknown[] = [];

    /** Observes the identity sent across the cookie boundary at request startup. */
    function BusinessRequests() {
        useEffect(() => {
            observedUsers.push(readProfile());
        }, []);

        return null;
    }

    try {
        // Act
        await withMounted(
            <>
                <SidebarProvider>
                    <DevelopmentProfile users={users} />
                </SidebarProvider>
                <BusinessRequests />
            </>,
            async (output) => {
                const trigger = output.querySelector('button');

                if (!trigger) throw new Error('Missing development trigger');
                await act(async () => await events.click(trigger));

                // Assert
                expect(observedUsers).toEqual([users[1]]);
                const selected = document.querySelectorAll('[role="menuitem"][aria-current="true"]');
                expect(selected).toHaveLength(1);
                expect(selected[0]?.textContent).toContain('other@example.com');
            }
        );
    } finally {
        rawCookies.remove(developmentCookie);
    }
});

it.each(['%invalid', encodeURIComponent(JSON.stringify({ user: { id: 'removed-user' } }))])(
    'replaces invalid or removed selections with the first user when write is unavailable: %s',
    async (cookie) => {
        // Arrange
        rawCookies.set(developmentCookie, cookie);

        try {
            // Act
            await withMounted(
                <SidebarProvider>
                    <DevelopmentProfile users={users.slice(0, 2)} />
                </SidebarProvider>,
                async (output) => {
                    // Assert
                    expect(output.querySelector('button')?.getAttribute('aria-label')).toBe('Audit user');
                    expect(readProfile()).toEqual(users[0]);
                }
            );
        } finally {
            rawCookies.remove(developmentCookie);
        }
    }
);

function readProfile(): unknown {
    const [, value] = document.cookie.split('=');
    return JSON.parse(decodeURIComponent(value));
}
