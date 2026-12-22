import { z } from 'zod';

import { appearanceSchema } from '@/lib/appearance';

const appearanceMessageSchema = z.object({ type: z.literal('appearance'), appearance: appearanceSchema }).strict();

export const modalAxes = { horizontal: 'x', vertical: 'y' } as const;

const modalLayoutSchema = z
    .object({
        type: z.literal('modal-layout'),
        bounds: z
            .object({
                [modalAxes.horizontal]: z.number(),
                [modalAxes.vertical]: z.number(),
                width: z.number().nonnegative()
            })
            .strict()
            .nullable()
    })
    .strict();

const MENU_SLUG_MAX_LENGTH = 256;
export const MENU_HASH_MAX_LENGTH = MENU_SLUG_MAX_LENGTH + 1;

export const menuSelectionSchema = z
    .object({
        type: z.literal('menu'),
        slug: z
            .string()
            .min(1)
            .max(MENU_SLUG_MAX_LENGTH)
            .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
    })
    .strict();

export const menuNavigationSchema = z
    .object({ type: z.literal('menu'), hash: z.string().max(MENU_HASH_MAX_LENGTH) })
    .strict();

const urlStateKeySchema = z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/u);

export const urlSubscriptionSchema = z
    .object({ type: z.literal('url-subscribe'), keys: z.array(urlStateKeySchema).max(32) })
    .strict();

export const urlSelectionSchema = z
    .object({ type: z.literal('url-select'), key: urlStateKeySchema, value: z.string().max(8192).nullable() })
    .strict();

const urlStateSchema = z
    .object({
        type: z.literal('url-state'),
        keys: z.array(urlStateKeySchema).max(32),
        search: z.string().max(2_400_000)
    })
    .strict();

export const parametersSchema = z.record(z.string(), z.string());

export const moduleRequestSchema = z
    .object({ id: z.number().int().nonnegative(), path: z.string().min(1).max(256) })
    .strict();

export const moduleMessageSchema = z.union([moduleRequestSchema, z.object({ type: z.literal('failed') }).strict()]);

const formEntry = z.tuple([z.string(), z.union([z.string(), z.instanceof(Blob)])]);

export const requestPayloadSchema = z
    .object({
        type: z.literal('request'),
        path: z.string().min(1),
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
        form: z.array(formEntry).optional(),
        binary: z.boolean().optional()
    })
    .strict()
    .superRefine((command, context) => {
        // Apply body admission rules at both ends of the request bridge.
        if (command.method === 'GET' && command.form !== undefined) {
            context.addIssue({ code: 'custom', path: ['method'], message: 'GET requests cannot send a body' });
        }
    });

export const requestSchema = requestPayloadSchema.safeExtend({ id: z.number().int().nonnegative() });

export const downloadSchema = z
    .object({
        type: z.literal('download'),
        id: z.number().int().nonnegative(),
        path: z.string().min(1),
        filename: z
            .string()
            .min(1)
            .max(256)
            .regex(/^[^/\\\p{Cc}]+$/u)
    })
    .strict();

export const commandSchema = z.discriminatedUnion('type', [
    requestSchema,
    menuSelectionSchema,
    urlSubscriptionSchema,
    urlSelectionSchema,
    // Only bounded dimensions cross the sandbox boundary; the host owns page scrolling.
    z.object({ type: z.literal('resize'), height: z.number().int().min(1).max(1_000_000) }).strict(),
    z.object({ type: z.literal('modal'), open: z.boolean() }).strict(),
    z.object({ type: z.literal('navigate'), path: z.string().min(1) }).strict(),
    downloadSchema
]);

export type RequestCommand = z.output<typeof requestSchema>;

export type RequestOptions = Omit<RequestCommand, 'type' | 'id' | 'path' | 'method'> &
    Partial<Pick<RequestCommand, 'method'>>;

export type DownloadCommand = z.output<typeof downloadSchema>;

// Replies contain only backend JSON or binary responses, never arbitrary runtime objects.
export const responseSchema = z.json();

const viewDataSchema = z.union([responseSchema, z.instanceof(Blob)]);
export type ViewData = z.output<typeof responseSchema> | Blob;

const replySchema = z.discriminatedUnion('ok', [
    z.object({ id: z.number().int().nonnegative(), ok: z.literal(true), data: viewDataSchema }).strict(),
    z.object({ id: z.number().int().nonnegative(), ok: z.literal(false), error: z.string() }).strict()
]);

export const runtimeMessageSchema = z.union([
    replySchema,
    appearanceMessageSchema,
    modalLayoutSchema,
    menuNavigationSchema,
    urlStateSchema
]);
