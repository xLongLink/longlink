import * as core from '@xlonglink/core/ui';
import { MenuNavigationContext } from './capabilities';
import { useUrlSelection } from './hooks/use-url-state';
import { useCallback, useContext, type ComponentProps } from 'react';

export function Menu(props: Pick<ComponentProps<typeof core.Menu>, 'sections' | 'gap' | 'aria-label'>) {
    const navigation = useContext(MenuNavigationContext);
    return <core.Menu {...props} value={navigation?.hash.slice(1)} onValueChange={navigation?.select} />;
}

export function Tabs({ id, items, value, defaultValue, onValueChange, ...props }: ComponentProps<typeof core.Tabs>) {
    const fallback =
        items.find((item) => item.value === defaultValue && item.disabled !== true)?.value ??
        items.find((item) => item.disabled !== true)?.value;
    const resolve = useCallback(
        (selection: string | null | undefined) =>
            items.find((item) => item.value === selection && item.disabled !== true)?.value ?? fallback,
        [items, fallback]
    );
    const restore = useCallback(
        (raw: string | null, previousId?: string) => {
            if (previousId !== id && raw === null) return;
            const selected = resolve(raw);
            if (selected !== undefined && selected !== value) onValueChange?.(selected);
        },
        [id, resolve, value, onValueChange]
    );
    const navigation = useUrlSelection(id, value === undefined ? undefined : restore);

    return (
        <core.Tabs
            {...props}
            items={items}
            id={id}
            defaultValue={defaultValue}
            value={value ?? (navigation ? resolve(navigation.raw) : undefined)}
            onValueChange={(next) => {
                navigation?.select(next === fallback ? null : next);
                onValueChange?.(next);
            }}
        />
    );
}
