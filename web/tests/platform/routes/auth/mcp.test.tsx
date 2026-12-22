// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { AccountProvider } from '@/platform/account';
import Page from '@/platform/routes/auth/mcp';

import { withMounted } from '../../../render';
import { consent, consentRequests, selectSolution, solution } from './consent';

it('withholds approval actions until the server has validated the consent request', async () => {
    // Arrange
    const pending = Promise.withResolvers<Response>();
    using transport = consentRequests(async () => pending.promise);
    await withMounted(
        <AccountProvider>
            <Page />
        </AccountProvider>,
        async (output) => {
            await act(async () => {
                await vi.waitFor(() => expect(transport.requests.at(1)?.url).toContain('/api/v1/mcp/consent'));
            });
            expect(output.querySelector('[name="decision"]')).toBeNull();

            await act(async () => pending.resolve(consent()));
            // Assert
            await vi.waitFor(() => {
                expect(output.querySelector('button[name="decision"][value="allow"]')?.textContent).toBe(
                    'Allow access'
                );
                expect(output.querySelector('button[name="decision"][value="deny"]')?.textContent).toBe('Deny');
            });
        },
        { path: '/mcp/authorize' }
    );
});

const authorization = {
    client_id: '00000000-0000-4000-8000-000000000003',
    redirect_uri: 'https://client.example/callback?source=mcp&session=one%2Btwo',
    response_type: 'code',
    resource: 'http://localhost/api/v1/mcp',
    scope: 'mcp',
    state: 'session +/&?=#% value',
    code_challenge: 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
    code_challenge_method: 'S256'
};

async function submitDecision(output: HTMLElement, approve: boolean, label: string) {
    await act(async () => {
        await vi.waitFor(() => expect(output.textContent).toContain('MCP client requests access to LongLink.'));
    });

    if (approve) {
        expect(output.querySelector<HTMLButtonElement>('button[value="allow"]')?.disabled).toBe(true);
        await selectSolution(output);
    }
    const button = [...output.querySelectorAll('button')].find((candidate) => candidate.textContent === label);

    if (!button) throw new Error(`Expected the ${label} button`);

    // Act
    await act(async () => button.click());
}

async function expectDecision(requests: Request[], approve: boolean) {
    expect(requests.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
        'GET /api/v1/me',
        'GET /api/v1/mcp/consent',
        'POST /api/v1/mcp/consent'
    ]);
    const consentRequest = requests.at(1);

    if (!consentRequest) throw new Error('Expected the consent request');

    expect(Object.fromEntries(new URL(consentRequest.url).searchParams)).toEqual(authorization);

    const decisionRequest = requests.at(2);

    if (!decisionRequest) throw new Error('Expected the decision request');

    expect(new URL(decisionRequest.url).search).toBe('');
    expect(await decisionRequest.clone().json()).toEqual({
        ...authorization,
        approve,
        organization_id: approve ? solution.organization_id : null,
        solution_ids: approve ? [solution.id] : []
    });
}

it.each([
    ['Allow access', true, 'https://client.example/callback?code=approved&state=returned'],
    ['Deny', false, 'https://client.example/callback?error=access_denied&state=returned']
] as const)(
    'submits %s with the authorization parameters and follows the server redirect',
    async (label, approve, url) => {
        // Arrange
        using transport = consentRequests(
            () => consent(authorization.redirect_uri),
            () => Response.json({ url })
        );
        const navigation = vi.spyOn(window.location, 'assign').mockReturnValue();

        try {
            await withMounted(
                <AccountProvider>
                    <Page />
                </AccountProvider>,
                async (output) => {
                    await submitDecision(output, approve, label);
                    // Assert
                    await vi.waitFor(() => expect(navigation).toHaveBeenCalledExactlyOnceWith(url));
                    await expectDecision(transport.requests, approve);
                },
                { path: `/mcp/authorize?${new URLSearchParams(authorization)}` }
            );
        } finally {
            navigation.mockRestore();
        }
    }
);
