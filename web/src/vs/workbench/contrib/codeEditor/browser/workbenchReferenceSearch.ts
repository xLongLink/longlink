/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { ReferencesController } from '@/vs/editor/contrib/gotoSymbol/browser/peek/referencesController.js';
import { IConfigurationService } from '@/vs/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@/vs/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@/vs/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@/vs/platform/notification/common/notification.js';
import { IStorageService } from '@/vs/platform/storage/common/storage.js';

export class WorkbenchReferencesController extends ReferencesController {
    public constructor(
        editor: ICodeEditor,
        @IContextKeyService contextKeyService: IContextKeyService,
        @ICodeEditorService editorService: ICodeEditorService,
        @INotificationService notificationService: INotificationService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(
            false,
            editor,
            contextKeyService,
            editorService,
            notificationService,
            instantiationService,
            storageService,
            configurationService
        );
    }
}

registerEditorContribution(
    ReferencesController.ID,
    WorkbenchReferencesController,
    EditorContributionInstantiation.Lazy
);
