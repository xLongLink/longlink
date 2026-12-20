import { useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Menu } from '@base-ui/react/menu';
import { Link as RouterLink } from 'react-router';
import { adminNavigation } from '@/platform/admin';
import { isNetworkError, isTimeoutError } from 'ky';
import { clearAppearanceCache } from '@/lib/appearance';
import { useErrorBoundary } from 'react-error-boundary';
import { useAuthenticatedUser } from '@/platform/hooks/use-user';
import { Text, Avatar, SidebarMenuButton } from '@xlonglink/core/ui';
import { AccountMenuContent, AccountMenuItem } from '@/components/ui/account-menu';
import { BookOpen, Building2, ChevronsUpDown, ExternalLink, LogOut, Settings2 } from 'lucide-react';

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

    const avatar = <Avatar size="md" src={user.avatar} name={user.name} />;

    const identity = (
        <>
            {avatar}
            <span className="flex min-w-0 flex-1 flex-col text-start leading-tight">
                <Text maxLines={1} size="sm" weight="medium">
                    {user.name}
                </Text>
                <Text maxLines={1} size="xs" tone="muted">
                    {user.email}
                </Text>
            </span>
        </>
    );

    const signOutLabel = error ? 'Retry sign out' : 'Sign out';

    return (
        <Menu.Root open={isOpen} onOpenChange={setIsOpen}>
            <Menu.Trigger type="button" aria-label={user.name} render={<SidebarMenuButton size="lg" />}>
                {avatar}
                <span className="flex min-w-0 flex-1 flex-col text-start leading-tight group-data-[collapsible=icon]:hidden">
                    <Text maxLines={1} size="sm" weight="medium">
                        {user.name}
                    </Text>
                    <Text maxLines={1} size="xs" tone="muted">
                        {user.email}
                    </Text>
                </span>
                <ChevronsUpDown
                    aria-hidden="true"
                    className="text-muted-foreground group-data-[collapsible=icon]:hidden"
                    size={16}
                />
            </Menu.Trigger>
            <AccountMenuContent side="top" align="start" sideOffset={4} aria-label={user.name}>
                <Menu.Group>
                    <Menu.GroupLabel className="flex min-w-0 items-center gap-2 p-2">{identity}</Menu.GroupLabel>
                </Menu.Group>
                <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
                <Menu.Group aria-label="Account">
                    <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                        Account
                    </Menu.GroupLabel>
                    <AccountMenuItem render={<RouterLink to="/user/organizations" />}>
                        <Building2 aria-hidden="true" className="text-muted-foreground" size={16} />
                        Organizations
                    </AccountMenuItem>
                    <AccountMenuItem render={<RouterLink to="/user/settings" />}>
                        <Settings2 aria-hidden="true" className="text-muted-foreground" size={16} />
                        Settings
                    </AccountMenuItem>
                    <AccountMenuItem render={<a href="/docs/" target="_blank" rel="noopener noreferrer" />}>
                        <BookOpen aria-hidden="true" className="text-muted-foreground" size={16} />
                        Documentation
                        <ExternalLink aria-hidden="true" className="ms-auto size-3 text-muted-foreground" />
                    </AccountMenuItem>
                </Menu.Group>
                {user.administrator ? (
                    <>
                        <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
                        <Menu.Group aria-label="Administration">
                            <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                Administration
                            </Menu.GroupLabel>
                            {adminNavigation.map(({ href, icon: Icon, label }) => (
                                <AccountMenuItem key={href} render={<RouterLink to={href} />}>
                                    <Icon aria-hidden="true" className="text-muted-foreground" size={16} />
                                    {label}
                                </AccountMenuItem>
                            ))}
                        </Menu.Group>
                    </>
                ) : null}
                <Menu.Separator className="-mx-1 my-1 h-px bg-border" />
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
