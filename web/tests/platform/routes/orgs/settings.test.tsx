// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { referencedElement } from '../../../render';
import { membership } from '../../render';
import { base, members, withOrganizationSettings } from './settings-fixture';

async function selectSection(trigger: HTMLButtonElement, label: string) {
    await act(async () => trigger.click());

    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (candidate) => candidate.textContent === label
    );

    if (!item) throw new Error('Expected the settings menu item');

    await act(async () => item.click());
}

it('opens organization settings sections from the toolbar menu on the first selection', async () => {
    await withOrganizationSettings({ access: membership, memberRows: members }, async (output) => {
        const trigger = output.querySelector<HTMLButtonElement>('button[aria-label="Settings"]');

        if (!trigger) throw new Error('Expected the organization settings menu');

        await selectSection(trigger, 'Organization');
        expect(output.querySelector('h2')?.textContent).toBe('General');
        expect(
            output.querySelector('nav[aria-label="Settings sections"] a[aria-current="page"]')?.getAttribute('href')
        ).toBe('#general');

        await selectSection(trigger, 'People');
        expect(output.querySelector('h2')?.textContent).toBe('Members');
        expect(
            output.querySelector('nav[aria-label="Settings sections"] a[aria-current="page"]')?.getAttribute('href')
        ).toBe('#members');
    });
});

function selectedGeneral(output: HTMLElement) {
    const disclosure = [...output.querySelectorAll<HTMLButtonElement>('nav button')].find(
        (button) => button.textContent === 'Organization'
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
    expect(registries.getAttribute('href')).toBe('#private-registries');
    expect(requests).toEqual([]);
    await act(async () => {
        registries.focus();
        await events.keyboard('{Enter}');
    });
    await vi.waitFor(() => expect(output.querySelector('h2')?.textContent).toBe('Private registries'));
    expect(requests).toEqual([`${base}/registries`]);
    expect(output.querySelector('output[aria-label="Current route"]')?.textContent).toBe(
        `/orgs/${membership.organization.id}/settings?source=directory#private-registries`
    );
    expect([...output.querySelectorAll('nav[aria-label="Settings sections"] a[aria-current="page"]')]).toEqual([
        registries
    ]);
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
