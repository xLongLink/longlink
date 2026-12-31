import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { clearSessionQueries, currentUserKey } from '@/lib/react-query';
import { signOutAccount, useCurrentUser } from '@/platform/hooks/use-user';
import type { Session } from '@/session';

export function useWorkspaceAccount() {
    const { data: user } = useCurrentUser();
    const client = useQueryClient();
    const signOut = useSingleFlight(async () => {
        await signOutAccount();
        await clearSessionQueries(client, true);
        await client.cancelQueries({ queryKey: currentUserKey });
        client.setQueryData(currentUserKey, null);
    });
    const [account] = useState<Session['account']>(() => Object.assign(new EventTarget(), { signOut }));

    useEffect(() => {
        const avatar = user && URL.parse(user.avatar);
        account.user = user
            ? {
                  id: user.id,
                  name: user.name,
                  email: user.email,
                  avatar: avatar && ['http:', 'https:'].includes(avatar.protocol) ? avatar.href : ''
              }
            : undefined;
        account.dispatchEvent(new Event('change'));
    }, [account, user]);

    return account;
}
