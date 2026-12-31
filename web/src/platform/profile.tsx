import { Avatar, Dropdown, type DropdownItem, SidebarDropdownTrigger, Stack, Text } from '@xlonglink/core/ui';
import { isNetworkError, isTimeoutError } from 'ky';
import { useState } from 'react';
import { useErrorBoundary } from 'react-error-boundary';

import { ProfileLabel } from '@/components/ui/account-menu';
import { api, ApiError } from '@/lib/api';
import { clearAppearanceCache } from '@/lib/appearance';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { adminNavigation } from '@/platform/admin';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';

export async function signOutAccount() {
    await api('/api/v1/auth/logout', { method: 'POST' });
    clearAppearanceCache();
}

function useSignOut(setIsOpen: (open: boolean) => void) {
    const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');
    const { showBoundary } = useErrorBoundary();

    const signOut = useSingleFlight(async () => {
        setStatus('pending');

        // Only confirmed logout may discard the account's startup preference and authenticated page.
        try {
            await signOutAccount();
            window.location.assign('/login');
        } catch (error) {
            if (error instanceof ApiError || isNetworkError(error) || isTimeoutError(error)) {
                setStatus('failed');
                setIsOpen(true);
            } else {
                showBoundary(error);
            }
        }
    });

    const labels = { idle: 'Sign out', pending: 'Signing out…', failed: 'Retry sign out' };
    return { failed: status === 'failed', pending: status === 'pending', signOut, label: labels[status] };
}

function signOutItems({ failed, pending, signOut, label }: ReturnType<typeof useSignOut>) {
    const items: DropdownItem[] = [];
    if (failed) {
        items.push({
            type: 'content',
            content: (
                <Text as="p" role="alert" size="sm" tone="destructive">
                    Sign out failed. Please try again.
                </Text>
            )
        });
    }
    items.push({
        id: 'sign-out',
        label,
        icon: 'log-out',
        disabled: pending,
        'aria-busy': pending || undefined,
        onClick: () => {
            void signOut();
        }
    });
    return items;
}

export function ProfileMenu({ organization }: { organization?: string }) {
    const user = useAuthenticatedUser();
    const [isOpen, setIsOpen] = useState(false);
    const logout = useSignOut(setIsOpen);
    const avatar = <Avatar size="md" src={user.avatar} name={user.name} />;
    const profile = <ProfileLabel name={user.name} email={user.email} />;
    const search = organization === undefined ? '' : `?organization=${encodeURIComponent(organization)}`;
    const administration: DropdownItem[] = [
        { type: 'separator' },
        { type: 'group', label: 'Administration', items: adminNavigation(search) }
    ];
    const items: DropdownItem[] = [
        {
            type: 'content',
            content: (
                <Stack direction="horizontal" align="center" gap={2}>
                    {avatar}
                    <Stack gap={0}>{profile}</Stack>
                </Stack>
            )
        },
        { type: 'separator' },
        {
            type: 'group',
            label: 'Account',
            items: [
                {
                    type: 'link',
                    href: `/editor/user/organizations${search}`,
                    label: 'Organizations',
                    icon: 'building-2'
                },
                { type: 'link', href: `/editor/user/settings${search}`, label: 'Account Settings', icon: 'settings-2' },
                { type: 'link', href: '/docs/', label: 'Documentation', icon: 'book-open', isExternalLink: true }
            ]
        },
        ...(user.administrator ? administration : []),
        { type: 'separator' },
        ...signOutItems(logout)
    ];

    return (
        <Dropdown
            open={isOpen}
            onOpenChange={setIsOpen}
            trigger={
                organization !== undefined ? (
                    <button type="button" aria-label="Account" title={user.name}>
                        {avatar}
                    </button>
                ) : (
                    <SidebarDropdownTrigger aria-label={user.name} avatar={avatar}>
                        {profile}
                    </SidebarDropdownTrigger>
                )
            }
            side="top"
            aria-label={user.name}
            items={items}
        />
    );
}
