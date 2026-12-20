import { useLayoutEffect } from 'react';
import { Menu } from '@base-ui/react/menu';
import type { DevelopmentUser } from '@/views/manifest';
import { Text, Avatar, SidebarMenuButton } from '@xlonglink/core/ui';
import { BookOpen, ChevronsUpDown, ExternalLink } from 'lucide-react';
import { getDevelopmentUser, setDevelopmentUser } from '@/solution/development';
import { AccountMenuContent, AccountMenuItem } from '@/components/ui/account-menu';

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
            <Menu.Trigger type="button" render={<SidebarMenuButton size="lg" />} aria-label={user.name}>
                <Avatar name={user.name} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col text-start leading-tight group-data-[collapsible=icon]:hidden">
                    <Text maxLines={1} size="sm" weight="medium">
                        {user.name}
                    </Text>
                    <Text maxLines={1} size="xs" tone="muted">
                        {user.email}
                    </Text>
                </span>
                <ChevronsUpDown
                    aria-hidden="true"
                    className="text-muted-foreground group-data-[collapsible=icon]:hidden"
                    size={16}
                />
            </Menu.Trigger>
            <AccountMenuContent side="top" align="end" aria-label="Development user">
                <Menu.Group aria-label="Development users">
                    <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                        Development users
                    </Menu.GroupLabel>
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
                            <span className="flex min-w-0 flex-1 flex-col text-start leading-tight">
                                <Text maxLines={1} size="sm" weight="medium">
                                    {candidate.user.name}
                                </Text>
                                <Text maxLines={1} size="xs" tone="muted">
                                    {candidate.user.email}
                                </Text>
                            </span>
                        </AccountMenuItem>
                    ))}
                </Menu.Group>
                <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
                <AccountMenuItem
                    render={<a href="https://www.longlink.dev/docs/" target="_blank" rel="noopener noreferrer" />}
                >
                    <BookOpen aria-hidden="true" className="text-muted-foreground" size={16} />
                    Documentation
                    <ExternalLink aria-hidden="true" className="ms-auto text-muted-foreground" size={12} />
                </AccountMenuItem>
            </AccountMenuContent>
        </Menu.Root>
    );
}
