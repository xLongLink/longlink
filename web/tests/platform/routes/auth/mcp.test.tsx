// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { Link } from 'react-router';
import { expect, it, vi } from 'vitest';

import { AccountProvider } from '@/platform/account';
import Page from '@/platform/routes/auth/mcp';

import { waitForRender, withMounted } from '../../../render';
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
            await waitForRender(() => expect(transport.requests.at(1)?.url).toContain('/api/v1/mcp/consent'));
            expect(output.querySelector('[name="decision"]')).toBeNull();

            await act(async () => pending.resolve(consent()));
            // Assert
            await waitForRender(() => {
                expect(output.querySelector('button[name="decision"][value="allow"]')?.textContent).toBe(
                    'Allow access'
                );
                expect(output.querySelector('button[name="decision"][value="deny"]')?.textContent).toBe('Deny');
            });
        },
        { path: '/mcp/authorize' }
    );
});

it('discards pending redirects and selections when the authorization request changes', async () => {
    // Arrange
    const next = 'https://second.example/callback';
    const client = new QueryClient();
    const decision = Promise.withResolvers<Response>();
    using navigation = vi.spyOn(window.location, 'assign').mockReturnValue();
    using transport = consentRequests(
        (request) => consent(new URL(request.url).searchParams.get('redirect_uri') ?? undefined),
        () => decision.promise
    );
    await withMounted(
        <AccountProvider>
            <Link to={`?${new URLSearchParams({ redirect_uri: next })}`}>Next request</Link>
            <Page />
        </AccountProvider>,
        async (output) => {
            const allow = () => output.querySelector<HTMLButtonElement>('button[value="allow"]');
            await waitForRender(() => expect(allow()?.disabled).toBe(true));
            await selectSolution(output);
            expect(allow()?.disabled).toBe(false);

            // Act
            await act(async () => allow()?.click());
            await waitForRender(() => expect(transport.requests.at(-1)?.method).toBe('POST'));
            await act(async () => output.querySelector('a')?.click());
            await waitForRender(() => expect(output.textContent).toContain(next));
            await act(async () => decision.resolve(Response.json({ url: 'https://client.example/callback?code=old' })));

            // Assert
            await waitForRender(() => expect(client.isMutating()).toBe(0));
            expect(navigation).not.toHaveBeenCalled();
            expect(allow()?.disabled).toBe(true);
            expect(output.querySelector('[role="checkbox"]')).toBeNull();
        },
        { path: '/mcp/authorize', client }
    );
});

it('withdraws approval when a refresh removes access or invalidates the consent request', async () => {
    // Arrange
    const client = new QueryClient();
    const other = { ...solution, id: crypto.randomUUID(), name: 'Orders' };
    const responses = [consent(), consent(undefined, [other]), new Response(null, { status: 400 })];
    using transport = consentRequests(() => responses.shift() ?? new Response(null, { status: 500 }));
    await withMounted(
        <AccountProvider>
            <Page />
        </AccountProvider>,
        async (output) => {
            const allow = () => output.querySelector<HTMLButtonElement>('button[value="allow"]');
            const refresh = async () => {
                await act(async () => client.invalidateQueries({ queryKey: ['api', '/api/v1/mcp/consent'] }));
            };
            await waitForRender(() => expect(allow()?.disabled).toBe(true));
            await selectSolution(output);
            expect(allow()?.disabled).toBe(false);

            // Act
            await refresh();
            await waitForRender(() => expect(output.textContent).toContain('Orders'));
            expect(allow()?.disabled).toBe(true);
            await refresh();

            // Assert
            await waitForRender(() => expect(output.textContent).toContain('authorization request is invalid'));
            expect(output.querySelector('[name="decision"]')).toBeNull();
            expect(transport.requests.every((request) => request.method === 'GET')).toBe(true);
        },
        { path: '/mcp/authorize', client }
    );
});

it('limits consent to 100 Solutions while allowing the user to replace a selection', async () => {
    // Arrange
    const events = userEvent.setup({ delay: null });
    const solutions = Array.from({ length: 101 }, (_, index) => ({
        ...solution,
        id: crypto.randomUUID(),
        name: `Solution ${index}`
    }));
    using transport = consentRequests(() => consent(undefined, solutions));
    await withMounted(
        <AccountProvider>
            <Page />
        </AccountProvider>,
        async (output) => {
            await waitForRender(() => expect(output.querySelector('[role="combobox"]')).not.toBeNull());
            await selectSolution(output);
            const boxes = [...output.querySelectorAll<HTMLElement>('[role="checkbox"]')];
            const first = boxes.at(0);
            const last = boxes.at(100);
            if (!first || !last) throw new Error('Missing Solution choices');

            // Act
            for (const box of boxes.slice(1, 100)) await act(async () => events.click(box));

            // Assert
            expect(output.querySelectorAll('[aria-checked="true"]')).toHaveLength(100);
            await act(async () => events.click(last));
            expect(last.getAttribute('aria-checked')).toBe('false');
            await act(async () => events.click(first));
            expect(first.getAttribute('aria-checked')).toBe('false');
            await act(async () => events.click(last));
            expect(last.getAttribute('aria-checked')).toBe('true');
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
    await waitForRender(() => expect(output.textContent).toContain('MCP client requests access to LongLink.'));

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
        const decision = Promise.withResolvers<Response>();
        using transport = consentRequests(
            () => consent(authorization.redirect_uri),
            () => decision.promise
        );
        using navigation = vi.spyOn(window.location, 'assign').mockReturnValue();

        await withMounted(
            <AccountProvider>
                <Page />
            </AccountProvider>,
            async (output) => {
                await submitDecision(output, approve, label);
                const form = output.querySelector('form');
                await waitForRender(() => expect(form?.getAttribute('aria-busy')).toBe('true'));
                expect(navigation).not.toHaveBeenCalled();
                await act(async () => decision.resolve(Response.json({ url })));

                // Assert
                await waitForRender(() => expect(form?.getAttribute('aria-busy')).toBe('false'));
                expect(navigation).toHaveBeenCalledExactlyOnceWith(url);
                await expectDecision(transport.requests, approve);
            },
            { path: `/mcp/authorize?${new URLSearchParams(authorization)}` }
        );
    }
);
