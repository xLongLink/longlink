/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Dimension } from '@vswork/core/browser/dom.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { IEditorOptions as ICodeEditorOptions } from '@vswork/editor/common/config/editorOptions.js';
import { IEditorViewState, ScrollType } from '@vswork/editor/common/editorCommon.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ITextEditorOptions } from '@vswork/platform/editor/common/editor.js';

import { ITextEditorPane } from '@/vs/workbench/common/editor.js';
import { applyTextEditorOptions } from '@/vs/workbench/common/editor/editorOptions.js';
import { AbstractTextEditor } from '@/vs/workbench/browser/parts/editor/textEditor.js';

/**
 * A text editor using the code editor widget.
 */
export abstract class AbstractTextCodeEditor<T extends IEditorViewState>
    extends AbstractTextEditor<T>
    implements ITextEditorPane
{
    protected editorControl: ICodeEditor | undefined = undefined;

    override get scopedContextKeyService(): IContextKeyService | undefined {
        return this.editorControl?.invokeWithinContext((accessor) => accessor.get(IContextKeyService));
    }

    override getTitle(): string {
        if (this.input) {
            return this.input.getName();
        }

        return localize('textEditor', 'Text Editor');
    }

    protected createEditorControl(parent: HTMLElement, initialOptions: ICodeEditorOptions): void {
        this.editorControl = this._register(
            this.instantiationService.createInstance(
                CodeEditorWidget,
                parent,
                initialOptions,
                this.getCodeEditorWidgetOptions()
            )
        );
    }

    protected getCodeEditorWidgetOptions(): ICodeEditorWidgetOptions {
        return {};
    }

    protected updateEditorControlOptions(options: ICodeEditorOptions): void {
        this.editorControl?.updateOptions(options);
    }

    protected getMainControl(): ICodeEditor | undefined {
        return this.editorControl;
    }

    override getControl(): ICodeEditor | undefined {
        return this.editorControl;
    }

    protected override computeEditorViewState(resource: URI): T | undefined {
        if (!this.editorControl) {
            return undefined;
        }

        const model = this.editorControl.getModel();
        if (!model) {
            return undefined; // view state always needs a model
        }

        const modelUri = model.uri;
        if (!modelUri) {
            return undefined; // model URI is needed to make sure we save the view state correctly
        }

        if (!isEqual(modelUri, resource)) {
            return undefined; // prevent saving view state for a model that is not the expected one
        }

        return (this.editorControl.saveViewState() as unknown as T) ?? undefined;
    }

    override setOptions(options: ITextEditorOptions | undefined): void {
        super.setOptions(options);

        if (options) {
            applyTextEditorOptions(options, assertReturnsDefined(this.editorControl), ScrollType.Smooth);
        }
    }

    override focus(): void {
        super.focus();

        this.editorControl?.focus();
    }

    override hasFocus(): boolean {
        return this.editorControl?.hasTextFocus() || super.hasFocus();
    }

    protected override setEditorVisible(visible: boolean): void {
        super.setEditorVisible(visible);

        if (visible) {
            this.editorControl?.onVisible();
        } else {
            this.editorControl?.onHide();
        }
    }

    override layout(dimension: Dimension): void {
        this.editorControl?.layout(dimension);
    }
}
