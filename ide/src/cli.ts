import { realpathSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';

export async function workspaceRoot(args: string[]) {
    const { values, positionals } = parseArgs({
        args, allowPositionals: true,
        options: {
            help: { type: 'boolean', short: 'h' },
            port: { type: 'string', short: 'p' },
            'no-terminal': { type: 'boolean' },
            managed: { type: 'boolean' },
            opencode: { type: 'boolean' }
        }
    });
    if (values.help) {
        console.log(`Usage: longlink connect [folders...] [--opencode]
       longlink projects [folders...] [--opencode]
       longlink start|stop|status|disconnect|daemon
       longlink [serve] <workspace> [--port 8787] [--managed] [--no-terminal] [--opencode]
       longlink health [--port 8787]

connect defaults to the current directory. projects lists or replaces shared folders.
With connect or projects, --opencode includes known local OpenCode projects.
With serve, --opencode allows trusted clients to run OpenCode in Git worktrees.
Set VSWORK_TOKEN to supply a token instead of generating one.`);
        process.exit(0);
    }
    const port = Number(values.port ?? Bun.env.PORT ?? 8787);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.');
    Bun.env.PORT = String(port);
    if (positionals.length === 1 && positionals[0] === 'health') {
        const response = await fetch(`http://127.0.0.1:${port}/v1/health`, {
            signal: AbortSignal.timeout(3000), redirect: 'error'
        });
        const data: unknown = await response.json();
        if (!response.ok || !data || typeof data !== 'object' || !('status' in data) || data.status !== 'ok') {
            throw new Error('Workspace health check failed.');
        }
        console.log(JSON.stringify(data));
        process.exit(0);
    }
    if (positionals.length > 1 && positionals[0] === 'serve') positionals.shift();
    if (positionals.length !== 1) throw new Error('Pass exactly one workspace directory.');
    if (values.managed) Bun.env.LIFECYCLE = 'managed';
    if (values['no-terminal']) Bun.env.VSWORK_TERMINAL = '0';
    if (values.opencode) Bun.env.VSWORK_OPENCODE = '1';
    const root = realpathSync(positionals[0]);
    if (!basename(root) || !statSync(root).isDirectory()) throw new Error('Invalid workspace directory.');
    return root;
}
