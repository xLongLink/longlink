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
        load: async () => await import('./routes/legal/terms'),
        section: 'Legal',
        title: 'Terms of Service',
        icon: FileText,
        description: 'Read the LongLink terms of service.',
        updated: '2026-09-23'
    },
    {
        url: '/impressum',
        load: async () => await import('./routes/legal/impressum'),
        section: 'Legal',
        title: 'Impressum',
        icon: Building2,
        description: 'Read the LongLink legal notice and company information.',
        updated: '2026-07-06'
    },
    {
        url: '/privacy',
        load: async () => await import('./routes/legal/privacy'),
        section: 'Legal',
        title: 'Privacy Policy',
        icon: ShieldCheck,
        description: 'Read the LongLink privacy policy.',
        updated: '2026-09-23'
    }
];

// # Views
export const viewsUrl = '/docs/sdk/views';

function viewCategory<Name extends string>(
    category: Name,
    entries: (string | { name: string; label?: string; slug?: string })[]
) {
    const url = `${viewsUrl}/${category === 'Form' ? 'forms' : category.toLowerCase()}`;
    const components = entries.map((entry) => {
        const { name, label, slug } = typeof entry === 'string' ? { name: entry } : entry;
        return {
            name,
            category,
            path: url,
            label: label ?? name,
            slug: slug ?? name.replaceAll(/(?<lower>[a-z])(?<upper>[A-Z])/gu, '$<lower>-$<upper>').toLowerCase()
        };
    });
    return {
        category,
        url,
        title: category === 'Layouts' ? 'Layout' : category,
        section: 'Views' as const,
        components
    };
}

export const viewCategories = [
    viewCategory('Hooks', [
        'useApi',
        'useConfirm',
        'useForm',
        'useTable',
        'useState',
        'useEffect',
        'useMemo',
        'useRef'
    ]),
    viewCategory('Layouts', ['Box', 'Card', 'Dialog', 'Frame', 'Grid', 'Menu', 'Stack', 'Tabs']),
    viewCategory('Action', [{ name: 'Button', label: 'Buttons', slug: 'buttons' }, 'Dropdown', 'Pagination', 'Link']),
    viewCategory('Display', [
        'Avatar',
        'Badge',
        'Currency',
        'DataGrid',
        'Empty',
        'FileType',
        'FileViewer',
        'Heading',
        { name: 'Icon', label: 'Icons', slug: 'icons' },
        'Image',
        'Logo',
        'Progress',
        'Separator',
        'Table',
        'Text',
        'Timestamp'
    ]),
    viewCategory('Form', [
        'Form',
        'Checkbox',
        'Filters',
        'Input',
        'RadioGroup',
        'Select',
        'Combobox',
        'Slider',
        'Switch',
        'Textarea'
    ]),
    viewCategory('Charts', [
        'AreaChart',
        'BarChart',
        'LineChart',
        'PieChart',
        'RadarChart',
        { name: 'RadialBarChart', slug: 'radial-chart' },
        { name: 'Sankey', slug: 'sankey-chart' },
        'ChartLegend'
    ]),
    viewCategory('Maps', [
        'Map',
        'MapControls',
        { name: 'MapGeoJSON', slug: 'map-geojson' },
        'StreetMap',
        'MarkerMap',
        'RouteMap',
        'ClusterMap',
        'ArcMap'
    ])
];

export const componentDocumentation = viewCategories.map(({ components }) => components).flat();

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

export const documentationPages = [...documentationNavigation, ...viewCategories];

export function documentationNavPath(path: string) {
    return path.startsWith(`${viewsUrl}/`) ? viewsUrl : path;
}
