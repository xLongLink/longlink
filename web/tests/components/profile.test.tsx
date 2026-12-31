// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { SidebarProvider } from '@xlonglink/core/ui/sidebar';
import { act } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

import { ProfileMenu } from '@/platform/profile';

import { TestAccountProvider, user } from '../platform/render';
import { withMounted } from '../render';

/** Observes real Router navigation without replacing its link behavior. */
function Location() {
    const location = useLocation();

    return <output aria-label="Current route">{location.pathname}</output>;
}

/** Finds the actionable profile control, including controls rendered in a portal. */
function button(label: string) {
    const control = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
        (element) => element.getAttribute('aria-label') === label || element.textContent === label
    );

    if (!control) throw new Error(`Missing button: ${label}`);

    return control;
}

async function openSettingsMenu(events: ReturnType<typeof userEvent.setup>, administrator: boolean) {
    await act(async () => await events.click(button('Owner')));
    const popup = document.querySelector('[role="menu"]');
    expect(Boolean(popup?.querySelector('[aria-label="Administration"]'))).toBe(administrator);
    expect(Boolean(popup?.querySelector('a[href="/editor/admin/users"]'))).toBe(administrator);

    const settings = popup?.querySelector<HTMLAnchorElement>('a[href="/editor/user/settings"]');

    if (!settings) throw new Error('Missing settings link');
    return settings;
}

async function modifiedSettingsClick(settings: HTMLAnchorElement, output: HTMLElement) {
    // Modified activation stays a native anchor action instead of navigating the current Router.
    const modified = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    await act(async () => settings.dispatchEvent(modified));
    expect(modified.defaultPrevented).toBe(false);
    expect(output.querySelector('output')?.textContent).toBe('/');
    expect(button('Owner').getAttribute('aria-expanded')).toBe('false');
}

async function checkDocumentation(events: ReturnType<typeof userEvent.setup>) {
    await act(async () => await events.click(button('Owner')));
    const documentation = document.querySelector<HTMLAnchorElement>('a[href="/docs/"]');
    expect(documentation?.target).toBe('_blank');
    expect(documentation?.relList.contains('noopener')).toBe(true);
    expect(documentation?.relList.contains('noreferrer')).toBe(true);
}

async function signOutTwice(events: ReturnType<typeof userEvent.setup>) {
    await act(async () => await events.click(button('Owner')));
    const signOut = button('Sign out');
    await act(async () => {
        signOut.click();
        signOut.click();
    });
    expect(button('Owner').getAttribute('aria-expanded')).toBe('false');
}

async function retryTwice() {
    const retry = button('Retry sign out');
    await act(async () => {
        retry.click();
        retry.click();
    });
    expect(button('Owner').getAttribute('aria-expanded')).toBe('false');
}

function expectLogoutRequests(calls: unknown[][]) {
    const requests = calls.map(([request]) => {
        if (!(request instanceof Request)) throw new Error('Expected an authenticated API request');

        return request;
    });

    expect(requests.map((request) => [new URL(request.url).pathname, request.method, request.credentials])).toEqual([
        ['/api/v1/auth/logout', 'POST', 'include'],
        ['/api/v1/auth/logout', 'POST', 'include']
    ]);
}

function cacheAppearance() {
    const previousAppearance = localStorage.getItem('longlink:appearance');
    const appearance = JSON.stringify({ theme: 'dark' });
    localStorage.setItem('longlink:appearance', appearance);
    return { previousAppearance, appearance };
}

it.each([false, true])(
    'keeps account navigation in the SPA and gates administrator actions (%s)',
    async (administrator) => {
        // A real regular user must not receive administrator destinations; both actors retain native link gestures.
        const events = userEvent.setup();
        await withMounted(
            <TestAccountProvider account={{ ...user, administrator }}>
                <SidebarProvider>
                    <ErrorBoundary fallback={<p role="alert">Profile unavailable</p>}>
                        <ProfileMenu />
                    </ErrorBoundary>
                </SidebarProvider>
                <Location />
            </TestAccountProvider>,
            async (output) => {
                const settings = await openSettingsMenu(events, administrator);

                await modifiedSettingsClick(settings, output);

                await checkDocumentation(events);

                const href = administrator ? '/editor/admin/users' : '/editor/user/settings';
                const destination = document.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);

                if (!destination) throw new Error('Missing destination link');
                await act(async () => await events.click(destination));
                expect(output.querySelector('output')?.textContent).toBe(href);
                expect(button('Owner').getAttribute('aria-expanded')).toBe('false');
            }
        );
    }
);

function logoutSession() {
    // Replace only the HTTP transport and terminal document navigation; authentication/logout code stays real.
    const events = userEvent.setup();
    let respond: (response: Response) => void = vi.fn<() => void>();

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        const { promise, resolve } = Promise.withResolvers<Response>();
        respond = resolve;
        return await promise;
    });

    const { previousAppearance, appearance } = cacheAppearance();

    const navigate = vi.spyOn(window.location, 'assign').mockImplementation(() => {
        expect(localStorage.getItem('longlink:appearance')).toBeNull();
    });
    return {
        events,
        transport,
        navigate,
        appearance,
        respond: (response: Response) => respond(response),
        [Symbol.dispose]() {
            transport.mockRestore();
            navigate.mockRestore();

            if (previousAppearance === null) localStorage.removeItem('longlink:appearance');
            else localStorage.setItem('longlink:appearance', previousAppearance);
        }
    };
}

type Logout = ReturnType<typeof logoutSession>;

async function denyLogout({ events, respond, navigate, appearance }: Logout) {
    await act(async () => await events.click(button('Owner')));
    expect(button('Signing out…').getAttribute('aria-disabled')).toBe('true');
    await act(async () => respond(Response.json({ detail: 'Logout denied' }, { status: 403 })));
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('Sign out failed'));
    expect(localStorage.getItem('longlink:appearance')).toBe(appearance);
    expect(navigate).not.toHaveBeenCalled();
}

async function retryLogout({ transport, navigate, appearance, respond }: Logout) {
    await retryTwice();

    expect(transport).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('longlink:appearance')).toBe(appearance);
    expect(navigate).not.toHaveBeenCalled();
    await act(async () => respond(new Response(null, { status: 204 })));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
    expect(localStorage.getItem('longlink:appearance')).toBeNull();

    expectLogoutRequests(transport.mock.calls);
}

it('closes logout urgently, retains the session preference on denial, and retries without duplicate writes', async () => {
    using session = logoutSession();
    const { events, transport, navigate, appearance } = session;
    await withMounted(
        <TestAccountProvider>
            <ErrorBoundary fallback={<p role="alert">Profile unavailable</p>}>
                <SidebarProvider>
                    <ProfileMenu />
                </SidebarProvider>
            </ErrorBoundary>
        </TestAccountProvider>,
        async () => {
            await signOutTwice(events);

            expect(transport).toHaveBeenCalledTimes(1);
            expect(navigate).not.toHaveBeenCalled();
            expect(localStorage.getItem('longlink:appearance')).toBe(appearance);

            await denyLogout(session);
            await retryLogout(session);
        }
    );
});
