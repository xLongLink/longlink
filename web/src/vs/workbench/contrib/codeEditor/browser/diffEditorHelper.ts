/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorunWithStore, observableFromEvent } from '@vswork/core/common/observable.js';
import { localize } from '@vswork/core/nls.js';
import { IDiffEditor } from '@vswork/editor/browser/editorBrowser.js';
import { registerDiffEditorContribution } from '@vswork/editor/browser/editorExtensions.js';
import { EmbeddedDiffEditorWidget } from '@vswork/editor/browser/widget/diffEditor/embeddedDiffEditorWidget.js';
import { IDiffEditorContribution } from '@vswork/editor/common/editorCommon.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { FloatingEditorClickWidget } from '@/vs/workbench/browser/codeeditor.js';
import { Extensions, IConfigurationMigrationRegistry } from '@/vs/workbench/common/configuration.js';
import { DiffEditorAccessibilityHelp } from '@/vs/workbench/contrib/codeEditor/browser/diffEditorAccessibilityHelp.js';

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
            const onlyWhiteSpaceChange = computationResult.map((r) => r && !r.identical && r.changes2.length === 0);

            this._register(
                autorunWithStore((reader, store) => {
                    /** @description update state */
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
