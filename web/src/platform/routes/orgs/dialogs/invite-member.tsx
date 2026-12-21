import { z } from 'zod';
import { api } from '@/lib/api';
import { useForm } from 'react-hook-form';
import { useSubmit } from '@/lib/hooks/use-submit';
import * as permissions from '@/platform/permissions';
import { zodResolver } from '@hookform/resolvers/zod';
import { Field, Input, Select } from '@xlonglink/core/ui';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { zOrganizationInvitationCreate } from '@/lib/generated/platform-api-v1/zod.gen';

interface InviteMemberProps {
    base: string;
    onClose: () => void;
    canInviteAdmin: boolean;
    onSettled: () => Promise<void>;
}

function useInviteMember({ base, canInviteAdmin, onSettled, onClose }: InviteMemberProps) {
    const roleSchema = canInviteAdmin
        ? permissions.assignableRoleSchema
        : permissions.assignableRoleSchema.exclude(['admin']);
    const schema = zOrganizationInvitationCreate.extend({
        email: z.string().trim().pipe(zOrganizationInvitationCreate.shape.email),
        role: roleSchema
    });
    const form = useForm<z.input<typeof schema>>({
        resolver: zodResolver(schema),
        defaultValues: { email: '', role: 'write' }
    });

    async function inviteMember(data: z.output<typeof schema>) {
        try {
            await api.post(`${base}/invitations`, { json: data });
            onClose();
        } finally {
            // Failed email delivery can still persist the invitation.
            await onSettled();
        }
    }

    const submit = useSubmit(inviteMember, () =>
        form.setError('root', { message: 'Could not send the invitation. Please try again.' })
    );
    return { form, submit, roleSchema };
}

export function InviteMember(props: InviteMemberProps) {
    const { form, submit, roleSchema } = useInviteMember(props);
    const { onClose } = props;
    return (
        <IllustratedForm
            form={form}
            title="Invite user"
            illustration="invite"
            onSubmit={(event) => {
                void form.handleSubmit(submit)(event);
            }}
            onClose={onClose}
            action="Invite"
        >
            <Field id="invite-email" name="email" label="Email">
                <Input type="email" placeholder="user@example.com" />
            </Field>
            <Field id="invite-role" name="role" label="Role">
                <Select
                    readOnly={form.formState.isSubmitting}
                    options={roleSchema.options.map((value) => ({ value, label: value }))}
                />
            </Field>
        </IllustratedForm>
    );
}
