import { useMutation, useQueryClient, useSuspenseQueries } from '@tanstack/react-query';
import {
    Avatar,
    Button,
    Dialog,
    Empty,
    Select,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    Text
} from '@xlonglink/core/ui';
import { useState } from 'react';
import type { z } from 'zod';

import { ApiBoundary } from '@/components/api';
import { api } from '@/lib/api';
import { useApiError } from '@/lib/errors';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { apiQueryOptions } from '@/lib/react-query';

export function SolutionPermissionsDialog({
    solutionId,
    organizationId,
    onClose
}: {
    onClose: () => void;
    solutionId: string;
    organizationId: string;
}) {
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="Solution permissions"
            size="lg"
        >
            <ApiBoundary key={solutionId}>
                <SolutionPermissions solutionId={solutionId} organizationId={organizationId} onClose={onClose} />
            </ApiBoundary>
        </Dialog>
    );
}

/** Assigns SDK-defined Solution roles without changing organization roles. */
function SolutionPermissions({
    solutionId,
    organizationId,
    onClose
}: {
    solutionId: string;
    organizationId: string;
    onClose: () => void;
}) {
    const base = `/api/v1/solutions/${solutionId}`;

    // Load independent settings and membership data together.
    const [{ data: settings }, { data: members }] = useSuspenseQueries({
        queries: [
            apiQueryOptions(`${base}/permissions`, schemas.zPermissionSettings),
            apiQueryOptions(
                `/api/v1/organizations/${organizationId}/members`,
                schemas.zOrganizationMemberAccessResponse.array()
            )
        ]
    });

    return (
        <Stack gap={4}>
            {settings.roles.length === 0 ? (
                <span>Rebuild and deploy the Solution to load its roles.</span>
            ) : (
                <MemberPermissions
                    key={`${solutionId}:${settings.revision_id}`}
                    base={base}
                    members={members}
                    settings={settings}
                    onClose={onClose}
                />
            )}
        </Stack>
    );
}

interface MemberProps {
    base: string;
    members: z.output<typeof schemas.zOrganizationMemberAccessResponse>[];
    settings: z.output<typeof schemas.zPermissionSettings>;
    onClose: () => void;
}

function usePermissions({ base, members, settings, onClose }: MemberProps) {
    const client = useQueryClient();
    const reportError = useApiError();
    const [roles, setRoles] = useState(() => new Map<string, string>());

    // Load independent assignments together so every member appears in the table.
    const assignments = useSuspenseQueries({
        queries: members.map(({ user }) => apiQueryOptions(`${base}/members/${user.id}/access`, schemas.zMemberAccess))
    });

    async function saveRole(userId: string, selected: string) {
        const role = selected === '' ? null : selected;
        const path = `${base}/members/${userId}/access`;
        await api.put(path, { json: schemas.zAccessUpdate.parse({ role, revision_id: settings.revision_id }) });
        client.setQueryData<z.output<typeof schemas.zMemberAccess>>(['api', path], (current) =>
            current ? { ...current, role } : current
        );
        setRoles((current) => {
            const updated = new Map(current);
            updated.delete(userId);
            return updated;
        });
    }

    // Acknowledge each saved assignment before proceeding so failed saves can be retried safely.
    const save = useMutation({
        retry: false,
        networkMode: 'always',
        mutationFn: async () => {
            for (const { user } of members) {
                const selected = roles.get(user.id);
                if (selected !== undefined) await saveRole(user.id, selected);
            }
        },
        onError: reportError,
        onSuccess: onClose
    });

    return { roles, setRoles, save, assignments, members, settings };
}

function PermissionRows({ roles, setRoles, save, assignments, members, settings }: ReturnType<typeof usePermissions>) {
    return (
        <>
            {members.map(({ user }, index) => (
                <TableRow key={user.id}>
                    <TableCell>
                        <Stack direction="horizontal" gap={3} align="center">
                            <Avatar name={user.name} src={user.avatar} />
                            <Stack gap={0}>
                                <span>{user.name}</span>
                                <Text size="xs" tone="muted">
                                    {user.email}
                                </Text>
                            </Stack>
                        </Stack>
                    </TableCell>
                    <TableCell>
                        <Select
                            disabled={save.isPending}
                            value={roles.get(user.id) ?? assignments[index].data.role ?? ''}
                            aria-label={`Role for ${user.name}`}
                            options={[
                                { value: '', label: 'No access' },
                                ...settings.roles.map((value) => ({ value, label: value }))
                            ]}
                            onChange={(role) =>
                                setRoles((current) => {
                                    const updated = new Map(current);
                                    const value = role ?? '';
                                    if (value === (assignments[index].data.role ?? '')) {
                                        updated.delete(user.id);
                                    } else {
                                        updated.set(user.id, value);
                                    }

                                    return updated;
                                })
                            }
                        />
                    </TableCell>
                </TableRow>
            ))}
        </>
    );
}

/** Loads member assignments and saves only edited roles, retaining unsaved changes after a failure. */
function MemberPermissions(props: MemberProps) {
    const state = usePermissions(props);
    const { roles, save, members } = state;
    const { onClose } = props;
    return (
        <Stack gap={4}>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Member</TableHead>
                        <TableHead>Role</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    <PermissionRows {...state} />
                    {members.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={2} align="center">
                                <Empty title="No data" />
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
            <Stack direction="horizontal" gap={2} justify="end">
                <Button size="sm" variant="ghost" disabled={save.isPending} onClick={onClose}>
                    Cancel
                </Button>
                <Button
                    size="sm"
                    aria-busy={save.isPending || undefined}
                    disabled={save.isPending || roles.size === 0}
                    onClick={() => save.mutate()}
                >
                    Save
                </Button>
            </Stack>
        </Stack>
    );
}
