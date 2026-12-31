import { lstatSync } from 'node:fs';
import { join } from 'node:path';

import type { GitChange, GitFile, Operation, Reply } from './protocol';

type Request = Extract<Operation, { op: 'git' | 'status' | 'stage' | 'unstage' }>;

export async function git(root: string, request: Request): Promise<Reply> {
    const meta = lstatSync(join(root, '.git'), { throwIfNoEntry: false });
    if (!meta || !(meta.isDirectory() || meta.isFile())) {
        return { error: 'Open a Git repository root.', code: 'ENOTREPO' };
    }
    const { path } = request;
    const action = request.op === 'git' ? request.action : request.op;
    const value = request.op === 'git' ? (request.value ?? '') : '';
    const file = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (path.split('/').includes('.git') || (path && file && !file.isFile())) return { error: 'Select a file.' };
    if (!path && ['stage', 'unstage', 'diff', 'staged', 'head', 'index', 'discard', 'blame', 'ours', 'theirs'].includes(action)) {
        return { error: 'Select a file.' };
    }

    const run = async (...args: string[]) => {
        const { HOME, PATH, TMPDIR, SSH_AUTH_SOCK } = Bun.env;
        const child = Bun.spawn(
            ['git', '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
            {
                cwd: root,
                timeout: 30000,
                stdin: 'ignore',
                stdout: 'pipe',
                stderr: 'pipe',
                env: { HOME, PATH, TMPDIR, SSH_AUTH_SOCK, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }
            }
        );
        async function read(stream: ReadableStream<Uint8Array>) {
            const chunks: Uint8Array[] = [];
            let size = 0;
            for await (const chunk of stream) {
                size += chunk.length;
                if (size > 4 * 1024 * 1024) {
                    child.kill();
                    throw new Error('Git output exceeds 4 MiB.');
                }
                chunks.push(chunk);
            }
            return Buffer.concat(chunks).toString();
        }
        const [code, output, error] = await Promise.all([child.exited, read(child.stdout), read(child.stderr)]);
        if (code !== 0 && !(args[0] === 'diff' && args[1] === '--no-index' && code === 1)) {
            throw new Error(error.trim().slice(0, 2048) || output.trim().slice(0, 2048) || `Git ${args[0]} failed.`);
        }
        return output;
    };

    try {
        let output: string | undefined;
        switch (action) {
            case 'stage':
                await run('add', '--', path);
                break;
            case 'unstage':
                await run('reset', '-q', '--', path);
                break;
            case 'discard':
                await run('restore', '--worktree', '--', path);
                break;
            case 'ours':
            case 'theirs':
                if (!(await run('ls-files', '--unmerged', '--', path))) {
                    return { error: 'This file is no longer conflicted.' };
                }
                await run('checkout', `--${action}`, '--', path);
                break;
            case 'head':
            case 'index':
                output = await run('cat-file', 'blob', `${action === 'head' ? 'HEAD' : ':0'}:${path}`);
                break;
            case 'staged':
            case 'diff': {
                const flags = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
                if (action === 'diff' && file && !(await run('ls-files', '--', path))) {
                    output = await run('diff', '--no-index', ...flags, '--', '/dev/null', path);
                } else {
                    output = await run('diff', ...(action === 'staged' ? ['--cached'] : []), ...flags, '--', path);
                }
                break;
            }
            case 'history':
                output = await run('log', '-100', '--format=%h %as %an  %s', ...(path ? ['--follow', '--', path] : []));
                break;
            case 'blame':
                output = await run('blame', '--date=short', '--', path);
                break;
            case 'branches':
                output = await run('for-each-ref', '--format=%(refname:strip=2)', 'refs/heads/');
                break;
            case 'branchChoices': {
                const refs = await run('for-each-ref', '--format=%(HEAD)%(refname:strip=2)', 'refs/heads/');
                return { output: refs.split('\n').filter(ref => ref.startsWith(' ')).map(ref => ref.slice(1)).join('\n') };
            }
            case 'commit':
                if (!value.trim()) return { error: 'Enter a commit message.' };
                await run('commit', '-m', value);
                break;
            case 'create':
            case 'deleteBranch':
            case 'switch':
            case 'merge':
                if (!value || value.startsWith('-') || value.includes('@{')) return { error: 'Invalid branch.' };
                await run('check-ref-format', `refs/heads/${value}`);
                if (action === 'create') await run('switch', '-c', value);
                else if (action === 'deleteBranch') await run('branch', '-d', '--', value);
                else if (action === 'switch') await run('switch', '--', value);
                else await run('merge', '--no-edit', '--', `refs/heads/${value}`);
                break;
            case 'fetch':
                await run('fetch');
                break;
            case 'pull':
                await run('pull', '--ff-only');
                break;
            case 'push':
                await run('push', '--set-upstream', 'origin', 'HEAD');
                break;
        }
        if (request.op === 'git' && request.outputOnly && output !== undefined && action !== 'branches')
            return { output };
        const items = (
            await run('status', '--porcelain=v1', '--branch', '--no-renames', '--untracked-files=all', '-z')
        ).split('\0');
        const branch = items
            .shift()
            ?.slice(3)
            .split('...')[0]
            .replace(/^No commits yet on /, '');
        const changes: GitChange[] = [];
        for (const item of items) {
            if (item) changes.push({ path: item.slice(3), index: item[0], working: item[1] });
        }
        if (request.op !== 'git' || !request.grouped) return { changes, branch, output };
        const files: GitFile[] = [];
        for (const { path, index, working } of changes) {
            if (['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(index + working)) {
                files.push({ path, staged: false, state: 'U', original: 'empty', modified: 'working' });
                continue;
            }
            if (index !== ' ' && index !== '?') {
                files.push({ path, staged: true, state: index, original: index === 'A' ? 'empty' : 'head',
                    modified: index === 'D' ? 'empty' : 'index' });
            }
            if (working !== ' ') {
                files.push({ path, staged: false, state: working, original: working === '?' || working === 'A' ? 'empty' : 'index',
                    modified: working === 'D' ? 'empty' : 'working' });
            }
        }
        return { files, branch: branch ?? '', count: changes.length, output };
    } catch (error) {
        return { error: error instanceof Error ? error.message : 'Git failed.' };
    }
}
