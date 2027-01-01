/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { reset } from '@vswork/core/browser/dom.js';
import { ActionBar } from '@vswork/ui/base/actionbar/actionbar.js';
import { renderLabelWithIcons } from '@vswork/ui/base/iconLabel/iconLabels.js';
import { CompareResult } from '@vswork/core/common/arrays.js';
import { BugIndicatingError } from '@vswork/core/common/errors.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun, autorunWithStore, derived, IObservable } from '@vswork/core/common/observable.js';
import { localize } from '@vswork/core/nls.js';
import { IModelDeltaDecoration, MinimapPosition, OverviewRulerLane } from '@vswork/editor/common/model.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';

import { ctxIsMergeResultEditor } from '@/vs/workbench/contrib/mergeEditor/common/mergeEditor.js';
import { MergeEditorLineRange } from '@/vs/workbench/contrib/mergeEditor/browser/model/lineRange.js';
import { applyObservableDecorations, join } from '@/vs/workbench/contrib/mergeEditor/browser/utils.js';
import { handledConflictMinimapOverViewRulerColor, unhandledConflictMinimapOverViewRulerColor } from '@/vs/workbench/contrib/mergeEditor/browser/view/colors.js';
import { EditorGutter } from '@/vs/workbench/contrib/mergeEditor/browser/view/editorGutter.js';
import { MergeEditorViewModel } from '@/vs/workbench/contrib/mergeEditor/browser/view/viewModel.js';
import { CodeEditorView, createSelectionsAutorun, TitleMenu } from '@/vs/workbench/contrib/mergeEditor/browser/view/editors/codeEditorView.js';

export class ResultCodeEditorView extends CodeEditorView {
    constructor(
        viewModel: IObservable<MergeEditorViewModel | undefined>,
        @IInstantiationService instantiationService: IInstantiationService,
        @ILabelService private readonly _labelService: ILabelService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(instantiationService, viewModel, configurationService);

        this.editor.invokeWithinContext((accessor) => {
            const contextKeyService = accessor.get(IContextKeyService);
            const isMergeResultEditor = ctxIsMergeResultEditor.bindTo(contextKeyService);
            isMergeResultEditor.set(true);
            this._register(toDisposable(() => isMergeResultEditor.reset()));
        });

        this.htmlElements.gutterDiv.style.width = '5px';
        this.htmlElements.root.classList.add(`result`);

        this._register(
            autorunWithStore((reader, store) => {
                /** @description update checkboxes */
                if (this.checkboxesVisible.read(reader)) {
                    store.add(
                        new EditorGutter(this.editor, this.htmlElements.gutterDiv, {
                            getIntersectingGutterItems: (_range, _reader) => [],
                            createView: (_item, _target) => {
                                throw new BugIndicatingError();
                            }
                        })
                    );
                }
            })
        );

        this._register(
            autorun((reader) => {
                /** @description update labels & text model */
                const vm = this.viewModel.read(reader);
                if (!vm) {
                    return;
                }
                this.editor.setModel(vm.model.resultTextModel);
                reset(this.htmlElements.title, ...renderLabelWithIcons(localize('result', 'Result')));
                reset(
                    this.htmlElements.description,
                    ...renderLabelWithIcons(
                        this._labelService.getUriLabel(vm.model.resultTextModel.uri, { relative: true })
                    )
                );
            })
        );

        const remainingConflictsActionBar = this._register(new ActionBar(this.htmlElements.detail));

        this._register(
            autorun((reader) => {
                /** @description update remainingConflicts label */
                const vm = this.viewModel.read(reader);
                if (!vm) {
                    return;
                }

                const model = vm.model;
                if (!model) {
                    return;
                }
                const count = model.unhandledConflictsCount.read(reader);

                const text =
                    count === 1
                        ? localize('mergeEditor.remainingConflicts', '{0} Conflict Remaining', count)
                        : localize('mergeEditor.remainingConflict', '{0} Conflicts Remaining ', count);

                remainingConflictsActionBar.clear();
                remainingConflictsActionBar.push({
                    class: undefined,
                    enabled: count > 0,
                    id: 'nextConflict',
                    label: text,
                    run() {
                        vm.model.telemetry.reportConflictCounterClicked();
                        vm.goToNextModifiedBaseRange((m) => !model.isHandled(m).read(undefined));
                    },
                    tooltip:
                        count > 0
                            ? localize('goToNextConflict', 'Go to next conflict')
                            : localize('allConflictHandled', 'All conflicts handled, the merge can be completed now.')
                });
            })
        );

        this._register(applyObservableDecorations(this.editor, this.decorations));

        this._register(
            createSelectionsAutorun(this, (baseRange, viewModel) =>
                viewModel.model.translateBaseRangeToResult(baseRange)
            )
        );

        this._register(
            instantiationService.createInstance(TitleMenu, MenuId.MergeInputResultToolbar, this.htmlElements.toolbar)
        );
    }

    private readonly decorations = derived(this, (reader) => {
        const viewModel = this.viewModel.read(reader);
        if (!viewModel) {
            return [];
        }
        const model = viewModel.model;
        const textModel = model.resultTextModel;
        const result = new Array<IModelDeltaDecoration>();

        const baseRangeWithStoreAndTouchingDiffs = join(
            model.modifiedBaseRanges.read(reader),
            model.baseResultDiffs.read(reader),
            (baseRange, diff) =>
                baseRange.baseRange.intersectsOrTouches(diff.inputRange)
                    ? CompareResult.neitherLessOrGreaterThan
                    : MergeEditorLineRange.compareByStart(baseRange.baseRange, diff.inputRange)
        );

        const activeModifiedBaseRange = viewModel.activeModifiedBaseRange.read(reader);

        const showNonConflictingChanges = viewModel.showNonConflictingChanges.read(reader);

        for (const m of baseRangeWithStoreAndTouchingDiffs) {
            const modifiedBaseRange = m.left;

            if (modifiedBaseRange) {
                const blockClassNames = ['merge-editor-block'];
                let blockPadding: [top: number, right: number, bottom: number, left: number] = [0, 0, 0, 0];
                const isHandled = model.isHandled(modifiedBaseRange).read(reader);
                if (isHandled) {
                    blockClassNames.push('handled');
                }
                if (modifiedBaseRange === activeModifiedBaseRange) {
                    blockClassNames.push('focused');
                    blockPadding = [0, 2, 0, 2];
                }
                if (modifiedBaseRange.isConflicting) {
                    blockClassNames.push('conflicting');
                }
                blockClassNames.push('result');

                if (!modifiedBaseRange.isConflicting && !showNonConflictingChanges && isHandled) {
                    continue;
                }

                const range = model.getLineRangeInResult(modifiedBaseRange.baseRange, reader);
                result.push({
                    range: range.toInclusiveRangeOrEmpty(),
                    options: {
                        showIfCollapsed: true,
                        blockClassName: blockClassNames.join(' '),
                        blockPadding,
                        blockIsAfterEnd: range.startLineNumber > textModel.getLineCount(),
                        description: 'Result Diff',
                        minimap: {
                            position: MinimapPosition.Gutter,
                            color: {
                                id: isHandled
                                    ? handledConflictMinimapOverViewRulerColor
                                    : unhandledConflictMinimapOverViewRulerColor
                            }
                        },
                        overviewRuler: modifiedBaseRange.isConflicting
                            ? {
                                  position: OverviewRulerLane.Center,
                                  color: {
                                      id: isHandled
                                          ? handledConflictMinimapOverViewRulerColor
                                          : unhandledConflictMinimapOverViewRulerColor
                                  }
                              }
                            : undefined
                    }
                });
            }

            if (!modifiedBaseRange || modifiedBaseRange.isConflicting) {
                for (const diff of m.rights) {
                    const range = diff.outputRange.toInclusiveRange();
                    if (range) {
                        result.push({
                            range,
                            options: {
                                className: `merge-editor-diff result`,
                                description: 'Merge Editor',
                                isWholeLine: true
                            }
                        });
                    }

                    if (diff.rangeMappings) {
                        for (const d of diff.rangeMappings) {
                            result.push({
                                range: d.outputRange,
                                options: { className: `merge-editor-diff-word result`, description: 'Merge Editor' }
                            });
                        }
                    }
                }
            }
        }
        return result;
    });
}
