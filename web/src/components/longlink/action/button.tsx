import type { ComponentProps } from 'react';
import { useFormContext } from 'react-hook-form';
import { Button as NativeButton } from '@/components/shadcn/button';

/** Displays a button with component-owned styling. */
export function Button(props: Omit<ComponentProps<typeof NativeButton>, 'className' | 'style'>) {
    const form = useFormContext();
    const pending = props.type === 'submit' && form?.formState.isSubmitting;
    return <NativeButton {...props} disabled={pending || props.disabled} className={undefined} style={undefined} />;
}
