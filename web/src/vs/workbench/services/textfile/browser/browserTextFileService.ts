/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextResourceConfigurationService } from '@vswork/editor/common/services/textResourceConfiguration.js';
import { IDialogService, IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';

import { IDecorationsService } from '@/vs/workbench/services/decorations/common/decorations.js';
import { IWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/common/environmentService.js';
import { IElevatedFileService } from '@/vs/workbench/services/files/common/elevatedFileService.js';
import { IFilesConfigurationService } from '@/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService } from '@/vs/workbench/services/lifecycle/common/lifecycle.js';
import { IPathService } from '@/vs/workbench/services/path/common/pathService.js';
import {
    IUntitledTextEditorModelManager,
    IUntitledTextEditorService
} from '@/vs/workbench/services/untitled/common/untitledTextEditorService.js';
import { IWorkingCopyFileService } from '@/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import { ITextFileService, TextFileEditorModelState } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { AbstractTextFileService } from '@/vs/workbench/services/textfile/browser/textFileService.js';

export class BrowserTextFileService extends AbstractTextFileService {
    constructor(
        @IFileService fileService: IFileService,
        @IUntitledTextEditorService
        untitledTextEditorService: IUntitledTextEditorModelManager,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IModelService modelService: IModelService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IDialogService dialogService: IDialogService,
        @IFileDialogService fileDialogService: IFileDialogService,
        @ITextResourceConfigurationService
        textResourceConfigurationService: ITextResourceConfigurationService,
        @IFilesConfigurationService
        filesConfigurationService: IFilesConfigurationService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @IPathService pathService: IPathService,
        @IWorkingCopyFileService workingCopyFileService: IWorkingCopyFileService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @ILanguageService languageService: ILanguageService,
        @IElevatedFileService elevatedFileService: IElevatedFileService,
        @ILogService logService: ILogService,
        @IDecorationsService decorationsService: IDecorationsService
    ) {
        super(
            fileService,
            untitledTextEditorService,
            lifecycleService,
            instantiationService,
            modelService,
            environmentService,
            dialogService,
            fileDialogService,
            textResourceConfigurationService,
            filesConfigurationService,
            codeEditorService,
            pathService,
            workingCopyFileService,
            uriIdentityService,
            languageService,
            logService,
            elevatedFileService,
            decorationsService
        );

        this.registerListeners();
    }

    private registerListeners(): void {
        // Lifecycle
        this._register(
            this.lifecycleService.onBeforeShutdown((event) => event.veto(this.onBeforeShutdown(), 'veto.textFiles'))
        );
    }

    private onBeforeShutdown(): boolean {
        if (this.files.models.some((model) => model.hasState(TextFileEditorModelState.PENDING_SAVE))) {
            return true; // files are pending to be saved: veto (as there is no support for long running operations on shutdown)
        }

        return false;
    }
}

registerSingleton(ITextFileService, BrowserTextFileService, InstantiationType.Eager);
