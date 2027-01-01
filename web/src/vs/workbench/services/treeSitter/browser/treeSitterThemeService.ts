/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { derived, IObservable, IReader, observableFromEvent } from '@vswork/core/common/observable.js';
import { ITreeSitterThemeService } from '@vswork/editor/common/services/treeSitter/treeSitterThemeService.js';

import { ColorThemeData, findMetadata } from '@/vs/workbench/services/themes/common/colorThemeData.js';
import { IWorkbenchThemeService } from '@/vs/workbench/services/themes/common/workbenchThemeService.js';

export class TreeSitterThemeService implements ITreeSitterThemeService {
    _serviceBrand: undefined;
    public readonly onChange: IObservable<void>;
    private readonly _colorTheme: IObservable<ColorThemeData>;

    constructor(
        @IWorkbenchThemeService
        private readonly _themeService: IWorkbenchThemeService
    ) {
        this._colorTheme = observableFromEvent(
            this._themeService.onDidColorThemeChange,
            () => this._themeService.getColorTheme() as ColorThemeData
        );
        this.onChange = derived(this, (reader) => {
            this._colorTheme.read(reader);
            reader.reportChange(void 0);
        });
    }

    findMetadata(captureNames: string[], languageId: number, bracket: boolean, reader: IReader | undefined): number {
        return findMetadata(this._colorTheme.read(reader), captureNames, languageId, bracket);
    }
}
