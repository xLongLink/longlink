import remarkGfm from 'remark-gfm';
import type { BunPlugin } from 'bun';
import rehypeSlug from 'rehype-slug';
import rehypeShiki from '@shikijs/rehype';
import remarkFrontmatter from 'remark-frontmatter';
import { remarkTabs } from '@xlonglink/core/remark';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';
import { compile, type CompileOptions } from '@mdx-js/mdx';

export default {
    name: 'mdx',
    setup(build) {
        const rehypePlugins: CompileOptions['rehypePlugins'] = [rehypeSlug];
        if (process.env.NODE_ENV !== 'test') {
            rehypePlugins.push([
                rehypeShiki,
                {
                    langs: ['bash', 'json', 'jsx', 'python', 'toml', 'typescript', 'yaml'],
                    themes: { light: 'github-light', dark: 'github-dark' },
                    defaultColor: false,
                    addLanguageClass: true
                }
            ]);
        }
        build.onLoad({ filter: /\.mdx$/u }, async ({ path }) => {
            const code = await compile(
                { path, value: await Bun.file(path).text() },
                { remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, remarkTabs], rehypePlugins }
            );
            return { contents: String(code), loader: 'js' };
        });
    }
} satisfies BunPlugin;
