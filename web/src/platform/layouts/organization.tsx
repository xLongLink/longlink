import type { z } from 'zod';
import * as tabs from '@/platform/tabs';
import { Settings } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ApiBoundary } from '@/components/api';
import { ProfileMenu } from '@/platform/profile';
import { apiQueryOptions } from '@/lib/react-query';
import Platform from '@/components/layouts/platform';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { PageContainer } from '@/components/layouts/page-container';
import { Stack, Button, Spinner, Dropdown } from '@xlonglink/core/ui';
import { organizationSettings } from '@/platform/organization-settings';
import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';
import { Link, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { OrganizationSwitcher, type OrganizationIdentity } from '@/components/ui/organization-switcher';
import { zOrganizationTagResponse, type zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import {
    OrganizationHeaderLoading,
    OrganizationLoading,
    OrganizationNavigationLoading
} from '@/platform/layouts/loading';

export type OrganizationContext = z.output<typeof zUserOrganizationMembership> & {
    tags: z.output<typeof zOrganizationTagResponse>[];
    activeTag: z.output<typeof zOrganizationTagResponse> | undefined;
};

type OrganizationFrameProps = Pick<
    ComponentProps<typeof Platform>,
    'activeTab' | 'tabs' | 'children' | 'navigationFallback' | 'sidebarHeader'
> & { organization: OrganizationIdentity };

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
                link={Link}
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

export function OrganizationFrame({
    organization,
    activeTab,
    tabs: navigationTabs,
    children,
    navigationFallback,
    sidebarHeader
}: OrganizationFrameProps) {
    return (
        <Platform
            action={<ProfileMenu />}
            breadcrumb={<OrganizationBreadcrumb organization={organization} />}
            sidebarHeader={sidebarHeader}
            navigationFallback={navigationFallback}
            activeTab={activeTab}
            tabs={navigationTabs}
            toolbarAction={<OrganizationToolbar organization={organization} />}
        >
            <PageContainer gap={8}>{children}</PageContainer>
        </Platform>
    );
}

function useOrganizationTabs(organization: string, enabled: boolean) {
    const { data: tags } = useQuery({
        ...apiQueryOptions(
            `/api/v1/organizations/${encodeURIComponent(organization)}/tags`,
            zOrganizationTagResponse.array()
        ),
        enabled,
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
    return { activeTab, activeTag, tags, tabHref };
}

/** Renders shared category navigation around organization pages. */
export default function OrganizationLayout() {
    const membership = useOutletContext<z.output<typeof zUserOrganizationMembership> | undefined>();
    const { organization = '' } = useParams();
    const { activeTab, activeTag, tags, tabHref } = useOrganizationTabs(organization, membership !== undefined);
    return (
        <OrganizationFrame
            organization={membership?.organization ?? { id: organization }}
            activeTab={activeTab}
            sidebarHeader={
                membership ? (
                    <OrganizationSwitcher organization={membership.organization} />
                ) : (
                    <OrganizationHeaderLoading />
                )
            }
            navigationFallback={tags === undefined ? <OrganizationNavigationLoading /> : undefined}
            tabs={tags?.map((tag) => {
                const Icon = tabs.icons[tag.icon].component;

                return { href: tabHref(tag), icon: <Icon aria-hidden="true" size={16} />, label: tag.name };
            })}
        >
            <ApiBoundary fallback={<OrganizationLoading />}>
                {membership && tags ? (
                    <Outlet context={{ ...membership, tags, activeTag } satisfies OrganizationContext} />
                ) : (
                    <OrganizationLoading />
                )}
            </ApiBoundary>
        </OrganizationFrame>
    );
}
