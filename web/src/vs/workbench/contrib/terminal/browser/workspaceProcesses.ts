/* SPDX-License-Identifier: MIT */

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { removeAnsiEscapeCodes } from '@vswork/core/common/strings.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { Extensions, IOutputChannelRegistry, IOutputService } from '@/vs/workbench/services/output/common/output.js';

class WorkspaceProcesses extends Disposable {
    constructor(
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService,
        @IQuickInputService quick: IQuickInputService,
        @IDialogService dialogs: IDialogService,
        @IOutputService output: IOutputService
    ) {
        super();
        const manager = environment.options?.workspaceProcesses;
        if (!manager) return;
        const command = { id: 'vswork.processes', title: 'Manage Workspace Processes...', category: 'Terminal' };
        this._register(
            MenuRegistry.appendMenuItem(MenuId.MenubarTerminalMenu, { command, group: '1_create', order: 5 })
        );
        this._register(MenuRegistry.appendMenuItem(MenuId.CommandPalette, { command }));
        this._register(
            CommandsRegistry.registerCommand(command.id, async () => {
                const { processes } = await manager.request();
                const selected = await quick.pick(
                    processes.reverse().map((item) => {
                        const state =
                            item.exit !== undefined ? `Exited (${item.exit})` : item.attached ? 'Attached' : 'Detached';
                        const metrics = [`PID ${item.pid}`];
                        if (item.rssKiB !== undefined) metrics.push(`${(item.rssKiB / 1024).toFixed(1)} MiB`);
                        if (item.cpuMs !== undefined) metrics.push(`${item.cpuMs} ms CPU`);
                        return { label: item.name, description: state, detail: metrics.join(' · '), item };
                    }),
                    { placeHolder: processes.length ? 'Select a workspace process' : 'No workspace processes' }
                );
                if (!selected) return;
                const { item } = selected;
                const actions = [{ label: 'Show Output', id: 'output' }];
                if (item.exit === undefined) {
                    if (!item.attached) actions.push({ label: 'Attach Terminal', id: 'attach' });
                    if (manager.canDetach(item.id)) actions.push({ label: 'Detach Terminal', id: 'detach' });
                    actions.push({ label: 'Stop Process', id: 'stop' });
                }
                actions.push({ label: 'Restart Process', id: 'restart' });
                const action = await quick.pick(actions, { placeHolder: `${item.name} (PID ${item.pid})` });
                if (!action) return;
                switch (action.id) {
                    case 'attach':
                        return manager.attach(item);
                    case 'detach':
                        return manager.detach(item.id);
                    case 'output': {
                        const id = 'vswork.processes';
                        const registry = Registry.as<IOutputChannelRegistry>(Extensions.OutputChannels);
                        if (!registry.getChannel(id))
                            registry.registerChannel({ id, label: 'Workspace Processes', log: false });
                        const result = await manager.request('output', item.id);
                        output
                            .getChannel(id)
                            ?.replace(`${item.name} (PID ${item.pid})\n${removeAnsiEscapeCodes(result.output ?? '')}`);
                        return output.showChannel(id);
                    }
                    case 'stop':
                    case 'restart': {
                        if (
                            !(
                                await dialogs.confirm({
                                    message: `${action.label}: ${item.name} (PID ${item.pid})?`,
                                    primaryButton: action.label
                                })
                            ).confirmed
                        )
                            return;
                        const result = await manager.request(action.id, item.id);
                        const next = result.processes.find((p) => p.id === item.id);
                        if (action.id === 'restart' && next && next.exit === undefined) await manager.attach(next);
                    }
                }
            })
        );
    }
}

registerWorkbenchContribution2('vswork.processes', WorkspaceProcesses, WorkbenchPhase.BlockRestore);
