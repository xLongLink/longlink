import { z } from 'zod';
import { api } from '@/lib/api';
import * as tabs from '@/platform/tabs';
import { useSubmit } from '@/lib/hooks/use-submit';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, Controller } from 'react-hook-form';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { Field, Icon, Input, Stack, Combobox } from '@xlonglink/core/ui';

const tagSchema = schemas.zOrganizationTagWrite.extend({
    name: z.string().trim().pipe(schemas.zOrganizationTagWrite.shape.name)
});

const icons = schemas.zTagIcon.options.map((value) => ({ value, label: tabs.icons[value].label }));
interface TagFormProps {
    onClose: () => void;
    base: string;
    tag: z.output<typeof schemas.zOrganizationTagResponse> | null;
    onSuccess: () => Promise<void>;
}

function useTagForm({ base, tag, onSuccess }: TagFormProps) {
    const form = useForm({
        resolver: zodResolver(tagSchema),
        defaultValues: { name: tag?.name ?? '', icon: tag?.icon ?? 'tag' }
    });

    const submit = useSubmit(
        async (json: z.output<typeof tagSchema>) => {
            await (tag ? api.patch(`${base}/tags/${tag.id}`, { json }) : api.post(`${base}/tags`, { json }));
            await onSuccess();
        },
        () => form.setError('root', { message: 'Could not save the tab. Please try again.' })
    );
    return { form, submit };
}

export function TagForm(props: TagFormProps) {
    const { form, submit } = useTagForm(props);
    const { onClose, tag } = props;
    return (
        <IllustratedForm
            form={form}
            title={tag ? 'Edit tab' : 'New tab'}
            illustration="tags"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
            onClose={onClose}
            action={tag ? 'Save' : 'Create tab'}
        >
            <Field name="name" id="tag-name" label="Name">
                <Input aria-invalid={false} />
            </Field>
            <Controller
                name="icon"
                control={form.control}
                render={({ field, fieldState }) => (
                    <Stack direction="horizontal" align="end" gap={2}>
                        <Field id="tag-icon" label="Icon" error={fieldState.error?.message}>
                            <Combobox
                                options={icons}
                                value={field.value}
                                ref={field.ref}
                                onBlur={() => field.onBlur()}
                                onChange={(value) => field.onChange(value ?? 'tag')}
                                disabled={form.formState.isSubmitting}
                                emptyText="No results found"
                            />
                        </Field>
                        <Icon icon={field.value} />
                    </Stack>
                )}
            />
        </IllustratedForm>
    );
}
