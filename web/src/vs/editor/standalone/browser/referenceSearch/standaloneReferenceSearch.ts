/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';

import { ICodeEditor } from '@/vs/editor/browser/editorBrowser.js';
import { EditorContributionInstantiation, registerEditorContribution } from '@/vs/editor/browser/editorExtensions.js';
import { ICodeEditorService } from '@/vs/editor/browser/services/codeEditorService.js';
import { ReferencesController } from '@/vs/editor/contrib/gotoSymbol/browser/peek/referencesController.js';

export class StandaloneReferencesController extends ReferencesController {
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
            true,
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
    StandaloneReferencesController,
    EditorContributionInstantiation.Lazy
);
