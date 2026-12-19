import mdx from '@mdx-js/rollup';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';
import rehypeShiki from '@shikijs/rehype';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import remarkFrontmatter from 'remark-frontmatter';
import { reactRouter } from '@react-router/dev/vite';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), 'VITE_');

    const devServerHost = env.VITE_DEV_HOST?.trim() || 'localhost';
    const devServerPort = env.VITE_DEV_PORT ? Number.parseInt(env.VITE_DEV_PORT, 10) : 5173;

    return {
        // Isolate Platform, SDK, and test dependency optimization from each other and default-cache tooling.
        cacheDir: `node_modules/.vite-${mode}`,
        plugins: [
            mdx({
                include: '**/routes/docs/**/*.mdx',
                remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkGfm],
                rehypePlugins: [
                    rehypeSlug,
                    [
                        rehypeShiki,
                        {
                            langs: ['bash', 'jsx', 'python', 'toml', 'yaml'],
                            themes: { light: 'github-light', dark: 'github-dark' },
                            defaultColor: false,
                            addLanguageClass: true
                        }
                    ]
                ]
            }),
            ...tailwindcss(),
            ...(mode === 'test' ? [] : reactRouter())
        ],

        envPrefix: ['VITE_', 'VERSION'],

        build: {
            assetsDir: mode === 'sdk' ? '_longlink/assets' : 'assets',
            rolldownOptions: { checks: { moduleLevelDirective: false } }
        },

        resolve: { tsconfigPaths: true },
        // Core's map and PDF workers need Vite's ?raw transform.
        optimizeDeps: { exclude: ['@xlonglink/core'] },
        ssr: { noExternal: ['@xlonglink/core'] },

        server: {
            host: devServerHost,
            port: devServerPort,
            strictPort: true,

            // Route API calls and canonical MCP resource discovery to the local backend.
            proxy: { '/api': 'http://localhost:8000', '/.well-known/': 'http://localhost:8000' }
        },

        // Keep React Router's build-time preview request on the socket Vite binds in containers.
        preview: { host: '127.0.0.1' }
    };
});
