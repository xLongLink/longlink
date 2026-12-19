import type { ComponentType, ElementType } from 'react';

type Markdown = {
    default: ComponentType<{ components: Record<string, ElementType> }>;
    frontmatter: { description: string; updated?: string };
};

const indexIds: Record<string, string> = {
    '/docs': 'introduction',
    '/docs/sdk': 'solution-sdk',
    '/docs/api': 'platform'
};
const files = import.meta.glob<Markdown>('../platform/routes/docs/**/*.mdx', { eager: true });
export const guides = Object.fromEntries(
    Object.entries(files).map(([file, guide]) => {
        const source = file.split('/docs/')[1];
        const url = `/docs/${source}`.replace(/(\/index)?\.mdx$/, '');
        return [url, { ...guide, source, id: indexIds[url] ?? url.split('/').pop() }];
    })
);

export type Guide = (typeof guides)[string];
