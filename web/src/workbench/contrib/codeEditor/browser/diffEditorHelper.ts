/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@/base/common/errors.js';
import { Disposable } from '@/base/common/lifecycle.js';
import { autorun, observableFromEvent } from '@/base/common/observable.js';
import { localize } from '@/nls.js';
import { IDiffEditor } from '@/editor/browser/editorBrowser.js';
import { registerDiffEditorContribution } from '@/editor/browser/editorExtensions.js';
import { EmbeddedDiffEditorWidget } from '@/ui/editor/widget/diffEditor/embeddedDiffEditorWidget.js';
import { IDiffEditorContribution } from '@/editor/common/editorCommon.js';
import { workspaceResource } from '@/editor/common/services/editorWorker.js';
import { ITextResourceConfigurationService } from '@/editor/common/services/textResourceConfiguration.js';
import { AccessibleViewRegistry } from '@/platform/accessibility/browser/accessibleViewRegistry.js';
import { IInstantiationService } from '@/platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '@/platform/notification/common/notification.js';
import { Registry } from '@/platform/registry/common/platform.js';

import { FloatingEditorClickWidget } from '@/ui/workbench/floatingEditorClickWidget.js';
import { Extensions, IConfigurationMigrationRegistry } from '@/workbench/common/configuration.js';
import { DiffEditorAccessibilityHelp } from '@/workbench/contrib/codeEditor/browser/diffEditorAccessibilityHelp.js';

class DiffEditorHelperContribution extends Disposable implements IDiffEditorContribution {
    public static readonly ID = 'editor.contrib.diffEditorHelper';

    constructor(
        private readonly _diffEditor: IDiffEditor,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @ITextResourceConfigurationService
        private readonly _textResourceConfigurationService: ITextResourceConfigurationService,
        @INotificationService
        private readonly _notificationService: INotificationService
    ) {
        super();

        const isEmbeddedDiffEditor = this._diffEditor instanceof EmbeddedDiffEditorWidget;

        if (!isEmbeddedDiffEditor) {
            const computationResult = observableFromEvent(
                this,
                (e) => this._diffEditor.onDidUpdateDiff(e),
                () => /** @description diffEditor.diffComputationResult */ this._diffEditor.getDiffComputationResult()
            );
            const onlyWhiteSpaceChange = computationResult.map((r) => r && !r.quitEarly && !r.identical && r.changes2.length === 0);

            this._register(
                autorun((reader) => {
                    /** @description update state */
                    const store = reader.store;
                    if (onlyWhiteSpaceChange.read(reader)) {
                        const helperWidget = store.add(
                            this._instantiationService.createInstance(
                                FloatingEditorClickWidget,
                                this._diffEditor.getModifiedEditor(),
                                localize('hintWhitespace', 'Show Whitespace Differences'),
                                null
                            )
                        );
                        store.add(
                            helperWidget.onClick(() => {
                                this._textResourceConfigurationService
                                    .updateValue(
                                        this._diffEditor.getModel()!.modified.uri,
                                        'diffEditor.ignoreTrimWhitespace',
                                        false
                                    )
                                    ?.catch(onUnexpectedError);
                            })
                        );
                        helperWidget.render();
                    }
                })
            );

            this._register(
                this._diffEditor.onDidUpdateDiff(() => {
                    const diffComputationResult = this._diffEditor.getDiffComputationResult();

                    if (diffComputationResult && diffComputationResult.quitEarly) {
                        const model = this._diffEditor.getModel();
                        if (model && workspaceResource(model.original.uri) && workspaceResource(model.modified.uri)) {
                            this._notificationService.warn(localize('incompleteWorkspaceDiff', 'The IDE could not finish comparing these files. The comparison may be incomplete.'));
                            return;
                        }
                        this._notificationService.prompt(
                            Severity.Warning,
                            localize(
                                'hintTimeout',
                                'The diff algorithm was stopped early (after {0} ms.)',
                                this._diffEditor.maxComputationTime
                            ),
                            [
                                {
                                    label: localize('removeTimeout', 'Remove Limit'),
                                    run: () => {
                                        this._textResourceConfigurationService
                                            .updateValue(
                                                this._diffEditor.getModel()!.modified.uri,
                                                'diffEditor.maxComputationTime',
                                                0
                                            )
                                            ?.catch(onUnexpectedError);
                                    }
                                }
                            ],
                            {}
                        );
                    }
                })
            );
        }
    }
}

registerDiffEditorContribution(DiffEditorHelperContribution.ID, DiffEditorHelperContribution);

Registry.as<IConfigurationMigrationRegistry>(Extensions.ConfigurationMigration).registerConfigurationMigrations([
    {
        key: 'diffEditor.experimental.collapseUnchangedRegions',
        migrateFn: (value, _accessor) => {
            return [
                ['diffEditor.hideUnchangedRegions.enabled', { value }],
                ['diffEditor.experimental.collapseUnchangedRegions', { value: undefined }]
            ];
        }
    }
]);
AccessibleViewRegistry.register(new DiffEditorAccessibilityHelp());
