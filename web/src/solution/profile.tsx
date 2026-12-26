import { Avatar, Dropdown, SidebarDropdownTrigger, Stack } from '@xlonglink/core/ui';
import { useLayoutEffect } from 'react';

import { ProfileLabel } from '@/components/ui/account-menu';
import { getDevelopmentUser, setDevelopmentUser } from '@/solution/development';
import type { DevelopmentUser } from '@/views/manifest';

const documentation = {
    type: 'link',
    icon: 'book-open',
    label: 'Documentation',
    href: 'https://www.longlink.dev/docs/',
    isExternalLink: true
} as const;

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
        <Dropdown
            trigger={
                <SidebarDropdownTrigger aria-label={user.name} avatar={<Avatar name={user.name} size="sm" />}>
                    <ProfileLabel name={user.name} email={user.email} />
                </SidebarDropdownTrigger>
            }
            side="top"
            align="end"
            aria-label="Development user"
            items={[
                {
                    type: 'group',
                    label: 'Development users',
                    items: users.map((candidate) => ({
                        id: candidate.user.id,
                        label: candidate.user.name,
                        'aria-current': candidate.user.id === user.id || undefined,
                        icon: <Avatar name={candidate.user.name} size="sm" />,
                        content: (
                            <Stack gap={0}>
                                <ProfileLabel name={candidate.user.name} email={candidate.user.email} />
                            </Stack>
                        ),
                        onClick: () => {
                            if (candidate.user.id === user.id) return;
                            setDevelopmentUser(candidate);
                            window.location.reload();
                        }
                    }))
                },
                { type: 'separator' },
                documentation
            ]}
        />
    );
}
