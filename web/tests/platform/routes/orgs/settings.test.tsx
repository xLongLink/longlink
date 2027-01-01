// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { membership } from '@web/tests/platform/render';
import { base, members, withOrganizationSettings } from '@web/tests/platform/routes/orgs/settings-fixture';
import { referencedElement, waitForRender } from '@web/tests/render';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

it('keeps the active organization and page when creation is cancelled from the switcher', async () => {
    // Arrange
    await withOrganizationSettings({ access: membership, memberRows: members }, async (output) => {
        const select = output.querySelector<HTMLSelectElement>('select[aria-label="Switch organization"]')!;
        const events = userEvent.setup();

        // Act
        await act(async () => events.selectOptions(select, 'Create organization…'));
        expect(document.querySelector('[role="dialog"] input[name="name"]')).not.toBeNull();
        await act(async () => events.keyboard('{Escape}'));

        // Assert
        await waitForRender(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
        expect(select.value).toBe(membership.organization.id);
        expect(output.querySelector('h2')?.textContent).toBe('Members');
    });
});

it('leaves the current settings when switching to another organization', async () => {
    // Arrange
    const other = { id: '00000000-0000-4000-8000-000000000006', name: 'Other', status: 'running' };
    await withOrganizationSettings({ access: membership, memberRows: members }, async (output, client) => {
        const select = output.querySelector<HTMLSelectElement>('select[aria-label="Switch organization"]')!;
        const events = userEvent.setup();
        await act(async () => {
            client.setQueryData(
                ['api', '/api/v1/me/organizations'],
                [membership, { ...membership, organization: other }]
            );
        });
        await waitForRender(() => expect(select.textContent).toContain('Other'));
        expect(select.value).toBe(membership.organization.id);

        // Act
        await act(async () => events.selectOptions(select, other.id));

        // Assert
        expect(output.querySelector('output[aria-label="Current route"]')?.textContent).toBe(
            `/editor/?organization=${other.id}`
        );
        expect(output.querySelector('h2')?.textContent).not.toBe('Members');
    });
});

it('switches activity panels without changing the page until an option is selected', async () => {
    await withOrganizationSettings({ access: membership, memberRows: members }, async (output) => {
        const activity = (name: string) => output.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
        await act(async () => activity('Organization').click());
        expect(output.querySelector('h2')?.textContent).toBe('Members');
        await act(async () => output.querySelector<HTMLAnchorElement>('a[href$="#general"]')!.click());
        expect(output.querySelector('h2')?.textContent).toBe('General');
        await act(async () => activity('People').click());
        await act(async () => output.querySelector<HTMLAnchorElement>('a[href$="#members"]')!.click());
        expect(output.querySelector('h2')?.textContent).toBe('Members');
        expect(output.querySelector('a[aria-current="page"]')?.textContent).toBe('Members');
    });
});

function selectedGeneral(output: HTMLElement) {
    const disclosure = [...output.querySelectorAll<HTMLButtonElement>('nav button')].find(
        (button) => button.getAttribute('aria-label') === 'Organization'
    );
    const selected = output.querySelector('a[href$="#general"][aria-current="page"]');

    if (!disclosure || !selected) throw new Error('Expected the selected General section');
    expect(output.querySelector('h2')?.textContent).toBe('General');
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(selected.closest('[inert], [hidden]')).toBeNull();
    return disclosure;
}

async function toggleGeneral(disclosure: HTMLButtonElement, events: ReturnType<typeof userEvent.setup>) {
    await act(async () => {
        disclosure.focus();
        await events.keyboard('{Enter}');
    });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    const panel = referencedElement(disclosure.getAttribute('aria-controls'));
    expect(panel === null || panel.hidden).toBe(true);

    await act(async () => events.keyboard(' '));
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
}

async function openRegistries(output: HTMLElement, requests: string[], events: ReturnType<typeof userEvent.setup>) {
    const registries = output.querySelector<HTMLAnchorElement>('nav a[href$="#private-registries"]');

    if (!registries) throw new Error('Expected the private registries link');
    expect(registries.hash).toBe('#private-registries');
    expect(requests).toEqual([]);
    await act(async () => {
        registries.focus();
        await events.keyboard('{Enter}');
    });
    await vi.waitFor(() => expect(output.querySelector('h2')?.textContent).toBe('Private registries'));
    expect(requests).toEqual([`${base}/registries`]);
    expect(output.querySelector('output[aria-label="Current route"]')?.textContent).toBe(
        `/editor/orgs/${membership.organization.id}/settings?source=directory#private-registries`
    );
    expect(output.querySelector('nav a[aria-current="page"]')?.textContent).toBe('Private registries');
}

it('falls back to General and loads the destination only after keyboard navigation', async () => {
    const requests: string[] = [];
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        requests.push(path);

        if (path === `${base}/registries`) return Response.json([]);
        throw new Error(`Unexpected request: ${path}`);
    });

    try {
        await withOrganizationSettings(
            { access: membership, memberRows: members, fragment: 'unknown', search: '?source=directory' },
            async (output) => {
                const events = userEvent.setup();
                await toggleGeneral(selectedGeneral(output), events);
                await openRegistries(output, requests, events);
            }
        );
    } finally {
        transport.mockRestore();
    }
});
