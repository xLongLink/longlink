import type { Hit, Operation, Reply } from './protocol';

const declaration = /^\s*(?:(?:export|default|declare|abstract|async|pub)\s+)*(?:function|class|interface|enum|type|def|fn|struct|trait)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u;

// Match the workbench’s case-insensitive UTF-16 subsequence search before the file limit.
function matchesPath(path: string, pattern: string, length: number) {
    if (path.length < length) return false;
    const lower = path.toLowerCase();
    let index = -1;
    for (let i = 0; i < pattern.length; i++) {
        index = lower.indexOf(pattern[i], index + 1);
        if (index === -1) return false;
    }
    return true;
}

export async function search(folder: string, query: Extract<Operation, { op: 'search' }>): Promise<Reply> {
    const args = ['rg', '--no-config', '--hidden', '--glob', '!.git', '--no-follow'];
    if (query.ignore === false) {
        args.push('--no-ignore');
    }
    if (query.extensions?.length) {
        for (const ext of query.extensions) args.push('--type-add', `vswork:*.${ext}`);
        args.push('--type', 'vswork');
    }
    if (query.symbols !== undefined) {
        args.push('--type', 'js', '--type', 'ts', '--type', 'py', '--type', 'rust',
            '--json', '--max-filesize', '2M', '--', declaration.source, '.');
    } else if (query.pattern === undefined) {
        args.push('--files', '-0');
    } else {
        if (!query.regex) {
            args.push('--fixed-strings');
        }
        if (!query.sensitive) {
            args.push('--ignore-case');
        }
        if (query.word) {
            args.push('--word-regexp');
        }
        args.push('--json', '--max-filesize', '16M', '--', query.pattern, '.');
    }
    const child = Bun.spawn(args, {
        cwd: folder,
        env: { PATH: Bun.env.PATH, TMPDIR: Bun.env.TMPDIR },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'ignore'
    });
    const hits: Hit[] = [];
    let limited = false;
    let buffer = '';
    let total = 0;
    const decoder = new TextDecoder();
    const fuzzy = query.symbols ?? query.fuzzy ?? '';
    const pattern = fuzzy.toLowerCase();
    const fileNames = query.pattern === undefined && query.symbols === undefined;
    const timeout = setTimeout(() => child.kill(), 10000);
    try {
        for await (const block of child.stdout) {
            buffer += decoder.decode(block, { stream: true });
            const records = buffer.split(fileNames ? '\0' : '\n');
            buffer = records.pop()!;
            for (const record of records) {
                if (fileNames) {
                    if (fuzzy && !matchesPath(record, pattern, fuzzy.length)) continue;
                    hits.push({ path: record });
                } else {
                    const value: unknown = JSON.parse(record);
                    if (
                        !value ||
                        typeof value !== 'object' ||
                        !('type' in value) ||
                        value.type !== 'match' ||
                        !('data' in value) ||
                        !value.data ||
                        typeof value.data !== 'object'
                    ) {
                        continue;
                    }
                    const data = value.data;
                    if (
                        !('path' in data) ||
                        !data.path ||
                        typeof data.path !== 'object' ||
                        !('text' in data.path) ||
                        typeof data.path.text !== 'string' ||
                        !('lines' in data) ||
                        !data.lines ||
                        typeof data.lines !== 'object' ||
                        !('text' in data.lines) ||
                        typeof data.lines.text !== 'string' ||
                        !('line_number' in data) ||
                        typeof data.line_number !== 'number' ||
                        !('submatches' in data) ||
                        !Array.isArray(data.submatches)
                    ) {
                        continue;
                    }
                    const text = data.lines.text;
                    if (query.symbols !== undefined) {
                        const match = declaration.exec(text);
                        if (!match || !matchesPath(match[1], pattern, fuzzy.length)) continue;
                        const end = match[0].length;
                        hits.push({ path: data.path.text.replace(/^\.\//, ''), text: match[1],
                            line: data.line_number - 1, start: end - match[1].length, end });
                        if (hits.length >= 500) {
                            limited = true;
                            break;
                        }
                        continue;
                    }
                    const bytes = Buffer.from(text);
                    const matches: unknown[] = data.submatches;
                    for (const m of matches) {
                        if (
                            !m ||
                            typeof m !== 'object' ||
                            !('start' in m) ||
                            !('end' in m) ||
                            typeof m.start !== 'number' ||
                            typeof m.end !== 'number' ||
                            !Number.isInteger(m.start) ||
                            !Number.isInteger(m.end)
                        ) {
                            continue;
                        }
                        total += bytes.length;
                        if (total > 2_000_000 || hits.length >= 10000) {
                            limited = true;
                            break;
                        }
                        hits.push({
                            path: data.path.text.replace(/^\.\//, ''),
                            line: data.line_number - 1,
                            text,
                            start: bytes.toString('utf8', 0, m.start).length,
                            end: bytes.toString('utf8', 0, m.end).length
                        });
                    }
                }
                if (limited || hits.length >= 50000) {
                    limited = true;
                    break;
                }
            }
            if (limited || buffer.length > 4_000_000) {
                limited = true;
                child.kill();
                break;
            }
        }
        const exit = await child.exited;
        if (!limited && exit !== 0 && exit !== 1) {
            return { error: 'Search failed. Check the pattern and workspace permissions.' };
        }
        return { hits, limited };
    } finally {
        clearTimeout(timeout);
        if (child.exitCode === null) {
            child.kill();
        }
    }
}
