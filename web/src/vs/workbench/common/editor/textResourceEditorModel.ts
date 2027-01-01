/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';

import { ILanguageDetectionService } from '@/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';
import { BaseTextEditorModel } from '@/vs/workbench/common/editor/textEditorModel.js';

/**
 * An editor model for in-memory, readonly text content that
 * is backed by an existing editor model.
 */
export class TextResourceEditorModel extends BaseTextEditorModel {
    constructor(
        resource: URI,
        @ILanguageService languageService: ILanguageService,
        @IModelService modelService: IModelService,
        @ILanguageDetectionService
        languageDetectionService: ILanguageDetectionService,
        @IAccessibilityService accessibilityService: IAccessibilityService
    ) {
        super(modelService, languageService, languageDetectionService, accessibilityService, resource);
    }

    override dispose(): void {
        // force this class to dispose the underlying model
        if (this.textEditorModelHandle) {
            this.modelService.destroyModel(this.textEditorModelHandle);
        }

        super.dispose();
    }
}
