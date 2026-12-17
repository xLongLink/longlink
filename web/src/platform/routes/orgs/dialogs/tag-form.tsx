import { z } from 'zod';
import { api } from '@/lib/api';
import * as tabs from '@/platform/tabs';
import { useForm } from 'react-hook-form';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { Icon, Input, Stack, Combobox, Controller } from '@xlonglink/core/views';

const tagSchema = schemas.zOrganizationTagWrite.extend({
    name: z.string().trim().pipe(schemas.zOrganizationTagWrite.shape.name)
});

const icons = schemas.zTagIcon.options.map((value) => ({ value, label: tabs.icons[value].label }));

export function TagForm({
    base,
    tag,
    onSuccess,
    onClose
}: {
    onClose: () => void;
    base: string;
    tag: z.output<typeof schemas.zOrganizationTagResponse> | null;
    onSuccess: () => Promise<void>;
}) {
    const form = useForm({
        resolver: zodResolver(tagSchema),
        defaultValues: { name: tag?.name ?? '', icon: tag?.icon ?? 'tag' }
    });

    const submit = useSubmit(
        async (json: z.output<typeof tagSchema>) => {
            if (tag) {
                await api.patch(`${base}/tags/${tag.id}`, { json });
            } else {
                await api.post(`${base}/tags`, { json });
            }
            await onSuccess();
        },
        () => form.setError('root', { message: 'Could not save the tab. Please try again.' })
    );

    return (
        <IllustratedForm
            form={form}
            title={tag ? 'Edit tab' : 'New tab'}
            image={{ src: '/images/tabs.png', width: 768, height: 768 }}
            onSubmit={form.handleSubmit(submit)}
            onClose={onClose}
            action={tag ? 'Save' : 'Create tab'}
        >
            <Input name="name" id="tag-name" label="Name" aria-invalid={false} />
            <Controller
                name="icon"
                control={form.control}
                render={({ field, fieldState }) => (
                    <Stack direction="horizontal" align="end" gap={2}>
                        <Combobox
                            id="tag-icon"
                            label="Icon"
                            options={icons}
                            value={field.value}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            onValueChange={(value) => field.onChange(value ?? 'tag')}
                            disabled={form.formState.isSubmitting}
                            error={fieldState.error?.message}
                            emptyText="No results found"
                        />
                        <Icon icon={field.value} />
                    </Stack>
                )}
            />
        </IllustratedForm>
    );
}
