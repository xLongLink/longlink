import {
    Boxes,
    Building2,
    ChartColumn,
    Cpu,
    Database,
    FileText,
    FlaskConical,
    Folder,
    Gauge,
    Hammer,
    Info,
    Layers,
    LayoutGrid,
    ListChecks,
    Map,
    Monitor,
    MousePointerClick,
    Package,
    PanelsTopLeft,
    Plug,
    Route,
    Server,
    ShieldCheck,
    Webhook,
    type LucideIcon
} from 'lucide-react';

export type PublicationPage = { path: string; label: string; icon: LucideIcon; children?: readonly PublicationPage[] };

// Keep legal navigation and publication paths in their established reading order.
export const legalPages = [
    {
        url: '/terms',
        load: () => import('./routes/legal/terms'),
        section: 'Legal',
        title: 'Terms of Service',
        icon: FileText,
        description: 'Read the LongLink terms of service.',
        updated: '2026-09-23'
    },
    {
        url: '/impressum',
        load: () => import('./routes/legal/impressum'),
        section: 'Legal',
        title: 'Impressum',
        icon: Building2,
        description: 'Read the LongLink legal notice and company information.',
        updated: '2026-07-06'
    },
    {
        url: '/privacy',
        load: () => import('./routes/legal/privacy'),
        section: 'Legal',
        title: 'Privacy Policy',
        icon: ShieldCheck,
        description: 'Read the LongLink privacy policy.',
        updated: '2026-09-23'
    }
];

export const legalPaths = legalPages.map((page) => page.url);

// # Views
export const viewsUrl = '/docs/sdk/views';
export const viewPaths = {
    Hooks: '/docs/sdk/views/hooks',
    Layouts: '/docs/sdk/views/layouts',
    Action: '/docs/sdk/views/action',
    Display: '/docs/sdk/views/display',
    Form: '/docs/sdk/views/forms',
    Charts: '/docs/sdk/views/charts',
    Maps: '/docs/sdk/views/maps'
} as const;

const componentPages: { name: string; category: keyof typeof viewPaths; label?: string; slug?: string }[] = [
    { name: 'AreaChart', category: 'Charts' },
    { name: 'BarChart', category: 'Charts' },
    { name: 'LineChart', category: 'Charts' },
    { name: 'PieChart', category: 'Charts' },
    { name: 'RadarChart', category: 'Charts' },
    { name: 'RadialBarChart', category: 'Charts', slug: 'radial-chart' },
    { name: 'Sankey', category: 'Charts', slug: 'sankey-chart' },
    { name: 'ChartLegend', category: 'Charts' },
    { name: 'Map', category: 'Maps' },
    { name: 'MapControls', category: 'Maps' },
    { name: 'MapGeoJSON', category: 'Maps', slug: 'map-geojson' },
    { name: 'StreetMap', category: 'Maps' },
    { name: 'MarkerMap', category: 'Maps' },
    { name: 'RouteMap', category: 'Maps' },
    { name: 'ClusterMap', category: 'Maps' },
    { name: 'ArcMap', category: 'Maps' },
    { name: 'Avatar', category: 'Display' },
    { name: 'Badge', category: 'Display' },
    { name: 'Box', category: 'Layouts' },
    { name: 'Button', category: 'Action', label: 'Buttons', slug: 'buttons' },
    { name: 'Card', category: 'Layouts' },
    { name: 'Form', category: 'Form' },
    { name: 'Checkbox', category: 'Form' },
    { name: 'Currency', category: 'Display' },
    { name: 'DataGrid', category: 'Display' },
    { name: 'Dialog', category: 'Layouts' },
    { name: 'Dropdown', category: 'Action' },
    { name: 'Pagination', category: 'Action' },
    { name: 'Empty', category: 'Display' },
    { name: 'FileType', category: 'Display' },
    { name: 'FileViewer', category: 'Display' },
    { name: 'Filters', category: 'Form' },
    { name: 'Frame', category: 'Layouts' },
    { name: 'Grid', category: 'Layouts' },
    { name: 'Heading', category: 'Display' },
    { name: 'useApi', category: 'Hooks' },
    { name: 'useConfirm', category: 'Hooks' },
    { name: 'useForm', category: 'Hooks' },
    { name: 'useTable', category: 'Hooks' },
    { name: 'ReactHooks', category: 'Hooks', label: 'React hooks' },
    { name: 'Icon', category: 'Display', label: 'Icons', slug: 'icons' },
    { name: 'Image', category: 'Display' },
    { name: 'Logo', category: 'Display' },
    { name: 'Input', category: 'Form' },
    { name: 'Link', category: 'Action' },
    { name: 'Menu', category: 'Layouts' },
    { name: 'Progress', category: 'Display' },
    { name: 'RadioGroup', category: 'Form' },
    { name: 'Select', category: 'Form' },
    { name: 'Separator', category: 'Display' },
    { name: 'Combobox', category: 'Form' },
    { name: 'Slider', category: 'Form' },
    { name: 'Stack', category: 'Layouts' },
    { name: 'Switch', category: 'Form' },
    { name: 'Table', category: 'Display' },
    { name: 'Tabs', category: 'Layouts' },
    { name: 'Text', category: 'Display' },
    { name: 'Textarea', category: 'Form' },
    { name: 'Timestamp', category: 'Display' }
];

export const componentDocumentation = componentPages.map((component) => ({
    ...component,
    path: viewPaths[component.category],
    label: component.label ?? component.name,
    slug:
        component.slug ??
        component.name
            .replace(/([a-z])([A-Z])/g, '$1-$2')
            .replace(/\s+/g, '-')
            .toLowerCase()
}));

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
        section: 'Views',
        pages: [
            { url: viewPaths.Hooks, title: 'Hooks', icon: Webhook },
            { url: viewPaths.Layouts, title: 'Layout', icon: LayoutGrid },
            { url: viewPaths.Action, title: 'Action', icon: MousePointerClick },
            { url: viewPaths.Display, title: 'Display', icon: Monitor },
            { url: viewPaths.Form, title: 'Form', icon: ListChecks },
            { url: viewPaths.Charts, title: 'Charts', icon: ChartColumn },
            { url: viewPaths.Maps, title: 'Maps', icon: Map }
        ]
    },
    {
        section: 'Platform',
        pages: [
            { url: '/docs/api', title: 'Overview', icon: Gauge },
            { url: '/docs/api/organizations', title: 'Organizations', icon: Building2 },
            { url: '/docs/api/solutions', title: 'Solutions', icon: Package },
            { url: '/docs/api/mcp', title: 'MCP', icon: Plug },
            { url: '/docs/api/self-hosted/platform', title: 'Self-hosted Platform', icon: Server },
            { url: '/docs/api/self-hosted/compute', title: 'Self-hosted Compute', icon: Cpu }
        ]
    }
] as const;

export const documentationPages = documentationSections.flatMap(({ section, pages }) =>
    pages.map((page) => ({
        ...page,
        section,
        components: componentDocumentation.filter((component) => component.path === page.url)
    }))
);

export const documentationPaths = documentationPages.map(({ url }) => url);
export const documentationNavigation = documentationPages.filter(({ section }) => section !== 'Views');
export const viewCategories = documentationPages.filter(({ section }) => section === 'Views');

export function documentationNavPath(path: string) {
    return path.startsWith(`${viewsUrl}/`) ? viewsUrl : path;
}
