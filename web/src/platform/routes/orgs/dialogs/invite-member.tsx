import { z } from 'zod';
import { api } from '@/lib/api';
import { Input } from '@/components/shadcn/input';
import { useSubmit } from '@/lib/hooks/use-submit';
import { Button } from '@/components/shadcn/button';
import * as permissions from '@/platform/permissions';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { Stack } from '@/components/longlink/layout/stack';
import { Dialog } from '@/components/longlink/layout/dialog';
import { Heading } from '@/components/longlink/display/heading';
import * as schemas from '@/lib/generated/platform-api-v1/zod.gen';
import { ArrowUp, CheckCheck, EyeOff, Wrench } from 'lucide-react';
import { IllustratedForm } from '@/platform/components/illustrated-form';
import { Field, FieldError, FieldLabel } from '@/components/shadcn/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/shadcn/select';

export function InviteMember({
    base,
    canInviteAdmin,
    onClose
}: {
    base: string;
    onClose: () => void;
    canInviteAdmin: boolean;
}) {
    const client = useQueryClient();
    const roleSchema = canInviteAdmin
        ? permissions.assignableRoleSchema
        : permissions.assignableRoleSchema.exclude(['admin']);
    const roles = roleSchema.options.map((value) => ({
        value,
        icon: { read: EyeOff, write: ArrowUp, maintain: Wrench, admin: CheckCheck }[value]
    }));

    const schema = schemas.zOrganizationInvitationCreate.extend({
        email: z.string().trim().pipe(schemas.zOrganizationInvitationCreate.shape.email),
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
            await client.invalidateQueries({ queryKey: ['api', `${base}/invitations`], exact: true });
        }
    }

    const submit = useSubmit(inviteMember, {
        onError: () => form.setError('root', { message: 'Could not send the invitation. Please try again.' })
    });

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="Invite user"
            showHeader={false}
            bodyPadding={false}
        >
            <IllustratedForm
                image={{ src: '/images/organization.png', width: 1254, height: 1254 }}
                onSubmit={form.handleSubmit(submit)}
                noValidate
                aria-busy={form.formState.isSubmitting}
            >
                <fieldset disabled={form.formState.isSubmitting} className="flex min-w-0 flex-col gap-4 border-0 p-6">
                    <Heading level={2} size={4} align="center">
                        Invite user
                    </Heading>
                    <Field data-invalid={Boolean(form.formState.errors.email)}>
                        <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                        <Input
                            {...form.register('email')}
                            id="invite-email"
                            type="email"
                            placeholder="user@example.com"
                            aria-invalid={Boolean(form.formState.errors.email)}
                        />
                        <FieldError errors={[form.formState.errors.email]} />
                    </Field>
                    <Controller
                        name="role"
                        control={form.control}
                        render={({ field, fieldState }) => (
                            <Field data-invalid={fieldState.invalid}>
                                <FieldLabel htmlFor="invite-role">Role</FieldLabel>
                                <Select
                                    name={field.name}
                                    value={field.value}
                                    onValueChange={(value) => field.onChange(value ?? 'write')}
                                    disabled={form.formState.isSubmitting}
                                    items={roles.map(({ value }) => ({ value, label: value }))}
                                >
                                    <SelectTrigger
                                        ref={field.ref}
                                        id="invite-role"
                                        onBlur={field.onBlur}
                                        aria-invalid={fieldState.invalid}
                                        className="w-full"
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {roles.map(({ value, icon: Icon }) => (
                                            <SelectItem key={value} value={value}>
                                                <Icon aria-hidden="true" />
                                                {value}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <FieldError errors={[fieldState.error]} />
                            </Field>
                        )}
                    />
                    <FieldError errors={[form.formState.errors.root]} />
                    <Stack direction="horizontal" align="center" justify="between" gap={2}>
                        <Button type="button" variant="link" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="submit">Invite</Button>
                    </Stack>
                </fieldset>
            </IllustratedForm>
        </Dialog>
    );
}
