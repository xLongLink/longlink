import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input } from '@xlonglink/core/ui';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { GaugeSketch } from '@/components/svg/gauge';
import { api, ApiError } from '@/lib/api';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { useFormSubmit } from '@/lib/hooks/use-submit';
import { IllustratedForm } from '@/platform/components/illustrated-form';

import { type CapacitySection, type OrganizationUsage, sections } from './capacity';

function useCapacityForm(section: CapacitySection, usage: OrganizationUsage) {
    const { fields } = sections[section];
    const capacitySchema = z.object(
        Object.fromEntries(
            fields.map(({ key, label }) => [
                key,
                z.number({ error: `Enter a valid ${key === 'storage' ? 'storage' : label} amount.` })
            ])
        )
    );
    return useForm({
        resolver: zodResolver(
            capacitySchema.superRefine((values, context) => {
                for (const { key, label, unit, step, scale, field, minimum } of fields) {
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
            fields.map(({ key, field, minimum, scale, step }) => [
                key,
                Math.max(minimum, Math.ceil(usage[field] / (scale * step)) * step)
            ])
        )
    });
}

interface EditorProps {
    base: string;
    usage: OrganizationUsage;
    section: CapacitySection;
    onSaved: () => Promise<void>;
    onClose: () => void;
}

export function CapacityEditor({ base, usage, section, onSaved, onClose }: EditorProps) {
    const form = useCapacityForm(section, usage);
    const submit = useFormSubmit(
        form,
        async (capacity) => {
            const allocation = { ...usage };
            for (const { key, scale, field } of sections[section].fields) {
                allocation[field] = capacity[key] * scale;
            }
            const json = schemas.zOrganizationUsageUpdate.parse(allocation);
            await api.patch(`${base}/usage`, { json });
            await onSaved();
            onClose();
        },
        (cause) => (cause instanceof ApiError ? cause.message : 'Could not save capacity. Please try again.')
    );

    return (
        <IllustratedForm
            form={form}
            dismissible={!form.formState.isSubmitting}
            title={`Edit ${sections[section].title.toLowerCase()} capacity`}
            illustration={<GaugeSketch />}
            onSubmit={submit}
            onClose={onClose}
            action="Save capacity"
        >
            <CapacityFields section={section} form={form} />
        </IllustratedForm>
    );
}

function CapacityFields({ form, section }: { form: ReturnType<typeof useCapacityForm>; section: CapacitySection }) {
    return (
        <>
            {sections[section].fields.map(({ key, label, unit, step, minimum }) => (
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
