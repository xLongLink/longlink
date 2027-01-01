/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isFirefox } from '@/vs/base/browser/browser.js';
import { asPromise, raceTimeout } from '@/vs/base/common/async.js';
import { CancellationToken } from '@/vs/base/common/cancellation.js';
import { Codicon } from '@/vs/base/common/codicons.js';
import { onUnexpectedError } from '@/vs/base/common/errors.js';
import { stripIcons } from '@/vs/base/common/iconLabels.js';
import { KeyCode, KeyMod } from '@/vs/base/common/keyCodes.js';
import { Language } from '@/vs/base/common/platform.js';
import { ThemeIcon } from '@/vs/base/common/themables.js';
import { localize, localize2 } from '@/vs/nls.js';
import { IEditor } from '@/vs/editor/common/editorCommon.js';
import { AbstractEditorCommandsQuickAccessProvider } from '@/vs/editor/contrib/quickAccess/browser/commandsQuickAccess.js';
import { isLocalizedString } from '@/vs/platform/action/common/action.js';
import { Action2, MenuId } from '@/vs/platform/actions/common/actions.js';
import { getEnabledMenuItems } from '@/vs/platform/actions/common/menuService.js';
import { ICommandService } from '@/vs/platform/commands/common/commands.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@/vs/platform/configuration/common/configuration.js';
import { IDialogService } from '@/vs/platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '@/vs/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@/vs/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@/vs/platform/keybinding/common/keybindingsRegistry.js';
import { IProductService } from '@/vs/platform/product/common/productService.js';
import { CommandsHistory, ICommandQuickPick } from '@/vs/platform/quickinput/browser/commandsQuickAccess.js';
import { TriggerAction } from '@/vs/platform/quickinput/browser/pickerQuickAccess.js';
import { DefaultQuickAccessFilterValue } from '@/vs/platform/quickinput/common/quickAccess.js';
import { IQuickInputService } from '@/vs/platform/quickinput/common/quickInput.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';
import { ITelemetryService } from '@/vs/platform/telemetry/common/telemetry.js';

import { IWorkbenchQuickAccessConfiguration } from '@/vs/workbench/browser/quickaccess.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { createKeybindingCommandQuery } from '@/vs/workbench/services/preferences/browser/keybindingsEditorModel.js';
import { IPreferencesService } from '@/vs/workbench/services/preferences/common/preferences.js';

export class CommandsQuickAccessProvider extends AbstractEditorCommandsQuickAccessProvider {
    // If extensions are not yet registered, we wait for a little moment to give them
    // a chance to register so that the complete set of commands shows up as result
    // We do not want to delay functionality beyond that time though to keep the commands
    // functional.
    private readonly extensionRegistrationRace: Promise<boolean | undefined>;

    protected get activeTextEditorControl(): IEditor | undefined {
        return this.editorService.activeTextEditorControl;
    }

    get defaultFilterValue(): DefaultQuickAccessFilterValue | undefined {
        if (this.configuration.preserveInput) {
            return DefaultQuickAccessFilterValue.LAST;
        }

        return undefined;
    }

    constructor(
        @IEditorService private readonly editorService: IEditorService,
        @IExtensionService extensionService: IExtensionService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IKeybindingService keybindingService: IKeybindingService,
        @ICommandService commandService: ICommandService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IDialogService dialogService: IDialogService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IEditorGroupsService
        private readonly editorGroupService: IEditorGroupsService,
        @IPreferencesService
        private readonly preferencesService: IPreferencesService,
        @IProductService private readonly productService: IProductService
    ) {
        super(
            {
                showAlias: !Language.isDefaultVariant(),
                noResultsPick: () => ({ label: localize('noCommandResults', 'No matching commands'), commandId: '' })
            },
            instantiationService,
            keybindingService,
            commandService,
            telemetryService,
            dialogService
        );

        this.extensionRegistrationRace = raceTimeout(extensionService.whenInstalledExtensionsRegistered(), 800);
        this._register(configurationService.onDidChangeConfiguration((e) => this.updateOptions(e)));
        this.updateOptions();
    }

    private get configuration() {
        const commandPaletteConfig =
            this.configurationService.getValue<IWorkbenchQuickAccessConfiguration>().workbench.commandPalette;

        return { preserveInput: commandPaletteConfig.preserveInput, experimental: commandPaletteConfig.experimental };
    }

    private updateOptions(e?: IConfigurationChangeEvent): void {
        if (e && !e.affectsConfiguration('workbench.commandPalette.experimental')) {
            return;
        }

        const config = this.configuration;
        const suggestedCommandIds =
            config.experimental.suggestCommands && this.productService.commandPaletteSuggestedCommandIds?.length
                ? new Set(this.productService.commandPaletteSuggestedCommandIds)
                : undefined;
        this.options.suggestedCommandIds = suggestedCommandIds;
    }

    protected async getCommandPicks(token: CancellationToken): Promise<Array<ICommandQuickPick>> {
        // wait for extensions registration or 800ms once
        await this.extensionRegistrationRace;

        if (token.isCancellationRequested) {
            return [];
        }

        return [...this.getCodeEditorCommandPicks(), ...this.getGlobalCommandPicks()].map((picks) => ({
            ...picks,
            buttons: [
                {
                    iconClass: ThemeIcon.asClassName(Codicon.gear),
                    tooltip: localize('configure keybinding', 'Configure Keybinding')
                }
            ],
            trigger: (): TriggerAction => {
                this.preferencesService
                    .openGlobalKeybindingSettings(false, {
                        query: createKeybindingCommandQuery(picks.commandId, picks.commandWhen)
                    })
                    ?.catch(onUnexpectedError);
                return TriggerAction.CLOSE_PICKER;
            }
        }));
    }

    protected hasAdditionalCommandPicks(): boolean {
        return false;
    }

    protected getAdditionalCommandPicks(): Promise<ICommandQuickPick[]> {
        return Promise.resolve([]);
    }

    private getGlobalCommandPicks(): ICommandQuickPick[] {
        const globalCommandPicks: ICommandQuickPick[] = [];
        const scopedContextKeyService =
            this.editorService.activeEditorPane?.scopedContextKeyService ||
            this.editorGroupService.activeGroup.scopedContextKeyService;

        // The commands only, creating menu actions for thousands of them on every query is expensive
        for (const { command } of getEnabledMenuItems(MenuId.CommandPalette, scopedContextKeyService)) {
            // Label
            let label = (typeof command.title === 'string' ? command.title : command.title.value) || command.id;

            // Category
            const category = typeof command.category === 'string' ? command.category : command.category?.value;
            if (category) {
                label = localize('commandWithCategory', '{0}: {1}', category, label);
            }

            // Alias
            const aliasLabel = typeof command.title !== 'string' ? command.title.original : undefined;
            const aliasCategory =
                category && command.category && typeof command.category !== 'string'
                    ? command.category.original
                    : undefined;
            const commandAlias =
                aliasLabel && category
                    ? aliasCategory
                        ? `${aliasCategory}: ${aliasLabel}`
                        : `${category}: ${aliasLabel}`
                    : aliasLabel;

            const metadataDescription = command.metadata?.description;
            const commandDescription =
                metadataDescription === undefined || isLocalizedString(metadataDescription)
                    ? metadataDescription
                    : // TODO: this type will eventually not be a string and when that happens, this should simplified.
                      { value: metadataDescription, original: metadataDescription };
            globalCommandPicks.push({
                commandId: command.id,
                commandWhen: command.precondition?.serialize(),
                commandAlias,
                label: stripIcons(label),
                commandDescription,
                commandCategory: category
            });
        }

        return globalCommandPicks;
    }
}

//#region Actions

export class ShowAllCommandsAction extends Action2 {
    static readonly ID = 'workbench.action.showCommands';

    constructor() {
        super({
            id: ShowAllCommandsAction.ID,
            title: localize2('showTriggerActions', 'Show All Commands'),
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                when: undefined,
                primary: !isFirefox ? KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP : undefined,
                secondary: [KeyCode.F1]
            },
            f1: true
        });
    }

    run(accessor: ServicesAccessor): Promise<void> {
        return asPromise(() => accessor.get(IQuickInputService).quickAccess.show(CommandsQuickAccessProvider.PREFIX));
    }
}

export class ClearCommandHistoryAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.clearCommandHistory',
            title: localize2('clearCommandHistory', 'Clear Command History'),
            f1: true
        });
    }

    async run(accessor: ServicesAccessor): Promise<void> {
        const configurationService = accessor.get(IConfigurationService);
        const storageService = accessor.get(IStorageService);
        const dialogService = accessor.get(IDialogService);

        const commandHistoryLength = CommandsHistory.getConfiguredCommandHistoryLength(configurationService);
        if (commandHistoryLength > 0) {
            // Ask for confirmation
            const { confirmed } = await dialogService.confirm({
                type: 'warning',
                message: localize('confirmClearMessage', 'Do you want to clear the history of recently used commands?'),
                detail: localize('confirmClearDetail', 'This action is irreversible!'),
                primaryButton: localize({ key: 'clearButtonLabel', comment: ['&& denotes a mnemonic'] }, '&&Clear')
            });

            if (!confirmed) {
                return;
            }

            CommandsHistory.clearHistory(configurationService, storageService);
        }
    }
}

//#endregion
