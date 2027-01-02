import { expect, test } from 'bun:test';

import { Emitter } from '@/base/common/event.js';
import { type IProcessReadyEvent, type ITerminalPty, ProcessPropertyType } from '@/platform/terminal/common/terminal.js';
import { TerminalProcessManager } from '@/workbench/contrib/terminal/browser/terminalProcessManager.js';

function session() {
    const ready = new Emitter<IProcessReadyEvent>();
    const output = new Emitter<string>();
    const exit = new Emitter<number | undefined>();
    const input: string[] = [];
    const sizes: number[][] = [];
    const pty: ITerminalPty = {
        onProcessReady: ready.event,
        onProcessData: output.event,
        onProcessExit: exit.event,
        start: async () => undefined,
        input: data => input.push(data),
        resize: (cols, rows) => sizes.push([cols, rows]),
        shutdown: () => exit.fire(0)
    };
    return { config: { customPtyImplementation: () => pty }, ready, output, exit, input, sizes };
}

test('the initial cwd is published before readiness on launch and relaunch', async () => {
    const manager = new TerminalProcessManager(1, 'nonce');
    const first = session();
    const second = session();
    const events: string[] = [];
    manager.onDidChangeProperty(({ type, value }) => {
        if (type === ProcessPropertyType.InitialCwd) events.push(`cwd:${value}`);
    });
    manager.onProcessReady(() => events.push(`ready:${manager.initialCwd}`));
    try {
        await manager.createProcess(first.config, 80, 24);
        first.ready.fire({ pid: 1, cwd: '/first', windowsPty: undefined });
        await manager.relaunch(second.config, 80, 24, false);
        second.ready.fire({ pid: 2, cwd: '/second', windowsPty: undefined });

        expect(events).toEqual(['cwd:/first', 'ready:/first', 'cwd:/second', 'ready:/second']);
    } finally {
        manager.dispose();
    }
});

test('a replacement terminal cannot inherit pending input or late events from its predecessor', async () => {
    const manager = new TerminalProcessManager(1, 'nonce');
    const first = session();
    const second = session();
    const output: string[] = [];
    const exits: (number | undefined)[] = [];
    manager.onProcessData(event => output.push(event.data));
    manager.onProcessExit(code => exits.push(code));
    try {
        await manager.createProcess(first.config, 80, 24);
        const stale = manager.write('old command');
        await manager.relaunch(second.config, 100, 30, false);
        first.output.fire('old output');
        first.exit.fire(1);
        const pending = manager.write('new command');
        await stale;
        expect(second.input).toEqual([]);

        second.ready.fire({ pid: -1, cwd: '', windowsPty: undefined });
        await pending;
        await manager.setDimensions(120, 40);
        second.output.fire('new output');
        second.exit.fire(0);

        expect(first.input).toEqual([]);
        expect(second.input).toEqual(['new command']);
        expect(second.sizes).toEqual([[100, 30], [120, 40]]);
        expect(output).toEqual(['new output']);
        expect(exits).toEqual([0]);
    } finally {
        manager.dispose();
    }
});
