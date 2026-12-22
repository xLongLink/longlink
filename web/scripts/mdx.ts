import { compile } from '@mdx-js/mdx';
import { markdown, rehypeHighlight } from '@xlonglink/core/markdown';
import type { BunPlugin } from 'bun';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';

const testing = process.env.NODE_ENV === 'test';
const mdx = {
    name: 'mdx',
    setup(build) {
        const remarkPlugins = [remarkFrontmatter, remarkMdxFrontmatter, ...markdown.remarkPlugins];
        const rehypePlugins = markdown.rehypePlugins.filter((plugin) => !testing || plugin !== rehypeHighlight);
        build.onLoad({ filter: /\.mdx$/u }, async ({ path }) => {
            const code = await compile({ path, value: await Bun.file(path).text() }, { remarkPlugins, rehypePlugins });
            return { contents: String(code), loader: 'js' };
        });
    }
} satisfies BunPlugin;

if (testing) Bun.plugin(mdx);

export default mdx;
