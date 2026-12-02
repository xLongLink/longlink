import * as tabs from '@/components/shadcn/tabs';
import { Spinner } from '@/components/shadcn/spinner';
import { useUrlState } from '@/lib/hooks/use-url-state';
import { Suspense, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';

type TabItem = { value: string; label: ReactNode; content?: ReactNode; disabled?: boolean; keepMounted?: boolean };

/** Builds a native tab list and matching panels from typed items. */
export function Tabs({
    items,
    defaultValue,
    value,
    id,
    variant,
    onValueChange,
    ...props
}: Omit<
    ComponentProps<typeof tabs.Tabs>,
    'children' | 'className' | 'style' | 'value' | 'defaultValue' | 'onValueChange' | 'orientation'
> &
    Pick<ComponentProps<typeof tabs.TabsList>, 'variant'> & {
        items: readonly TabItem[];
        value?: string;
        defaultValue?: string;
        onValueChange?: (value: string) => void;
    }) {
    const urlNavigation = useUrlState(id);
    const fallback =
        items.find((item) => item.value === defaultValue && !item.disabled)?.value ??
        items.find((item) => !item.disabled)?.value;
    const [localValue, setLocalValue] = useState(fallback);
    const raw = urlNavigation && id ? new URLSearchParams(urlNavigation.search).get(id) : null;
    const ready = Boolean(id && urlNavigation?.keys.includes(id));
    const selection = urlNavigation ? (raw ?? fallback) : localValue;
    const selectedValue = items.find((item) => item.value === selection && !item.disabled)?.value ?? fallback;
    const lastUrl = useRef<{ id: string | undefined; raw: string | null } | null>(null);

    useEffect(() => {
        if (
            !ready ||
            value === undefined ||
            (lastUrl.current && lastUrl.current.id === id && lastUrl.current.raw === raw)
        )
            return;
        const initial = lastUrl.current === null || lastUrl.current.id !== id;
        lastUrl.current = { id, raw };
        if (initial && raw === null) return;
        if (selectedValue !== undefined && selectedValue !== value) onValueChange?.(selectedValue);
    }, [ready, id, raw, selectedValue, value, onValueChange]);

    return (
        <tabs.Tabs
            {...props}
            id={id}
            orientation="horizontal"
            value={value ?? selectedValue ?? null}
            onValueChange={(value) => {
                if (typeof value !== 'string' || value.length === 0 || value.length > 256) return;
                if (urlNavigation && id) {
                    const raw = value === fallback ? null : value;
                    lastUrl.current = { id, raw };
                    urlNavigation.select(id, raw);
                } else setLocalValue(value);
                onValueChange?.(value);
            }}
            className={undefined}
            style={undefined}
        >
            <tabs.TabsList variant={variant} aria-label={props['aria-label']}>
                {items.map((item) => (
                    <tabs.TabsTrigger
                        key={item.value}
                        value={item.value}
                        disabled={item.disabled}
                        className="not-disabled:not-data-disabled:cursor-pointer"
                    >
                        {item.label}
                    </tabs.TabsTrigger>
                ))}
            </tabs.TabsList>
            {items.map((item) => (
                <tabs.TabsContent key={item.value} value={item.value} keepMounted={item.keepMounted}>
                    <Suspense
                        fallback={
                            <div className="grid min-h-24 place-items-center">
                                <Spinner
                                    role="status"
                                    aria-label="Loading tab content"
                                    className="motion-reduce:animate-none"
                                />
                            </div>
                        }
                    >
                        {item.content}
                    </Suspense>
                </tabs.TabsContent>
            ))}
        </tabs.Tabs>
    );
}
