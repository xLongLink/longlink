import type { Connection } from './connection';
import type { Resource } from './files';
import type { GitRequest, Workspace } from './protocol';

export function workspaceGit(
    session: () => Pick<Connection, 'send'>,
    relative: (uri: Resource) => string,
    { compactReads, branchChoices }: Workspace
) {
    return async (action: 'status' | 'stage' | 'unstage' | GitRequest['action'], uri?: Resource, value?: string) => {
        const path = uri ? relative(uri) : '';
        const reply = await session().send(
            action === 'status' || action === 'stage' || action === 'unstage'
                ? { op: action, path }
                : {
                    op: 'git',
                    action: action === 'branchChoices' && !branchChoices ? 'branches' : action,
                    path,
                    value,
                    outputOnly: compactReads || undefined
                }
        );
        if (action === 'branchChoices' && 'changes' in reply) {
            return { output: reply.output?.split('\n').filter(name => name && name !== reply.branch).join('\n') ?? '' };
        }
        if ('changes' in reply || ('output' in reply && !('processes' in reply))) return reply;
        throw new Error('Missing Git result.');
    };
}
