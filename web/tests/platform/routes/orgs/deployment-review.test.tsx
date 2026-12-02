// @vitest-environment happy-dom
import { z } from 'zod';
import { act, useState } from 'react';
import { withMounted } from '../../../render';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

const solutionId = '00000000-0000-4000-8000-000000000002';

const revisionId = '00000000-0000-4000-8000-000000000001';

const candidate = {
    current_image: `ghcr.io/owner/sample@sha256:${'a'.repeat(64)}`,
    revision_id: revisionId,
    configured_envs: [],
    metadata: { image: `ghcr.io/owner/sample@sha256:${'b'.repeat(64)}`, environments: [] }
};

const secretCandidate = {
    ...candidate,
    configured_envs: ['REQUIRED_SECRET', 'OPTIONAL_SECRET'],
    metadata: {
        ...candidate.metadata,
        environments: [
            { name: 'REQUIRED_SECRET', required: true },
            { name: 'NEW_SECRET', required: true },
            { name: 'OPTIONAL_SECRET', required: false }
        ]
    }
};

describe('DeploymentReview', () => {
    it('waits for the organization solution refresh before closing and suppresses duplicate deployment', async () => {
        // Arrange
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
        const path = '/api/v1/organizations/organization/solutions';
        const onClose = vi.fn();
        let finishRefresh: () => void = () => undefined;
        const refresh = new Promise<Response>((resolve) => {
            finishRefresh = () => resolve(Response.json([{ id: solutionId }]));
        });
        client.setQueryData(['api', path], []);
        const observer = new QueryObserver(client, {
            ...apiQueryOptions(path, z.array(z.unknown())),
            refetchOnMount: false
        });
        const unsubscribe = observer.subscribe(() => undefined);
        const deploy = vi.fn(() => new Response(null, { status: 204 }));
        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const request = input instanceof Request ? input : new Request(input, init);
            if (request.method === 'GET' && new URL(request.url).pathname === path) return await refresh;
            if (new URL(request.url).pathname !== `/api/v1/solutions/${solutionId}/update`) {
                throw new Error(`Unexpected request ${request.method} ${request.url}`);
            }
            return request.method === 'POST' ? deploy() : Response.json(candidate);
        });

        try {
            await withMounted(
                <QueryClientProvider client={client}>
                    <DeploymentReview
                        item={{ id: solutionId, name: 'Sample' }}
                        organizationId="organization"
                        onClose={onClose}
                    />
                </QueryClientProvider>,
                async () => {
                    await act(async () => vi.waitFor(() => button('Next')));

                    // Act
                    await act(async () => button('Next').click());
                    await act(async () => button('Next').click());
                    const form = document.querySelector('form');
                    if (!form) throw new Error('Expected deployment form');
                    await act(async () => {
                        form.requestSubmit();
                        form.requestSubmit();
                    });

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
                }
            );
        } finally {
            finishRefresh();
            unsubscribe();
            client.clear();
            transport.mockRestore();
        }
    });

    it('retries a failed inspection and deploys the recovered reviewed revision', async () => {
        // Arrange
        const recoveredRevisionId = '00000000-0000-4000-8000-000000000003';
        const recoveredCandidate = { ...candidate, revision_id: recoveredRevisionId };

        const inspect = vi
            .fn<() => Response>()
            .mockImplementationOnce(() => Response.json({ detail: 'Image inspection unavailable' }, { status: 503 }))
            .mockImplementation(() => Response.json(recoveredCandidate));

        const onClose = vi.fn();
        await withReview(
            inspect,
            async (submissions) => {
                // Assert
                expect([...document.querySelectorAll('[role="status"]')].map((item) => item.textContent)).toContain(
                    'Could not check for updates.'
                );
                expect(button('Retry').getAttribute('aria-disabled')).toBeNull();
                expect([...document.querySelectorAll('button')].map((item) => item.textContent)).not.toContain('Next');
                expect([...document.querySelectorAll('button')].map((item) => item.textContent)).not.toContain(
                    'Update solution'
                );
                expect(inspect).toHaveBeenCalledTimes(1);
                expect(submissions).toEqual([]);
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => button('Retry').click());
                await act(async () => vi.waitFor(() => button('Next')));

                // Assert
                expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
                expect(document.body.textContent).not.toContain('Could not check for updates.');
                expect(inspect).toHaveBeenCalledTimes(2);
                expect(submissions).toEqual([]);
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => button('Next').click());
                expect(submissions).toEqual([]);
                expect(document.body.textContent).toContain('No required environments.');
                await act(async () => button('Next').click());
                expect(submissions).toEqual([]);
                expect(document.body.textContent).toContain('No optional environments.');
                await act(async () => vi.waitFor(() => expect(button('Update solution').disabled).toBe(false)));
                await act(async () => button('Update solution').click());

                // Assert
                await vi.waitFor(() => {
                    expect(submissions).toEqual([
                        {
                            path: `/api/v1/solutions/${solutionId}/update`,
                            body: { envs: {}, expected_revision_id: recoveredRevisionId }
                        }
                    ]);
                    expect(onClose).toHaveBeenCalledTimes(1);
                });
            },
            onClose
        );
    });

    it('validates required secrets, preserves drafts across steps, and submits only on the final step', async () => {
        // Arrange
        await withReview(
            () => Response.json(secretCandidate),
            async (submissions) => {
                const user = userEvent.setup();

                // Act
                await act(async () => user.click(button('Next')));
                expect(input('REQUIRED_SECRET').value).toBe('');
                expect(document.body.textContent).not.toContain('OPTIONAL_SECRET');
                await act(async () => button('Next').click());
                expect(document.activeElement).toBe(input('NEW_SECRET'));
                expect(submissions).toEqual([]);
                await act(async () => user.type(input('NEW_SECRET'), '   '));
                await act(async () => user.click(input('NEW_SECRET')));
                await act(async () => user.keyboard('{Enter}'));
                expect(submissions).toEqual([]);
                const form = input('NEW_SECRET').form;

                if (!form) throw new Error('Expected the deployment form');

                await act(async () => form.requestSubmit());
                expect(input('NEW_SECRET').getAttribute('aria-invalid')).toBe('true');
                expect(document.activeElement).toBe(input('NEW_SECRET'));
                expect(document.body.textContent).toContain('Please complete this field.');
                expect(submissions).toEqual([]);
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), 'new-fixture-value'));
                await act(async () => user.keyboard('{Enter}'));
                expect(submissions).toEqual([]);
                await act(async () => {
                    form.requestSubmit();
                    form.requestSubmit();
                });
                expect(document.body.textContent).not.toContain('REQUIRED_SECRET');
                expect(submissions).toEqual([]);
                await act(async () => user.type(input('OPTIONAL_SECRET'), 'replacement-fixture-value'));
                await act(async () => user.click(label('Remove OPTIONAL_SECRET')));
                await act(async () => user.click(button('Back')));
                expect(input('NEW_SECRET').value).toBe('new-fixture-value');
                expect(input('REQUIRED_SECRET').value).toBe('');
                await act(async () => user.click(button('Back')));
                expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
                await act(async () => user.click(button('Next')));
                expect(input('NEW_SECRET').value).toBe('new-fixture-value');
                await act(async () => user.click(button('Next')));
                expect(input('OPTIONAL_SECRET').value).toBe('replacement-fixture-value');
                expect(input('OPTIONAL_SECRET').disabled).toBe(true);
                expect(submissions).toEqual([]);
                await act(async () => button('Update solution').click());

                // Assert
                await vi.waitFor(() =>
                    expect(submissions).toEqual([
                        {
                            path: `/api/v1/solutions/${solutionId}/update`,
                            body: {
                                envs: { NEW_SECRET: 'new-fixture-value', OPTIONAL_SECRET: null },
                                expected_revision_id: revisionId
                            }
                        }
                    ])
                );
            }
        );
    });

    it('retains drafts after a failed update and validates edits before retrying the reviewed revision', async () => {
        // Arrange
        const inspect = vi.fn(() => Response.json(secretCandidate));
        const deploy = vi
            .fn<() => Response>()
            .mockImplementationOnce(() => Response.json({ detail: 'Try again' }, { status: 409 }))
            .mockImplementation(() => new Response(null, { status: 204 }));
        const onClose = vi.fn();

        await withReview(
            inspect,
            async (submissions) => {
                const user = userEvent.setup();

                // Act
                await act(async () => user.click(button('Next')));
                await act(async () => user.type(input('NEW_SECRET'), 'first-value'));
                await act(async () => user.click(button('Next')));
                await act(async () => user.type(input('OPTIONAL_SECRET'), 'optional-value'));
                await act(async () => user.click(button('Update solution')));

                // Assert
                await vi.waitFor(() =>
                    expect(document.body.textContent).toContain('Could not update the Solution. Please try again.')
                );
                expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => user.click(button('Back')));
                expect(input('NEW_SECRET').value).toBe('first-value');
                expect(input('REQUIRED_SECRET').value).toBe('');
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), '   '));
                await act(async () => user.click(button('Next')));

                // Assert
                expect(document.activeElement).toBe(input('NEW_SECRET'));
                expect(input('NEW_SECRET').getAttribute('aria-invalid')).toBe('true');
                expect(submissions).toHaveLength(1);

                // Act
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), 'retry-value'));
                await act(async () => user.click(button('Next')));
                expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
                await act(async () => user.click(button('Update solution')));

                // Assert
                await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
                expect(submissions).toEqual([
                    {
                        path: `/api/v1/solutions/${solutionId}/update`,
                        body: {
                            envs: { NEW_SECRET: 'first-value', OPTIONAL_SECRET: 'optional-value' },
                            expected_revision_id: revisionId
                        }
                    },
                    {
                        path: `/api/v1/solutions/${solutionId}/update`,
                        body: {
                            envs: { NEW_SECRET: 'retry-value', OPTIONAL_SECRET: 'optional-value' },
                            expected_revision_id: revisionId
                        }
                    }
                ]);
                expect(inspect).toHaveBeenCalledOnce();
            },
            onClose,
            deploy
        );
    });

    it('retains an edit when removal is toggled off and deploys an explicit empty environment-only change', async () => {
        // Arrange
        await withReview(
            () =>
                Response.json({
                    ...secretCandidate,
                    current_image: secretCandidate.metadata.image,
                    configured_envs: [...secretCandidate.configured_envs, 'NEW_SECRET']
                }),
            async (submissions) => {
                const user = userEvent.setup();
                await act(async () => button('Next').click());
                await act(async () => button('Next').click());
                expect(button('Update solution').disabled).toBe(true);

                // Act
                await act(async () => user.type(input('OPTIONAL_SECRET'), 'replacement-fixture-value'));
                await act(async () => user.click(label('Remove OPTIONAL_SECRET')));
                await act(async () => user.click(label('Remove OPTIONAL_SECRET')));
                expect(input('OPTIONAL_SECRET').value).toBe('replacement-fixture-value');
                await act(async () => user.clear(input('OPTIONAL_SECRET')));
                expect(button('Update solution').disabled).toBe(false);
                await act(async () => button('Update solution').click());

                // Assert
                await vi.waitFor(() =>
                    expect(submissions).toEqual([
                        {
                            path: `/api/v1/solutions/${solutionId}/update`,
                            body: { envs: { OPTIONAL_SECRET: '' }, expected_revision_id: revisionId }
                        }
                    ])
                );
            }
        );
    });

    /** Mounts the dialog with shared UI providers and an isolated HTTP boundary. */
    async function withReview(
        inspect: () => Response,
        check: (submissions: { path: string; body: unknown }[]) => Promise<void>,
        onClose: () => void = () => {},
        deploy: () => Response = () => new Response(null, { status: 204 })
    ) {
        const submissions: { path: string; body: unknown }[] = [];
        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const request = input instanceof Request ? input : new Request(input, init);
            const path = new URL(request.url).pathname;

            if (path !== `/api/v1/solutions/${solutionId}/update`)
                throw new Error(`Unexpected request ${request.method} ${path}`);

            if (request.method === 'POST') {
                submissions.push({ path, body: await request.json() });

                return deploy();
            }

            return inspect();
        });
        try {
            await withMounted(<ReviewHost onClose={onClose} />, async () => {
                await act(async () =>
                    vi.waitFor(() => expect(document.body.textContent).not.toContain('Checking for updates…'))
                );
                await check(submissions);
            });
        } finally {
            transport.mockRestore();
        }
    }

    /** Finds a secret input through its visible label. */
    function input(label: string): HTMLInputElement {
        const found = [...document.querySelectorAll('label')].find((item) => item.textContent?.startsWith(label));
        const control = found?.htmlFor ? document.getElementById(found.htmlFor) : found?.querySelector('input');

        if (!(control instanceof HTMLInputElement)) throw new Error(`Input not found: ${label}`);

        return control;
    }

    /** Finds the removal label without depending on its underlying checkbox element. */
    function label(text: string) {
        const found = [...document.querySelectorAll('label')].find((item) => item.textContent?.startsWith(text));

        if (!found) throw new Error(`Label not found: ${text}`);

        return found;
    }

    /** Find the named native action without replacing UI components. */
    function button(label: string) {
        const found = [...document.querySelectorAll('button')].find((item) => item.textContent === label);

        if (!found) throw new Error(`Button not found: ${label}`);

        return found;
    }
});

function ReviewHost({ onClose }: { onClose: () => void }) {
    const [open, setOpen] = useState(true);

    return open ? (
        <DeploymentReview
            item={{ id: solutionId, name: 'Sample' }}
            organizationId="organization"
            onClose={() => {
                onClose();
                setOpen(false);
            }}
        />
    ) : null;
}
