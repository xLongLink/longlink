import { useQueryClient } from '@tanstack/react-query';
import { useConfirm } from '@xlonglink/core/hooks';
import { DashboardLoading } from '@xlonglink/core/layouts';
import { Box, Button, Card, Heading, Separator, Stack, Text } from '@xlonglink/core/ui';
import { useLocation, useNavigate, useOutletContext } from 'react-router';

import { ApiBoundary, ApiConfirmationProvider } from '@/components/api';
import { api } from '@/lib/api';
import type { OrganizationContext } from '@/platform/layouts/organization-access';
import * as permissions from '@/platform/permissions';

import InvitationsSection from './invitations';
import Invoices from './invoices';
import MembersSection from './members';
import { type SettingsPanel, settingsPanel } from './navigation';
import PaymentMethods from './payment-methods';
import Registries from './registries';
import SolutionSettings from './solution-settings';
import TabsSection from './tags';
import Usage from './usage';

/** Shares organization identity and permissions while sections own resource lifetimes. */
export default function OrganizationSettings() {
    const { hash } = useLocation();
    const membership = useOutletContext<OrganizationContext>();
    const { organization, role, tags } = membership;
    const base = `/api/v1/organizations/${organization.id}`;
    const canMaintain = permissions.canMaintain(role);
    const isOwner = role === 'owner';

    const general = (
        <Stack gap={4}>
            <Box minHeight="2rem" align="end">
                <Heading level={2} trim>
                    General
                </Heading>
            </Box>
            <Separator />
            {tags ? (
                <TabsSection base={base} tags={tags} canMaintain={canMaintain} />
            ) : (
                <DashboardLoading label="Loading tabs" />
            )}
            {isOwner && <DeleteOrganization base={base} name={organization.name} />}
        </Stack>
    );

    const panels = {
        general,
        'private-registries': <Registries base={base} canMaintain={canMaintain} />,
        usage: <Usage base={base} canManage={isOwner} />,
        'payment-methods': <PaymentMethods base={base} canManage={isOwner} />,
        invoices: <Invoices base={base} canManage={isOwner} />,
        members: <MembersSection base={base} role={role} />,
        invitations: <InvitationsSection base={base} role={role} />,
        solutions: <SolutionSettings membership={membership} />
    } satisfies Record<SettingsPanel, React.ReactNode>;
    return (
        <ApiBoundary key={hash}>
            <title>Organization Settings | LongLink</title>
            <ApiConfirmationProvider>{panels[settingsPanel(hash)]}</ApiConfirmationProvider>
        </ApiBoundary>
    );
}

function DeleteOrganization({ name, base }: { name: string; base: string }) {
    const confirm = useConfirm();
    const navigate = useNavigate();
    const client = useQueryClient();
    const warning = 'Once deleted, it will be gone forever. Please be certain.';

    function handleDelete() {
        confirm({
            title: 'Delete organization',
            description: `Delete ${name}? ${warning}`,
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(base);
                await navigate('/editor/user/organizations', { replace: true });
                client.removeQueries({ queryKey: ['api', base] });
                await client.invalidateQueries({ queryKey: ['api', '/api/v1/me/organizations'] });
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
