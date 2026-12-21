import remarkGfm from 'remark-gfm';
import type { BunPlugin } from 'bun';
import rehypeSlug from 'rehype-slug';
import { compile } from '@mdx-js/mdx';
import rehypeShiki from '@shikijs/rehype';
import remarkFrontmatter from 'remark-frontmatter';
import { remarkTabs } from '@xlonglink/core/remark';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';

export default {
    name: 'mdx',
    setup(build) {
        build.onLoad({ filter: /\.mdx$/u }, async ({ path }) => {
            const code = await compile(
                { path, value: await Bun.file(path).text() },
                {
                    remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkGfm, remarkTabs],
                    rehypePlugins:
                        process.env.NODE_ENV === 'test'
                            ? [rehypeSlug]
                            : [
                                  rehypeSlug,
                                  [
                                      rehypeShiki,
                                      {
                                          langs: ['bash', 'json', 'jsx', 'python', 'toml', 'typescript', 'yaml'],
                                          themes: { light: 'github-light', dark: 'github-dark' },
                                          defaultColor: false,
                                          addLanguageClass: true
                                      }
                                  ]
                              ]
                }
            );
            return { contents: String(code), loader: 'js' };
        });
    }
} satisfies BunPlugin;
