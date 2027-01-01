export const adminPages = [
    { path: 'users', label: 'Users', icon: 'person', load: async () => await import('@/platform/routes/admin/users') },
    {
        path: 'organizations',
        label: 'Organizations',
        icon: 'organization',
        load: async () => await import('@/platform/routes/admin/organizations')
    },
    {
        path: 'compute',
        label: 'Compute',
        icon: 'server',
        load: async () => await import('@/platform/routes/admin/compute')
    },
    {
        path: 'operations',
        label: 'Operations',
        icon: 'arrow-swap',
        load: async () => await import('@/platform/routes/admin/operations')
    }
];
