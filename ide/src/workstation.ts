import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { Admission } from './admission';
import { service } from './service';
import { connectTunnel } from './tunnel';
import type { OpenTunnelConnection } from '@opentunnel/client';

const development = process.argv[2] === '--dev-workstation';
const directory = join(homedir(), '.config/longlink', development ? 'development' : '');
const file = join(directory, 'workstation.json');
const origin = development ? new URL(Bun.env.LONGLINK_API_URL ?? 'http://localhost:8000').origin : 'https://www.longlink.dev';
const api = `${origin}/api/v1/workstations`;
const web = development ? (Bun.env.WEB_ORIGIN ?? 'http://localhost:5173') : 'https://longlink.dev';

async function configuration() {
    const data: unknown = await Bun.file(file).json();
    if (!data || typeof data !== 'object' || !('token' in data) || typeof data.token !== 'string' ||
        !('roots' in data) || !Array.isArray(data.roots) || !data.roots.every((root): root is string => typeof root === 'string')) {
        throw new Error('Invalid workstation configuration.');
    }
    return { token: data.token, roots: data.roots };
}

async function unregister(token: string) {
    const result = await fetch(api, {
        method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${token}` }
    }).catch(() => undefined);
    if (!result?.ok) console.error(`Could not remove the registration. Remove it from your account at ${web}.`);
}

async function directories(paths: string[]) {
    if (!paths.length) paths = ['.'];
    if (paths.includes('--opencode')) {
        const child = Bun.spawn(['opencode', 'api', 'get', '/api/project'], {
            stdout: 'pipe', stderr: 'inherit', timeout: 15000
        });
        const output = await new Response(child.stdout).text();
        if (await child.exited) throw new Error('Could not list OpenCode projects.');
        const projects: unknown = JSON.parse(output);
        if (!Array.isArray(projects)) throw new Error('Invalid OpenCode project list.');
        paths = paths.filter(path => path !== '--opencode');
        for (const project of projects as unknown[]) {
            if (!project || typeof project !== 'object' || !('canonical' in project)) continue;
            const path = project.canonical;
            if (typeof path === 'string' && isAbsolute(path) && basename(path) && statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
                paths.push(path);
            }
        }
    }
    const roots = [...new Set(paths.map(path => realpathSync(path)))];
    if (!roots.length || roots.length > 100 || roots.some(root => !basename(root) || !statSync(root).isDirectory())) {
        throw new Error('Choose between 1 and 100 project folders.');
    }
    console.log('Projects:', roots);
    return roots;
}

async function pair(paths: string[]) {
    if (existsSync(file)) throw new Error('Already paired. Use longlink projects to change folders.');
    const roots = await directories(paths);
    const code = prompt(`Open ${web} → Connect to Server → Add workstation. Paste your code:`)?.trim();
    if (!code) return;
    const response = await fetch(`${api}/pair`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: hostname(), code })
    });
    if (!response.ok) throw new Error('Pairing failed. Request a fresh code.');
    const registration: unknown = await response.json();
    if (!registration || typeof registration !== 'object' || !('email' in registration) || typeof registration.email !== 'string' ||
        !('token' in registration) || typeof registration.token !== 'string') throw new Error('Invalid pairing response.');
    if (!confirm(`Grant ${JSON.stringify(registration.email)} file and shell access as your OS user?`)) {
        await unregister(registration.token);
        return;
    }
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify({ token: registration.token, roots }), { mode: 0o600, flag: 'wx' });
    if (!development) service('start');
    return true;
}

type Serve = (root: string, admission: Admission) => number | undefined;

async function daemon(serve: Serve, workspace?: string) {
    const { token, roots: saved } = await configuration();
    const roots = workspace ? await directories([workspace]) : saved;
    const projects = roots.flatMap(root => {
        if (!statSync(root, { throwIfNoEntry: false })?.isDirectory() || realpathSync(root) !== root) {
            console.error('Skipping unavailable project:', root);
            return [];
        }
        const admission = new Admission();
        const route = `p-${createHash('sha256').update(root).digest('hex').slice(0, 24)}`;
        return { admission, route, name: basename(root), target: `127.0.0.1:${serve(root, admission)}` };
    });
    if (!projects.length) throw new Error('No configured projects are available.');
    let connection: OpenTunnelConnection | undefined;
    let phase: 'connecting' | 'provisioning' = 'connecting';
    let reported = '';
    let next = 0;
    const targets = Object.fromEntries(projects.map(project => [project.route, project.target]));
    void connectTunnel(development ? 'longlink-dev' : 'longlink', targets, status => {
        phase = status;
    }).then(tunnel => {
        connection = tunnel;
        console.log(`OpenTunnel connected. Serving ${projects.length} project(s).`);
        return tunnel.closed;
    }).then(() => process.exit(1)).catch((error: unknown) => {
        console.error('OpenTunnel failed:', error instanceof Error ? error.message : 'Unknown error');
        process.exit(1);
    });
    const watchdog = setTimeout(() => {
        console.error('No successful heartbeat for 60 seconds. Stopping the workstation.');
        process.exit(1);
    }, 60_000);
    while (true) {
        const urls = connection?.status().state === 'connected' ? connection.urls : undefined;
        const status = urls ? 'online' : phase;
        if (status === reported && Date.now() < next) {
            await Bun.sleep(1000);
            continue;
        }
        const routes = urls ? projects.map(({ name, route, admission }) => ({
            name, origin: new URL(urls[route]).origin, ticket: admission.issue()
        })) : [];
        const response = await fetch(`${api}/heartbeat?status=${status}`, {
            method: 'PUT', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(routes)
        }).catch(() => undefined);
        if (response?.status === 401) {
            if (development) {
                rmSync(file, { force: true });
                console.error('Development pairing expired or revoked. Run make ide again to pair.');
                process.exit(1);
            }
            console.error('Workstation revoked. Disconnect before pairing again.');
            process.exit(0);
        }
        if (response?.ok) {
            watchdog.refresh();
            if (development && status === 'online' && reported !== status) console.log(`Workstation online at ${web}. Press Ctrl+C to stop.`);
        } else if (development) {
            console.error(`Heartbeat failed (${response?.status ?? 'unreachable'}). Retrying…`);
        }
        reported = status;
        next = Date.now() + 15000;
    }
}

export async function workstation([command, ...args]: string[], serve: Serve) {
    switch (command) {
        case '--dev-workstation': {
            if (![origin, web].every(url => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))) {
                throw new Error('Development requires local API and web origins.');
            }
            Bun.env.WEB_ORIGIN = web;
            const ready = await fetch(`${origin}/api/v1/readyz`, {
                method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(5000)
            }).catch(() => undefined);
            if (!ready?.ok) throw new Error(`API unavailable at ${origin}. Start make api first.`);
            const opencode = Bun.which('opencode');
            console.log(`Local API connected. OpenCode ${opencode ? 'detected' : 'not installed'}.`);
            if (existsSync(file)) {
                console.log('Using saved development pairing.');
                await daemon(serve, Bun.env.WORKSPACE);
            } else {
                const paths = Bun.env.WORKSPACE ? [Bun.env.WORKSPACE] : opencode ? ['.', '--opencode'] : ['.'];
                if (await pair(paths)) await daemon(serve);
            }
            break;
        }
        case 'connect':
            await pair(args);
            break;
        case 'projects': {
            const saved = await configuration();
            if (!args.length) {
                console.log(saved.roots);
                break;
            }
            const roots = await directories(args);
            if (!confirm('Replace shared folders and restart the workstation?')) break;
            const temporary = `${file}.${crypto.randomUUID()}`;
            writeFileSync(temporary, JSON.stringify({ token: saved.token, roots }), { mode: 0o600, flag: 'wx' });
            renameSync(temporary, file);
            service('stop');
            service('start');
            break;
        }
        case 'daemon':
            await daemon(serve);
            break;
        case 'start':
        case 'stop':
        case 'status':
            if (command === 'start') await configuration();
            service(command);
            break;
        case 'disconnect':
            service('stop');
            if (existsSync(file)) await unregister((await configuration()).token);
            rmSync(file, { force: true });
            console.log('Disconnected.');
            break;
        default:
            return false;
    }
    return true;
}
