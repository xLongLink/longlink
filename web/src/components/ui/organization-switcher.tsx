import { useState } from 'react';
import { Menu } from '@base-ui/react/menu';
import { ChevronsUpDown } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router';
import { apiQueryOptions } from '@/lib/react-query';
import { AccountMenuContent, AccountMenuItem } from '@/components/ui/account-menu';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { Text, Button, Avatar, Skeleton, SidebarMenuButton } from '@xlonglink/core/ui';

export type OrganizationIdentity = { id: string; name?: string };

/** Switches Organizations from the sidebar account row. */
export function OrganizationSwitcher({ organization }: { organization: OrganizationIdentity }) {
    const [isOpen, setIsOpen] = useState(false);

    // Fetch memberships only when the switcher opens, without suspending the page header.
    const {
        data: memberships,
        error,
        isPending,
        refetch
    } = useQuery({
        ...apiQueryOptions('/api/v1/me/organizations', zUserOrganizationMembership.array()),
        enabled: isOpen,
        staleTime: 60_000
    });

    const resolvedName =
        organization.name ?? memberships?.find((item) => item.organization.id === organization.id)?.organization.name;
    const name = resolvedName ?? 'Organization';

    let options;
    if (error) {
        options = (
            <>
                <Text as="p" size="xs" tone="muted" role="alert">
                    Unable to load organizations.
                </Text>
                <Button type="button" onClick={() => void refetch()} variant="ghost" size="sm">
                    Retry
                </Button>
            </>
        );
    } else if (isPending) {
        options = (
            <Text as="p" size="xs" tone="muted" role="status">
                Loading organizations…
            </Text>
        );
    } else if (memberships.length === 0) {
        options = (
            <Text as="p" size="xs" tone="muted">
                No organizations available.
            </Text>
        );
    } else {
        options = (
            <>
                {memberships.map(({ organization: item }) => (
                    <AccountMenuItem
                        render={<RouterLink to={`/orgs/${item.id}`} />}
                        aria-current={item.id === organization.id ? 'page' : undefined}
                        key={item.id}
                    >
                        <Avatar shape="rounded" size="sm" name={item.name} />
                        <Text maxLines={1}>{item.name}</Text>
                    </AccountMenuItem>
                ))}
            </>
        );
    }

    return (
        <Menu.Root open={isOpen} onOpenChange={setIsOpen}>
            <Menu.Trigger type="button" render={<SidebarMenuButton size="lg" />} aria-label={name}>
                <Avatar shape="rounded" name={name} />
                <span className="flex min-w-0 flex-1 flex-col group-data-[collapsible=icon]:hidden">
                    <span className="truncate text-sm leading-4">
                        {resolvedName ?? (
                            <span className="block h-4 w-24">
                                <Skeleton shape="block" />
                            </span>
                        )}
                    </span>
                    <Text maxLines={1} size="xs" tone="muted">
                        Organization
                    </Text>
                </span>
                <ChevronsUpDown
                    aria-hidden="true"
                    className="text-muted-foreground group-data-[collapsible=icon]:hidden"
                    size={16}
                />
            </Menu.Trigger>
            <AccountMenuContent
                side="top"
                align="start"
                sideOffset={4}

                aria-label="Switch organization"
            >
                <Menu.Group aria-label="Organizations">
                    <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                        Organizations
                    </Menu.GroupLabel>
                    {options}
                </Menu.Group>
            </AccountMenuContent>
        </Menu.Root>
    );
}
