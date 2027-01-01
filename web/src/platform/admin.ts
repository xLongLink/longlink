export const adminPages = [
    { path: 'users', label: 'Users', icon: 'person', load: async () => await import('./routes/admin/users') },
    {
        path: 'solutions',
        label: 'Solutions',
        icon: 'extensions',
        load: async () => await import('./routes/admin/solutions')
    },
    {
        path: 'organizations',
        label: 'Organizations',
        icon: 'organization',
        load: async () => await import('./routes/admin/organizations')
    },
    { path: 'compute', label: 'Compute', icon: 'server', load: async () => await import('./routes/admin/compute') },
    {
        path: 'operations',
        label: 'Operations',
        icon: 'arrow-swap',
        load: async () => await import('./routes/admin/operations')
    }
];
