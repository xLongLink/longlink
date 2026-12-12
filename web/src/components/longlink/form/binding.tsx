import { useMergedRefs } from '@base-ui/utils/useMergedRefs';
import { useController, useFormContext } from 'react-hook-form';
import { useEffect, useRef, type ReactElement, type Ref, type ChangeEvent, type FocusEvent } from 'react';

/** Object and array controls can receive errors at paths below their registered name. */
export function fieldMessage(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') return;
    if ('message' in error && typeof error.message === 'string') return error.message;
    if ('type' in error && typeof error.type === 'string') return;
    for (const child of Object.values(error)) {
        const message = fieldMessage(child);
        if (message) return message;
    }
}

type BindingProps = {
    name?: string;
    error?: string;
    disabled?: boolean;
    ref?: Ref<HTMLElement>;
    type?: string;
    min?: string | number;
    multiple?: boolean;
    value?: unknown;
    checked?: boolean;
    defaultValue?: unknown;
    defaultChecked?: boolean;
    onBlur?(event: FocusEvent<HTMLElement>): void;
    onChange?(event: ChangeEvent<HTMLElement>): void;
    onCheckedChange?(value: boolean, details: unknown): void;
    onValueChange?(value: unknown, details: unknown): void;
};

export function bindField<Props extends BindingProps>(
    Control: (props: Props) => ReactElement,
    kind: 'text' | 'checked' | 'choice' | 'slider'
) {
    function Bound({ name, props }: { name: string; props: Props }) {
        const file = props.type === 'file';
        const checked = kind === 'checked' || props.type === 'checkbox';
        let initial = props.defaultValue;
        if (checked) initial = props.defaultChecked ?? false;
        else if (initial === undefined) {
            if (kind === 'slider') initial = props.min ?? 0;
            else if (file || kind === 'choice') initial = props.multiple ? [] : null;
            else initial = '';
        }
        const { field, fieldState } = useController<Record<string, unknown>>({
            name,
            disabled: props.disabled,
            defaultValue: initial
        });
        const element = useRef<HTMLElement>(null);
        const ref = useMergedRefs(props.ref, field.ref, element);
        useEffect(() => {
            if (
                file &&
                element.current instanceof HTMLInputElement &&
                (field.value == null || (Array.isArray(field.value) && !field.value.length))
            )
                element.current.value = '';
        }, [file, field.value]);

        const binding = {
            ...props,
            ref,
            error: props.error ?? fieldMessage(fieldState.error),
            onBlur(event: FocusEvent<HTMLElement>) {
                props.onBlur?.(event);
                field.onBlur();
            }
        };
        if (kind === 'text') {
            return (
                <Control
                    {...binding}
                    defaultValue={undefined}
                    defaultChecked={undefined}
                    value={file || checked ? props.value : (field.value ?? '')}
                    checked={checked ? !!field.value : undefined}
                    onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                        props.onChange?.(event);
                        if (file && event.target instanceof HTMLInputElement) {
                            const files = Array.from(event.target.files ?? []);
                            field.onChange(props.multiple ? files : (files[0] ?? null));
                        } else field.onChange(event);
                    }}
                />
            );
        }
        if (kind === 'checked') {
            return (
                <Control
                    {...binding}
                    defaultChecked={undefined}
                    checked={!!field.value}
                    onCheckedChange={(value: boolean, details: { isCanceled: boolean }) => {
                        props.onCheckedChange?.(value, details);
                        if (!details.isCanceled) field.onChange(value);
                    }}
                />
            );
        }
        return (
            <Control
                {...binding}
                defaultValue={undefined}
                value={field.value === undefined ? initial : field.value}
                onValueChange={(value: unknown, details: { isCanceled: boolean }) => {
                    props.onValueChange?.(value, details);
                    if (!details.isCanceled) field.onChange(value);
                }}
            />
        );
    }

    return function FormControl(props: Props) {
        const form = useFormContext();
        const controlled =
            kind === 'checked' || props.type === 'checkbox' ? props.checked !== undefined : props.value !== undefined;
        if (!form || !props.name || controlled) return <Control {...props} />;
        return <Bound name={props.name} props={props} />;
    };
}
