import { useIsFetching, useQuery } from '@tanstack/react-query';
import { CardLayout, DashboardLoading } from '@xlonglink/core/layouts';
import { Button, Dropdown, Spinner, Stack } from '@xlonglink/core/ui';
import { Settings } from 'lucide-react';
import { Outlet, useLocation } from 'react-router';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import { Navigation } from '@/components/ui/navigation';
import { OrganizationBreadcrumb, type OrganizationIdentity } from '@/components/ui/organization-breadcrumb';
import { OrganizationSwitcher } from '@/components/ui/organization-switcher';
import { zOrganizationTagResponse, type zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';
import { organizationSettings } from '@/platform/organization-settings';
import { ProfileMenu } from '@/platform/profile';
import * as tabs from '@/platform/tabs';

type Membership = z.output<typeof zUserOrganizationMembership>;
export type OrganizationContext = Membership & {
    tags: z.output<typeof zOrganizationTagResponse>[] | undefined;
    activeTag: z.output<typeof zOrganizationTagResponse> | undefined;
};

function OrganizationToolbar({ organization }: { organization: OrganizationIdentity }) {
    const path = `/api/v1/organizations/${encodeURIComponent(organization.id)}`;
    const fetching = useIsFetching({
        predicate: (query) => {
            const [scope, request] = query.queryKey;
            return (
                scope === 'api' && typeof request === 'string' && (request === path || request.startsWith(`${path}/`))
            );
        }
    });
    return (
        <Stack direction="horizontal" align="center">
            {fetching > 0 && <Spinner label="Refreshing organization" />}
            <Dropdown
                trigger={
                    <Button variant="outline" size="icon" aria-label="Settings">
                        <Settings aria-hidden />
                    </Button>
                }
                align="end"
                aria-label="Settings"
                items={[
                    {
                        type: 'group',
                        label: 'Settings',
                        items: Object.values(organizationSettings).map((item) => ({
                            type: 'link',
                            label: item.label,
                            href: `/orgs/${organization.id}/settings#${item.value}`,
                            icon: item.icon
                        }))
                    }
                ]}
            />
        </Stack>
    );
}

export function organizationControls(organization: OrganizationIdentity) {
    return {
        sidebarFooter: <ProfileMenu />,
        breadcrumb: <OrganizationBreadcrumb organization={organization} />,
        actions: <OrganizationToolbar organization={organization} />
    };
}

export function OrganizationDashboard({ organization, membership }: { organization: string; membership?: Membership }) {
    const { data: tags } = useQuery({
        ...apiQueryOptions(
            `/api/v1/organizations/${encodeURIComponent(organization)}/tags`,
            zOrganizationTagResponse.array()
        ),
        enabled: membership !== undefined,
        staleTime: 1000,
        throwOnError: (_error, query) => query.state.data === undefined
    });
    const location = useLocation();
    const base = `/orgs/${organization}`;

    // Category links share a pathname, so resolve selection from the query as well.
    const requestedTag = new URLSearchParams(location.search).get('tag');

    const activeTag = tags?.find((tag) => tag.id === requestedTag) ?? tags?.[0];

    function tabHref(tag: OrganizationContext['activeTag']) {
        return tag && tag.id !== tags?.[0]?.id ? `${base}?tag=${tag.id}` : base;
    }

    const settings = `${base}/settings`;
    const activeTab = location.pathname.replace(/\/+$/u, '') === settings ? settings : tabHref(activeTag);
    const links = tags?.map((tag) => {
        const Icon = tabs.icons[tag.icon].component;
        return { href: tabHref(tag), icon: <Icon aria-hidden size={16} />, label: tag.name };
    });

    const context = membership && { ...membership, tags, activeTag };
    if (activeTab === settings && new URLSearchParams(location.search).get('view') === 'editor') {
        return (
            <main data-editor-settings="">
                <ApiBoundary fallback={<DashboardLoading label="Loading settings" />}>
                    {context ? (
                        <Outlet key={context.role} context={context} />
                    ) : (
                        <DashboardLoading label="Loading organization" />
                    )}
                </ApiBoundary>
            </main>
        );
    }
    return (
        <CardLayout
            {...organizationControls(membership?.organization ?? { id: organization })}
            sidebarHeader={membership && <OrganizationSwitcher organization={membership.organization} />}
            navigation={<Navigation tabs={links ?? []} activeTab={activeTab} />}
            loading={!context && 'Loading organization'}
        >
            <Stack fill container={1056} gap={8} padding={2}>
                <ApiBoundary fallback={<DashboardLoading label="Loading organization" />}>
                    {context && <Outlet key={context.role} context={context} />}
                </ApiBoundary>
            </Stack>
        </CardLayout>
    );
}
