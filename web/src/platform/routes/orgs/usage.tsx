import { z } from 'zod';
import { useState } from 'react';
import type { FocusEvent } from 'react';
import { api, ApiError } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { ExternalLink } from 'lucide-react';
import { useApi } from '@/lib/hooks/use-api';
import { ApiBoundary } from '@/components/api';
import { Input } from '@/components/shadcn/input';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from '@/components/longlink/action/link';
import { Text } from '@/components/longlink/display/text';
import { Separator } from '@/components/shadcn/separator';
import { Stack } from '@/components/longlink/layout/stack';
import { Button } from '@/components/longlink/action/button';
import { Dialog } from '@/components/longlink/layout/dialog';
import { Heading } from '@/components/longlink/display/heading';
import { Progress } from '@/components/longlink/display/progress';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { Card, CardHeader, CardContent } from '@/components/shadcn/card';
import { Field, FieldError, FieldLabel, FieldDescription } from '@/components/shadcn/field';

const resources = [
    { key: 'cpu', label: 'CPU', unit: 'vCPU', units: 4, scale: 1000 },
    { key: 'ram', label: 'RAM', unit: 'MiB', units: 1 / 64, scale: 1024 ** 2 },
    { key: 'storage', label: 'Storage', unit: 'GiB', units: 1, scale: 1024 ** 3 }
] as const;

const sections = {
    compute: {
        title: 'Compute',
        fields: { cpu: 'compute_cpu_millicores', ram: 'compute_ram_bytes' },
        color: 'bg-blue-500/10'
    },
    database: {
        title: 'Database',
        fields: { cpu: 'database_cpu_millicores', ram: 'database_ram_bytes', storage: 'database_storage_bytes' },
        color: 'bg-violet-500/10'
    },
    storage: { title: 'Storage', fields: { storage: 'storage_bytes' }, color: 'bg-emerald-500/10' }
} as const;

type ResourceKey = (typeof resources)[number]['key'];
type OrganizationUsage = z.output<typeof schemas.zOrganizationUsage>;
type CapacitySection = keyof typeof sections;
type CapacityField = keyof z.output<typeof schemas.zOrganizationUsageUpdate>;

const capacityFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function capacityMinimum(field: CapacityField, units: number, scale: number) {
    const schema = schemas.zOrganizationUsageUpdate.shape[field];
    return Math.max(1, Math.ceil((schema.minValue ?? 0) / (scale / units))) / units;
}

/** Shows independently purchased compute, database, and file capacity. */
export default function Usage({ base, canManage }: { base: string; canManage: boolean }) {
    const [usage, invalidate] = useApi(`${base}/usage`, schemas.zOrganizationUsage, {
        refetchInterval: (query) =>
            query.state.data?.status === 'creating' || query.state.data?.database_state === 'waking' ? 5000 : false
    });
    const [editor, setEditor] = useState<CapacitySection | null>(null);
    const editing = canManage && (editor === 'database' || usage.has_payment_method) ? editor : null;

    return (
        <Stack gap={4}>
            <Stack gap={0} justify="end" className="min-h-8">
                <Heading level={2} trim>
                    Usage
                </Heading>
            </Stack>
            <Separator />
            <Stack gap={4}>
                {(['compute', 'database', 'storage'] as const).map((section) => {
                    const { title, color } = sections[section];
                    const cardFields: Partial<Record<ResourceKey, CapacityField>> = sections[section].fields;
                    return (
                        <Card key={section} className="pt-0">
                            <CardHeader
                                className={`flex flex-col items-stretch gap-2 border-b py-2 [.border-b]:pb-2 sm:flex-row sm:items-center sm:justify-between ${color}`}
                            >
                                <Heading level={3} size={4}>
                                    {title}
                                </Heading>
                                <Stack direction="horizontal" wrap="wrap" justify="end" gap={2} className="sm:ml-auto">
                                    {section === 'compute' && (
                                        <Link variant="outline" size="sm" href="/pricing/" target="_blank">
                                            See prices
                                            <ExternalLink className="size-4" aria-hidden="true" />
                                        </Link>
                                    )}
                                    {canManage && section !== 'database' && !usage.has_payment_method && (
                                        <Link href="#payment-methods" variant="primary" size="sm">
                                            Add Card
                                        </Link>
                                    )}
                                    {canManage && (section === 'database' || usage.has_payment_method) && (
                                        <Button
                                            type="button"
                                            variant="primary"
                                            size="sm"
                                            disabled={usage.status === 'creating'}
                                            onClick={() => setEditor(section)}
                                        >
                                            Edit
                                        </Button>
                                    )}
                                </Stack>
                            </CardHeader>
                            <CardContent className="flex flex-col gap-4">
                                {section === 'compute' && (
                                    <Progress
                                        value={usage.solutions}
                                        max={usage.max_solutions}
                                        label="Solutions"
                                        showValue
                                        valueText={`${usage.solutions} / ${usage.max_solutions}`}
                                    />
                                )}
                                {resources.map(({ key, label, scale, unit }) => {
                                    const field = cardFields[key];
                                    if (!field || key === 'storage') return null;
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
                                {section === 'database' && usage.database_state !== 'available' ? (
                                    <>
                                        <Text
                                            as="p"
                                            size="sm"
                                            role={usage.database_state === 'failed' ? 'alert' : 'status'}
                                        >
                                            {usage.database_state === 'sleeping'
                                                ? 'Database sleeping.'
                                                : usage.database_state === 'waking'
                                                  ? 'Database waking…'
                                                  : 'Database unavailable.'}
                                        </Text>
                                        <Progress
                                            label="Disk"
                                            value={0}
                                            max={usage.database_storage_bytes}
                                            valueText={`- / ${capacityFormatter.format(usage.database_storage_bytes / 1024 ** 3)} GiB`}
                                        />
                                    </>
                                ) : section !== 'compute' ? (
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
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={resetErrorBoundary}
                                                >
                                                    Retry {title.toLowerCase()} usage
                                                </Button>
                                            </Stack>
                                        )}
                                    >
                                        <StorageUsage base={base} section={section} />
                                    </ApiBoundary>
                                ) : null}
                            </CardContent>
                        </Card>
                    );
                })}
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
                {editing && (
                    <CapacityEditor
                        key={editing}
                        base={base}
                        usage={usage}
                        section={editing}
                        onSaved={invalidate}
                        onClose={() => setEditor(null)}
                    />
                )}
            </Stack>
        </Stack>
    );
}

function CapacityEditor({
    base,
    usage,
    section,
    onSaved,
    onClose
}: {
    base: string;
    usage: OrganizationUsage;
    section: CapacitySection;
    onSaved: () => Promise<void>;
    onClose: () => void;
}) {
    const fields: Partial<Record<ResourceKey, CapacityField>> = sections[section].fields;
    const activeResources = resources.flatMap((resource) => {
        const field = fields[resource.key];
        if (!field) return [];
        return [{ ...resource, field, minimum: capacityMinimum(field, resource.units, resource.scale) }];
    });
    const capacitySchema = z.object(
        Object.fromEntries(
            activeResources.map(({ key, label }) => [
                key,
                z.number({ error: `Enter a valid ${key === 'storage' ? 'storage' : label} amount.` })
            ])
        )
    );
    const form = useForm({
        resolver: zodResolver(
            capacitySchema.superRefine((values, context) => {
                for (const { key, label, unit, units, scale, field, minimum } of activeResources) {
                    const schema = schemas.zOrganizationUsageUpdate.shape[field];
                    const value = values[key];
                    if (value < minimum) {
                        context.addIssue({ code: 'custom', path: [key], message: `Minimum ${minimum} ${unit}.` });
                    } else if (!Number.isSafeInteger(value * units)) {
                        context.addIssue({
                            code: 'custom',
                            path: [key],
                            message: `Enter ${label} in increments of ${1 / units} ${unit}.`
                        });
                    } else if (!schema.safeParse(value * scale).success) {
                        context.addIssue({ code: 'custom', path: [key], message: `Enter a smaller ${label} amount.` });
                    }
                }
            })
        ),
        defaultValues: Object.fromEntries(
            activeResources.map(({ key, field, minimum, scale, units }) => [
                key,
                Math.max(minimum, Math.ceil(usage[field] / (scale / units)) / units)
            ])
        )
    });
    const submit = useSubmit(
        async (capacity: z.output<typeof capacitySchema>) => {
            const allocation = { ...usage };
            for (const { key, scale, field } of activeResources) {
                allocation[field] = capacity[key] * scale;
            }
            const json = schemas.zOrganizationUsageUpdate.parse(allocation);
            await api.patch(`${base}/usage`, { json });
            await onSaved();
            onClose();
        },
        {
            onError: (error) =>
                form.setError('root', {
                    message: error instanceof ApiError ? error.message : 'Could not save capacity. Please try again.'
                })
        }
    );

    return (
        <Dialog
            open
            showHeader={false}
            bodyPadding={false}
            dismissible={!form.formState.isSubmitting}
            title={`Edit ${sections[section].title.toLowerCase()} capacity`}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <form
                onSubmit={form.handleSubmit(submit)}
                noValidate
                aria-busy={form.formState.isSubmitting}
                className="grid min-h-full grid-cols-1 items-center sm:grid-cols-2"
            >
                <fieldset
                    disabled={form.formState.isSubmitting}
                    className="flex min-w-0 flex-col gap-4 border-0 p-6"
                    aria-label={`${sections[section].title} capacity`}
                >
                    <Heading level={2} size={4}>
                        Edit {sections[section].title.toLowerCase()} capacity
                    </Heading>
                    {activeResources.map(({ key, label, unit, units, minimum }) => {
                        const name = `${section}_${key}`;
                        return (
                            <Field key={name} data-invalid={Boolean(form.formState.errors[key])}>
                                <Stack direction="horizontal" wrap="wrap" align="center" justify="between" gap={2}>
                                    <FieldLabel htmlFor={`capacity-${name}`}>
                                        {label} ({unit})
                                    </FieldLabel>
                                    <FieldDescription>
                                        Minimum {minimum} {unit}
                                    </FieldDescription>
                                </Stack>
                                <Input
                                    {...form.register(key, {
                                        valueAsNumber: true,
                                        onBlur: (event: FocusEvent<HTMLInputElement>) => {
                                            const value = event.target.valueAsNumber;
                                            if (!Number.isFinite(value)) return;
                                            const next = Math.max(minimum, Math.ceil(value * units) / units);
                                            form.setValue(key, next, { shouldValidate: true, shouldDirty: true });
                                        }
                                    })}
                                    id={`capacity-${name}`}
                                    type="number"
                                    min={minimum}
                                    step={1 / units}
                                    aria-invalid={Boolean(form.formState.errors[key])}
                                />
                                <FieldError errors={[form.formState.errors[key]]} />
                            </Field>
                        );
                    })}
                    <FieldError errors={[form.formState.errors.root]} />
                    <Stack direction="horizontal" wrap="wrap" align="center" justify="between" gap={2}>
                        <Link disabled={form.formState.isSubmitting} onClick={onClose}>
                            Cancel
                        </Link>
                        <Button type="submit" disabled={form.formState.isSubmitting}>
                            Save capacity
                        </Button>
                    </Stack>
                </fieldset>
                <Stack direction="horizontal" gap={0} align="center" justify="center" padding={6}>
                    <img
                        src="/images/capacity.png"
                        alt=""
                        decoding="async"
                        className="w-full max-w-72 object-contain invert dark:invert-0"
                    />
                </Stack>
            </form>
        </Dialog>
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
