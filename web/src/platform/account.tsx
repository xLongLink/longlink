import { useIsMutating, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { AppearanceProvider } from '@/components/appearance';
import { ApiError } from '@/lib/api';
import { appearanceCacheKey, clearAppearanceCache, defaultAppearance } from '@/lib/appearance';
import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions, currentUserPath } from '@/lib/react-query';
import { type AccountQuery, CurrentUserContext, currentUserMutationKey } from '@/platform/hooks/use-user';

function useAccountAppearance(currentUser: AccountQuery) {
    const { data: user, error } = currentUser;
    const accountId = user?.id;
    const theme = user?.theme;
    const isSaving = useIsMutating({ mutationKey: currentUserMutationKey(accountId) }) > 0;
    const isAnonymous = !user && (user === null || (error instanceof ApiError && error.status === 401));

    // Never carry one account's cached theme into an anonymous or different account session.
    useEffect(() => {
        if (isAnonymous) {
            clearAppearanceCache();

            return;
        }

        // Keep previews local until the profile write settles.
        if (!accountId || !theme || isSaving || error) return;

        try {
            const preference = JSON.stringify({ theme });
            if (localStorage.getItem(appearanceCacheKey) !== preference)
                localStorage.setItem(appearanceCacheKey, preference);
        } catch {
            // Saving to the account does not depend on browser storage.
        }
    }, [accountId, theme, isAnonymous, isSaving, error]);
    if (isAnonymous) return defaultAppearance;
    return theme ? { theme } : undefined;
}

function useSessionRefresh(refetch: AccountQuery['refetch']) {
    // Revalidate the account rather than trusting another tab's cached identity.
    useEffect(() => {
        const refresh = (event: StorageEvent) => {
            if (event.key === appearanceCacheKey) void refetch();
        };

        window.addEventListener('storage', refresh);

        return () => window.removeEventListener('storage', refresh);
    }, [refetch]);
}

/** Owns account identity and synchronizes preferences across focus and session changes. */
export function AccountProvider({ children }: { children: ReactNode }) {
    // Keep one identity observer for both appearance and route access decisions.
    const currentUser: AccountQuery = useQuery({
        ...apiQueryOptions(currentUserPath, zCurrentUser),
        refetchOnWindowFocus: true
    });

    const preference = useAccountAppearance(currentUser);
    useSessionRefresh(currentUser.refetch);
    return (
        <CurrentUserContext value={currentUser}>
            <AppearanceProvider preference={preference}>{children}</AppearanceProvider>
        </CurrentUserContext>
    );
}
