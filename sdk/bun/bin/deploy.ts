import { parseArgs } from 'node:util';
import { t } from 'elysia';
import { Value } from '@sinclair/typebox/value';
import { environments, permissions, variable } from './metadata';

const uuid = t.String({ format: 'uuid' });
const metadata = t.Object({
    image: t.String({ pattern: '^[^\\s@]+@sha256:[a-f0-9]{64}$' }),
    permissions,
    environments
});
const update = t.Object({
    metadata,
    revision_id: uuid,
    current_image: t.String(),
    configured_envs: t.Array(t.String())
});

function originOf(platform: string) {
    const url = new URL(platform);
    const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.href !== `${url.origin}/`)
        throw new Error('Provide a trusted HTTPS Platform origin');
    return url.origin;
}

function readEnvironment(keys: string[]) {
    return Object.fromEntries(
        keys.map((key) => {
            const value = Bun.env[key];
            if (!variable.test(key) || value === undefined) throw new Error('Invalid or missing --env variable');
            return [key, value] as const;
        })
    );
}

function options(args: string[]) {
    const { values } = parseArgs({
        args,
        options: {
            platform: { type: 'string', default: 'https://www.longlink.dev' },
            email: { type: 'string' },
            organization: { type: 'string' },
            name: { type: 'string' },
            image: { type: 'string' },
            solution: { type: 'string' },
            'dry-run': { type: 'boolean', default: false },
            env: { type: 'string', multiple: true }
        }
    });
    const { platform, email, solution, organization, name, image } = values;
    if (email === undefined || email.trim() === '')
        throw new Error('Provide --email and pipe the Platform password on stdin');
    const common = {
        origin: originOf(platform),
        email,
        envs: readEnvironment(values.env ?? []),
        dryRun: values['dry-run']
    };
    if (solution !== undefined) {
        if (!Value.Check(uuid, solution) || organization !== undefined || name !== undefined || image !== undefined)
            throw new Error('Updates require only --solution with its UUID');
        return { ...common, solution };
    }
    if (!Value.Check(uuid, organization) || (name?.trim() ?? '') === '' || image === undefined || image === '')
        throw new Error('Creation requires --organization UUID, --name and --image');
    return { ...common, organization, name, image };
}

async function session(origin: string, email: string) {
    if (process.stdin.isTTY) throw new Error('Pipe the Platform password on stdin');
    const input = await Bun.stdin.text();
    const password = input.replace(/\r?\n$/u, '');
    if (password === '') throw new Error('Missing Platform password on stdin');
    const login = await fetch(`${origin}/api/v1/auth/password/login`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(30_000)
    });
    const cookie = login.headers
        .getSetCookie()
        .map((header) => Bun.Cookie.parse(header))
        .find((item) => item.name === 'longlink_auth');
    if (login.status !== 204 || !cookie || cookie.value === '')
        throw new Error(`Platform login failed (${login.status})`);
    return async (path: string, body?: unknown) => {
        const response = await fetch(`${origin}/api/v1/${path}`, {
            method: body === undefined ? 'GET' : 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(60_000),
            headers: { origin, cookie: `longlink_auth=${cookie.value}`, 'content-type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (response.status === 409)
            throw new Error('Deployment conflict. Review the latest image and revision again.');
        if (!response.ok) throw new Error(`Platform request failed (${response.status})`);
        return response;
    };
}

function validate(candidate: typeof metadata.static, configured: string[], envs: Record<string, string>) {
    const missing = candidate.environments.filter(
        ({ name, required }) =>
            required && (Object.hasOwn(envs, name) ? envs[name].trim() === '' : !configured.includes(name))
    );
    if (missing.length > 0)
        throw new Error(`Missing required environment: ${missing.map(({ name }) => name).join(', ')}`);
    process.stdout.write(`Image: ${candidate.image}\n`);
}

type RequestPlatform = Awaited<ReturnType<typeof session>>;
type Target = ReturnType<typeof options>;

async function inspectUpdate(request: RequestPlatform, { solution, envs }: Extract<Target, { solution: string }>) {
    const path = `solutions/${solution}/update`;
    const check = await request(path);
    const candidate: unknown = await check.json();
    if (!Value.Check(update, candidate)) throw new Error('Invalid update or missing permission metadata');
    validate(candidate.metadata, candidate.configured_envs, envs);
    if (candidate.metadata.image === candidate.current_image && Object.keys(envs).length === 0) {
        process.stdout.write('Already up to date.\n');
        return null;
    }
    return {
        path,
        body: { envs, expected_revision_id: candidate.revision_id, expected_image: candidate.metadata.image }
    };
}

async function inspectImage(
    request: RequestPlatform,
    { organization, name, image, envs }: Extract<Target, { organization: string }>
) {
    const path = `organizations/${organization}`;
    const check = await request(`${path}/image?image=${encodeURIComponent(image)}`);
    const candidate: unknown = await check.json();
    if (!Value.Check(metadata, candidate)) throw new Error('Invalid image or missing permission metadata');
    validate(candidate, [], envs);
    return { path: `${path}/solutions`, body: { name, image: candidate.image, envs } };
}

export async function deploy(args: string[]) {
    const target = options(args);
    const request = await session(target.origin, target.email);
    const change = 'solution' in target ? await inspectUpdate(request, target) : await inspectImage(request, target);
    if (!change) return;
    if (!target.dryRun) await request(change.path, change.body);
    process.stdout.write(target.dryRun ? 'Deployment check passed.\n' : 'Deployment queued.\n');
}
