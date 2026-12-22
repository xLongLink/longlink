import { useConfirm } from '@xlonglink/core/hooks';
import { Dashboard, DashboardLoading } from '@xlonglink/core/layouts';
import { Avatar, Box, Button, Card, ConfirmationProvider, Heading, Separator, Stack, Text } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';

import { ApiBoundary } from '@/components/api';
import { api } from '@/lib/api';
import { SettingsMenu } from '@/platform/components/settings-menu';
import { type OrganizationContext, useOrganization } from '@/platform/hooks/use-organization';
import { organizationSettings } from '@/platform/organization-settings';
import * as permissions from '@/platform/permissions';

import InvitationsSection from './invitations';
import Invoices from './invoices';
import MembersSection from './members';
import PaymentMethods from './payment-methods';
import Registries from './registries';
import SolutionSettings from './solution-settings';
import TabsSection from './tags';
import Usage from './usage';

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

function billingMenu(base: string, isOwner: boolean) {
    const { billing } = organizationSettings;
    return {
        type: 'submenu' as const,
        defaultOpen: true,
        label: billing.label,
        icon: billing.icon,
        items: [
            panel(billing.value, 'Usage', <Usage base={base} canManage={isOwner} />),
            panel('payment-methods', 'Payment Methods', <PaymentMethods base={base} canManage={isOwner} />),
            panel('invoices', 'Invoices', <Invoices base={base} canManage={isOwner} />)
        ]
    };
}

function peopleMenu(base: string, role: OrganizationContext['role']) {
    const { people } = organizationSettings;
    return {
        type: 'submenu' as const,
        defaultOpen: true,
        label: people.label,
        icon: people.icon,
        items: [
            panel(people.value, 'Members', <MembersSection base={base} role={role} />),
            panel('invitations', 'Invitations', <InvitationsSection base={base} role={role} />)
        ]
    };
}

function SettingsHeader({ name }: { name: string }) {
    return (
        <Stack direction="horizontal" gap={3} align="center">
            <Avatar shape="rounded" name={name} />
            <Stack gap={0}>
                <Heading level={1} size={4}>
                    {name}
                </Heading>
                <Text size="xs" tone="muted">
                    Organization
                </Text>
            </Stack>
        </Stack>
    );
}

/** Shares organization identity and permissions while sections own resource lifetimes. */
export default function OrganizationSettings() {
    const { membership, dashboard } = useOrganization();
    return (
        <Dashboard {...dashboard} loading={!membership && 'Loading organization'}>
            <Stack fill container={1056} gap={8} padding={2}>
                <ApiBoundary fallback={<DashboardLoading label="Loading organization" />}>
                    {membership && <SettingsSections membership={membership} />}
                </ApiBoundary>
            </Stack>
        </Dashboard>
    );
}

export function SettingsSections({ membership }: { membership: OrganizationContext }) {
    const { organization, role, tags } = membership;
    const base = `/api/v1/organizations/${organization.id}`;
    const canMaintain = permissions.canMaintain(role);
    const isOwner = role === 'owner';

    const { solutions } = organizationSettings;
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
            <SettingsHeader name={organization.name} />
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
                    billingMenu(base, isOwner),
                    peopleMenu(base, role),
                    {
                        ...panel(solutions.value, solutions.label, <SolutionSettings membership={membership} />),
                        icon: solutions.icon
                    }
                ]}
            />
        </Stack>
    );
}

function DeleteOrganization({ name, base }: { name: string; base: string }) {
    const confirm = useConfirm();
    const warning = 'Once deleted, it will be gone forever. Please be certain.';

    function handleDelete() {
        confirm({
            title: 'Delete organization',
            description: `Delete ${name}? ${warning}`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(base);
                window.location.assign('/user/organizations');
            }
        });
    }

    return (
        <Stack gap={3}>
            <Heading level={3} size={4}>
                <Text tone="destructive">Danger zone</Text>
            </Heading>
            <Card
                title="Delete this organization"
                description={warning}
                action={
                    <Button variant="destructive" onClick={handleDelete}>
                        Delete
                    </Button>
                }
            />
        </Stack>
    );
}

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
    return (
        <Stack gap={4}>
            <Box minHeight="2rem" align="end">
                <Heading level={2} trim>
                    General
                </Heading>
            </Box>
            <Separator />
            <TabsSection base={base} tags={tags} canMaintain={canMaintain} />
            {canDelete && <DeleteOrganization base={base} name={name} />}
        </Stack>
    );
}
