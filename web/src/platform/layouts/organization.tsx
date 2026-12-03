import type { z } from 'zod';
import * as tabs from '@/platform/tabs';
import { Settings } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ApiBoundary } from '@/components/api';
import { ProfileMenu } from '@/platform/profile';
import { Button } from '@/components/shadcn/button';
import { apiQueryOptions } from '@/lib/react-query';
import Platform from '@/components/layouts/platform';
import { Spinner } from '@/components/shadcn/spinner';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { PageContainer } from '@/components/layouts/page-container';
import { organizationSettings } from '@/platform/organization-settings';
import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';
import { Link, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { OrganizationSwitcher, type OrganizationIdentity } from '@/components/ui/organization-switcher';
import { zOrganizationTagResponse, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import {
    OrganizationHeaderLoading,
    OrganizationLoading,
    OrganizationNavigationLoading
} from '@/platform/layouts/loading';
import {
    DropdownMenu,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from '@/components/shadcn/dropdown-menu';

export type OrganizationContext = z.output<typeof zUserOrganizationMembership> & {
    tags: z.output<typeof zOrganizationTagResponse>[];
    activeTag: z.output<typeof zOrganizationTagResponse> | undefined;
};

type OrganizationFrameProps = Pick<
    ComponentProps<typeof Platform>,
    'activeTab' | 'tabs' | 'children' | 'navigationFallback' | 'sidebarHeader'
> & { organization: OrganizationIdentity; showSwitcher: boolean };

export function OrganizationFrame({
    organization,
    showSwitcher,
    activeTab,
    tabs,
    children,
    navigationFallback,
    sidebarHeader
}: OrganizationFrameProps) {
    const path = `/api/v1/organizations/${encodeURIComponent(organization.id)}`;
    const fetching = useIsFetching({
        predicate: (query) => {
            const request = query.queryKey[1];
            return (
                query.queryKey[0] === 'api' &&
                typeof request === 'string' &&
                (request === path || request.startsWith(`${path}/`))
            );
        }
    });

    return (
        <Platform
            action={<ProfileMenu />}
            breadcrumb={<OrganizationBreadcrumb organization={organization} />}
            sidebarHeader={
                sidebarHeader ?? (showSwitcher ? <OrganizationSwitcher organization={organization} /> : undefined)
            }
            navigationFallback={navigationFallback}
            activeTab={activeTab}
            tabs={tabs}
            toolbarAction={
                <div className="flex items-center gap-3">
                    {fetching > 0 && (
                        <Spinner aria-label="Refreshing organization" className="size-4 motion-reduce:animate-none" />
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={<Button variant="outline" size="icon" className="text-foreground" />}
                            aria-label="Settings"
                        >
                            <Settings aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="min-w-56" align="end" sideOffset={4} aria-label="Settings">
                            <DropdownMenuGroup>
                                <DropdownMenuLabel className="px-2 py-1.5">Settings</DropdownMenuLabel>
                            </DropdownMenuGroup>
                            <DropdownMenuGroup>
                                {Object.values(organizationSettings).map((item) => (
                                    <DropdownMenuItem
                                        key={item.id}
                                        className="gap-2 px-2 py-2"
                                        render={<Link to={`/orgs/${organization.id}/settings#${item.id}`} />}
                                    >
                                        <item.icon aria-hidden="true" className="text-muted-foreground" size={16} />
                                        {item.label}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            }
        >
            <PageContainer gap={8}>{children}</PageContainer>
        </Platform>
    );
}

/** Renders shared category navigation around organization pages. */
export default function OrganizationLayout() {
    const membership = useOutletContext<z.output<typeof zUserOrganizationMembership> | undefined>();
    const { organization = '' } = useParams();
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

    const activeTab =
        location.pathname.replace(/\/+$/, '') === `${base}/settings`
            ? `${base}/settings`
            : activeTag && activeTag.id !== tags?.[0]?.id
              ? `${base}?tag=${activeTag.id}`
              : base;

    return (
        <OrganizationFrame
            organization={membership?.organization ?? { id: organization }}
            showSwitcher
            activeTab={activeTab}
            sidebarHeader={membership === undefined ? <OrganizationHeaderLoading /> : undefined}
            navigationFallback={tags === undefined ? <OrganizationNavigationLoading /> : undefined}
            tabs={tags?.map((tag, index) => {
                const Icon = tabs.icons[tag.icon].component;

                return {
                    href: index === 0 ? base : `${base}?tag=${tag.id}`,
                    icon: <Icon aria-hidden="true" size={16} />,
                    label: tag.name
                };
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
