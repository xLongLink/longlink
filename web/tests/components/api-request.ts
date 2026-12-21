import { api } from '@/lib/api';

export async function post(path: string, reportError: (cause: unknown) => void) {
    try {
        await api.post(path);
    } catch (error) {
        reportError(error);
    }
}
