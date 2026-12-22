import { noop } from 'es-toolkit';
import { act, useState } from 'react';
import { expect, vi } from 'vitest';

import DeploymentReview from '@/platform/routes/orgs/dialogs/deployment-review';

import { withMounted } from '../../../render';

export const solutionId = '00000000-0000-4000-8000-000000000002';

export const revisionId = '00000000-0000-4000-8000-000000000001';

export const candidate = {
    current_image: `ghcr.io/owner/sample@sha256:${'a'.repeat(64)}`,
    revision_id: revisionId,
    configured_envs: [],
    metadata: { image: `ghcr.io/owner/sample@sha256:${'b'.repeat(64)}`, environments: [] }
};

/** Mounts the dialog with shared UI providers and an isolated HTTP boundary. */
export async function withReview(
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

/** Find the named native action without replacing UI components. */
export function button(text: string) {
    const found = [...document.querySelectorAll('button')].find((item) => item.textContent === text);

    if (!found) throw new Error(`Button not found: ${text}`);

    return found;
}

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
