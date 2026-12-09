import path from 'node:path';
import { createHash } from 'node:crypto';
import { build, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { readFile, writeFile, readdir } from 'node:fs/promises';

export default defineConfig({
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    publicDir: false,
    plugins: [
        tailwindcss(),
        {
            name: 'view-runtime-manifest',

            /** Pin the complete component runtime and styles to their packaged content. */
            async closeBundle() {
                const directory = path.resolve(this.environment.config.root, this.environment.config.build.outDir);

                const [bootstrap, shim, styles] = await Promise.all([
                    build({
                        configFile: false,
                        publicDir: false,
                        build: {
                            write: false,
                            lib: {
                                entry: path.resolve(import.meta.dirname, 'src/views/bootstrap.ts'),
                                formats: ['iife'],
                                name: 'ViewBootstrap'
                            }
                        }
                    }),
                    readFile(new URL(import.meta.resolve('es-module-shims')), 'utf8'),
                    readFile(path.join(directory, 'runtime.css'), 'utf8')
                ]);

                // Pin every module, including lazy chunks, to this Solution's packaged runtime.
                const modules: Record<string, string> = {};

                for (const file of (await readdir(directory, { recursive: true })).sort()) {
                    if (!file.endsWith('.js')) continue;
                    const bytes = await readFile(path.join(directory, file));
                    modules[file] = createHash('sha256').update(bytes).digest('hex');
                }

                const result = Array.isArray(bootstrap) ? bootstrap[0] : bootstrap;
                if (!result || !('output' in result)) {
                    throw new Error('View bootstrap must produce a single bundle');
                }
                const chunk = result.output.find((output) => output.type === 'chunk');
                if (!chunk) throw new Error('View bootstrap bundle is missing');
                const compiled = chunk.code;
                const script = `${compiled}\n${shim}`;

                // The host verifies the same digest before executing Solution-owned assets in its sandbox.
                const version = createHash('sha256')
                    .update(`${script}\n${styles}\n${JSON.stringify(modules)}`)
                    .digest('hex');
                await writeFile(path.join(directory, 'runtime.js'), script);
                await writeFile(path.join(directory, 'runtime.json'), JSON.stringify({ version, modules }));
            }
        }
    ],
    resolve: { tsconfigPaths: true },
    build: {
        rolldownOptions: {
            checks: { moduleLevelDirective: false },
            output: {
                minify: true,
                codeSplitting: {
                    groups: [
                        { name: 'runtime', test: /\/src\/views\/runtime\.tsx$/, includeDependenciesRecursively: true }
                    ]
                }
            }
        },
        outDir: 'build/views',
        emptyOutDir: true,
        lib: {
            entry: path.resolve(import.meta.dirname, 'src/views/runtime.tsx'),
            formats: ['es'],
            fileName: () => 'entry.js',
            cssFileName: 'runtime'
        }
    }
});
