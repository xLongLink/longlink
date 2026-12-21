import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router';
import { apiQueryOptions } from '@/lib/react-query';
import { AccountTrigger } from '@/components/ui/account-menu';
import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { Text, Dropdown, Avatar, Skeleton, type DropdownItem } from '@xlonglink/core/ui';

export interface OrganizationIdentity {
    id: string;
    name?: string;
}

/** Switches Organizations from the sidebar account row. */
export function OrganizationSwitcher({ organization }: { organization: OrganizationIdentity }) {
    const [isOpen, setIsOpen] = useState(false);

    const query = useMemberships(isOpen);
    const resolvedName =
        organization.name ?? query.data?.find((item) => item.organization.id === organization.id)?.organization.name;
    const name = resolvedName ?? 'Organization';

    const options = organizationOptions(query, organization.id);

    return (
        <Dropdown
            open={isOpen}
            onOpenChange={setIsOpen}
            trigger={
                <AccountTrigger aria-label={name} avatar={<Avatar shape="rounded" name={name} />}>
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
                </AccountTrigger>
            }
            link={RouterLink}
            side="top"
            aria-label="Switch organization"
            items={[{ type: 'group', label: 'Organizations', items: options }]}
        />
    );
}

function useMemberships(isOpen: boolean) {
    return useQuery({
        ...apiQueryOptions('/api/v1/me/organizations', zUserOrganizationMembership.array()),
        enabled: isOpen,
        staleTime: 60_000
    });
}

function notice(message: string, role?: 'alert' | 'status'): DropdownItem {
    return {
        type: 'content',
        content: (
            <Text as="p" size="xs" tone="muted" role={role}>
                {message}
            </Text>
        )
    };
}

function organizationOptions(
    { data: memberships, error, isPending, refetch }: ReturnType<typeof useMemberships>,
    activeId: string
): DropdownItem[] {
    if (error) {
        return [
            notice('Unable to load organizations.', 'alert'),
            {
                label: 'Retry',
                onClick: () => {
                    void refetch();
                },
                closeOnClick: false
            }
        ];
    }
    if (isPending) {
        return [notice('Loading organizations…', 'status')];
    }
    if (memberships.length === 0) {
        return [notice('No organizations available.')];
    }

    return memberships.map(({ organization: item }) => ({
        type: 'link',
        id: item.id,
        label: item.name,
        href: `/orgs/${item.id}`,
        'aria-current': item.id === activeId ? 'page' : undefined,
        icon: <Avatar shape="rounded" size="sm" name={item.name} />,
        content: <Text maxLines={1}>{item.name}</Text>
    }));
}
