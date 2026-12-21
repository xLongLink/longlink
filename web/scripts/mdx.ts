import type { BunPlugin } from 'bun';
import { compile } from '@mdx-js/mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';
import { markdown, rehypeHighlight } from '@xlonglink/core/markdown';

export default {
    name: 'mdx',
    setup(build) {
        const remarkPlugins = [remarkFrontmatter, remarkMdxFrontmatter, ...markdown.remarkPlugins];
        const rehypePlugins = markdown.rehypePlugins.filter(
            (plugin) => process.env.NODE_ENV !== 'test' || plugin !== rehypeHighlight
        );
        build.onLoad({ filter: /\.mdx$/u }, async ({ path }) => {
            const code = await compile({ path, value: await Bun.file(path).text() }, { remarkPlugins, rehypePlugins });
            return { contents: String(code), loader: 'js' };
        });
    }
} satisfies BunPlugin;
