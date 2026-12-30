import type { Connection } from './connection';
import type { Resource } from './files';
import type { GitRequest } from './protocol';

export function workspaceGit(
    session: () => Pick<Connection, 'send'>,
    relative: (uri: Resource) => string
) {
    return async (action: GitRequest['action'], uri?: Resource, value?: string) => {
        const path = uri ? relative(uri) : '';
        const reply = await session().send({ op: 'git', action, path, value, grouped: true, outputOnly: true });
        if ('files' in reply || ('output' in reply && !('processes' in reply) && !('changes' in reply))) return reply;
        throw new Error('Missing Git result.');
    };
}
