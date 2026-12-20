import Usage from './usage';
import { api } from '@/lib/api';
import TabsSection from './tags';
import Invoices from './invoices';
import Registries from './registries';
import MembersSection from './members';
import { ChevronDown } from 'lucide-react';
import InvitationsSection from './invitations';
import PaymentMethods from './payment-methods';
import { ApiBoundary } from '@/components/api';
import SolutionSettings from './solution-settings';
import { useConfirm } from '@xlonglink/core/hooks';
import * as permissions from '@/platform/permissions';
import { Collapsible } from '@base-ui/react/collapsible';
import { useLocation, useOutletContext } from 'react-router';
import { organizationSettings } from '@/platform/organization-settings';
import type { OrganizationContext } from '@/platform/layouts/organization';
import { SettingsLayout, SettingsLink } from '@/platform/layouts/settings';
import { Text, Stack, Avatar, Heading, Button, ConfirmationProvider, Separator } from '@xlonglink/core/ui';

/** Shares organization identity and permissions while sections own resource lifetimes. */
export default function OrganizationSettings() {
    const membership = useOutletContext<OrganizationContext>();
    const { organization, role, tags } = membership;
    const base = `/api/v1/organizations/${organization.id}`;
    const requested = useLocation().hash.slice(1);
    const canMaintain = permissions.canMaintain(role);
    const isOwner = role === 'owner';

    const general = {
        id: organizationSettings.organization.id,
        label: 'General',
        content: (
            <GeneralSection
                base={base}
                tags={tags}
                name={organization.name}
                canMaintain={canMaintain}
                canDelete={isOwner}
            />
        )
    };
    const groups = [
        {
            ...organizationSettings.organization,
            sections: [
                general,
                {
                    id: 'private-registries',
                    label: 'Private registries',
                    content: <Registries base={base} canMaintain={canMaintain} />
                }
            ]
        },
        {
            ...organizationSettings.billing,
            sections: [
                {
                    id: organizationSettings.billing.id,
                    label: 'Usage',
                    content: <Usage base={base} canManage={isOwner} />
                },
                {
                    id: 'payment-methods',
                    label: 'Payment Methods',
                    content: <PaymentMethods base={base} canManage={isOwner} />
                },
                { id: 'invoices', label: 'Invoices', content: <Invoices base={base} canManage={isOwner} /> }
            ]
        },
        {
            ...organizationSettings.people,
            sections: [
                {
                    id: organizationSettings.people.id,
                    label: 'Members',
                    content: <MembersSection base={base} role={role} />
                },
                { id: 'invitations', label: 'Invitations', content: <InvitationsSection base={base} role={role} /> }
            ]
        }
    ];
    const solutions = { ...organizationSettings.solutions, content: <SolutionSettings membership={membership} /> };
    const section =
        [solutions, ...groups.flatMap((group) => group.sections)].find((item) => item.id === requested) ?? general;

    return (
        <Stack gap={8}>
            <title>Organization Settings | LongLink</title>
            <Stack direction="horizontal" gap={3} align="center">
                <Avatar shape="rounded" name={organization.name} />
                <Stack gap={0}>
                    <Heading level={1} size={4}>
                        {organization.name}
                    </Heading>
                    <Text size="xs" tone="muted">
                        Organization
                    </Text>
                </Stack>
            </Stack>
            <SettingsLayout
                navigation={
                    <>
                        {groups.map((group) => (
                            <Collapsible.Root key={group.label} defaultOpen>
                                <Collapsible.Trigger className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-accent [&_svg]:size-4">
                                    <group.icon aria-hidden="true" />
                                    {group.label}
                                    <ChevronDown className="ms-auto in-data-open:rotate-180" aria-hidden="true" />
                                </Collapsible.Trigger>
                                <Collapsible.Panel>
                                    <div className="flex flex-col gap-0.5 ps-6">
                                        {group.sections.map((item) => (
                                            <SettingsLink active={section.id} id={item.id} key={item.id}>
                                                {item.label}
                                            </SettingsLink>
                                        ))}
                                    </div>
                                </Collapsible.Panel>
                            </Collapsible.Root>
                        ))}
                        <SettingsLink active={section.id} id={solutions.id}>
                            <solutions.icon className="size-4" aria-hidden="true" />
                            {solutions.label}
                        </SettingsLink>
                    </>
                }
            >
                <ApiBoundary key={section.id}>
                    <ConfirmationProvider key={organization.id}>{section.content}</ConfirmationProvider>
                </ApiBoundary>
            </SettingsLayout>
        </Stack>
    );
}

/** Shows shared navigation categories and owner-only organization deletion. */
function GeneralSection({
    base,
    tags,
    name,
    canMaintain,
    canDelete
}: {
    base: string;
    tags: OrganizationContext['tags'];
    name: string;
    canMaintain: boolean;
    canDelete: boolean;
}) {
    const confirm = useConfirm();

    return (
        <Stack gap={4}>
            <div className="flex flex-col justify-end min-h-8">
                <Heading level={2} trim>
                    General
                </Heading>
            </div>
            <Separator />
            <TabsSection base={base} tags={tags} canMaintain={canMaintain} />
            {canDelete && (
                <Stack gap={3}>
                    <div className="flex flex-col text-red-600 dark:text-red-400">
                        <Heading level={3} size={4}>
                            Danger zone
                        </Heading>
                    </div>
                    <div className="flex flex-wrap items-center justify-between p-4 gap-4 rounded-lg border border-red-600 dark:border-red-400">
                        <Stack gap={0}>
                            <Text weight="bold">Delete this organization</Text>
                            <Text tone="muted">Once deleted, it will be gone forever. Please be certain.</Text>
                        </Stack>
                        <Button
                            variant="destructive"
                            onClick={() =>
                                confirm({
                                    title: 'Delete organization',
                                    description: `Delete ${name}? Once deleted, it will be gone forever. Please be certain.`,
                                    actionLabel: 'Delete',
                                    actionVariant: 'destructive',
                                    onAction: async () => {
                                        await api.delete(base);
                                        window.location.assign('/user/organizations');
                                    }
                                })
                            }
                        >
                            Delete
                        </Button>
                    </div>
                </Stack>
            )}
        </Stack>
    );
}
