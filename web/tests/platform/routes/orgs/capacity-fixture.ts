import { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { vi } from 'vitest';

import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';

export const base = '/api/v1/organizations/00000000-0000-4000-8000-000000000002';
export const usage = schemas.zOrganizationUsage.parse({
    status: 'running',
    database_state: 'available',
    solutions: 1,
    max_solutions: 100,
    stripe_enabled: true,
    has_payment_method: true,
    compute_cpu_millicores: 1000,
    compute_ram_bytes: 1_073_741_824,
    storage_bytes: 10_737_418_240,
    database_cpu_millicores: 1000,
    database_ram_bytes: 1_073_741_825,
    database_storage_bytes: 1_073_741_824
});

function usageClient() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } });
    client.setQueryData(['api', `${base}/usage`], usage);
    client.setQueryData(['api', `${base}/storage`], { space_used: 1_073_741_824, quota_bytes: 10_737_418_240 });
    client.setQueryData(['api', `${base}/database`], { space_used: 536_870_912, quota_bytes: 1_073_741_824 });
    return client;
}

export function capacitySession() {
    const client = usageClient();
    const requests: unknown[] = [];
    const failure = Promise.withResolvers<Response>();
    const refresh: { resolve?: (response: Response) => void } = {};
    let saved = usage;

    async function readUsage() {
        if (requests.length === 2) {
            const { promise, resolve } = Promise.withResolvers<Response>();
            refresh.resolve = resolve;
            return await promise;
        }
        return Response.json(saved);
    }
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
        const request = input instanceof Request ? input : new Request(input, options);
        if (new URL(request.url).pathname !== `${base}/usage`) throw new Error('Unexpected request');
        if (request.method === 'GET') return await readUsage();
        if (request.method !== 'PATCH') throw new Error('Unexpected method');
        const json = schemas.zOrganizationUsageUpdate.parse(await request.json());
        requests.push(json);
        if (requests.length === 1) return await failure.promise;
        saved = { ...saved, ...json };
        return new Response(null, { status: 204 });
    });

    async function updateCapacity() {
        saved = { ...saved, compute_cpu_millicores: 2000, storage_bytes: 21_474_836_480 };
        await act(async () => {
            client.setQueryData(['api', `${base}/usage`], saved);
        });
    }
    return {
        requests,
        reportError: vi.fn<(error: unknown) => void>(),
        events: userEvent.setup(),
        releaseFailure: failure.resolve,
        client,
        updateCapacity,
        get saved() {
            return saved;
        },
        refresh,
        [Symbol.dispose]() {
            transport.mockRestore();
        }
    };
}
