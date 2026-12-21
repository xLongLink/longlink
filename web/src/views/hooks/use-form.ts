import type { z } from 'zod';
import type { FormEvent } from 'react';
import * as forms from 'react-hook-form';
import { useContext, useRef } from 'react';
import type { ViewData } from '../protocol';
import { ApiErrorContext } from '@/lib/errors';
import { ReportedError } from '@/lib/reported';
import { RequestContext } from '../capabilities';
import { zodResolver } from '@hookform/resolvers/zod';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';

export interface FormOptions<T extends forms.FieldValues = forms.FieldValues, U extends forms.FieldValues = T> {
    schema?: z.ZodType<U, T>;
    defaultValues?: forms.DefaultValues<T>;
    method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    serialize?: (values: U) => FormData;
    onSuccess?: (data: ViewData) => void | Promise<void>;
    onError?: (error: Error) => void | Promise<void>;
}

function formValues(data: FormData): forms.FieldValues {
    const values: Record<string, unknown> = { __proto__: null };
    for (const [key, entry] of data) {
        const previous = values[key];
        if (previous === undefined) values[key] = entry;
        else if (Array.isArray(previous)) previous.push(entry);
        else values[key] = [previous, entry];
    }
    return values;
}

function encodeValues(values: unknown): [string, string | Blob][] {
    if (values instanceof FormData) return [...values.entries()];
    if (values === null || typeof values !== 'object' || Array.isArray(values)) {
        throw new Error('Form values must be an object');
    }
    const data: [string, string | Blob][] = [];
    for (const [key, value] of Object.entries(values)) {
        for (const entry of Array.isArray(value) ? value : [value]) {
            if (entry === null || entry === undefined) continue;
            if (entry instanceof Blob) data.push([key, entry]);
            else if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') {
                data.push([key, String(entry)]);
            } else {
                throw new Error(`Unsupported form value for "${key}": expected a primitive or file`);
            }
        }
    }
    return data;
}

/**
 * Validates and submits scoped multipart writes without resetting field drafts.
 * Invalid values populate field errors and reject; submission failures reject unless onError handles them.
 */
export function useForm<T extends forms.FieldValues = forms.FieldValues, U extends forms.FieldValues = T>(
    path: string,
    options?: FormOptions<T, U>
): forms.UseFormReturn<T, unknown, U> & {
    schema: z.ZodType<U, T> | undefined;
    submit: (data?: T | FormData) => Promise<void>;
    onSubmit: (event?: FormEvent<HTMLFormElement>) => Promise<void>;
} {
    const request = useContext(RequestContext);
    const reportError = useContext(ApiErrorContext);
    const supplied = useRef<T | FormData | undefined>(undefined);
    const schema = options?.schema;
    const resolver: forms.Resolver<T, unknown, U> = async (values, context, resolverOptions) => {
        try {
            if (!schema) {
                const input = supplied.current instanceof FormData ? values : (supplied.current ?? values);
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Without a schema the resolver passes T through unchanged (U defaults to T).
                return { values: input as unknown as U, errors: {} };
            }
            let input = supplied.current ?? values;
            if (input instanceof FormData) {
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The Zod resolver validates raw fields before returning U.
                input = formValues(input) as T;
            }
            return await zodResolver(schema)(input, context, resolverOptions);
        } catch (cause) {
            const error = await fail(cause);
            const errors: forms.FieldErrors<T> = {};
            forms.set(errors, 'root', { type: 'submission', message: error.message });
            return { values: {}, errors };
        }
    };
    const form = forms.useForm<T, unknown, U>({ defaultValues: options?.defaultValues, resolver });

    const fail = async (cause: unknown): Promise<Error> => {
        const error = cause instanceof Error ? cause : new Error('Submission failed', { cause });
        form.setError('root', { type: 'submission', message: error.message });
        if (!(error instanceof ReportedError)) reportError?.(error);
        if (!options?.onError) throw error;
        await options.onError(error);
        return error;
    };

    const send = async (values: U): Promise<void> => {
        try {
            const method = options?.method ?? 'POST';
            if (!request) throw new Error('Scoped submissions require the Solution runtime');
            if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Unsupported write method');
            if (typeof path !== 'string') throw new Error('Scoped submissions require an endpoint path');
            let payload: FormData | U = values;
            if (!schema && supplied.current instanceof FormData) payload = supplied.current;
            else if (options?.serialize) {
                payload = options.serialize(values);
                if (!(payload instanceof FormData)) throw new Error('Form serialize must return FormData');
            }
            const data = encodeValues(payload);
            const result = await request(path, { method, form: data });
            await options?.onSuccess?.(result);
        } catch (cause) {
            await fail(cause);
        }
    };

    const submit = useSingleFlight(async (data?: T | FormData): Promise<void> => {
        supplied.current = data;
        try {
            let invalid = false;
            await form.handleSubmit(send, (errors) => {
                invalid = errors.root?.type !== 'submission';
            })();
            if (invalid) throw new Error('Form validation failed');
        } finally {
            supplied.current = undefined;
        }
    });

    const onSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
        event?.preventDefault();
        event?.stopPropagation();
        try {
            await submit();
        } catch {
            // Form events surface failures through root errors and the contextual reporter.
        }
    };

    return { ...form, schema, onSubmit, submit };
}
