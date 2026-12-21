// @vitest-environment happy-dom
import { z } from 'zod';
import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { withMounted } from '../../../render';
import { describe, expect, it, vi } from 'vitest';
import { apiQueryOptions } from '@/lib/react-query';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';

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
        const onClose = vi.fn<() => void>();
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

        try {
            await withMounted(
                <DeploymentReview
                    item={{ id: solutionId, name: 'Sample' }}
                    onSaved={async () => {
                        await client.invalidateQueries({ queryKey: ['api', path], exact: true });
                    }}
                    onClose={onClose}
                />,
                async () => {
                    await act(async () => vi.waitFor(() => button('Update solution')));

                    // Act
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
                },
                { client }
            );
        } finally {
            finishRefresh();
            unsubscribe();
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

        const onClose = vi.fn<() => void>();
        await withReview(
            inspect,
            async (submissions) => {
                // Assert
                expect([...document.querySelectorAll('[role="status"]')].map((item) => item.textContent)).toContain(
                    'Could not check for updates.'
                );
                expect(button('Retry').getAttribute('aria-disabled')).toBeNull();
                expect([...document.querySelectorAll('button')].map((item) => item.textContent)).not.toContain(
                    'Update solution'
                );
                expect(inspect).toHaveBeenCalledTimes(1);
                expect(submissions).toEqual([]);
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => button('Retry').click());
                await act(async () => vi.waitFor(() => button('Update solution')));

                // Assert
                expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
                expect(document.body.textContent).not.toContain('Could not check for updates.');
                expect(inspect).toHaveBeenCalledTimes(2);
                expect(submissions).toEqual([]);
                expect(onClose).not.toHaveBeenCalled();

                // Act
                await act(async () => vi.waitFor(() => expect(button('Update solution').disabled).toBe(false)));
                await act(async () => button('Update solution').click());

                // Assert
                await vi.waitFor(() => {
                    expect(submissions).toEqual([
                        {
                            path: `/api/v1/solutions/${solutionId}/update`,
                            body: {
                                envs: {},
                                expected_image: candidate.metadata.image,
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

    it('shows versions and all secrets together, validates required edits, and submits only on confirmation', async () => {
        // Arrange
        await withReview(
            () => Response.json(secretCandidate),
            async (submissions) => {
                const user = userEvent.setup();

                // Assert
                expect(document.body.textContent).toContain('sha256:aaaaaaaaaaaa');
                expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
                expect(input('REQUIRED_SECRET').value).toBe('');
                expect(input('REQUIRED_SECRET').type).toBe('password');
                expect(input('OPTIONAL_SECRET').value).toBe('');
                expect(button('Update solution').disabled).toBe(true);
                expect(submissions).toEqual([]);

                // Act
                await act(async () => user.type(input('NEW_SECRET'), '   '));
                const { form } = input('NEW_SECRET');

                if (!form) throw new Error('Expected the deployment form');

                await act(async () => form.requestSubmit());
                expect(input('NEW_SECRET').getAttribute('aria-invalid')).toBe('true');
                expect(document.activeElement).toBe(input('NEW_SECRET'));
                expect(document.body.textContent).toContain('Please complete this field.');
                expect(submissions).toEqual([]);
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), 'new-fixture-value'));
                await act(async () => user.type(input('OPTIONAL_SECRET'), 'replacement-fixture-value'));
                await act(async () => user.click(label('Remove OPTIONAL_SECRET')));
                expect(input('NEW_SECRET').value).toBe('new-fixture-value');
                expect(input('REQUIRED_SECRET').value).toBe('');
                expect(input('OPTIONAL_SECRET').value).toBe('replacement-fixture-value');
                expect(input('OPTIONAL_SECRET').disabled).toBe(true);
                expect(submissions).toEqual([]);
                await act(async () => user.type(input('REQUIRED_SECRET'), '   '));
                await act(async () => form.requestSubmit());
                expect(submissions).toEqual([]);
                expect(input('REQUIRED_SECRET').getAttribute('aria-invalid')).toBe('true');
                expect(document.activeElement).toBe(input('REQUIRED_SECRET'));
                await act(async () => user.clear(input('REQUIRED_SECRET')));
                expect(button('Update solution').disabled).toBe(true);
                await act(async () => form.requestSubmit());
                expect(submissions).toEqual([]);
                await act(async () => user.type(input('REQUIRED_SECRET'), 'replacement-required-value'));
                await act(async () => button('Update solution').click());

                // Assert
                await vi.waitFor(() =>
                    expect(submissions).toEqual([
                        {
                            path: `/api/v1/solutions/${solutionId}/update`,
                            body: {
                                envs: {
                                    REQUIRED_SECRET: 'replacement-required-value',
                                    NEW_SECRET: 'new-fixture-value',
                                    OPTIONAL_SECRET: null
                                },
                                expected_image: secretCandidate.metadata.image,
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
        const onClose = vi.fn<() => void>();

        await withReview(
            inspect,
            async (submissions) => {
                const user = userEvent.setup();

                // Act
                await act(async () => user.type(input('NEW_SECRET'), 'first-value'));
                await act(async () => user.type(input('OPTIONAL_SECRET'), 'optional-value'));
                await act(async () => user.click(button('Update solution')));

                // Assert
                await vi.waitFor(() =>
                    expect(document.body.textContent).toContain('Could not update the Solution. Please try again.')
                );
                expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
                expect(onClose).not.toHaveBeenCalled();

                // Act
                expect(input('NEW_SECRET').value).toBe('first-value');
                expect(input('REQUIRED_SECRET').value).toBe('');
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), '   '));
                const { form } = input('NEW_SECRET');
                if (!form) throw new Error('Expected the deployment form');
                await act(async () => form.requestSubmit());

                // Assert
                expect(document.activeElement).toBe(input('NEW_SECRET'));
                expect(input('NEW_SECRET').getAttribute('aria-invalid')).toBe('true');
                expect(submissions).toHaveLength(1);

                // Act
                await act(async () => user.clear(input('NEW_SECRET')));
                await act(async () => user.type(input('NEW_SECRET'), 'retry-value'));
                expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
                await act(async () => user.click(button('Update solution')));

                // Assert
                await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
                expect(submissions).toEqual([
                    {
                        path: `/api/v1/solutions/${solutionId}/update`,
                        body: {
                            envs: { NEW_SECRET: 'first-value', OPTIONAL_SECRET: 'optional-value' },
                            expected_image: secretCandidate.metadata.image,
                            expected_revision_id: revisionId
                        }
                    },
                    {
                        path: `/api/v1/solutions/${solutionId}/update`,
                        body: {
                            envs: { NEW_SECRET: 'retry-value', OPTIONAL_SECRET: 'optional-value' },
                            expected_image: secretCandidate.metadata.image,
                            expected_revision_id: revisionId
                        }
                    }
                ]);
                expect(inspect).toHaveBeenCalledOnce();
            },
            { onClose, deploy }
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
                            body: {
                                envs: { OPTIONAL_SECRET: '' },
                                expected_image: secretCandidate.metadata.image,
                                expected_revision_id: revisionId
                            }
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
        {
            onClose = noop,
            deploy = () => new Response(null, { status: 204 })
        }: { onClose?: () => void; deploy?: () => Response } = {}
    ) {
        const submissions: { path: string; body: unknown }[] = [];
        const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (resource, init) => {
            const request = resource instanceof Request ? resource : new Request(resource, init);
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
    function input(name: string): HTMLInputElement {
        const found = [...document.querySelectorAll('label')].find((item) => item.textContent?.startsWith(name));
        const control = found?.control;

        if (!(control instanceof HTMLInputElement)) throw new Error(`Input not found: ${name}`);

        return control;
    }

    /** Finds the removal label without depending on its underlying checkbox element. */
    function label(text: string) {
        const found = [...document.querySelectorAll('label')].find((item) => item.textContent?.startsWith(text));

        if (!found) throw new Error(`Label not found: ${text}`);

        return found;
    }

    /** Find the named native action without replacing UI components. */
    function button(text: string) {
        const found = [...document.querySelectorAll('button')].find((item) => item.textContent === text);

        if (!found) throw new Error(`Button not found: ${text}`);

        return found;
    }
});

function ReviewHost({ onClose }: { onClose: () => void }) {
    const [open, setOpen] = useState(true);

    return open ? (
        <DeploymentReview
            item={{ id: solutionId, name: 'Sample' }}
            onSaved={async () => noop()}
            onClose={() => {
                onClose();
                setOpen(false);
            }}
        />
    ) : null;
}
