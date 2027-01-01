/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { BINARY_DIFF_EDITOR_ID } from '@/vs/workbench/common/editor.js';
import { IEditorGroup, IEditorGroupsService } from '@/vs/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@/vs/workbench/services/editor/common/editorService.js';
import { BaseBinaryResourceEditor } from '@/vs/workbench/browser/parts/editor/binaryEditor.js';
import { SideBySideEditor } from '@/vs/workbench/browser/parts/editor/sideBySideEditor.js';

/**
 * An implementation of editor for diffing binary files like images or videos.
 */
export class BinaryResourceDiffEditor extends SideBySideEditor {
    static override readonly ID = BINARY_DIFF_EDITOR_ID;

    constructor(
        group: IEditorGroup,
        @ITelemetryService telemetryService: ITelemetryService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @ITextResourceConfigurationService
        textResourceConfigurationService: ITextResourceConfigurationService,
        @IEditorService editorService: IEditorService,
        @IEditorGroupsService editorGroupService: IEditorGroupsService
    ) {
        super(
            group,
            telemetryService,
            instantiationService,
            themeService,
            storageService,
            configurationService,
            textResourceConfigurationService,
            editorService,
            editorGroupService
        );
    }

    getMetadata(): string | undefined {
        const primary = this.getPrimaryEditorPane();
        const secondary = this.getSecondaryEditorPane();

        if (primary instanceof BaseBinaryResourceEditor && secondary instanceof BaseBinaryResourceEditor) {
            return localize('metadataDiff', '{0} ↔ {1}', secondary.getMetadata(), primary.getMetadata());
        }

        return undefined;
    }
}
