// @vitest-environment happy-dom
import { act } from 'react';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';

import Authenticated from '@/platform/layouts/authenticated';
import OrganizationLayout from '@/platform/layouts/organization';
import OrganizationAccess from '@/platform/layouts/organization-access';
import PlatformRoot from '@/platform/root';
import Organization from '@/platform/routes/orgs/organization';

import { withMounted } from '../render';
import { membership, user } from './render';

const base = `/api/v1/organizations/${membership.organization.id}`;

function loadingRequests() {
    const pending = new Map<string, (response: Response) => void>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const { promise, resolve } = Promise.withResolvers<Response>();
        pending.set(new URL(request.url).pathname, resolve);
        return await promise;
    });

    async function respond(path: string, data: unknown) {
        await act(async () => {
            await vi.waitFor(() => expect(pending.has(path)).toBe(true));
            pending.get(path)?.(Response.json(data));
        });
    }
    return {
        respond,
        [Symbol.dispose]() {
            transport.mockRestore();
            localStorage.removeItem('longlink:appearance');
        }
    };
}

type Requests = ReturnType<typeof loadingRequests>;

function expectLoadingTiles(output: HTMLElement) {
    // Assert
    const tiles = output.querySelector('main [role="status"] ul[aria-label="Solutions"]');
    expect(tiles?.querySelector('[data-slot="skeleton"]')).toBeTruthy();
    expect(tiles?.querySelector('a, button')).toBeNull();
}

function expectInitialLoading(output: HTMLElement) {
    expectLoadingTiles(output);
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('[data-slot="avatar"]')).toBeNull();
    expect(output.textContent).not.toContain(user.name);
    expect(output.querySelector('[data-sidebar="header"] [aria-label="Loading organization"]')).not.toBeNull();
    expect(output.querySelector('[aria-label="LongLink home"]')).toBeNull();
}

async function loadAccount(output: HTMLElement, { respond }: Requests) {
    expectInitialLoading(output);
    for (const [path, data] of [
        ['/api/v1/me', user],
        [base, membership],
        [
            `${base}/tags`,
            [{ id: '00000000-0000-4000-8000-000000000003', name: 'Company', kind: 'all', icon: 'app-window' }]
        ]
    ] as const) {
        // Act
        await respond(path, data);

        // Assert
        expectLoadingTiles(output);
        expect(output.querySelectorAll('main')).toHaveLength(1);
        await act(async () => {
            await vi.waitFor(() => {
                expect(output.querySelector('nav [data-slot="skeleton"]') !== null).toBe(path !== `${base}/tags`);
                expect(
                    output.querySelector('[data-sidebar="header"] [aria-label="Loading organization"]') !== null
                ).toBe(path === '/api/v1/me');
            });
        });
        expect(output.querySelector('[aria-label="LongLink home"]')).toBeNull();
    }
}

async function loadApps(output: HTMLElement, { respond }: Requests) {
    // Act
    await respond(`${base}/solutions`, [
        {
            id: '00000000-0000-4000-8000-000000000004',
            name: 'Orders',
            status: 'running',
            deployment_pending: false,
            desired_revision_id: null,
            deployed_version: null
        }
    ]);

    // Assert
    await act(async () => {
        await vi.waitFor(() =>
            expect(output.querySelector('ul[aria-label="Solutions"] a')?.textContent).toContain('Orders')
        );
    });
    expect(output.querySelector('ul[aria-label="Solutions"] a')?.getAttribute('href')).toBe(
        `/orgs/${membership.organization.id}/solutions/00000000-0000-4000-8000-000000000004`
    );
    expect(output.querySelector('main div[role="status"]')).toBeNull();
    expect(output.querySelectorAll('main')).toHaveLength(1);
    expect(output.querySelector('[data-slot="avatar"]')).not.toBeNull();
}

it('keeps the app tile loading shape through account, membership, tags, and apps requests', async () => {
    // Arrange
    using requests = loadingRequests();
    // Act
    await withMounted(
        <Routes>
            <Route element={<PlatformRoot />}>
                <Route element={<Authenticated />}>
                    <Route element={<OrganizationAccess />}>
                        <Route element={<OrganizationLayout />}>
                            <Route path="/orgs/:organization" element={<Organization />} />
                        </Route>
                    </Route>
                </Route>
            </Route>
        </Routes>,
        async (output) => {
            await loadAccount(output, requests);
            await loadApps(output, requests);
        },
        { path: `/orgs/${membership.organization.id}` }
    );
});
