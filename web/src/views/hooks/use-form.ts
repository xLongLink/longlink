import { zodResolver } from '@hookform/resolvers/zod';
import { useContext, useRef } from 'react';
import type { SyntheticEvent } from 'react';
import * as forms from 'react-hook-form';
import type { z } from 'zod';

import { ApiErrorContext } from '@/lib/errors';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { ReportedError } from '@/lib/reported';

import { RequestContext } from '../capabilities';
import type { ViewData } from '../protocol';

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
            if (entry instanceof Blob) data.push([key, entry]);
            else if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') {
                data.push([key, String(entry)]);
            } else if (entry !== null && entry !== undefined) {
                throw new Error(`Unsupported form value for "${key}": expected a primitive or file`);
            }
        }
    }
    return data;
}

function resolverInput<T extends forms.FieldValues>(data: T | FormData): T {
    if (!(data instanceof FormData)) return data;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The Zod resolver validates raw fields before returning U.
    return formValues(data) as T;
}

function useValidatedForm<T extends forms.FieldValues, U extends forms.FieldValues>(
    supplied: React.RefObject<T | FormData | null>,
    options?: FormOptions<T, U>
) {
    const reportError = useContext(ApiErrorContext);
    const schema = options?.schema;
    const resolver: forms.Resolver<T, unknown, U> = async (values, context, resolverOptions) => {
        try {
            if (!schema) {
                const input = supplied.current instanceof FormData ? values : (supplied.current ?? values);
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Without a schema the resolver passes T through unchanged (U defaults to T).
                return { values: input as unknown as U, errors: {} };
            }
            const input = resolverInput<T>(supplied.current ?? values);
            return await zodResolver(schema)(input, context, resolverOptions);
        } catch (error) {
            const failure = await fail(error);
            const errors: forms.FieldErrors<T> = {};
            forms.set(errors, 'root', { type: 'submission', message: failure.message });
            return { values: {}, errors };
        }
    };
    const form = forms.useForm<T, unknown, U>({ defaultValues: options?.defaultValues, resolver });

    async function fail(cause: unknown): Promise<Error> {
        const error = cause instanceof Error ? cause : new Error('Submission failed', { cause });
        form.setError('root', { type: 'submission', message: error.message });
        if (!(error instanceof ReportedError)) reportError?.(error);
        if (!options?.onError) throw error;
        await options.onError(error);
        return error;
    }

    return { form, fail };
}

function submissionData<T extends forms.FieldValues, U extends forms.FieldValues>(
    values: U,
    input: T | FormData | null,
    options?: FormOptions<T, U>
) {
    if (!options?.schema && input instanceof FormData) return encodeValues(input);
    if (!options?.serialize) return encodeValues(values);
    const payload = options.serialize(values);
    if (!(payload instanceof FormData)) throw new Error('Form serialize must return FormData');
    return encodeValues(payload);
}

function useSubmission<T extends forms.FieldValues, U extends forms.FieldValues>(
    path: string,
    options?: FormOptions<T, U>
) {
    const request = useContext(RequestContext);
    const supplied = useRef<T | FormData | null>(null);
    const { form, fail } = useValidatedForm(supplied, options);
    const send = async (values: U): Promise<void> => {
        try {
            const method = options?.method ?? 'POST';
            if (!request) throw new Error('Scoped submissions require the Solution runtime');
            if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Unsupported write method');
            if (typeof path !== 'string') throw new Error('Scoped submissions require an endpoint path');
            const data = submissionData(values, supplied.current, options);
            const result = await request(path, { method, form: data });
            await options?.onSuccess?.(result);
        } catch (error) {
            await fail(error);
        }
    };

    const submit = useSingleFlight(async (data?: T | FormData): Promise<void> => {
        supplied.current = data ?? null;
        try {
            let invalid = false;
            await form.handleSubmit(send, (errors) => {
                invalid = errors.root?.type !== 'submission';
            })();
            if (invalid) throw new Error('Form validation failed');
        } finally {
            supplied.current = null;
        }
    });
    return { form, submit };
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
    onSubmit: (event?: SyntheticEvent<HTMLFormElement>) => Promise<void>;
} {
    const { form, submit } = useSubmission(path, options);
    const onSubmit = async (event?: SyntheticEvent<HTMLFormElement>): Promise<void> => {
        event?.preventDefault();
        event?.stopPropagation();
        try {
            await submit();
        } catch {
            // Form events surface failures through root errors and the contextual reporter.
        }
    };

    return { ...form, schema: options?.schema, onSubmit, submit };
}
