import type { z } from 'zod';
import { useEffect } from 'react';
import { ApiError } from '@/lib/api';
import type { ReactNode } from 'react';
import { AppearanceProvider } from '@/components/appearance';
import { CurrentUserContext } from '@/platform/hooks/use-user';
import { apiQueryOptions, currentUserPath } from '@/lib/react-query';
import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
import { useQuery, useIsMutating, type UseQueryResult } from '@tanstack/react-query';
import { appearanceCacheKey, clearAppearanceCache, defaultAppearance } from '@/lib/appearance';

type AccountQuery = UseQueryResult<z.output<typeof zCurrentUser> | null>;

function useAccountAppearance(currentUser: AccountQuery) {
    const { data: user, error } = currentUser;
    const accountId = user?.id;
    const isSaving = useIsMutating({ mutationKey: ['current-user'] }) > 0;
    const isAnonymous = !user && (user === null || (error instanceof ApiError && error.status === 401));

    // Derive previews and saved preferences directly from the authoritative user query.
    const fallback = isAnonymous ? defaultAppearance : undefined;
    const preference = user ? { theme: user.theme } : fallback;

    const cachedPreference = preference && JSON.stringify(preference);

    // Never carry one account's cached theme into an anonymous or different account session.
    useEffect(() => {
        if (isAnonymous) {
            clearAppearanceCache();

            return;
        }

        // Keep previews local until the profile write settles.
        if (accountId === undefined || accountId === '' || cachedPreference === undefined || isSaving) return;

        try {
            if (localStorage.getItem(appearanceCacheKey) !== cachedPreference)
                localStorage.setItem(appearanceCacheKey, cachedPreference);
        } catch {
            // Saving to the account does not depend on browser storage.
        }
    }, [accountId, cachedPreference, isAnonymous, isSaving]);
    return preference;
}

function useSessionRefresh({ refetch }: AccountQuery) {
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
    useSessionRefresh(currentUser);
    return (
        <CurrentUserContext value={currentUser}>
            <AppearanceProvider preference={preference}>{children}</AppearanceProvider>
        </CurrentUserContext>
    );
}
