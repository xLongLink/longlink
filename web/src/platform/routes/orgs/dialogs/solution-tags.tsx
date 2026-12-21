import type { z } from 'zod';
import { api } from '@/lib/api';
import { useSubmit } from '@/lib/hooks/use-submit';
import { useForm, useWatch } from 'react-hook-form';
import { Field, Combobox } from '@xlonglink/core/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import type { Solution } from '@/platform/hooks/use-organization-solutions';

export type TagSolution = Pick<Solution, 'id' | 'name' | 'tag_ids'>;
interface SolutionTagsProps {
    onSaved: () => Promise<void>;
    onClose: () => void;
    base: string;
    tags: z.output<typeof schemas.zOrganizationTagResponse>[];
    solution: TagSolution;
}

function useSolutionTags({ base, tags, solution, onSaved, onClose }: SolutionTagsProps) {
    const options = tags.filter((tag) => tag.kind === 'tag').map((tag) => ({ value: tag.id, label: tag.name }));
    const form = useForm({
        resolver: zodResolver(schemas.zSolutionTagsWrite),
        defaultValues: { tag_ids: solution.tag_ids ?? [] }
    });
    const selected = useWatch({ control: form.control, name: 'tag_ids' });
    const submit = useSubmit(
        async (data: z.output<typeof schemas.zSolutionTagsWrite>) => {
            await api.patch(`${base}/solutions/${solution.id}/tags`, { json: data });
            await onSaved();
            onClose();
        },
        () => form.setError('root', { message: 'Could not save the tags. Please try again.' })
    );
    return { form, submit, options, selected };
}

export function SolutionTags(props: SolutionTagsProps) {
    const { form, submit, options, selected } = useSolutionTags(props);
    const { onClose, solution } = props;
    return (
        <IllustratedForm
            form={form}
            title={`Tags for ${solution.name}`}
            illustration="tags"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
            onClose={onClose}
            action="Save"
        >
            <Field id="solution-tags" name="tag_ids" label="Tags">
                <Combobox
                    multiple
                    options={options}
                    placeholder={selected.length === 0 ? 'Select tags' : undefined}
                    readOnly={form.formState.isSubmitting}
                    emptyText={
                        options.length > 0
                            ? 'No results found'
                            : 'Create tabs in organization settings under General first.'
                    }
                />
            </Field>
        </IllustratedForm>
    );
}
