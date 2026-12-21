import { useState } from 'react';
import { Menu } from '@base-ui/react/menu';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router';
import { apiQueryOptions } from '@/lib/react-query';
import { Text, Button, Avatar, Skeleton } from '@xlonglink/core/ui';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import {
    AccountMenuContent,
    AccountMenuGroup,
    AccountMenuItem,
    AccountMenuTrigger
} from '@/components/ui/account-menu';

export interface OrganizationIdentity {
    id: string;
    name?: string;
}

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
            <AccountMenuTrigger name={name} avatar={<Avatar shape="rounded" name={name} />}>
                {resolvedName !== undefined && resolvedName !== '' ? (
                    <Text maxLines={1} size="sm">
                        {resolvedName}
                    </Text>
                ) : (
                    <Skeleton />
                )}
                <Text maxLines={1} size="xs" tone="muted">
                    Organization
                </Text>
            </AccountMenuTrigger>
            <AccountMenuContent side="top" align="start" aria-label="Switch organization">
                <AccountMenuGroup title="Organizations">{options}</AccountMenuGroup>
            </AccountMenuContent>
        </Menu.Root>
    );
}
