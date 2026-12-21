import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Link as RouterLink } from 'react-router';
import { adminNavigation } from '@/platform/admin';
import { isNetworkError, isTimeoutError } from 'ky';
import { clearAppearanceCache } from '@/lib/appearance';
import { useErrorBoundary } from 'react-error-boundary';
import { useSingleFlight } from '@/lib/hooks/use-single-flight';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import { AccountTrigger, ProfileLabel } from '@/components/ui/account-menu';
import { Text, Avatar, Stack, Dropdown, type DropdownItem } from '@xlonglink/core/ui';

function useSignOut(setIsOpen: (open: boolean) => void) {
    const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');
    const { showBoundary } = useErrorBoundary();

    const signOut = useSingleFlight(async () => {
        setStatus('pending');

        // Only confirmed logout may discard the account's startup preference and authenticated page.
        try {
            await api('/api/v1/auth/logout', { method: 'POST' });
        } catch (error) {
            if (error instanceof ApiError || isNetworkError(error) || isTimeoutError(error)) {
                setStatus('failed');
                setIsOpen(true);
            } else {
                showBoundary(error);
            }

            return;
        }

        clearAppearanceCache();
        window.location.assign('/user/organizations');
    });

    const labels = { idle: 'Sign out', pending: 'Signing out…', failed: 'Retry sign out' };
    return { failed: status === 'failed', pending: status === 'pending', signOut, label: labels[status] };
}

const administration: DropdownItem[] = [
    { type: 'separator' },
    {
        type: 'group',
        label: 'Administration',
        items: adminNavigation.map(({ href, icon: Icon, label }) => ({
            type: 'link',
            href,
            label,
            icon: <Icon aria-hidden size={16} />
        }))
    }
];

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

export function ProfileMenu() {
    const user = useAuthenticatedUser();
    const [isOpen, setIsOpen] = useState(false);
    const logout = useSignOut(setIsOpen);
    const avatar = <Avatar size="md" src={user.avatar} name={user.name} />;
    const profile = <ProfileLabel name={user.name} email={user.email} />;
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
                { type: 'link', href: '/user/organizations', label: 'Organizations', icon: 'building-2' },
                { type: 'link', href: '/user/settings', label: 'Settings', icon: 'settings-2' },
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
                <AccountTrigger aria-label={user.name} avatar={avatar}>
                    {profile}
                </AccountTrigger>
            }
            link={RouterLink}
            side="top"
            aria-label={user.name}
            items={items}
        />
    );
}
