/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ILocalizedString } from '@vswork/platform/action/common/action.js';
import {
    Action2,
    IMenu,
    IMenuService,
    MenuId,
    MenuItemAction,
    MenuRegistry,
    registerAction2
} from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import {
    IQuickInputService,
    IQuickPickItem,
    IQuickPickSeparator
} from '@vswork/platform/quickinput/common/quickInput.js';

import { IsSessionsWindowContext } from '@/vs/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@/vs/workbench/common/contributions.js';

const builtInSource = localize('Built-In', 'Built-In');
const category: ILocalizedString = localize2('Create', 'Create');

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'welcome.showNewFileEntries',
                title: localize2('welcome.newFile', 'New File...'),
                category,
                f1: true,
                precondition: IsSessionsWindowContext.negate(),
                keybinding: {
                    primary: KeyMod.Alt + KeyMod.CtrlCmd + KeyMod.WinCtrl + KeyCode.KeyN,
                    weight: KeybindingWeight.WorkbenchContrib
                },
                menu: { id: MenuId.MenubarFileMenu, group: '1_new', order: 2, when: IsSessionsWindowContext.negate() }
            });
        }

        async run(_accessor: ServicesAccessor): Promise<boolean> {
            return assertReturnsDefined(NewFileTemplatesManager.Instance).run();
        }
    }
);

type NewFileItem = { commandID: string; title: string; from: string; group: string; commandArgs?: unknown };
class NewFileTemplatesManager extends Disposable {
    static readonly ID = 'workbench.contrib.newFileTemplates';

    static Instance: NewFileTemplatesManager | undefined;

    private menu: IMenu;

    constructor(
        @IQuickInputService private readonly quickInputService: IQuickInputService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @ICommandService private readonly commandService: ICommandService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IMenuService menuService: IMenuService
    ) {
        super();

        NewFileTemplatesManager.Instance = this;

        this._register({
            dispose() {
                if (NewFileTemplatesManager.Instance === this) {
                    NewFileTemplatesManager.Instance = undefined;
                }
            }
        });

        this.menu = menuService.createMenu(MenuId.NewFile, contextKeyService);
    }

    private allEntries(): NewFileItem[] {
        const items: NewFileItem[] = [];
        for (const [groupName, group] of this.menu.getActions({ renderShortTitle: true })) {
            for (const action of group) {
                if (action instanceof MenuItemAction) {
                    items.push({
                        commandID: action.item.id,
                        from: action.item.source?.title ?? builtInSource,
                        title: action.label,
                        group: groupName
                    });
                }
            }
        }
        return items;
    }

    async run(): Promise<boolean> {
        const entries = this.allEntries();
        if (entries.length === 0) {
            throw Error('Unexpected empty new items list');
        } else if (entries.length === 1) {
            this.commandService.executeCommand(entries[0].commandID)?.catch(onUnexpectedError);
            return true;
        } else {
            return this.selectNewEntry(entries);
        }
    }

    private async selectNewEntry(entries: NewFileItem[]): Promise<boolean> {
        const { promise: resultPromise, resolve: resolveResult } = Promise.withResolvers<boolean>();

        const disposables = new DisposableStore();
        const qp = this.quickInputService.createQuickPick({ useSeparators: true });
        qp.title = localize('newFileTitle', 'New File...');
        qp.placeholder = localize('newFilePlaceholder', 'Select File Type or Enter File Name...');
        qp.sortByLabel = false;
        qp.matchOnDetail = true;
        qp.matchOnDescription = true;

        const sortCategories = (a: NewFileItem, b: NewFileItem): number => {
            const categoryPriority: Record<string, number> = { file: 1, notebook: 2 };
            if (categoryPriority[a.group] && categoryPriority[b.group]) {
                if (categoryPriority[a.group] !== categoryPriority[b.group]) {
                    return categoryPriority[b.group] - categoryPriority[a.group];
                }
            } else if (categoryPriority[a.group]) {
                return 1;
            } else if (categoryPriority[b.group]) {
                return -1;
            }

            if (a.from === builtInSource) {
                return 1;
            }
            if (b.from === builtInSource) {
                return -1;
            }

            return a.from.localeCompare(b.from);
        };

        const displayCategory: Record<string, string> = {
            file: localize('file', 'File'),
            notebook: localize('notebook', 'Notebook')
        };

        const refreshQp = (entries: NewFileItem[]) => {
            const items: ((IQuickPickItem & NewFileItem) | IQuickPickSeparator)[] = [];
            let lastSeparator: string | undefined;
            entries
                .sort((a, b) => -sortCategories(a, b))
                .forEach((entry) => {
                    const command = entry.commandID;
                    const keybinding = this.keybindingService.lookupKeybinding(command || '', this.contextKeyService);
                    if (lastSeparator !== entry.group) {
                        items.push({ type: 'separator', label: displayCategory[entry.group] ?? entry.group });
                        lastSeparator = entry.group;
                    }
                    items.push({
                        ...entry,
                        label: entry.title,
                        type: 'item',
                        keybinding,
                        buttons: command
                            ? [
                                  {
                                      iconClass: 'codicon codicon-gear',
                                      tooltip: localize('change keybinding', 'Configure Keybinding')
                                  }
                              ]
                            : [],
                        detail: '',
                        description: entry.from
                    });
                });
            qp.items = items;
        };
        refreshQp(entries);

        disposables.add(this.menu.onDidChange(() => refreshQp(this.allEntries())));

        disposables.add(
            qp.onDidChangeValue((val: string) => {
                if (val === '') {
                    refreshQp(entries);
                    return;
                }
                const currentTextEntry: NewFileItem = {
                    commandID: 'workbench.action.files.newFile',
                    commandArgs: { languageId: undefined, viewType: undefined, fileName: val },
                    title: localize('miNewFileWithName', 'Create New File ({0})', val),
                    group: 'file',
                    from: builtInSource
                };
                refreshQp([currentTextEntry, ...entries]);
            })
        );

        disposables.add(
            qp.onDidAccept(async (_e) => {
                const selected = qp.selectedItems[0] as IQuickPickItem & NewFileItem;
                resolveResult(!!selected);

                qp.hide();
                if (selected) {
                    await this.commandService.executeCommand(selected.commandID, selected.commandArgs);
                }
            })
        );

        disposables.add(
            qp.onDidHide(() => {
                qp.dispose();
                disposables.dispose();
                resolveResult(false);
            })
        );

        disposables.add(
            qp.onDidTriggerItemButton((e) => {
                qp.hide();
                this.commandService
                    .executeCommand(
                        'workbench.action.openGlobalKeybindings',
                        (e.item as IQuickPickItem & NewFileItem).commandID
                    )
                    ?.catch(onUnexpectedError);
                resolveResult(false);
            })
        );

        qp.show();

        return resultPromise;
    }
}

registerWorkbenchContribution2(NewFileTemplatesManager.ID, NewFileTemplatesManager, WorkbenchPhase.AfterRestored);

MenuRegistry.appendMenuItem(MenuId.NewFile, {
    group: 'file',
    command: { id: 'workbench.action.files.newUntitledFile', title: localize('miNewFile2', 'Text File') },
    order: 1
});
