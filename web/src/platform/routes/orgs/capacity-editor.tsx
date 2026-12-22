import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input } from '@xlonglink/core/ui';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { GaugeSketch } from '@/components/svg/gauge';
import { api, ApiError } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';

import {
    type CapacityField,
    type CapacitySection,
    type OrganizationUsage,
    type ResourceKey,
    resources,
    sections
} from './capacity';

function capacityMinimum(field: CapacityField, step: number, scale: number) {
    const schema = schemas.zOrganizationUsageUpdate.shape[field];
    return Math.max(1, Math.ceil((schema.minValue ?? 0) / (scale * step))) * step;
}

function useCapacityForm(section: CapacitySection, usage: OrganizationUsage) {
    const fields: Partial<Record<ResourceKey, CapacityField>> = sections[section].fields;
    const activeResources = resources.flatMap((resource) => {
        const field = fields[resource.key];
        if (!field) return [];
        return [{ ...resource, field, minimum: capacityMinimum(field, resource.step, resource.scale) }];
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
                for (const { key, label, unit, step, scale, field, minimum } of activeResources) {
                    const schema = schemas.zOrganizationUsageUpdate.shape[field];
                    const value = values[key];
                    if (value < minimum) {
                        context.addIssue({ code: 'custom', path: [key], message: `Minimum ${minimum} ${unit}.` });
                    } else if (!Number.isSafeInteger(value / step)) {
                        context.addIssue({
                            code: 'custom',
                            path: [key],
                            message: `Enter ${label} in increments of ${step} ${unit}.`
                        });
                    } else if (!schema.safeParse(value * scale).success) {
                        context.addIssue({ code: 'custom', path: [key], message: `Enter a smaller ${label} amount.` });
                    }
                }
            })
        ),
        defaultValues: Object.fromEntries(
            activeResources.map(({ key, field, minimum, scale, step }) => [
                key,
                Math.max(minimum, Math.ceil(usage[field] / (scale * step)) * step)
            ])
        )
    });
    return { activeResources, form };
}

interface EditorProps {
    base: string;
    usage: OrganizationUsage;
    section: CapacitySection;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

function useCapacityEditor({ base, usage, section, onSaved, onClose }: EditorProps) {
    const { form, activeResources } = useCapacityForm(section, usage);
    const submit = useSubmit(
        async (capacity: Record<string, number>) => {
            const allocation = { ...usage };
            for (const { key, scale, field } of activeResources) {
                allocation[field] = capacity[key] * scale;
            }
            const json = schemas.zOrganizationUsageUpdate.parse(allocation);
            await api.patch(`${base}/usage`, { json });
            await onSaved();
            onClose();
        },
        (cause) =>
            form.setError('root', {
                message: cause instanceof ApiError ? cause.message : 'Could not save capacity. Please try again.'
            })
    );

    return { form, activeResources, submit };
}

export function CapacityEditor(props: EditorProps) {
    const { section, onClose } = props;
    const { form, activeResources, submit } = useCapacityEditor(props);
    return (
        <IllustratedForm
            form={form}
            dismissible={!form.formState.isSubmitting}
            title={`Edit ${sections[section].title.toLowerCase()} capacity`}
            illustration={<GaugeSketch />}
            onSubmit={form.handleSubmit(submit)}
            onClose={onClose}
            action="Save capacity"
        >
            <CapacityFields section={section} form={form} activeResources={activeResources} />
        </IllustratedForm>
    );
}

function CapacityFields({
    form,
    section,
    activeResources
}: ReturnType<typeof useCapacityForm> & { section: CapacitySection }) {
    return (
        <>
            {activeResources.map(({ key, label, unit, step, minimum }) => (
                <Controller
                    key={key}
                    name={key}
                    control={form.control}
                    render={({ field, fieldState }) => (
                        <Field
                            id={`capacity-${section}_${key}`}
                            label={`${label} (${unit})`}
                            description={`Minimum ${minimum} ${unit}`}
                            error={fieldState.error?.message}
                        >
                            <Input
                                ref={field.ref}
                                type="number"
                                min={minimum}
                                step={step}
                                value={Number.isFinite(field.value) ? field.value : ''}
                                onChange={(value) => field.onChange(value === '' ? Number.NaN : Number(value))}
                                onBlur={(event) => {
                                    field.onBlur();
                                    const value = event.target.valueAsNumber;
                                    if (!Number.isFinite(value)) return;
                                    const next = Math.max(minimum, Math.ceil(value / step) * step);
                                    form.setValue(key, next, { shouldValidate: true, shouldDirty: true });
                                }}
                            />
                        </Field>
                    )}
                />
            ))}
        </>
    );
}
