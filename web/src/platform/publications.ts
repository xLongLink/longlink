import {
    Boxes,
    Building2,
    Cpu,
    Database,
    FileText,
    FlaskConical,
    Folder,
    Gauge,
    Hammer,
    Info,
    Layers,
    Package,
    PanelsTopLeft,
    Plug,
    Route,
    Server,
    ShieldCheck
} from 'lucide-react';

// Keep legal navigation and publication paths in their established reading order.
export const legalPages = [
    {
        url: '/terms',
        load: async () => await import('@/platform/routes/legal/terms'),
        section: 'Legal',
        title: 'Terms of Service',
        icon: FileText,
        description: 'Read the LongLink terms of service.',
        updated: '2026-09-23'
    },
    {
        url: '/impressum',
        load: async () => await import('@/platform/routes/legal/impressum'),
        section: 'Legal',
        title: 'Impressum',
        icon: Building2,
        description: 'Read the LongLink legal notice and company information.',
        updated: '2026-07-06'
    },
    {
        url: '/privacy',
        load: async () => await import('@/platform/routes/legal/privacy'),
        section: 'Legal',
        title: 'Privacy Policy',
        icon: ShieldCheck,
        description: 'Read the LongLink privacy policy.',
        updated: '2026-09-23'
    }
];

// # Views
export const viewsUrl = '/docs/sdk/views';

// # Documentation
const documentationSections = [
    { section: 'Introduction', pages: [{ url: '/docs', title: 'What is LongLink?', icon: Info }] },
    {
        section: 'Solutions',
        pages: [
            { url: '/docs/sdk', title: 'Overview', icon: Boxes },
            { url: '/docs/sdk/environments', title: 'Environments', icon: Layers },
            { url: '/docs/sdk/routes', title: 'Routes', icon: Route },
            { url: '/docs/sdk/storage', title: 'Storage', icon: Folder },
            { url: '/docs/sdk/database', title: 'Database', icon: Database },
            { url: viewsUrl, title: 'Views', icon: PanelsTopLeft },
            { url: '/docs/sdk/testing', title: 'Testing', icon: FlaskConical },
            { url: '/docs/sdk/building', title: 'Building', icon: Hammer }
        ]
    },
    {
        section: 'Platform',
        pages: [
            { url: '/docs/api', title: 'Overview', icon: Gauge },
            { url: '/docs/api/organizations', title: 'Organizations', icon: Building2 },
            { url: '/docs/api/solutions', title: 'Solutions', icon: Package },
            { url: '/docs/api/mcp', title: 'MCP', icon: Plug }
        ]
    },
    {
        section: 'Self-Hosted',
        pages: [
            { url: '/docs/api/self-hosted/platform', title: 'Platform', icon: Server },
            { url: '/docs/api/self-hosted/compute', title: 'Compute', icon: Cpu }
        ]
    }
] as const;

export const documentationNavigation = documentationSections.flatMap(({ section, pages }) =>
    pages.map((page) => ({ ...page, section }))
);
