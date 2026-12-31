import { z } from 'zod';

import { api } from '@/lib/api';
import { zOrganizationSolutionSummary } from '@/lib/generated/platform-api-v1/zod.gen';

const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const manifest = z.object({
    icon: id.optional(),
    views: z
        .array(
            z.object({
                id,
                title: z.string().trim().min(1).max(100),
                icon: id.optional(),
                page: z.string().regex(/^(?:views\/(?:[\w-]+\/)*[\w-]+\.html|api\/views\/[\w-]+)$/)
            })
        )
        .min(1)
        .max(100)
        .refine((views) => new Set(views.map((view) => view.id)).size === views.length)
});

const submission = z.object({
    action: z.string().regex(/^\/api\/[\w-]+(?:\/[\w-]+)*$/),
    fields: z.record(z.string(), z.string())
});

export function solution(key: string, name: string, base: string, writable = false) {
    return {
        id: key,
        name,
        async manifest(signal: AbortSignal) {
            const data: unknown = await api.get(`${base}/solution.json`, { signal, redirect: 'error' }).json();
            return manifest.parse(data);
        },
        async page(path: string, signal: AbortSignal) {
            return await api.get(`${base}/${path}`, { signal, redirect: 'error' }).text();
        },
        submit: writable
            ? async (data: unknown, signal: AbortSignal) => {
                  const { action, fields } = submission.parse(data);
                  await api.post(`${base}${action}`, { json: fields, signal, redirect: 'error' });
              }
            : undefined
    };
}

export type Solution = ReturnType<typeof solution>;
export type View = z.output<typeof manifest>['views'][number];

export async function available(organization: string, signal: AbortSignal) {
    const data: unknown = await api.get(`/api/v1/organizations/${organization}/solutions`, { signal }).json();
    const items = zOrganizationSolutionSummary.array().parse(data);
    return {
        running: items
            .filter((item) => item.status === 'running')
            .map((item) => solution(item.id, item.name, `/api/v1/solutions/${item.id}/proxy`, true)),
        pending: items.filter((item) => item.status === 'creating').map((item) => item.id)
    };
}

export type SolutionHost =
    | { standalone: Solution }
    | {
          standalone?: never;
          available: (signal: AbortSignal) => ReturnType<typeof available>;
          installed(): string[];
          install(id: string): void;
          create?(created: (id: string) => void): void;
      };
