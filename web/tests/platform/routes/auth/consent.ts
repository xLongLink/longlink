import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { vi } from 'vitest';

import { user } from '../../render';

export const solution = {
    id: '00000000-0000-4000-8000-000000000004',
    name: 'Invoices',
    organization_id: '00000000-0000-4000-8000-000000000005',
    organization_name: 'Acme'
};

export async function selectSolution(output: HTMLElement) {
    const events = userEvent.setup();
    const organization = output.querySelector('[role="combobox"]');
    if (!organization) throw new Error('Expected organization selection');
    await act(async () => events.click(organization));
    const option = [...document.querySelectorAll('[role="option"]')].find(
        (item) => item.textContent === solution.organization_name
    );
    if (!option) throw new Error('Expected the organization option');
    await act(async () => events.click(option));
    const checkbox = output.querySelector('[role="checkbox"]');
    if (!checkbox) throw new Error('Expected Solution selection');
    await act(async () => events.click(checkbox));
}

export function consent(redirect = 'https://client.example/callback') {
    return Response.json({
        client_name: 'MCP client',
        redirect_uri: redirect,
        solutions: [solution],
        expires_in: 2_592_000
    });
}

export function consentRequests(
    read: () => Promise<Response> | Response,
    decide?: (request: Request) => Promise<Response> | Response
) {
    const requests: Request[] = [];

    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const { pathname } = new URL(request.url);
        requests.push(request);

        if (request.method === 'GET' && pathname === '/api/v1/me') return Response.json(user);

        if (pathname === '/api/v1/mcp/consent') {
            if (request.method === 'GET') return await read();
            if (request.method === 'POST' && decide) return await decide(request);
        }
        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });
    return {
        requests,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}
