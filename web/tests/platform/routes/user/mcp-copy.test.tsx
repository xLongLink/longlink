// @vitest-environment happy-dom
// @vitest-environment-options {"url":"http://localhost"}
import userEvent from '@testing-library/user-event';
import { act, Suspense } from 'react';
import { expect, it, vi } from 'vitest';

import { ApiProvider } from '@/components/api';
import Connections from '@/platform/routes/user/connections';

import { withMounted } from '../../../render';

const mcpResource = 'https://platform.example/api/v1/mcp';

function copySession() {
    const events = userEvent.setup();
    const { promise: failed, reject: failCopy }: PromiseWithResolvers<void> = Promise.withResolvers();
    const { promise: copied, resolve: finishCopy }: PromiseWithResolvers<void> = Promise.withResolvers();
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockReturnValueOnce(failed).mockReturnValue(copied);
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        const path = new URL(request.url).pathname;
        if (path === '/.well-known/oauth-protected-resource/api/v1/mcp') {
            return Response.json({
                resource: mcpResource,
                scopes_supported: ['mcp'],
                authorization_servers: ['https://platform.example']
            });
        }
        if (path === '/api/v1/mcp/tokens' || path === '/api/v1/mcp/solutions') return Response.json([]);
        throw new Error(`Unexpected request: ${path}`);
    });
    return {
        events,
        clipboard,
        failCopy,
        finishCopy,
        [Symbol.dispose]() {
            finishCopy();
            clipboard.mockRestore();
            transport.mockRestore();
        }
    };
}

type Session = ReturnType<typeof copySession>;

async function copyTwice(output: HTMLElement, { clipboard }: Session) {
    await vi.waitFor(() => expect(output.textContent).toContain('Copy MCP server URL'));

    const copy = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Copy MCP server URL'
    );

    if (!copy) throw new Error('Missing MCP copy action');

    // Act
    await act(async () => {
        copy.click();
        expect(clipboard).toHaveBeenCalledExactlyOnceWith(mcpResource);
        copy.click();
    });

    // Assert
    expect(clipboard).toHaveBeenCalledExactlyOnceWith(mcpResource);
    expect(copy.disabled).toBe(true);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[data-sonner-toast]')).toBeNull();
    return copy;
}

async function failClipboard(copy: HTMLButtonElement, { failCopy }: Session) {
    // Act
    await act(async () =>
        failCopy(new Error('Clipboard unavailable; upstream=https://internal.example/private?token=transport-secret'))
    );

    // Assert
    await vi.waitFor(() => {
        expect(copy.disabled).toBe(false);
        expect(copy.getAttribute('aria-busy')).toBeNull();
        expect(document.querySelector('[data-sonner-toast]')?.textContent).toBe(
            'The request could not be completed. Please try again.'
        );
    });
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1);
}

async function retryClipboard(copy: HTMLButtonElement, { clipboard, events, finishCopy }: Session) {
    // Act
    await act(async () => events.click(copy));

    // Assert
    expect(clipboard).toHaveBeenCalledTimes(2);
    expect(clipboard).toHaveBeenLastCalledWith(mcpResource);
    expect(copy.disabled).toBe(true);
    expect(document.querySelector('[data-sonner-toaster]')?.textContent).not.toContain('Copied');

    // Act
    await act(async () => finishCopy());

    // Assert
    await vi.waitFor(() => {
        expect(document.querySelector('[data-sonner-toaster]')?.textContent).toContain('Copied');
        expect(copy.disabled).toBe(false);
    });
    expect(document.querySelectorAll('[data-sonner-toaster]')).toHaveLength(1);
}

it('blocks duplicate account MCP copies, reports failure, and permits a successful retry', async () => {
    // Arrange
    using session = copySession();
    await withMounted(
        <ApiProvider platformSession>
            <Suspense fallback={<p>Loading connections</p>}>
                <Connections />
            </Suspense>
        </ApiProvider>,
        async (output) => {
            const copy = await copyTwice(output, session);
            await failClipboard(copy, session);
            await retryClipboard(copy, session);
        }
    );
});
