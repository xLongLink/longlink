import { expect, test } from 'bun:test';
import { workspaceGit } from '../src/git';

test('the branch picker also works with servers that only list all branches', async () => {
    const git = workspaceGit(() => ({
        async send(request) {
            if (request.op !== 'git' || request.action !== 'branches') throw new Error('Unsupported request');
            return { changes: [], branch: 'fix', output: 'fix\nfix/ui\nmain\n' };
        }
    }), () => '', { name: 'project', status: 'running' });
    expect(await git('branchChoices')).toEqual({ output: 'fix/ui\nmain' });
});
