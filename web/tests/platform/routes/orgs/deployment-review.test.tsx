// @vitest-environment happy-dom
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

import { apiQueryOptions } from '@/lib/react-query';
import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';

import { withMounted } from '../../../render';
import { button, candidate, solutionId, withReview } from './deployment-fixture';

const path = '/api/v1/organizations/organization/solutions';

function observeRefresh() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const { promise: refresh, resolve } = Promise.withResolvers<Response>();
    const finishRefresh = () => resolve(Response.json([{ id: solutionId }]));
    client.setQueryData(['api', path], []);
    const options = apiQueryOptions(path, z.array(z.unknown()));
    const observer = new QueryObserver(client, { ...options, refetchOnMount: false });
    const unsubscribe = observer.subscribe(vi.fn<() => void>());
    const deploy = vi.fn(() => new Response(null, { status: 204 }));
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (resource, init) => {
        const request = resource instanceof Request ? resource : new Request(resource, init);
        if (request.method === 'GET' && new URL(request.url).pathname === path) return await refresh;
        if (new URL(request.url).pathname !== `/api/v1/solutions/${solutionId}/update`) {
            throw new Error(`Unexpected request ${request.method} ${request.url}`);
        }
        return request.method === 'POST' ? deploy() : Response.json(candidate);
    });
    return {
        client,
        observer,
        deploy,
        finishRefresh,
        [Symbol.dispose]() {
            finishRefresh();
            unsubscribe();
            transport.mockRestore();
        }
    };
}

async function submitTwice() {
    await act(async () => vi.waitFor(() => button('Update solution')));

    // Act
    const form = document.querySelector('form');
    if (!form) throw new Error('Expected deployment form');
    await act(async () => {
        form.requestSubmit();
        form.requestSubmit();
    });
}

it('waits for the organization solution refresh before closing and suppresses duplicate deployment', async () => {
    // Arrange
    using refresh = observeRefresh();
    const { client, observer, deploy, finishRefresh } = refresh;
    const onClose = vi.fn<() => void>();
    await withMounted(
        <DeploymentReview
            item={{ id: solutionId, name: 'Sample' }}
            onSaved={async () => {
                await client.invalidateQueries({ queryKey: ['api', path], exact: true });
            }}
            onClose={onClose}
        />,
        async () => {
            await submitTwice();
            // Assert
            await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(true));
            expect(deploy).toHaveBeenCalledOnce();
            expect(onClose).not.toHaveBeenCalled();
            expect(button('Update solution').disabled).toBe(true);

            // Act
            await act(async () => finishRefresh());

            // Assert
            await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
            expect(client.getQueryData(['api', path])).toEqual([{ id: solutionId }]);
        },
        { client }
    );
});

function checkFailedInspection() {
    // Assert
    expect([...document.querySelectorAll('[role="status"]')].map((item) => item.textContent)).toContain(
        'Could not check for updates.'
    );
    expect(button('Retry').getAttribute('aria-disabled')).toBeNull();
    expect([...document.querySelectorAll('button')].map((item) => item.textContent)).not.toContain('Update solution');
}

async function retryInspection() {
    // Act
    await act(async () => button('Retry').click());
    await act(async () => vi.waitFor(() => button('Update solution')));

    // Assert
    expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
    expect(document.body.textContent).not.toContain('Could not check for updates.');
}

async function deployRevision() {
    // Act
    await act(async () => vi.waitFor(() => expect(button('Update solution').disabled).toBe(false)));
    await act(async () => button('Update solution').click());
}

it('retries a failed inspection and deploys the recovered reviewed revision', async () => {
    // Arrange
    const recoveredRevisionId = '00000000-0000-4000-8000-000000000003';
    const recoveredCandidate = { ...candidate, revision_id: recoveredRevisionId };

    const inspect = vi
        .fn<() => Response>()
        .mockImplementationOnce(() => Response.json({ detail: 'Image inspection unavailable' }, { status: 503 }))
        .mockImplementation(() => Response.json(recoveredCandidate));

    const onClose = vi.fn<() => void>();
    await withReview(
        inspect,
        async (submissions) => {
            checkFailedInspection();
            expect(inspect).toHaveBeenCalledTimes(1);
            expect(submissions).toEqual([]);
            expect(onClose).not.toHaveBeenCalled();

            await retryInspection();
            expect(inspect).toHaveBeenCalledTimes(2);
            expect(submissions).toEqual([]);
            expect(onClose).not.toHaveBeenCalled();

            await deployRevision();
            // Assert
            await vi.waitFor(() => {
                expect(submissions).toEqual([
                    {
                        path: `/api/v1/solutions/${solutionId}/update`,
                        body: {
                            envs: {},
                            expected_image: recoveredCandidate.metadata.image,
                            expected_revision_id: recoveredRevisionId
                        }
                    }
                ]);
                expect(onClose).toHaveBeenCalledTimes(1);
            });
        },
        { onClose }
    );
});
