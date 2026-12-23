import { useContext } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { ApiErrorContext } from '@/lib/errors';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { ReportedError } from '@/lib/reported';

/** Protects a callback from duplicate activation until its work and error handling finish. */
export function useSubmit<T = void>(
    action: (data: T) => void | Promise<void>,
    onError?: (error: Error) => void | Promise<void>
): (data: T) => Promise<void> {
    const reportError = useContext(ApiErrorContext);

    return useSingleFlight(async (data: T) => {
        try {
            await action(data);
        } catch (error) {
            const failure = error instanceof Error ? error : new Error('Submission failed', { cause: error });

            if (!(failure instanceof ReportedError)) reportError?.(failure);

            await onError?.(failure);
        }
    });
}

export function useFormSubmit<T extends FieldValues, U extends FieldValues>(
    form: UseFormReturn<T, unknown, U>,
    action: (data: U) => Promise<void>,
    errorMessage: string | ((error: Error) => string) = (error) => error.message
) {
    const submit = useSubmit(action, (error) => {
        const message = typeof errorMessage === 'string' ? errorMessage : errorMessage(error);
        form.setError('root', { message });
    });
    return form.handleSubmit(submit);
}
