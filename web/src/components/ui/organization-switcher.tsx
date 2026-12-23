import { useQuery } from '@tanstack/react-query';
import { Avatar, Dropdown, type DropdownItem, SidebarDropdownTrigger, Skeleton, Text } from '@xlonglink/core/ui';
import { useState } from 'react';

import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

/** Switches Organizations from the sidebar account row. */
export function OrganizationSwitcher({ organization }: { organization: { id: string; name: string } }) {
    const [isOpen, setIsOpen] = useState(false);
    const query = useMemberships(isOpen);
    const { name } = organization;
    const options = organizationOptions(query, organization.id);

    return (
        <Dropdown
            open={isOpen}
            onOpenChange={setIsOpen}
            trigger={
                <SidebarDropdownTrigger
                    aria-label={name || 'Switch organization'}
                    avatar={<Avatar shape="rounded" name={name} />}
                >
                    {name !== '' ? (
                        <Text maxLines={1} size="sm">
                            {name}
                        </Text>
                    ) : (
                        <Skeleton />
                    )}
                    <Text maxLines={1} size="xs" tone="muted">
                        Organization
                    </Text>
                </SidebarDropdownTrigger>
            }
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
