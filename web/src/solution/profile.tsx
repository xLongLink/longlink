import { BookOpen } from 'lucide-react';
import { useLayoutEffect } from 'react';
import { Menu } from '@base-ui/react/menu';
import { Avatar, Stack } from '@xlonglink/core/ui';
import type { DevelopmentUser } from '@/views/manifest';
import { getDevelopmentUser, setDevelopmentUser } from '@/solution/development';
import {
    AccountMenuContent,
    AccountMenuItem,
    AccountMenuGroup,
    AccountMenuSeparator,
    ProfileLabel,
    ProfileTrigger
} from '@/components/ui/account-menu';

/** Switches local request identity without exposing production account controls. */
export function DevelopmentProfile({ users }: { users: readonly DevelopmentUser[] }) {
    const profile = getDevelopmentUser(users);

    // Install the initial persona before the isolated View can make business requests.
    useLayoutEffect(() => {
        if (profile) setDevelopmentUser(profile);
    }, [profile]);

    if (!profile) return null;

    const { user } = profile;

    return (
        <Menu.Root>
            <ProfileTrigger name={user.name} email={user.email} size="sm" />
            <AccountMenuContent side="top" align="end" aria-label="Development user">
                <AccountMenuGroup title="Development users">
                    {users.map((candidate) => (
                        <AccountMenuItem
                            key={candidate.user.id}
                            aria-current={candidate.user.id === user.id ? 'true' : undefined}
                            onClick={() => {
                                if (candidate.user.id === user.id) return;
                                setDevelopmentUser(candidate);

                                // Dispose the old View, requests, and cached data together.
                                window.location.reload();
                            }}
                        >
                            <Avatar name={candidate.user.name} size="sm" />
                            <Stack gap={0}>
                                <ProfileLabel name={candidate.user.name} email={candidate.user.email} />
                            </Stack>
                        </AccountMenuItem>
                    ))}
                </AccountMenuGroup>
                <AccountMenuSeparator />
                <AccountMenuItem
                    external
                    render={<a href="https://www.longlink.dev/docs/" target="_blank" rel="noopener noreferrer" />}
                >
                    <BookOpen aria-hidden size={16} />
                    Documentation
                </AccountMenuItem>
            </AccountMenuContent>
        </Menu.Root>
    );
}
