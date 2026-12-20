import { useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Menu } from '@base-ui/react/menu';
import { Link as RouterLink } from 'react-router';
import { adminNavigation } from '@/platform/admin';
import { isNetworkError, isTimeoutError } from 'ky';
import { clearAppearanceCache } from '@/lib/appearance';
import { useErrorBoundary } from 'react-error-boundary';
import { Text, Avatar, Stack } from '@xlonglink/core/ui';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import { BookOpen, Building2, LogOut, Settings2 } from 'lucide-react';
import {
    AccountMenuContent,
    AccountMenuItem,
    AccountMenuGroup,
    AccountMenuSeparator,
    ProfileLabel,
    ProfileTrigger
} from '@/components/ui/account-menu';

/** Renders a user profile menu with authentication and navigation actions. */
export function ProfileMenu() {
    const user = useAuthenticatedUser();
    const [isOpen, setIsOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const { showBoundary } = useErrorBoundary();
    const inFlight = useRef(false);

    async function signOut() {
        if (inFlight.current) return;
        inFlight.current = true;
        setIsOpen(false);
        setPending(true);
        setError('');

        // Only confirmed logout may discard the account's startup preference and authenticated page.
        try {
            await api('/api/v1/auth/logout', { method: 'POST' });
        } catch (cause) {
            if (cause instanceof ApiError || isNetworkError(cause) || isTimeoutError(cause)) {
                setError('Sign out failed. Please try again.');
                setIsOpen(true);
            } else {
                showBoundary(cause);
            }

            inFlight.current = false;
            setPending(false);

            return;
        }

        clearAppearanceCache();
        window.location.assign('/user/organizations');
    }

    const signOutLabel = error ? 'Retry sign out' : 'Sign out';

    return (
        <Menu.Root open={isOpen} onOpenChange={setIsOpen}>
            <ProfileTrigger name={user.name} email={user.email} src={user.avatar} size="md" />
            <AccountMenuContent side="top" align="start" sideOffset={4} aria-label={user.name}>
                <Menu.Group>
                    <Menu.GroupLabel>
                        <Stack direction="horizontal" align="center" gap={2} padding={2}>
                            <Avatar size="md" src={user.avatar} name={user.name} />
                            <Stack gap={0}>
                                <ProfileLabel name={user.name} email={user.email} />
                            </Stack>
                        </Stack>
                    </Menu.GroupLabel>
                </Menu.Group>
                <AccountMenuSeparator />
                <AccountMenuGroup title="Account">
                    <AccountMenuItem render={<RouterLink to="/user/organizations" />}>
                        <Building2 aria-hidden size={16} />
                        Organizations
                    </AccountMenuItem>
                    <AccountMenuItem render={<RouterLink to="/user/settings" />}>
                        <Settings2 aria-hidden size={16} />
                        Settings
                    </AccountMenuItem>
                    <AccountMenuItem external render={<a href="/docs/" target="_blank" rel="noopener noreferrer" />}>
                        <BookOpen aria-hidden size={16} />
                        Documentation
                    </AccountMenuItem>
                </AccountMenuGroup>
                {user.administrator ? (
                    <>
                        <AccountMenuSeparator />
                        <AccountMenuGroup title="Administration">
                            {adminNavigation.map(({ href, icon: Icon, label }) => (
                                <AccountMenuItem key={href} render={<RouterLink to={href} />}>
                                    <Icon aria-hidden size={16} />
                                    {label}
                                </AccountMenuItem>
                            ))}
                        </AccountMenuGroup>
                    </>
                ) : null}
                <AccountMenuSeparator />
                {error && (
                    <Text as="p" role="alert" size="sm" tone="destructive">
                        {error}
                    </Text>
                )}
                <AccountMenuItem disabled={pending} aria-busy={pending || undefined} onClick={() => void signOut()}>
                    <LogOut aria-hidden="true" />
                    {pending ? 'Signing out…' : signOutLabel}
                </AccountMenuItem>
            </AccountMenuContent>
        </Menu.Root>
    );
}
