import * as core from '@xlonglink/core/ui';
import { type ComponentProps, useCallback, useContext } from 'react';

import { MenuNavigationContext } from './capabilities';
import { useUrlSelection } from './hooks/use-url-state';

export function Menu(props: Pick<ComponentProps<typeof core.Menu>, 'items' | 'gap' | 'aria-label'>) {
    const navigation = useContext(MenuNavigationContext);
    return <core.Menu {...props} value={navigation?.hash.slice(1)} onValueChange={navigation?.select} />;
}

export function Tabs({ id, items, value, defaultValue, onValueChange, ...props }: ComponentProps<typeof core.Tabs>) {
    const fallback = core.resolveTabValue(items, defaultValue);
    const restore = useCallback(
        (raw: string | null, previousId?: string) => {
            if (previousId !== id && raw === null) return;
            const selected = core.resolveTabValue(items, raw, defaultValue);
            if (selected !== undefined && selected !== value) onValueChange?.(selected);
        },
        [id, items, defaultValue, value, onValueChange]
    );
    const navigation = useUrlSelection(id, value === undefined ? undefined : restore);

    return (
        <core.Tabs
            {...props}
            items={items}
            id={id}
            defaultValue={defaultValue}
            value={value ?? (navigation ? core.resolveTabValue(items, navigation.raw, defaultValue) : undefined)}
            onValueChange={(next) => {
                navigation?.select(next === fallback ? null : next);
                onValueChange?.(next);
            }}
        />
    );
}
