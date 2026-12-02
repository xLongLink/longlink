import type { z } from 'zod';
import * as tabs from '@/platform/tabs';
import type { ComponentProps } from 'react';
import { useApi } from '@/lib/hooks/use-api';
import { ApiBoundary } from '@/components/api';
import { ProfileMenu } from '@/platform/profile';
import { Button } from '@/components/shadcn/button';
import Platform from '@/components/layouts/platform';
import { PageContainer } from '@/components/layouts/page-container';
import { Link, Outlet, useLocation, useOutletContext } from 'react-router';
import { Boxes, Building2, CreditCard, Settings, Users } from 'lucide-react';
import { OrganizationBreadcrumb } from '@/components/ui/organization-breadcrumb';
import { OrganizationSwitcher, type OrganizationIdentity } from '@/components/ui/organization-switcher';
import { zOrganizationTagResponse, zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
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

type OrganizationFrameProps = Pick<ComponentProps<typeof Platform>, 'activeTab' | 'tabs' | 'children'> & {
    organization: OrganizationIdentity;
    showSwitcher: boolean;
};

export function OrganizationFrame({ organization, showSwitcher, activeTab, tabs, children }: OrganizationFrameProps) {
    return (
        <Platform
            action={<ProfileMenu />}
            breadcrumb={<OrganizationBreadcrumb organization={organization} />}
            sidebarHeader={showSwitcher ? <OrganizationSwitcher organization={organization} /> : undefined}
            activeTab={activeTab}
            tabs={tabs}
            toolbarAction={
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
                            <DropdownMenuItem
                                className="gap-2 px-2 py-2"
                                render={<Link to={`/orgs/${organization.id}/settings#general`} />}
                            >
                                <Building2 aria-hidden="true" className="text-muted-foreground" size={16} />
                                Organization
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                className="gap-2 px-2 py-2"
                                render={<Link to={`/orgs/${organization.id}/settings#usage`} />}
                            >
                                <CreditCard aria-hidden="true" className="text-muted-foreground" size={16} />
                                Billing
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                className="gap-2 px-2 py-2"
                                render={<Link to={`/orgs/${organization.id}/settings#members`} />}
                            >
                                <Users aria-hidden="true" className="text-muted-foreground" size={16} />
                                People
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                className="gap-2 px-2 py-2"
                                render={<Link to={`/orgs/${organization.id}/settings#solutions`} />}
                            >
                                <Boxes aria-hidden="true" className="text-muted-foreground" size={16} />
                                Solutions
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            }
        >
            <PageContainer gap={8}>{children}</PageContainer>
        </Platform>
    );
}

/** Renders shared category navigation around organization pages. */
export default function OrganizationLayout() {
    const membership = useOutletContext<z.output<typeof zUserOrganizationMembership>>();
    const [tags] = useApi(`/api/v1/organizations/${membership.organization.id}/tags`, zOrganizationTagResponse.array());
    const location = useLocation();
    const base = `/orgs/${membership.organization.id}`;

    // Category links share a pathname, so resolve selection from the query as well.
    const requestedTag = new URLSearchParams(location.search).get('tag');

    const activeTag = tags.find((tag) => tag.id === requestedTag) ?? tags[0];

    const activeTab =
        location.pathname.replace(/\/+$/, '') === `${base}/settings`
            ? `${base}/settings`
            : activeTag && activeTag.id !== tags[0]?.id
              ? `${base}?tag=${activeTag.id}`
              : base;

    return (
        <OrganizationFrame
            organization={membership.organization}
            showSwitcher
            activeTab={activeTab}
            tabs={tags.map((tag, index) => {
                const Icon = tabs.icons[tag.icon].component;

                return {
                    href: index === 0 ? base : `${base}?tag=${tag.id}`,
                    icon: <Icon aria-hidden="true" size={16} />,
                    label: tag.name
                };
            })}
        >
            <ApiBoundary>
                <Outlet context={{ ...membership, tags, activeTag } satisfies OrganizationContext} />
            </ApiBoundary>
        </OrganizationFrame>
    );
}
