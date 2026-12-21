import Usage from './usage';
import { api } from '@/lib/api';
import TabsSection from './tags';
import Invoices from './invoices';
import Registries from './registries';
import MembersSection from './members';
import type { ReactNode } from 'react';
import InvitationsSection from './invitations';
import PaymentMethods from './payment-methods';
import { ApiBoundary } from '@/components/api';
import { useOutletContext } from 'react-router';
import SolutionSettings from './solution-settings';
import { useConfirm } from '@xlonglink/core/hooks';
import * as permissions from '@/platform/permissions';
import { SettingsMenu } from '@/platform/layouts/settings';
import { organizationSettings } from '@/platform/organization-settings';
import type { OrganizationContext } from '@/platform/layouts/organization';
import { Box, Text, Stack, Avatar, Heading, Button, ConfirmationProvider, Separator } from '@xlonglink/core/ui';

function panel(value: string, label: string, content: ReactNode) {
    return {
        value,
        label,
        content: (
            <ApiBoundary key={value}>
                <ConfirmationProvider>{content}</ConfirmationProvider>
            </ApiBoundary>
        )
    };
}

/** Shares organization identity and permissions while sections own resource lifetimes. */
export default function OrganizationSettings() {
    const membership = useOutletContext<OrganizationContext>();
    const { organization, role, tags } = membership;
    const base = `/api/v1/organizations/${organization.id}`;
    const canMaintain = permissions.canMaintain(role);
    const isOwner = role === 'owner';

    const { billing, people, solutions } = organizationSettings;
    const general = (
        <GeneralSection
            base={base}
            tags={tags}
            name={organization.name}
            canMaintain={canMaintain}
            canDelete={isOwner}
        />
    );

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
            <SettingsMenu
                key={organization.id}
                items={[
                    {
                        type: 'submenu',
                        defaultOpen: true,
                        label: organizationSettings.organization.label,
                        icon: organizationSettings.organization.icon,
                        items: [
                            panel(organizationSettings.organization.value, 'General', general),
                            panel(
                                'private-registries',
                                'Private registries',
                                <Registries base={base} canMaintain={canMaintain} />
                            )
                        ]
                    },
                    {
                        type: 'submenu',
                        defaultOpen: true,
                        label: billing.label,
                        icon: billing.icon,
                        items: [
                            panel(billing.value, 'Usage', <Usage base={base} canManage={isOwner} />),
                            panel(
                                'payment-methods',
                                'Payment Methods',
                                <PaymentMethods base={base} canManage={isOwner} />
                            ),
                            panel('invoices', 'Invoices', <Invoices base={base} canManage={isOwner} />)
                        ]
                    },
                    {
                        type: 'submenu',
                        defaultOpen: true,
                        label: people.label,
                        icon: people.icon,
                        items: [
                            panel(people.value, 'Members', <MembersSection base={base} role={role} />),
                            panel('invitations', 'Invitations', <InvitationsSection base={base} role={role} />)
                        ]
                    },
                    {
                        ...panel(solutions.value, solutions.label, <SolutionSettings membership={membership} />),
                        icon: solutions.icon
                    }
                ]}
            />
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
            <Box minHeight="2rem" align="end">
                <Heading level={2} trim>
                    General
                </Heading>
            </Box>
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
