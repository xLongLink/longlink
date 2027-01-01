// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import { consent, consentRequests, selectSolution, solution } from '@web/tests/platform/routes/auth/consent';
import { waitForRender, withMounted } from '@web/tests/render';
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiErrorContext } from '@/lib/errors';
import { AccountProvider } from '@/platform/account';
import Page from '@/platform/routes/auth/mcp';

function decisionSession() {
    const decisions: { request: Request; respond: (response: Response) => void }[] = [];
    const reportError = vi.fn<(error: unknown) => void>();
    const url = 'https://client.example/callback?error=access_denied';
    const transport = consentRequests(
        () => consent(),
        async (request) => {
            const { promise, resolve } = Promise.withResolvers<Response>();
            decisions.push({ request, respond: resolve });
            return await promise;
        }
    );
    const navigation = vi.spyOn(window.location, 'assign').mockReturnValue();
    return {
        decisions,
        reportError,
        url,
        navigation,
        [Symbol.dispose]() {
            navigation.mockRestore();
            transport[Symbol.dispose]();
        }
    };
}

type Session = ReturnType<typeof decisionSession>;

async function decisionForm(output: HTMLElement) {
    await waitForRender(() => expect(output.textContent).toContain('Allow access'));

    const form = output.querySelector('form');
    const fieldset = form?.querySelector('fieldset');
    const allow = output.querySelector<HTMLButtonElement>('button[value="allow"]');
    const deny = output.querySelector<HTMLButtonElement>('button[value="deny"]');

    if (!form || !fieldset || !allow || !deny) throw new Error('Expected consent controls');
    await selectSolution(output);
    return { form, fieldset, allow, deny, output };
}

type Controls = Awaited<ReturnType<typeof decisionForm>>;

async function submitBoth({ allow, deny, form, fieldset }: Controls, { decisions, navigation }: Session) {
    // Activate both decisions before React can disable the fieldset.
    await act(async () => {
        allow.click();
        deny.click();
    });
    await waitForRender(() => expect(decisions).toHaveLength(1));
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(await decisions[0]?.request.clone().json()).toEqual({
        approve: true,
        organization_id: solution.organization_id,
        solution_ids: [solution.id]
    });
    expect(fieldset.disabled).toBe(true);
    expect(navigation).not.toHaveBeenCalled();
}

async function rejectRedirect({ output, form, fieldset }: Controls, { decisions, navigation, reportError }: Session) {
    // An invalid response must not navigate or expose validation details inline.
    const fail = decisions.at(0)?.respond;

    if (!fail) throw new Error('Expected the pending decision');

    await act(async () => fail(Response.json({ url: 42 })));
    await waitForRender(() =>
        expect(output.querySelector('[role="alert"]')?.textContent).toBe(
            'Could not submit the decision. Please try again.'
        )
    );
    expect(reportError).toHaveBeenCalledOnce();
    expect(navigation).not.toHaveBeenCalled();
    expect(form.getAttribute('aria-busy')).toBe('false');
    expect(fieldset.disabled).toBe(false);
}

async function retryDenial({ deny, form, output }: Controls, { decisions }: Session) {
    // Retry with the other decision and clear the previous error while pending.
    await act(async () => deny.click());
    await waitForRender(() => expect(decisions).toHaveLength(2));
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(await decisions[1]?.request.clone().json()).toEqual({
        approve: false,
        organization_id: null,
        solution_ids: []
    });
    expect(output.querySelector('[role="alert"]')).toBeNull();
}

async function confirmDenial({ form }: Controls, { decisions, reportError, navigation, url }: Session) {
    const succeed = decisions.at(1)?.respond;

    if (!succeed) throw new Error('Expected the retry decision');

    await act(async () => succeed(Response.json({ url })));
    await waitForRender(() => expect(form.getAttribute('aria-busy')).toBe('false'));
    expect(navigation).toHaveBeenCalledExactlyOnceWith(url);
    expect(decisions).toHaveLength(2);
    expect(reportError).toHaveBeenCalledOnce();
}

it('prevents duplicate decisions while pending and permits retry after a reported, invalid redirect response', async () => {
    // Arrange
    using session = decisionSession();
    await withMounted(
        <ApiErrorContext value={session.reportError}>
            <AccountProvider>
                <Page />
            </AccountProvider>
        </ApiErrorContext>,
        async (output) => {
            const controls = await decisionForm(output);
            await submitBoth(controls, session);
            await rejectRedirect(controls, session);
            await retryDenial(controls, session);
            await confirmDenial(controls, session);
        },
        { path: '/mcp/authorize' }
    );
});
