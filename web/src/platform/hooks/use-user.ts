import { CancelledError, useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { z } from 'zod';

import { api } from '@/lib/api';
import { clearAppearanceCache } from '@/lib/appearance';
import { useApiError } from '@/lib/errors';
import { zCurrentUser, zUserUpdate } from '@/lib/generated/platform-api-v1/zod.gen';
import { currentUserKey, currentUserPath } from '@/lib/react-query';

type User = z.output<typeof zCurrentUser>;
export type AccountQuery = UseQueryResult<User | null>;

export function currentUserMutationKey(id: string | undefined) {
    return ['current-user', id] as const;
}

export const CurrentUserContext = createContext<AccountQuery | undefined>(undefined);

export async function signOutAccount() {
    await api('/api/v1/auth/logout', { method: 'POST' });
    clearAppearanceCache();
}

/** Reads the account provider's identity query without creating another observer. */
export function useCurrentUser() {
    const user = useContext(CurrentUserContext);

    if (user === undefined) throw new Error('useCurrentUser must be used within AccountProvider');

    return user;
}

/** Serializes profile writes and caches their validated responses across account controls. */
export function useUpdateUser() {
    const { id } = useAuthenticatedUser();
    const queryClient = useQueryClient();
    const reportError = useApiError();

    function identity() {
        return queryClient.getQueryCache().find<User | null>({ queryKey: currentUserKey });
    }

    function currentAccount() {
        const account = identity()?.state;
        if (account?.status !== 'success' || account.data?.id !== id) return;
        return account.data;
    }

    return useMutation({
        scope: { id: `current-user:${id}` },
        mutationKey: currentUserMutationKey(id),
        networkMode: 'always',
        mutationFn: async (payload: z.input<typeof zUserUpdate>) => {
            const update = zUserUpdate.parse(payload);
            // Let an in-flight identity check finish before sending or publishing a profile change.
            await identity()?.promise;
            const previous = currentAccount();
            if (!previous) throw new CancelledError();
            const preview = update.theme
                ? queryClient.setQueryData(currentUserKey, { ...previous, theme: update.theme })
                : undefined;

            try {
                const user = await api.patch(currentUserPath, { json: update }).json(zCurrentUser);
                await identity()?.promise;
                if (user.id !== id || !currentAccount()) throw new CancelledError();
                queryClient.setQueryData(currentUserKey, user);
                return user;
            } catch (error) {
                // A newer account response must not be replaced by this attempt's rollback.
                if (preview !== undefined && currentAccount() === preview) {
                    queryClient.setQueryData(currentUserKey, previous);
                }

                throw error;
            }
        },
        onError: (error) => {
            if (currentAccount()) reportError(error);
        }
    });
}

/** Reads the authenticated account without creating another query observer. */
export function useAuthenticatedUser() {
    const { data: user } = useCurrentUser();

    if (!user) {
        throw new Error('useAuthenticatedUser requires an authenticated account');
    }

    return user;
}
