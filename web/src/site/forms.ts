import { ApiError } from '@/lib/api';

export function message(error: unknown) {
    return error instanceof ApiError ? error.message : 'Request failed. Please try again.';
}
