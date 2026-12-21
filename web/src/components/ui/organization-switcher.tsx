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

    function getOptions(): DropdownItem[] {
        if (error) {
            return [
                {
                    type: 'content',
                    content: (
                        <Text as="p" size="xs" tone="muted" role="alert">
                            Unable to load organizations.
                        </Text>
                    )
                },
                { label: 'Retry', onClick: () => void refetch(), closeOnClick: false }
            ];
        }
        if (isPending) {
            return [
                {
                    type: 'content',
                    content: (
                        <Text as="p" size="xs" tone="muted" role="status">
                            Loading organizations…
                        </Text>
                    )
                }
            ];
        }
        if (memberships.length === 0) {
            return [
                {
                    type: 'content',
                    content: (
                        <Text as="p" size="xs" tone="muted">
                            No organizations available.
                        </Text>
                    )
                }
            ];
        }

        return memberships.map(({ organization: item }) => ({
            type: 'link',
            id: item.id,
            label: item.name,
            href: `/orgs/${item.id}`,
            'aria-current': item.id === organization.id ? 'page' : undefined,
            icon: <Avatar shape="rounded" size="sm" name={item.name} />,
            content: <Text maxLines={1}>{item.name}</Text>
        }));
    }

    const options = getOptions();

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
