import { Menu } from '@base-ui/react/menu';
import type { ComponentProps, ReactNode } from 'react';
import { ChevronsUpDown, ExternalLink } from 'lucide-react';
import { Avatar, SidebarMenuButton, Text } from '@xlonglink/core/ui';

export function AccountMenuTrigger({
    name,
    avatar,
    children
}: {
    name: string;
    avatar: ReactNode;
    children: ReactNode;
}) {
    return (
        <Menu.Trigger type="button" aria-label={name} render={<SidebarMenuButton size="lg" />}>
            {avatar}
            <span className="min-w-0 flex-1 text-start group-data-[collapsible=icon]:hidden">{children}</span>
            <ChevronsUpDown
                aria-hidden
                className="text-muted-foreground group-data-[collapsible=icon]:hidden"
                size={16}
            />
        </Menu.Trigger>
    );
}

export function ProfileTrigger({
    name,
    email,
    src,
    size
}: {
    name: string;
    email: string;
    src?: string | null;
    size: 'sm' | 'md';
}) {
    return (
        <AccountMenuTrigger name={name} avatar={<Avatar name={name} src={src} size={size} />}>
            <ProfileLabel name={name} email={email} />
        </AccountMenuTrigger>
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

export function AccountMenuGroup({ title, children }: { title: string; children: ReactNode }) {
    return (
        <Menu.Group aria-label={title}>
            <Menu.GroupLabel className="px-2 py-1.5">
                <Text size="xs" weight="medium" tone="muted">
                    {title}
                </Text>
            </Menu.GroupLabel>
            {children}
        </Menu.Group>
    );
}

export function AccountMenuSeparator() {
    return <Menu.Separator className="-mx-1 my-1 h-px bg-border" />;
}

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
    external,
    children,
    ...props
}: Omit<ComponentProps<typeof Menu.Item>, 'className'> & { external?: boolean }) {
    return (
        <Menu.Item
            {...props}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&>svg]:text-muted-foreground"
        >
            {children}
            {external === true && <ExternalLink aria-hidden size={12} className="ms-auto" />}
        </Menu.Item>
    );
}
