import type { ComponentType, ElementType } from 'react';

interface Markdown {
    default: ComponentType<{ components: Record<string, ElementType> }>;
    frontmatter: { description: string; updated?: string };
}

const indexIds: Partial<Record<string, string>> = {
    '/docs': 'introduction',
    '/docs/sdk': 'solution-sdk',
    '/docs/api': 'platform'
};
const files = {
    ...import.meta.glob<Markdown>('../platform/routes/docs/*.mdx', { eager: true }),
    ...import.meta.glob<Markdown>('../platform/routes/docs/api/**/*.mdx', { eager: true }),
    ...import.meta.glob<Markdown>('../platform/routes/docs/sdk/*.mdx', { eager: true })
};
export type Guide = Markdown & { source: string; id: string | undefined };
export const guides: Partial<Record<string, Guide>> = Object.fromEntries(
    Object.entries(files).map(([file, guide]) => {
        const [, source] = file.split('/docs/');
        const url = `/docs/${source}`.replace(/(?:\/index)?\.mdx$/u, '');
        return [url, { ...guide, source, id: indexIds[url] ?? url.split('/').pop() }];
    })
);
