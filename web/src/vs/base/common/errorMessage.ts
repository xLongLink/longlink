/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as nls from '@/vs/nls.js';
import { IAction } from '@/vs/base/common/actions.js';
import * as arrays from '@/vs/base/common/arrays.js';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function defaultMessage(): string {
    return nls.localize('error.defaultMessage', 'An unknown error occurred. Please consult the log for more details.');
}

function exceptionToErrorMessage(exception: unknown, verbose: boolean): string {
    if (!isRecord(exception)) return defaultMessage();
    if (verbose && (exception.stack || exception.stacktrace)) {
        return nls.localize(
            'stackTrace.format',
            '{0}: {1}',
            detectSystemErrorMessage(exception),
            stackToString(exception.stack) || stackToString(exception.stacktrace)
        );
    }

    return detectSystemErrorMessage(exception);
}

function stackToString(stack: unknown): string | undefined {
    if (Array.isArray(stack)) {
        return stack.join('\n');
    }

    return typeof stack === 'string' ? stack : undefined;
}

function detectSystemErrorMessage(exception: Record<string, unknown>): string {
    const message = typeof exception.message === 'string' ? exception.message : undefined;
    // Custom node.js error from us
    if (exception.code === 'ERR_UNC_HOST_NOT_ALLOWED') {
        return `${message ?? defaultMessage()}. Please update the 'security.allowedUNCHosts' setting if you want to allow this host.`;
    }

    // See https://nodejs.org/api/errors.html#errors_class_system_error
    if (
        typeof exception.code === 'string' &&
        typeof exception.errno === 'number' &&
        typeof exception.syscall === 'string'
    ) {
        return nls.localize('nodeExceptionMessage', 'A system error occurred ({0})', message);
    }

    return message || defaultMessage();
}

/**
 * Tries to generate a human readable error message out of the error. If the verbose parameter
 * is set to true, the error message will include stacktrace details if provided.
 *
 * @returns A string containing the error message.
 */
export function toErrorMessage(error: unknown = null, verbose: boolean = false): string {
    if (!error) {
        return defaultMessage();
    }

    if (Array.isArray(error)) {
        const errors: unknown[] = arrays.coalesce(error);
        const msg = toErrorMessage(errors[0], verbose);

        if (errors.length > 1) {
            return nls.localize('error.moreErrors', '{0} ({1} errors in total)', msg, errors.length);
        }

        return msg;
    }

    if (typeof error === 'string') {
        return error;
    }

    if (!isRecord(error)) return defaultMessage();
    if (isRecord(error.detail)) {
        const detail = error.detail;

        if (detail.error) {
            return exceptionToErrorMessage(detail.error, verbose);
        }

        if (detail.exception) {
            return exceptionToErrorMessage(detail.exception, verbose);
        }
    }

    if (error.stack) {
        return exceptionToErrorMessage(error, verbose);
    }

    if (typeof error.message === 'string' && error.message) {
        return error.message;
    }

    return defaultMessage();
}

export interface IErrorWithActions extends Error {
    actions: IAction[];
}

export function isErrorWithActions(obj: unknown): obj is IErrorWithActions {
    return obj instanceof Error && 'actions' in obj && Array.isArray(obj.actions);
}

export function createErrorWithActions(messageOrError: string | Error, actions: IAction[]): IErrorWithActions {
    const error = typeof messageOrError === 'string' ? new Error(messageOrError) : messageOrError;
    return Object.assign(error, { actions });
}
