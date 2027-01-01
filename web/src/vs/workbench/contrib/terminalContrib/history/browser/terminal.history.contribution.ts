/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable, DisposableMap, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { localize2 } from '@vswork/core/nls.js';
import { AccessibleViewProviderId } from '@vswork/platform/accessibility/browser/accessibleView.js';
import { CONTEXT_ACCESSIBILITY_MODE_ENABLED } from '@vswork/platform/accessibility/common/accessibility.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr, type IContextKey, IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { TerminalCapability } from '@vswork/platform/terminal/common/capabilities/capabilities.js';
import { TerminalLocation } from '@vswork/platform/terminal/common/terminal.js';

import { ResourceContextKey } from '@/vs/workbench/common/contextkeys.js';
import {
    accessibleViewCurrentProviderId,
    accessibleViewIsShown
} from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';
import type { ITerminalContribution, ITerminalInstance } from '@/vs/workbench/contrib/terminal/browser/terminal.js';
import { registerActiveInstanceAction, registerTerminalAction } from '@/vs/workbench/contrib/terminal/browser/terminalActions.js';
import {
    type ITerminalContributionContext,
    registerTerminalContribution
} from '@/vs/workbench/contrib/terminal/browser/terminalExtensions.js';
import { TERMINAL_VIEW_ID } from '@/vs/workbench/contrib/terminal/common/terminal.js';
import { TerminalContextKeys } from '@/vs/workbench/contrib/terminal/common/terminalContextKey.js';
import { clearShellFileHistory, getCommandHistory, getDirectoryHistory } from '@/vs/workbench/contrib/terminalContrib/history/common/history.js';
import { TerminalHistoryCommandId } from '@/vs/workbench/contrib/terminalContrib/history/common/terminal.history.js';
import { showRunRecentQuickPick } from '@/vs/workbench/contrib/terminalContrib/history/browser/terminalRunRecentQuickPick.js';

// #region Terminal Contributions

class TerminalHistoryContribution extends Disposable implements ITerminalContribution {
    static readonly ID = 'terminal.history';

    static get(instance: ITerminalInstance): TerminalHistoryContribution | null {
        return instance.getContribution<TerminalHistoryContribution>(TerminalHistoryContribution.ID);
    }

    private _terminalInRunCommandPicker: IContextKey<boolean>;

    constructor(
        private readonly _ctx: ITerminalContributionContext,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService
    ) {
        super();

        this._terminalInRunCommandPicker = TerminalContextKeys.inTerminalRunCommandPicker.bindTo(contextKeyService);

        // Track listeners per capability to avoid leaking disposables
        const capabilityListeners = this._register(new DisposableMap<TerminalCapability, DisposableStore>());

        this._register(
            _ctx.instance.capabilities.onDidAddCapability((e) => {
                // Dispose any existing listener for this capability before adding new one
                capabilityListeners.deleteAndDispose(e.id);

                switch (e.id) {
                    case TerminalCapability.CwdDetection: {
                        const store = new DisposableStore();
                        store.add(
                            e.capability.onDidChangeCwd((e) => {
                                this._instantiationService
                                    .invokeFunction(getDirectoryHistory)
                                    ?.add(e, { remoteAuthority: _ctx.instance.remoteAuthority });
                            })
                        );
                        capabilityListeners.set(e.id, store);
                        break;
                    }
                    case TerminalCapability.CommandDetection: {
                        const store = new DisposableStore();
                        store.add(
                            e.capability.onCommandFinished((e) => {
                                if (e.command.trim().length > 0) {
                                    this._instantiationService
                                        .invokeFunction(getCommandHistory)
                                        ?.add(e.command, { shellType: _ctx.instance.shellType });
                                }
                            })
                        );
                        capabilityListeners.set(e.id, store);
                        break;
                    }
                }
            })
        );

        this._register(
            _ctx.instance.capabilities.onDidRemoveCapability((e) => {
                capabilityListeners.deleteAndDispose(e.id);
            })
        );
    }

    /**
     * Triggers a quick pick that displays recent commands or cwds. Selecting one will
     * rerun it in the active terminal.
     */
    async runRecent(type: 'command' | 'cwd', filterMode?: 'fuzzy' | 'contiguous', value?: string): Promise<void> {
        return this._instantiationService.invokeFunction(
            showRunRecentQuickPick,
            this._ctx.instance,
            this._terminalInRunCommandPicker,
            type,
            filterMode,
            value
        );
    }
}

registerTerminalContribution(TerminalHistoryContribution.ID, TerminalHistoryContribution);

// #endregion

// #region Actions

const precondition = ContextKeyExpr.or(
    TerminalContextKeys.processSupported,
    TerminalContextKeys.terminalHasBeenCreated
);

registerTerminalAction({
    id: TerminalHistoryCommandId.ClearPreviousSessionHistory,
    title: localize2('workbench.action.terminal.clearPreviousSessionHistory', 'Clear Previous Session History'),
    precondition,
    run: (c, accessor) => {
        getCommandHistory(accessor).clear();
        clearShellFileHistory();
    }
});

registerActiveInstanceAction({
    id: TerminalHistoryCommandId.GoToRecentDirectory,
    title: localize2('workbench.action.terminal.goToRecentDirectory', 'Go to Recent Directory...'),
    metadata: { description: localize2('goToRecentDirectory.metadata', 'Goes to a recent folder') },
    precondition,
    keybinding: {
        primary: KeyMod.CtrlCmd | KeyCode.KeyG,
        when: TerminalContextKeys.focus,
        weight: KeybindingWeight.WorkbenchContrib
    },
    menu: [
        {
            id: MenuId.ViewTitle,
            group: 'shellIntegration',
            order: 0,
            when: ContextKeyExpr.equals('view', TERMINAL_VIEW_ID),
            isHiddenByDefault: true
        },
        ...[MenuId.EditorTitle, MenuId.CompactWindowEditorTitle].map((id) => ({
            id,
            group: '1_shellIntegration',
            order: 0,
            when: ResourceContextKey.Scheme.isEqualTo(Schemas.vscodeTerminal),
            isHiddenByDefault: true
        }))
    ],
    run: async (activeInstance, c) => {
        const history = TerminalHistoryContribution.get(activeInstance);
        if (!history) {
            return;
        }
        await history.runRecent('cwd');
        if (activeInstance?.target === TerminalLocation.Editor) {
            await c.editorService.revealActiveEditor();
        } else {
            await c.groupService.showPanel(false);
        }
    }
});

registerTerminalAction({
    id: TerminalHistoryCommandId.RunRecentCommand,
    title: localize2('workbench.action.terminal.runRecentCommand', 'Run Recent Command...'),
    precondition,
    keybinding: [
        {
            primary: KeyMod.CtrlCmd | KeyCode.KeyR,
            when: ContextKeyExpr.and(
                CONTEXT_ACCESSIBILITY_MODE_ENABLED,
                ContextKeyExpr.or(
                    TerminalContextKeys.focus,
                    ContextKeyExpr.and(
                        accessibleViewIsShown,
                        accessibleViewCurrentProviderId.isEqualTo(AccessibleViewProviderId.Terminal)
                    )
                )
            ),
            weight: KeybindingWeight.WorkbenchContrib
        },
        {
            primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyR,
            mac: { primary: KeyMod.WinCtrl | KeyMod.Alt | KeyCode.KeyR },
            when: ContextKeyExpr.and(TerminalContextKeys.focus, CONTEXT_ACCESSIBILITY_MODE_ENABLED.negate()),
            weight: KeybindingWeight.WorkbenchContrib
        }
    ],
    menu: [
        {
            id: MenuId.ViewTitle,
            group: 'shellIntegration',
            order: 1,
            when: ContextKeyExpr.equals('view', TERMINAL_VIEW_ID),
            isHiddenByDefault: true
        },
        ...[MenuId.EditorTitle, MenuId.CompactWindowEditorTitle].map((id) => ({
            id,
            group: '1_shellIntegration',
            order: 1,
            when: ResourceContextKey.Scheme.isEqualTo(Schemas.vscodeTerminal),
            isHiddenByDefault: true
        }))
    ],
    run: async (c, _accessor) => {
        let activeInstance = c.service.activeInstance;
        // If an instanec doesn't exist, create one and wait for shell type to be set
        if (!activeInstance) {
            const newInstance = (activeInstance = await c.service.getActiveOrCreateInstance());
            await c.service.revealActiveTerminal();
            const store = new DisposableStore();
            const wasDisposedPrematurely = await new Promise<boolean>((r) => {
                store.add(newInstance.onDidChangeShellType(() => r(false)));
                store.add(newInstance.onDisposed(() => r(true)));
            });
            store.dispose();
            if (wasDisposedPrematurely) {
                return;
            }
        }
        const history = TerminalHistoryContribution.get(activeInstance);
        if (!history) {
            return;
        }
        await history.runRecent('command');
        if (activeInstance?.target === TerminalLocation.Editor) {
            await c.editorService.revealActiveEditor();
        } else {
            await c.groupService.showPanel(false);
        }
    }
});

// #endregion
