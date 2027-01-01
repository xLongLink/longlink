/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { fuzzyScore } from '@vswork/core/common/filters.js';
import { prepareQuery } from '@vswork/core/common/fuzzyScorer.js';
import { matchesFuzzyIconAware, parseLabelWithIcons } from '@vswork/core/common/iconLabels.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import {
    Disposable,
    DisposableStore,
    IDisposable,
    MutableDisposable,
    toDisposable
} from '@vswork/core/common/lifecycle.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { isCompositeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import { SymbolKind } from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IOutlineModelService } from '@vswork/editor/contrib/documentSymbols/browser/outlineModel.js';
import { IQuickAccessTextEditorContext } from '@vswork/editor/contrib/quickAccess/browser/editorNavigationQuickAccess.js';
import {
    AbstractGotoSymbolQuickAccessProvider,
    IGotoSymbolQuickPickItem
} from '@vswork/editor/contrib/quickAccess/browser/gotoSymbolQuickAccess.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ITextEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import {
    Extensions as QuickaccessExtensions,
    IQuickAccessRegistry
} from '@vswork/platform/quickinput/common/quickAccess.js';
import {
    IKeyMods,
    IQuickInputService,
    IQuickPick,
    IQuickPickSeparator,
    ItemActivation
} from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { IWorkbenchEditorConfiguration } from '@/vs/workbench/common/editor.js';
import { IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '@/vs/workbench/services/editor/common/editorService.js';
import { IOutline, IOutlineService, OutlineTarget } from '@/vs/workbench/services/outline/browser/outline.js';
import {
    accessibilityHelpIsShown,
    accessibleViewIsShown
} from '@/vs/workbench/contrib/accessibility/browser/accessibilityConfiguration.js';

/**
 * A single navigable entry backing the "no text editor" symbol picks (chat
 * outline or editor-pane outline). Provides the label to render and how to
 * reveal/preview the underlying element.
 */
interface INavigablePickEntry {
    readonly label: string;
    readonly description?: string;
    readonly ariaLabel?: string;
    readonly iconClasses?: string[];
    reveal(): void;
    preview(): IDisposable;
}

export class GotoSymbolQuickAccessProvider extends AbstractGotoSymbolQuickAccessProvider {
    protected readonly onDidActiveTextEditorControlChange: Event<void>;

    constructor(
        @IEditorService private readonly editorService: IEditorService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService,
        @IOutlineService private readonly outlineService: IOutlineService,
        @IOutlineModelService outlineModelService: IOutlineModelService,
        @IEditorGroupsService
        private readonly editorGroupService: IEditorGroupsService
    ) {
        super(languageFeaturesService, outlineModelService, {
            openSideBySideDirection: () =>
                this.editorGroupService.supportsSplitting ? this.configuration.openSideBySideDirection : undefined
        });
        this.onDidActiveTextEditorControlChange = this.editorService.onDidActiveEditorChange;
    }

    //#region DocumentSymbols (text editor required)

    private get configuration() {
        const editorConfig = this.configurationService.getValue<IWorkbenchEditorConfiguration>().workbench?.editor;

        return {
            openEditorPinned: !editorConfig?.enablePreviewFromQuickOpen || !editorConfig?.enablePreview,
            openSideBySideDirection: editorConfig?.openSideBySideDirection
        };
    }

    protected get activeTextEditorControl() {
        // TODO: this distinction should go away by adopting `IOutlineService`
        // for all editors (either text based ones or not). Currently text based
        // editors are not yet using the new outline service infrastructure but the
        // "classical" document symbols approach.
        if (isCompositeEditor(this.editorService.activeEditorPane?.getControl())) {
            return undefined;
        }

        return this.editorService.activeTextEditorControl;
    }

    protected override gotoLocation(
        context: IQuickAccessTextEditorContext,
        options: { range: IRange; keyMods: IKeyMods; forceSideBySide?: boolean; preserveFocus?: boolean }
    ): void {
        // Check for sideBySide use
        if (
            this.editorGroupService.supportsSplitting &&
            (options.keyMods.alt ||
                (this.configuration.openEditorPinned && options.keyMods.ctrlCmd) ||
                options.forceSideBySide) &&
            this.editorService.activeEditor
        ) {
            context.restoreViewState?.(); // since we open to the side, restore view state in this editor

            const editorOptions: ITextEditorOptions = {
                selection: options.range,
                pinned: options.keyMods.ctrlCmd || this.configuration.openEditorPinned,
                preserveFocus: options.preserveFocus
            };

            this.editorService
                .openEditor(this.editorService.activeEditor, editorOptions, SIDE_GROUP)
                ?.catch(onUnexpectedError);
        }

        // Otherwise let parent handle it
        else {
            super.gotoLocation(context, options);
        }
    }

    //#endregion

    //#region public methods to use this picker from other pickers

    private static readonly SYMBOL_PICKS_TIMEOUT = 8000;

    async getSymbolPicks(
        model: ITextModel,
        filter: string,
        options: { extraContainerLabel?: string },
        disposables: DisposableStore,
        token: CancellationToken
    ): Promise<Array<IGotoSymbolQuickPickItem | IQuickPickSeparator>> {
        // If the registry does not know the model, we wait for as long as
        // the registry knows it. This helps in cases where a language
        // registry was not activated yet for providing any symbols.
        // To not wait forever, we eventually timeout though.
        const result = await Promise.race([
            this.waitForLanguageSymbolRegistry(model, disposables),
            timeout(GotoSymbolQuickAccessProvider.SYMBOL_PICKS_TIMEOUT)
        ]);

        if (!result || token.isCancellationRequested) {
            return [];
        }

        return this.doGetSymbolPicks(
            this.getDocumentSymbols(model, token),
            prepareQuery(filter),
            options,
            token,
            model
        );
    }

    //#endregion

    protected override provideWithoutTextEditor(
        picker: IQuickPick<IGotoSymbolQuickPickItem, { useSeparators: true }>
    ): IDisposable {
        if (this.canPickWithOutlineService()) {
            return this.doGetOutlinePicks(picker);
        }

        return super.provideWithoutTextEditor(picker);
    }

    private canPickWithOutlineService(): boolean {
        return this.editorService.activeEditorPane
            ? this.outlineService.canCreateOutline(this.editorService.activeEditorPane)
            : false;
    }

    private doGetOutlinePicks(picker: IQuickPick<IGotoSymbolQuickPickItem, { useSeparators: true }>): IDisposable {
        const pane = this.editorService.activeEditorPane;
        if (!pane) {
            return Disposable.None;
        }
        const cts = new CancellationTokenSource();

        const disposables = new DisposableStore();
        disposables.add(toDisposable(() => cts.dispose(true)));

        picker.busy = true;

        this.outlineService
            .createOutline(pane, OutlineTarget.QuickPick, cts.token)
            .then((outline) => {
                if (!outline) {
                    return;
                }
                if (cts.token.isCancellationRequested) {
                    outline.dispose();
                    return;
                }

                disposables.add(outline);

                const viewState = outline.captureViewState();
                disposables.add(
                    toDisposable(() => {
                        if (picker.selectedItems.length === 0) {
                            viewState.dispose();
                        }
                    })
                );

                const picks = disposables.add(new DisposableStore());
                const entries = this.outlineToNavigableEntries(outline);
                this.installNavigablePicks(picker, picks, entries);
                // Opened before the editor has symbols, e.g. while it loads: show them once it has some
                if (!entries.length) {
                    disposables.add(
                        Event.onceIf(
                            outline.onDidChange,
                            () => outline.config.quickPickDataSource.getQuickPickElements().length > 0
                        )(() => {
                            picks.clear();
                            this.installNavigablePicks(picker, picks, this.outlineToNavigableEntries(outline));
                        })
                    );
                }
            })
            .catch((err) => {
                onUnexpectedError(err);
                picker.hide();
            })
            .finally(() => {
                picker.busy = false;
            });

        return disposables;
    }

    private outlineToNavigableEntries<E>(outline: IOutline<E>): INavigablePickEntry[] {
        return outline.config.quickPickDataSource
            .getQuickPickElements()
            .map((element) => ({
                label: element.label,
                description: element.description,
                ariaLabel: element.ariaLabel,
                iconClasses: element.iconClasses,
                reveal: () => outline.reveal(element.element, {}, false, false),
                preview: () => outline.preview(element.element)
            }));
    }

    private installNavigablePicks(
        picker: IQuickPick<IGotoSymbolQuickPickItem, { useSeparators: true }>,
        disposables: DisposableStore,
        entries: readonly INavigablePickEntry[]
    ): void {
        const items: IGotoSymbolQuickPickItem[] = entries.map((entry, index) => {
            return {
                kind: SymbolKind.File,
                index,
                score: 0,
                label: entry.label,
                description: entry.description,
                ariaLabel: entry.ariaLabel,
                iconClasses: entry.iconClasses
            };
        });

        disposables.add(
            picker.onDidAccept(() => {
                picker.hide();
                const [item] = picker.selectedItems;
                if (item) {
                    entries[item.index]?.reveal();
                }
            })
        );

        const updatePickerItems = () => {
            const filteredItems = items.filter((item) => {
                if (picker.value === '@') {
                    // default, no filtering, scoring...
                    item.score = 0;
                    item.highlights = undefined;
                    return true;
                }

                const trimmedQuery = picker.value.substring(AbstractGotoSymbolQuickAccessProvider.PREFIX.length).trim();
                const parsedLabel = parseLabelWithIcons(item.label);
                const score = fuzzyScore(
                    trimmedQuery,
                    trimmedQuery.toLowerCase(),
                    0,
                    parsedLabel.text,
                    parsedLabel.text.toLowerCase(),
                    0,
                    { firstMatchCanBeWeak: true, boostFullMatch: true }
                );

                if (!score) {
                    return false;
                }

                item.score = score[1];
                item.highlights = { label: matchesFuzzyIconAware(trimmedQuery, parsedLabel) ?? undefined };
                return true;
            });

            if (filteredItems.length === 0) {
                const label = localize('empty', 'No matching entries');
                picker.items = [{ label, index: -1, kind: SymbolKind.String }];
                picker.ariaLabel = label;
            } else {
                picker.items = filteredItems;
                picker.ariaLabel = undefined;
            }
        };
        updatePickerItems();
        disposables.add(picker.onDidChangeValue(updatePickerItems));

        const previewDisposable = new MutableDisposable();
        disposables.add(previewDisposable);

        disposables.add(
            picker.onDidChangeActive(() => {
                const [item] = picker.activeItems;
                if (item) {
                    previewDisposable.value = entries[item.index]?.preview();
                } else {
                    previewDisposable.clear();
                }
            })
        );
    }
}

class GotoSymbolAction extends Action2 {
    static readonly ID = 'workbench.action.gotoSymbol';

    constructor() {
        super({
            id: GotoSymbolAction.ID,
            title: {
                ...localize2('gotoSymbol', 'Go to Symbol in Editor...'),
                mnemonicTitle: localize(
                    { key: 'miGotoSymbolInEditor', comment: ['&& denotes a mnemonic'] },
                    'Go to &&Symbol in Editor...'
                )
            },
            f1: true,
            keybinding: {
                when: ContextKeyExpr.and(accessibleViewIsShown.negate(), accessibilityHelpIsShown.negate()),
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyO
            },
            menu: [{ id: MenuId.MenubarGoMenu, group: '4_symbol_nav', order: 1 }]
        });
    }

    run(accessor: ServicesAccessor) {
        accessor
            .get(IQuickInputService)
            .quickAccess.show(GotoSymbolQuickAccessProvider.PREFIX, { itemActivation: ItemActivation.NONE });
    }
}

registerAction2(GotoSymbolAction);

Registry.as<IQuickAccessRegistry>(QuickaccessExtensions.Quickaccess).registerQuickAccessProvider({
    ctor: GotoSymbolQuickAccessProvider,
    prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX,
    contextKey: 'inFileSymbolsPicker',
    placeholder: localize('gotoSymbolQuickAccessPlaceholder', 'Type the name of a symbol to go to.'),
    helpEntries: [
        {
            description: localize('gotoSymbolQuickAccess', 'Go to Symbol in Editor'),
            prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX,
            commandId: GotoSymbolAction.ID,
            commandCenterOrder: 40
        },
        {
            description: localize('gotoSymbolByCategoryQuickAccess', 'Go to Symbol in Editor by Category'),
            prefix: AbstractGotoSymbolQuickAccessProvider.PREFIX_BY_CATEGORY
        }
    ]
});
