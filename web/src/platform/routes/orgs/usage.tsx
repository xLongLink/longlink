import { Button, Card, Heading, Link, Progress, Separator, Stack, Text } from '@xlonglink/core/ui';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';

import { ApiBoundary } from '@/components/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useApi } from '@/lib/hooks/use-api';

import { type CapacitySection, type OrganizationUsage, sections } from './capacity';
import { CapacityEditor } from './capacity-editor';

const capacityFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

interface UsageProps {
    section: CapacitySection;
    usage: OrganizationUsage;
    base: string;
}

function DatabaseStatus({ usage }: { usage: OrganizationUsage }) {
    let databaseStatus = 'Database unavailable.';
    if (usage.database_state === 'sleeping') databaseStatus = 'Database sleeping.';
    if (usage.database_state === 'waking') databaseStatus = 'Database waking…';

    return (
        <>
            <Text as="p" size="sm" role={usage.database_state === 'failed' ? 'alert' : 'status'}>
                {databaseStatus}
            </Text>
            <Progress
                label="Disk"
                value={0}
                max={usage.database_storage_bytes}
                valueText={`- / ${capacityFormatter.format(usage.database_storage_bytes / 1024 ** 3)} GiB`}
            />
        </>
    );
}

function UsageDetails({ section, usage, base }: UsageProps) {
    const { title } = sections[section];
    if (section === 'database' && usage.database_state !== 'available') {
        return <DatabaseStatus usage={usage} />;
    }
    if (section === 'compute') {
        return null;
    }

    return (
        <ApiBoundary
            fallback={
                <Text as="p" size="sm" tone="muted">
                    Loading {title.toLowerCase()} usage…
                </Text>
            }
            fallbackRender={({ resetErrorBoundary }) => (
                <Stack direction="horizontal" gap={3} align="center" wrap="wrap">
                    <Text size="sm" tone="muted">
                        {title} usage unavailable.
                    </Text>
                    <Button type="button" variant="outline" size="sm" onClick={resetErrorBoundary}>
                        Retry {title.toLowerCase()} usage
                    </Button>
                </Stack>
            )}
        >
            <StorageUsage base={base} section={section} />
        </ApiBoundary>
    );
}

function canEdit(section: CapacitySection, usage: OrganizationUsage) {
    return section === 'database' || usage.has_payment_method;
}

interface CapacityActionsProps {
    section: CapacitySection;
    usage: OrganizationUsage;
    onEdit?: (section: CapacitySection) => void;
}

function CapacityActions({ section, usage, onEdit }: CapacityActionsProps) {
    return (
        <Stack direction="horizontal" wrap="wrap" justify="end" gap={2}>
            {section === 'compute' && (
                <Link variant="outline" size="sm" href="/pricing/" target="_blank">
                    See prices
                    <ExternalLink size="1rem" aria-hidden="true" />
                </Link>
            )}
            {onEdit &&
                (canEdit(section, usage) ? (
                    <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={usage.status === 'creating'}
                        onClick={() => onEdit(section)}
                    >
                        Edit
                    </Button>
                ) : (
                    <Link href="#payment-methods" variant="primary" size="sm">
                        Add Card
                    </Link>
                ))}
        </Stack>
    );
}

function CapacityCard({ base, ...actions }: CapacityActionsProps & { base: string }) {
    const { section, usage } = actions;
    const { title, fields } = sections[section];
    return (
        <Card title={title} action={<CapacityActions {...actions} />}>
            <Stack gap={4}>
                {section === 'compute' && (
                    <Progress
                        value={usage.solutions}
                        max={usage.max_solutions}
                        label="Solutions"
                        showValue
                        valueText={`${usage.solutions} / ${usage.max_solutions}`}
                    />
                )}
                {fields.map(({ key, label, scale, unit, field }) => {
                    if (key === 'storage') return null;
                    return (
                        <Progress
                            key={key}
                            label={label}
                            value={0}
                            max={usage[field]}
                            valueText={`- / ${capacityFormatter.format(usage[field] / scale)} ${unit}`}
                        />
                    );
                })}
                <UsageDetails section={section} usage={usage} base={base} />
            </Stack>
        </Card>
    );
}

/** Shows independently purchased compute, database, and file capacity. */
export default function Usage({ base, canManage }: { base: string; canManage: boolean }) {
    const [usage, invalidate] = useApi(`${base}/usage`, schemas.zOrganizationUsage, {
        refetchInterval: (query) =>
            query.state.data?.status === 'creating' || query.state.data?.database_state === 'waking' ? 5000 : false
    });
    const [editor, setEditor] = useState<CapacitySection | null>(null);

    return (
        <Stack gap={4}>
            <Heading level={2}>Usage</Heading>
            <Separator />
            <Stack gap={4}>
                {(['compute', 'database', 'storage'] as const).map((section) => (
                    <CapacityCard
                        key={section}
                        section={section}
                        base={base}
                        usage={usage}
                        onEdit={canManage ? setEditor : undefined}
                    />
                ))}
                {usage.status === 'creating' && (
                    <Text as="p" role="status">
                        Applying capacity changes…
                    </Text>
                )}
                {usage.status === 'failed' && (
                    <Text as="p" role="alert">
                        Capacity update failed.
                    </Text>
                )}
                {editor && canManage && canEdit(editor, usage) && (
                    <CapacityEditor
                        key={editor}
                        base={base}
                        usage={usage}
                        section={editor}
                        onSaved={invalidate}
                        onClose={() => setEditor(null)}
                    />
                )}
            </Stack>
        </Stack>
    );
}

/** Keeps each pool's live byte measurements independent of capacity editing. */
function StorageUsage({ base, section }: { base: string; section: 'database' | 'storage' }) {
    const [usage] = useApi(`${base}/${section}`, schemas.zOrganizationByteUsage);
    return (
        <Progress
            value={usage.space_used}
            max={usage.quota_bytes}
            label={section === 'database' ? 'Disk' : 'Files'}
            showValue
            valueText={`${(usage.space_used / 1024 ** 3).toLocaleString(undefined, { maximumFractionDigits: 3 })} / ${capacityFormatter.format(usage.quota_bytes / 1024 ** 3)} GiB`}
        />
    );
}
