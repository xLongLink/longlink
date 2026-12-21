import { ChevronsUpDown } from 'lucide-react';
import { useSidebar } from '@xlonglink/core/hooks';
import type { ComponentProps, ReactNode } from 'react';
import { Item, SidebarMenuButton, Text } from '@xlonglink/core/ui';

export function AccountTrigger({
    avatar,
    children,
    ...props
}: ComponentProps<typeof SidebarMenuButton> & { avatar: ReactNode }) {
    const { isMobile, state } = useSidebar();
    return (
        <SidebarMenuButton {...props} size="lg" type="button">
            {avatar}
            {(isMobile || state === 'expanded') && (
                <>
                    <Item size="fill">{children}</Item>
                    <ChevronsUpDown aria-hidden size={16} />
                </>
            )}
        </SidebarMenuButton>
    );
}

export function ProfileLabel({ name, email }: { name: string; email: string }) {
    return (
        <>
            <Text maxLines={1} size="sm" weight="medium">
                {name}
            </Text>
            <Text maxLines={1} size="xs" tone="muted">
                {email}
            </Text>
        </>
    );
}
