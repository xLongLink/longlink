/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import * as nls from '@vswork/core/nls.js';
import { getCodeEditor, ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorAction, registerEditorAction } from '@vswork/editor/browser/editorExtensions.js';
import { editorConfigurationBaseNode } from '@vswork/editor/common/config/editorConfigurationSchema.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import {
    DocumentFormattingEditProvider,
    DocumentRangeFormattingEditProvider
} from '@vswork/editor/common/languages.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import {
    formatDocumentRangesWithProvider,
    formatDocumentWithProvider,
    FormattingConflicts,
    FormattingKind,
    FormattingMode,
    getRealAndSyntheticDocumentFormattersOrdered
} from '@vswork/editor/contrib/format/browser/format.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    INotificationService,
    NotificationPriority,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { IWorkbenchExtensionEnablementService } from '@/vs/workbench/services/extensionManagement/common/extensionManagement.js';
import { IExtensionService, toExtension } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ILanguageStatusService } from '@/vs/workbench/services/languageStatus/common/languageStatusService.js';

type FormattingEditProvider = DocumentFormattingEditProvider | DocumentRangeFormattingEditProvider;

export class DefaultFormatter extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.defaultFormatter';

    static readonly configName = 'editor.defaultFormatter';

    static extensionIds: (string | null)[] = [];
    static extensionItemLabels: string[] = [];
    static extensionDescriptions: string[] = [];

    private readonly _languageStatusStore = this._store.add(new DisposableStore());

    constructor(
        @IExtensionService private readonly _extensionService: IExtensionService,
        @IWorkbenchExtensionEnablementService
        private readonly _extensionEnablementService: IWorkbenchExtensionEnablementService,
        @IConfigurationService
        private readonly _configService: IConfigurationService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @IDialogService private readonly _dialogService: IDialogService,
        @IQuickInputService private readonly _quickInputService: IQuickInputService,
        @ILanguageService private readonly _languageService: ILanguageService,
        @ILanguageFeaturesService
        private readonly _languageFeaturesService: ILanguageFeaturesService,
        @ILanguageStatusService
        private readonly _languageStatusService: ILanguageStatusService,
        @IEditorService private readonly _editorService: IEditorService
    ) {
        super();
        this._store.add(this._extensionService.onDidChangeExtensions(this._updateConfigValues.bind(this)));
        this._store.add(
            FormattingConflicts.setFormatterSelector((formatter, document, mode, kind) =>
                this._selectFormatter(formatter, document, mode, kind)
            )
        );
        this._store.add(_editorService.onDidActiveEditorChange(this._updateStatus.bind(this)));
        this._store.add(
            _languageFeaturesService.documentFormattingEditProvider.onDidChange(this._updateStatus.bind(this))
        );
        this._store.add(
            _languageFeaturesService.documentRangeFormattingEditProvider.onDidChange(this._updateStatus.bind(this))
        );
        this._store.add(
            _languageFeaturesService.documentFormattingEditProvider.onDidChange(this._updateConfigValues.bind(this))
        );
        this._store.add(
            _languageFeaturesService.documentRangeFormattingEditProvider.onDidChange(
                this._updateConfigValues.bind(this)
            )
        );
        this._store.add(
            _configService.onDidChangeConfiguration(
                (e) => e.affectsConfiguration(DefaultFormatter.configName) && this._updateStatus()
            )
        );
        this._updateConfigValues()?.catch(onUnexpectedError);
    }

    private async _updateConfigValues(): Promise<void> {
        await this._extensionService.whenInstalledExtensionsRegistered();
        let extensions = [...this._extensionService.extensions];

        // Get all formatter providers to identify which extensions actually contribute formatters
        const documentFormatters = this._languageFeaturesService.documentFormattingEditProvider.allNoModel();
        const rangeFormatters = this._languageFeaturesService.documentRangeFormattingEditProvider.allNoModel();
        const formatterExtensionIds = new Set<string>();

        for (const formatter of documentFormatters) {
            if (formatter.extensionId) {
                formatterExtensionIds.add(ExtensionIdentifier.toKey(formatter.extensionId));
            }
        }
        for (const formatter of rangeFormatters) {
            if (formatter.extensionId) {
                formatterExtensionIds.add(ExtensionIdentifier.toKey(formatter.extensionId));
            }
        }

        extensions = extensions.sort((a, b) => {
            // Ultimate boost: extensions that actually contribute formatters
            const contributesFormatterA = formatterExtensionIds.has(ExtensionIdentifier.toKey(a.identifier));
            const contributesFormatterB = formatterExtensionIds.has(ExtensionIdentifier.toKey(b.identifier));

            if (contributesFormatterA && !contributesFormatterB) {
                return -1;
            } else if (!contributesFormatterA && contributesFormatterB) {
                return 1;
            }

            // Secondary boost: category-based sorting
            const boostA = a.categories?.find((cat) => cat === 'Formatters' || cat === 'Programming Languages');
            const boostB = b.categories?.find((cat) => cat === 'Formatters' || cat === 'Programming Languages');

            if (boostA && !boostB) {
                return -1;
            } else if (!boostA && boostB) {
                return 1;
            } else {
                return a.name.localeCompare(b.name);
            }
        });

        DefaultFormatter.extensionIds.length = 0;
        DefaultFormatter.extensionItemLabels.length = 0;
        DefaultFormatter.extensionDescriptions.length = 0;

        DefaultFormatter.extensionIds.push(null);
        DefaultFormatter.extensionItemLabels.push(nls.localize('null', 'None'));
        DefaultFormatter.extensionDescriptions.push(nls.localize('nullFormatterDescription', 'None'));

        for (const extension of extensions) {
            if (extension.main || extension.browser) {
                DefaultFormatter.extensionIds.push(extension.identifier.value);
                DefaultFormatter.extensionItemLabels.push(extension.displayName ?? '');
                DefaultFormatter.extensionDescriptions.push(extension.description ?? '');
            }
        }
    }

    static _maybeQuotes(s: string): string {
        return s.match(/\s/) ? `'${s}'` : s;
    }

    private async _analyzeFormatter<T extends FormattingEditProvider>(
        kind: FormattingKind,
        formatter: T[],
        document: ITextModel
    ): Promise<T | string> {
        const defaultFormatterId = this._configService.getValue<string>(DefaultFormatter.configName, {
            resource: document.uri,
            overrideIdentifier: document.getLanguageId()
        });

        if (defaultFormatterId) {
            // good -> formatter configured
            const defaultFormatter = formatter.find((formatter) =>
                ExtensionIdentifier.equals(formatter.extensionId, defaultFormatterId)
            );
            if (defaultFormatter) {
                // formatter available
                return defaultFormatter;
            }

            // bad -> formatter gone
            const extension = await this._extensionService.getExtension(defaultFormatterId);
            if (extension && this._extensionEnablementService.isEnabled(toExtension(extension))) {
                // formatter does not target this file
                const langName =
                    this._languageService.getLanguageName(document.getLanguageId()) || document.getLanguageId();
                const detail =
                    kind === FormattingKind.File
                        ? nls.localize(
                              'miss.1',
                              "Extension '{0}' is configured as formatter but it cannot format '{1}'-files",
                              extension.displayName || extension.name,
                              langName
                          )
                        : nls.localize(
                              'miss.2',
                              "Extension '{0}' is configured as formatter but it can only format '{1}'-files as a whole, not selections or parts of it.",
                              extension.displayName || extension.name,
                              langName
                          );
                return detail;
            }
        } else if (formatter.length === 1) {
            // ok -> nothing configured but only one formatter available
            return formatter[0];
        }

        const langName = this._languageService.getLanguageName(document.getLanguageId()) || document.getLanguageId();
        const message = !defaultFormatterId
            ? nls.localize(
                  'config.needed',
                  "There are multiple formatters for '{0}' files. One of them should be configured as default formatter.",
                  DefaultFormatter._maybeQuotes(langName)
              )
            : nls.localize(
                  'config.bad',
                  "Extension '{0}' is configured as formatter but not available. Select a different default formatter to continue.",
                  defaultFormatterId
              );

        return message;
    }

    private async _selectFormatter<T extends FormattingEditProvider>(
        formatter: T[],
        document: ITextModel,
        mode: FormattingMode,
        kind: FormattingKind
    ): Promise<T | undefined> {
        const formatterOrMessage = await this._analyzeFormatter(kind, formatter, document);
        if (typeof formatterOrMessage !== 'string') {
            return formatterOrMessage;
        }

        if (mode !== FormattingMode.Silent) {
            // running from a user action -> show modal dialog so that users configure
            // a default formatter
            const { confirmed } = await this._dialogService.confirm({
                message: nls.localize('miss', 'Configure Default Formatter'),
                detail: formatterOrMessage,
                primaryButton: nls.localize({ key: 'do.config', comment: ['&& denotes a mnemonic'] }, '&&Configure...')
            });
            if (confirmed) {
                return this._pickAndPersistDefaultFormatter(formatter, document);
            }
        } else {
            // no user action -> show a silent notification and proceed
            this._notificationService.prompt(
                Severity.Info,
                formatterOrMessage,
                [
                    {
                        label: nls.localize('do.config.notification', 'Configure...'),
                        run: () => this._pickAndPersistDefaultFormatter(formatter, document)
                    }
                ],
                { priority: NotificationPriority.SILENT }
            );
        }
        return undefined;
    }

    private async _pickAndPersistDefaultFormatter<T extends FormattingEditProvider>(
        formatter: T[],
        document: ITextModel
    ): Promise<T | undefined> {
        const picks = formatter.map((formatter, index): IIndexedPick => {
            return {
                index,
                label: formatter.displayName || (formatter.extensionId ? formatter.extensionId.value : '?'),
                description: formatter.extensionId && formatter.extensionId.value
            };
        });
        const langName = this._languageService.getLanguageName(document.getLanguageId()) || document.getLanguageId();
        const pick = await this._quickInputService.pick(picks, {
            placeHolder: nls.localize(
                'select',
                "Select a default formatter for '{0}' files",
                DefaultFormatter._maybeQuotes(langName)
            )
        });
        if (!pick || !formatter[pick.index].extensionId) {
            return undefined;
        }
        this._configService
            .updateValue(DefaultFormatter.configName, formatter[pick.index].extensionId!.value, {
                resource: document.uri,
                overrideIdentifier: document.getLanguageId()
            })
            ?.catch(onUnexpectedError);
        return formatter[pick.index];
    }

    // --- status item

    private _updateStatus() {
        this._languageStatusStore.clear();

        const editor = getCodeEditor(this._editorService.activeTextEditorControl);
        if (!editor || !editor.hasModel()) {
            return;
        }

        const document = editor.getModel();
        const formatter = getRealAndSyntheticDocumentFormattersOrdered(
            this._languageFeaturesService.documentFormattingEditProvider,
            this._languageFeaturesService.documentRangeFormattingEditProvider,
            document
        );

        if (formatter.length === 0) {
            return;
        }

        const cts = new CancellationTokenSource();
        this._languageStatusStore.add(toDisposable(() => cts.dispose(true)));

        this._analyzeFormatter(FormattingKind.File, formatter, document)
            .then((result) => {
                if (cts.token.isCancellationRequested) {
                    return;
                }
                if (typeof result !== 'string') {
                    return;
                }
                const command = {
                    id: `formatter/configure/dfl/${generateUuid()}`,
                    title: nls.localize('do.config.command', 'Configure...')
                };
                this._languageStatusStore.add(
                    CommandsRegistry.registerCommand(command.id, () =>
                        this._pickAndPersistDefaultFormatter(formatter, document)
                    )
                );
                this._languageStatusStore.add(
                    this._languageStatusService.addStatus({
                        id: 'formatter.conflict',
                        name: nls.localize('summary', 'Formatter Conflicts'),
                        selector: { language: document.getLanguageId(), pattern: document.uri.fsPath },
                        severity: Severity.Error,
                        label: nls.localize('formatter', 'Formatting'),
                        detail: result,
                        busy: false,
                        source: '',
                        command,
                        accessibilityInfo: undefined
                    })
                );
            })
            .catch(onUnexpectedError);
    }
}

registerWorkbenchContribution2(DefaultFormatter.ID, DefaultFormatter, WorkbenchPhase.AfterRestored);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    ...editorConfigurationBaseNode,
    properties: {
        [DefaultFormatter.configName]: {
            description: nls.localize(
                'formatter.default',
                'Defines a default formatter which takes precedence over all other formatter settings. Must be the identifier of an extension contributing a formatter.'
            ),
            type: ['string', 'null'],
            default: null,
            enum: DefaultFormatter.extensionIds,
            enumItemLabels: DefaultFormatter.extensionItemLabels,
            markdownEnumDescriptions: DefaultFormatter.extensionDescriptions
        }
    }
});

interface IIndexedPick extends IQuickPickItem {
    index: number;
}

async function showFormatterPick(
    accessor: ServicesAccessor,
    model: ITextModel,
    formatters: FormattingEditProvider[]
): Promise<number | undefined> {
    const quickPickService = accessor.get(IQuickInputService);
    const configService = accessor.get(IConfigurationService);
    const languageService = accessor.get(ILanguageService);

    const overrides = { resource: model.uri, overrideIdentifier: model.getLanguageId() };
    const defaultFormatter = configService.getValue<string>(DefaultFormatter.configName, overrides);

    let defaultFormatterPick: IIndexedPick | undefined;

    const picks = formatters.map((provider, index) => {
        const isDefault = ExtensionIdentifier.equals(provider.extensionId, defaultFormatter);
        const pick: IIndexedPick = {
            index,
            label: provider.displayName || '',
            description: isDefault ? nls.localize('def', '(default)') : undefined
        };

        if (isDefault) {
            // autofocus default pick
            defaultFormatterPick = pick;
        }

        return pick;
    });

    const configurePick: IQuickPickItem = { label: nls.localize('config', 'Configure Default Formatter...') };

    const pick = await quickPickService.pick([...picks, { type: 'separator' }, configurePick], {
        placeHolder: nls.localize('format.placeHolder', 'Select a formatter'),
        activeItem: defaultFormatterPick
    });
    if (!pick) {
        // dismissed
        return undefined;
    } else if (pick === configurePick) {
        // config default
        const langName = languageService.getLanguageName(model.getLanguageId()) || model.getLanguageId();
        const pick = await quickPickService.pick(picks, {
            placeHolder: nls.localize(
                'select',
                "Select a default formatter for '{0}' files",
                DefaultFormatter._maybeQuotes(langName)
            )
        });
        if (pick && formatters[pick.index].extensionId) {
            configService
                .updateValue(DefaultFormatter.configName, formatters[pick.index].extensionId!.value, overrides)
                ?.catch(onUnexpectedError);
        }
        return undefined;
    } else {
        // picked one
        return (<IIndexedPick>pick).index;
    }
}

interface FormatDocumentMultipleArgs {
    formatter: string;
}

function isFormatDocumentMultipleArgs(args: unknown): args is FormatDocumentMultipleArgs {
    return typeof args === 'object' && args !== null && 'formatter' in args && typeof args.formatter === 'string';
}

registerEditorAction(
    class FormatDocumentMultipleAction extends EditorAction {
        constructor() {
            super({
                id: 'editor.action.formatDocument.multiple',
                label: nls.localize('formatDocument.label.multiple', 'Format Document With...'),
                alias: 'Format Document...',
                precondition: ContextKeyExpr.and(
                    EditorContextKeys.writable,
                    EditorContextKeys.hasMultipleDocumentFormattingProvider
                ),
                contextMenuOpts: { group: '1_modification', order: 1.3 }
            });
        }

        async run(accessor: ServicesAccessor, editor: ICodeEditor, args: unknown): Promise<void> {
            if (!editor.hasModel()) {
                return;
            }
            const instaService = accessor.get(IInstantiationService);
            const languageFeaturesService = accessor.get(ILanguageFeaturesService);
            const model = editor.getModel();
            const providers = getRealAndSyntheticDocumentFormattersOrdered(
                languageFeaturesService.documentFormattingEditProvider,
                languageFeaturesService.documentRangeFormattingEditProvider,
                model
            );

            let provider;
            if (isFormatDocumentMultipleArgs(args)) {
                provider = providers.find((provider) =>
                    ExtensionIdentifier.equals(provider.extensionId, args.formatter)
                );
                if (!provider) {
                    return;
                }
            } else {
                const pick = await instaService.invokeFunction(showFormatterPick, model, providers);
                if (typeof pick !== 'number') {
                    return;
                }
                provider = providers[pick];
            }

            await instaService.invokeFunction(
                formatDocumentWithProvider,
                provider,
                editor,
                FormattingMode.Explicit,
                CancellationToken.None
            );
        }
    }
);

registerEditorAction(
    class FormatSelectionMultipleAction extends EditorAction {
        constructor() {
            super({
                id: 'editor.action.formatSelection.multiple',
                label: nls.localize('formatSelection.label.multiple', 'Format Selection With...'),
                alias: 'Format Code...',
                precondition: ContextKeyExpr.and(
                    ContextKeyExpr.and(EditorContextKeys.writable),
                    EditorContextKeys.hasMultipleDocumentSelectionFormattingProvider
                ),
                contextMenuOpts: {
                    when: ContextKeyExpr.and(EditorContextKeys.hasNonEmptySelection),
                    group: '1_modification',
                    order: 1.31
                }
            });
        }

        async run(accessor: ServicesAccessor, editor: ICodeEditor): Promise<void> {
            if (!editor.hasModel()) {
                return;
            }
            const instaService = accessor.get(IInstantiationService);
            const languageFeaturesService = accessor.get(ILanguageFeaturesService);

            const model = editor.getModel();
            let range: Range = editor.getSelection();
            if (range.isEmpty()) {
                range = new Range(
                    range.startLineNumber,
                    1,
                    range.startLineNumber,
                    model.getLineMaxColumn(range.startLineNumber)
                );
            }

            const provider = languageFeaturesService.documentRangeFormattingEditProvider.ordered(model);
            const pick = await instaService.invokeFunction(showFormatterPick, model, provider);
            if (typeof pick === 'number') {
                await instaService.invokeFunction(
                    formatDocumentRangesWithProvider,
                    provider[pick],
                    editor,
                    range,
                    CancellationToken.None,
                    true
                );
            }
        }
    }
);
