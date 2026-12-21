// @vitest-environment happy-dom
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { button, withReview, solutionId, revisionId, candidate } from './deployment-fixture';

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

type User = ReturnType<typeof userEvent.setup>;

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

function expectReview(submissions: unknown[]) {
    // Assert
    expect(document.body.textContent).toContain('sha256:aaaaaaaaaaaa');
    expect(document.body.textContent).toContain('sha256:bbbbbbbbbbbb');
    const secret = input('REQUIRED_SECRET');
    expect(secret.value).toBe('');
    expect(secret.type).toBe('text');
    expect(secret.autocomplete).toBe('off');
    expect(secret.dataset.masked).toBe('true');
    expect(input('OPTIONAL_SECRET').value).toBe('');
    expect(button('Update solution').disabled).toBe(true);
    expect(submissions).toEqual([]);
}

async function rejectBlank(user: User, submissions: unknown[]) {
    // Act
    await act(async () => user.type(input('NEW_SECRET'), '   '));
    const { form } = input('NEW_SECRET');

    if (!form) throw new Error('Expected the deployment form');

    await act(async () => form.requestSubmit());
    expect(input('NEW_SECRET').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input('NEW_SECRET'));
    expect(document.body.textContent).toContain('Please complete this field.');
    expect(submissions).toEqual([]);
    return form;
}

async function removeOptional(user: User, submissions: unknown[]) {
    await act(async () => user.clear(input('NEW_SECRET')));
    await act(async () => user.type(input('NEW_SECRET'), 'new-fixture-value'));
    await act(async () => user.type(input('OPTIONAL_SECRET'), 'replacement-fixture-value'));
    await act(async () => user.click(label('Remove OPTIONAL_SECRET')));
    expect(input('NEW_SECRET').value).toBe('new-fixture-value');
    expect(input('REQUIRED_SECRET').value).toBe('');
    expect(input('OPTIONAL_SECRET').value).toBe('replacement-fixture-value');
    expect(input('OPTIONAL_SECRET').disabled).toBe(true);
    expect(submissions).toEqual([]);
}

async function validateRequired(user: User, form: HTMLFormElement, submissions: unknown[]) {
    await act(async () => user.type(input('REQUIRED_SECRET'), '   '));
    await act(async () => form.requestSubmit());
    expect(submissions).toEqual([]);
    expect(input('REQUIRED_SECRET').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input('REQUIRED_SECRET'));
    await act(async () => user.clear(input('REQUIRED_SECRET')));
    expect(button('Update solution').disabled).toBe(true);
    await act(async () => form.requestSubmit());
    expect(submissions).toEqual([]);
}

it('shows versions and all secrets together, validates required edits, and submits only on confirmation', async () => {
    // Arrange
    await withReview(
        () => Response.json(secretCandidate),
        async (submissions) => {
            const user = userEvent.setup();

            expectReview(submissions);
            const form = await rejectBlank(user, submissions);
            await removeOptional(user, submissions);
            await validateRequired(user, form, submissions);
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

async function submitEdits(user: User) {
    // Act
    await act(async () => user.type(input('NEW_SECRET'), 'first-value'));
    await act(async () => user.type(input('OPTIONAL_SECRET'), 'optional-value'));
    await act(async () => user.click(button('Update solution')));

    // Assert
    await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Could not update the Solution. Please try again.')
    );
    expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
}

async function validateRetry(user: User, submissions: unknown[]) {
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
}

async function retryDeployment(user: User) {
    // Act
    await act(async () => user.clear(input('NEW_SECRET')));
    await act(async () => user.type(input('NEW_SECRET'), 'retry-value'));
    expect(input('OPTIONAL_SECRET').value).toBe('optional-value');
    await act(async () => user.click(button('Update solution')));
}

function expectSubmissions(submissions: unknown[]) {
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
}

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

            await submitEdits(user);
            expect(onClose).not.toHaveBeenCalled();

            await validateRetry(user, submissions);
            await retryDeployment(user);
            // Assert
            await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
            expectSubmissions(submissions);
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
