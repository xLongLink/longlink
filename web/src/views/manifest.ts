import { z } from 'zod';

import { resolveRequestUrl } from '@/views/url';

/** Returns whether a manifest route is a normalized supported React Router path. */
function isRoute(route: string): boolean {
    if (!route.startsWith('/')) return false;

    if (route === '/') return true;

    return route
        .slice(1)
        .split('/')
        .every((segment) => {
            if (!segment || segment === '.' || segment === '..') return false;

            if (segment.startsWith(':')) return /^[A-Za-z_][A-Za-z0-9_]*$/u.test(segment.slice(1));

            return /^[A-Za-z0-9._~-]+$/u.test(segment);
        });
}

const runtimeSchema = z.object({
    version: z.string().regex(/^[a-f0-9]{64}$/u),
    modules: z.record(
        z.string().regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.js$/u),
        z.string().regex(/^[a-f0-9]{64}$/u)
    )
});

export type ViewRuntime = z.infer<typeof runtimeSchema>;

const developmentUserSchema = z.object({
    role: z.string().min(1),
    user: z.looseObject({ id: z.string().min(1), name: z.string(), email: z.string() })
});

export type DevelopmentUser = z.infer<typeof developmentUserSchema>;

const viewSchema = z.object({
    path: z
        .string()
        .trim()
        .min(1)
        .refine((path) => {
            try {
                resolveRequestUrl('/', path);

                return true;
            } catch {
                return false;
            }
        }, 'View path must be solution-relative'),
    route: z.string().trim().min(1).refine(isRoute, 'Route must be a normalized solution path'),
    width: z.enum(['wide', 'compact']).optional()
});

export const viewsSchema = z.array(viewSchema).superRefine((views, context) => {
    const routes = new Set<string>();

    for (const [index, view] of views.entries()) {
        const routeKey = view.route
            .split('/')
            .map((segment) => (segment.startsWith(':') ? ':' : segment.toLowerCase()))
            .join('/');

        // Require each route to resolve one unambiguous View.
        if (routes.has(routeKey)) {
            context.addIssue({ code: 'custom', message: 'Routes must be unique', path: [index, 'route'] });
        }

        routes.add(routeKey);
    }
});

const tabSchema = z.object({
    route: z.string().refine((route) => isRoute(route) && route !== '/' && !route.includes('/:')),
    label: z.string().trim().min(1).optional(),
    icon: z
        .string()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
        .optional()
});

// Require one pinned Solution-wide runtime and valid navigation targets for the complete catalog.
export const manifestSchema = z
    .object({
        views: viewsSchema,
        runtime: runtimeSchema,
        tabs: z.array(tabSchema),
        development_users: z.array(developmentUserSchema).optional()
    })
    .transform((manifest, context) => {
        const paths = new Map(manifest.views.map((view) => [view.route, view.path]));

        // Explicit tabs must reference unique routes from the full View catalog.
        const tabs = manifest.tabs.map((tab, index) => {
            const path = paths.get(tab.route);
            if (path === undefined) {
                context.addIssue({
                    code: 'custom',
                    message: 'Tabs must reference unique Views',
                    path: ['tabs', index, 'route']
                });
                return z.NEVER;
            }
            paths.delete(tab.route);
            return { ...tab, path };
        });
        return { ...manifest, tabs };
    });
