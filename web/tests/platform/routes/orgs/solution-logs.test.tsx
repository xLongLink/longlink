// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import { SolutionLogsDialog } from '@/platform/routes/orgs/dialogs/solution-logs';

import { withMounted } from '../../../render';
import { solution } from './solution-fixture';

/** Mounts each logs attempt using the same visibility ownership as Solution settings. */
function Logs() {
    const [open, setOpen] = useState(true);

    return open ? (
        <SolutionLogsDialog solutionId={solution.id} onClose={() => setOpen(false)} />
    ) : (
        <button type="button" onClick={() => setOpen(true)}>
            Open logs
        </button>
    );
}

function logTransport() {
    const events = userEvent.setup();
    let requests = 0;
    const { promise: refresh, resolve: finishRefresh } = Promise.withResolvers<Response>();
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);

        if (request.method !== 'GET' || new URL(request.url).pathname !== `/api/v1/solutions/${solution.id}/logs`) {
            throw new Error(`Unexpected request: ${request.method} ${request.url}`);
        }

        requests += 1;
        if (requests === 1) return Response.json(['Deployment started']);
        if (requests === 2) return refresh;
        return Response.json(['Deployment recovered']);
    });
    return {
        events,
        finishRefresh,
        get requests() {
            return requests;
        },
        [Symbol.dispose]() {
            finishRefresh(Response.json([]));
            transport.mockRestore();
        }
    };
}

type LogsSession = ReturnType<typeof logTransport>;

async function refreshLogs(session: LogsSession) {
    await vi.waitFor(() =>
        expect(document.querySelector('[aria-label="Deployment logs"]')?.textContent).toContain('Deployment started')
    );
    const button = [...document.querySelectorAll('button')].find((element) => element.textContent === 'Refresh logs');

    if (!button) throw new Error('Missing logs refresh');

    // Activate twice before React publishes pending feedback.
    await act(async () => {
        button.click();
        button.click();
    });
    await vi.waitFor(() => {
        expect(session.requests).toBe(2);
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-busy')).toBe('true');
    });
    return button;
}

async function retryRefresh(button: HTMLButtonElement, session: LogsSession) {
    const { events, finishRefresh } = session;
    await act(async () => finishRefresh(Response.json({ detail: 'Logs unavailable' }, { status: 503 })));
    await vi.waitFor(() => {
        expect(button.disabled).toBe(false);
        expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Logs unavailable');
    });
    expect(document.querySelector('[aria-label="Deployment logs"]')?.textContent).toContain('Deployment started');
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);

    await act(async () => events.click(button));
    await vi.waitFor(() =>
        expect(document.querySelector('[aria-label="Deployment logs"]')?.textContent).toContain('Deployment recovered')
    );
    expect(session.requests).toBe(3);
}

async function reopenLogs({ events }: LogsSession) {
    const close = [...document.querySelectorAll('button')].find((element) => element.textContent === 'Close');

    if (!close) throw new Error('Missing logs close');
    await act(async () => events.click(close));
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    const reopen = [...document.querySelectorAll('button')].find((element) => element.textContent === 'Open logs');

    if (!reopen) throw new Error('Missing logs opener');
    await act(async () => events.click(reopen));
    await vi.waitFor(() =>
        expect(document.querySelector('[aria-label="Deployment logs"]')?.textContent).toContain('Deployment recovered')
    );
}

it('joins repeated log refreshes, retains logs after failure, and recovers before reopening', async () => {
    using session = logTransport();
    await withMounted(
        <ApiProvider platformSession>
            <Logs />
        </ApiProvider>,
        async () => {
            const button = await refreshLogs(session);
            await retryRefresh(button, session);
            await reopenLogs(session);
        }
    );
});
