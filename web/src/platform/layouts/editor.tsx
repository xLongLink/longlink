import { useQuery } from '@tanstack/react-query';
import { Avatar } from '@xlonglink/core/ui';
import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';

import { zUserOrganizationMembership } from '@/lib/generated/platform-api-v1/zod.gen';
import { useApiInvalidation } from '@/lib/hooks/use-api-invalidation';
import { useDialog } from '@/lib/hooks/use-selection';
import { apiQueryOptions } from '@/lib/react-query';
import { adminNavigation } from '@/platform/admin';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { ProfileMenu } from '@/platform/profile';
import CreateOrganization from '@/platform/routes/user/dialogs/create-organization';
import Connections from '@/platform/workspaces/connections';

const groups = [
    {
        label: 'Organization',
        icon: 'briefcase',
        entries: [
            ['general', 'General', 'settings'],
            ['private-registries', 'Private registries', 'server']
        ]
    },
    {
        label: 'Billing',
        icon: 'credit-card',
        entries: [
            ['usage', 'Usage', 'graph'],
            ['payment-methods', 'Payment methods', 'credit-card'],
            ['invoices', 'Invoices', 'file']
        ]
    },
    {
        label: 'People',
        icon: 'organization',
        entries: [
            ['members', 'Members', 'organization'],
            ['invitations', 'Invitations', 'mail']
        ]
    },
    {
        label: 'Solutions',
        icon: 'extensions',
        entries: [
            ['browse', 'Browse solutions', 'extensions'],
            ['solutions', 'Manage solutions', 'settings-gear']
        ]
    }
] as const;

function editorsPath(id: string) {
    return `/editor/?organization=${encodeURIComponent(id)}`;
}

function Sidebar({ id, home }: { id: string; home: boolean }) {
    const { pathname, search, hash } = useLocation();
    const { organization } = useParams();
    const { data: user } = useCurrentUser();
    const base = `/editor/orgs/${encodeURIComponent(id)}`;
    const settings = pathname.replace(/\/$/u, '') === `${base}/settings`;
    const panel = settings ? hash.slice(1) : 'browse';
    const matched = groups.find(({ entries }) => entries.some(([value]) => value === panel));
    const group = matched ?? groups[0];
    const personal = pathname.startsWith('/editor/user/');
    const organizations = pathname.replace(/\/$/u, '') === '/editor/user/organizations';
    const current = personal
        ? 'Personal settings'
        : pathname.startsWith('/editor/admin/')
          ? 'Administration'
          : organization
            ? group.label
            : 'Editors';
    const scope = `?organization=${encodeURIComponent(id)}`;
    const [open, setOpen] = useState<string>(() => (window.matchMedia('(max-width: 680px)').matches ? '' : current));
    const activities = [
        { label: 'Editors', icon: 'vm', entries: [] },
        ...(id ? groups : []),
        ...(user ? [{ label: 'Personal settings', icon: 'settings-gear', entries: [] }] : []),
        ...(user?.administrator ? [{ label: 'Administration', icon: 'shield', entries: [] }] : [])
    ];
    const active = activities.find(({ label }) => label === open);
    const connection = home && hash === '#connect';

    return (
        <>
            <nav aria-label="Activity bar" className="flex min-h-0 flex-col overflow-auto">
                {activities.map(({ label, icon }) => (
                    <button
                        key={label}
                        title={label}
                        aria-label={label}
                        aria-expanded={active?.label === label}
                        aria-controls="editor-options"
                        onClick={() => setOpen(open === label ? '' : label)}
                    >
                        <i aria-hidden className={`codicon codicon-${icon}`} />
                    </button>
                ))}
                <div className="mt-auto">
                    {user ? (
                        <ProfileMenu organization={id} />
                    ) : (
                        <Link to="/login" aria-label="Sign in" title="Sign in">
                            <i aria-hidden className="codicon codicon-account" />
                        </Link>
                    )}
                </div>
            </nav>
            <nav id="editor-options" aria-label="Editor options" hidden={!active}>
                <div className="px-3 leading-8 font-medium">{active?.label}</div>
                {active?.label === 'Editors' && (
                    <>
                        <Link to={editorsPath(id)} aria-current={home && !connection ? 'page' : undefined}>
                            <i aria-hidden className="codicon codicon-vm" />
                            Connected editors
                        </Link>
                        <Link to={`${editorsPath(id)}#connect`} aria-current={connection ? 'page' : undefined}>
                            <i aria-hidden className="codicon codicon-add" />
                            New connection
                        </Link>
                    </>
                )}
                {active?.label === 'Administration' &&
                    adminNavigation(scope).map(({ href, icon, label }) => (
                        <NavLink key={href} to={href}>
                            {icon}
                            {label}
                        </NavLink>
                    ))}
                {active?.label === 'Personal settings' && (
                    <>
                        <Link
                            to={`/editor/user/settings${scope}`}
                            aria-current={personal && !organizations && hash !== '#connections' ? 'page' : undefined}
                        >
                            <i aria-hidden className="codicon codicon-account" />
                            Account
                        </Link>
                        <NavLink to={`/editor/user/organizations${scope}`}>
                            <i aria-hidden className="codicon codicon-organization" />
                            Organizations
                        </NavLink>
                        <Link
                            to={`/editor/user/settings${scope}#connections`}
                            aria-current={personal && !organizations && hash === '#connections' ? 'page' : undefined}
                        >
                            <i aria-hidden className="codicon codicon-plug" />
                            Connected apps
                        </Link>
                    </>
                )}
                {active?.entries.map(([value, label, icon]) => (
                    <Link
                        key={value}
                        to={value === 'browse' ? base : `${base}/settings${settings ? search : ''}#${value}`}
                        aria-current={organization && (matched ? panel : 'general') === value ? 'page' : undefined}
                    >
                        <i aria-hidden className={`codicon codicon-${icon}`} />
                        {label}
                    </Link>
                ))}
            </nav>
        </>
    );
}

export default function Editor() {
    const { data: user } = useCurrentUser();
    const creation = useDialog();
    const refresh = useApiInvalidation('/api/v1/me/organizations');
    const {
        data: memberships,
        error,
        refetch
    } = useQuery({
        ...apiQueryOptions('/api/v1/me/organizations', zUserOrganizationMembership.array()),
        staleTime: 1000,
        enabled: !!user
    });
    const { organization } = useParams();
    const { pathname, search, key } = useLocation();
    const navigate = useNavigate();
    const home = pathname.replace(/\/$/u, '') === '/editor';
    const requested = organization ?? new URLSearchParams(search).get('organization');
    const selected =
        user &&
        (requested === null ? memberships?.[0] : memberships?.find((item) => item.organization.id === requested));
    const id = selected?.organization.id ?? '';
    const name = selected?.organization.name ?? 'This device';
    return (
        <div className="editor-shell">
            <aside>
                <label className="relative flex items-center gap-2 overflow-hidden">
                    <Avatar shape="rounded" name={name} />
                    <span className="min-w-0 flex-1">
                        <span className="block truncate">{name}</span>
                        <small className="block text-xs text-muted-foreground">{id ? 'Organization' : 'Local'}</small>
                    </span>
                    {user && <i className="codicon codicon-chevron-down" />}
                    <select
                        aria-label="Switch organization"
                        value={id}
                        disabled={!user}
                        className="absolute inset-0 size-full cursor-pointer opacity-0"
                        onChange={(event) => {
                            const value = event.currentTarget.value;
                            if (value === 'create') return creation.open();
                            void navigate(
                                value === 'manage'
                                    ? `/editor/user/organizations?organization=${encodeURIComponent(id)}`
                                    : editorsPath(value)
                            );
                        }}
                    >
                        {memberships?.map(({ organization: org }) => (
                            <option key={org.id} value={org.id}>
                                {org.name}
                            </option>
                        ))}
                        <option value="">This device</option>
                        <option value="manage">Manage organizations…</option>
                        <option value="create">Create organization…</option>
                    </select>
                </label>
                <Sidebar key={`${key}:${id}`} id={id} home={home} />
            </aside>
            <div className="editor-content">
                {error && user && <button onClick={() => void refetch()}>Unable to load organizations. Retry</button>}
                <Connections
                    home={home}
                    organization={id}
                    organizations={memberships?.map((item) => item.organization.id) ?? []}
                />
                {!home && <Outlet />}
                {user && creation.isOpen && <CreateOrganization onSaved={refresh} onClose={creation.close} />}
            </div>
        </div>
    );
}
