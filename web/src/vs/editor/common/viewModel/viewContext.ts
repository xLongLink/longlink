/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IColorTheme } from '@vswork/platform/theme/common/themeService.js';

import { IEditorConfiguration } from '@/vs/editor/common/config/editorConfiguration.js';
import { EditorTheme } from '@/vs/editor/common/editorTheme.js';
import { ViewEventHandler } from '@/vs/editor/common/viewEventHandler.js';
import { IViewLayout, IViewModel } from '@/vs/editor/common/viewModel.js';

export class ViewContext {
    public readonly configuration: IEditorConfiguration;
    public readonly viewModel: IViewModel;
    public readonly viewLayout: IViewLayout;
    public readonly theme: EditorTheme;

    constructor(configuration: IEditorConfiguration, theme: IColorTheme, model: IViewModel) {
        this.configuration = configuration;
        this.theme = new EditorTheme(theme);
        this.viewModel = model;
        this.viewLayout = model.viewLayout;
    }

    public addEventHandler(eventHandler: ViewEventHandler): void {
        this.viewModel.addViewEventHandler(eventHandler);
    }

    public removeEventHandler(eventHandler: ViewEventHandler): void {
        this.viewModel.removeViewEventHandler(eventHandler);
    }
}
