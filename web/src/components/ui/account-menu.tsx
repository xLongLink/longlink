import { cn } from '@/lib/classes';
import { Menu } from '@base-ui/react/menu';
import type { ComponentProps } from 'react';

export function AccountMenuContent({
    side,
    align,
    sideOffset = 4,
    ...props
}: ComponentProps<typeof Menu.Popup> & Pick<ComponentProps<typeof Menu.Positioner>, 'side' | 'align' | 'sideOffset'>) {
    return (
        <Menu.Portal>
            <Menu.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
                <Menu.Popup
                    {...props}
                    className="max-h-(--available-height) min-w-56 max-w-(--available-width) overflow-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none"
                />
            </Menu.Positioner>
        </Menu.Portal>
    );
}

export function AccountMenuItem({
    className,
    ...props
}: Omit<ComponentProps<typeof Menu.Item>, 'className'> & { className?: string }) {
    return (
        <Menu.Item
            {...props}
            className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50',
                className
            )}
        />
    );
}
