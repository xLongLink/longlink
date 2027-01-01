/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceWorker } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { language } from '@vswork/core/common/platform.js';
import { platform } from '@vswork/core/common/process.js';
import { ISurveyData } from '@vswork/core/common/product.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import {
    INotificationService,
    NotificationPriority,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@/vs/workbench/common/contributions.js';
import { IExtensionService } from '@/vs/workbench/services/extensions/common/extensions.js';
import { ITextFileEditorModel, ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';

class LanguageSurvey extends Disposable {
    constructor(
        data: ISurveyData,
        storageService: IStorageService,
        notificationService: INotificationService,
        telemetryService: ITelemetryService,
        languageService: ILanguageService,
        textFileService: ITextFileService,
        openerService: IOpenerService,
        productService: IProductService
    ) {
        super();

        const SESSION_COUNT_KEY = `${data.surveyId}.sessionCount`;
        const LAST_SESSION_DATE_KEY = `${data.surveyId}.lastSessionDate`;
        const SKIP_VERSION_KEY = `${data.surveyId}.skipVersion`;
        const IS_CANDIDATE_KEY = `${data.surveyId}.isCandidate`;
        const EDITED_LANGUAGE_COUNT_KEY = `${data.surveyId}.editedCount`;
        const EDITED_LANGUAGE_DATE_KEY = `${data.surveyId}.editedDate`;

        const skipVersion = storageService.get(SKIP_VERSION_KEY, StorageScope.APPLICATION, '');
        if (skipVersion) {
            return;
        }

        const date = new Date().toDateString();

        if (storageService.getNumber(EDITED_LANGUAGE_COUNT_KEY, StorageScope.APPLICATION, 0) < data.editCount) {
            // Process model-save event every 250ms to reduce load
            const onModelsSavedWorker = this._register(
                new RunOnceWorker<ITextFileEditorModel>((models) => {
                    models.forEach((m) => {
                        if (
                            m.getLanguageId() === data.languageId &&
                            date !== storageService.get(EDITED_LANGUAGE_DATE_KEY, StorageScope.APPLICATION)
                        ) {
                            const editedCount =
                                storageService.getNumber(EDITED_LANGUAGE_COUNT_KEY, StorageScope.APPLICATION, 0) + 1;
                            storageService.store(
                                EDITED_LANGUAGE_COUNT_KEY,
                                editedCount,
                                StorageScope.APPLICATION,
                                StorageTarget.USER
                            );
                            storageService.store(
                                EDITED_LANGUAGE_DATE_KEY,
                                date,
                                StorageScope.APPLICATION,
                                StorageTarget.USER
                            );
                        }
                    });
                }, 250)
            );

            this._register(textFileService.files.onDidSave((e) => onModelsSavedWorker.work(e.model)));
        }

        const lastSessionDate = storageService.get(
            LAST_SESSION_DATE_KEY,
            StorageScope.APPLICATION,
            new Date(0).toDateString()
        );
        if (date === lastSessionDate) {
            return;
        }

        const sessionCount = storageService.getNumber(SESSION_COUNT_KEY, StorageScope.APPLICATION, 0) + 1;
        storageService.store(LAST_SESSION_DATE_KEY, date, StorageScope.APPLICATION, StorageTarget.USER);
        storageService.store(SESSION_COUNT_KEY, sessionCount, StorageScope.APPLICATION, StorageTarget.USER);

        if (sessionCount < 9) {
            return;
        }

        if (storageService.getNumber(EDITED_LANGUAGE_COUNT_KEY, StorageScope.APPLICATION, 0) < data.editCount) {
            return;
        }

        const isCandidate =
            storageService.getBoolean(IS_CANDIDATE_KEY, StorageScope.APPLICATION, false) ||
            Math.random() < data.userProbability;

        storageService.store(IS_CANDIDATE_KEY, isCandidate, StorageScope.APPLICATION, StorageTarget.USER);

        if (!isCandidate) {
            storageService.store(
                SKIP_VERSION_KEY,
                productService.version,
                StorageScope.APPLICATION,
                StorageTarget.USER
            );
            return;
        }

        notificationService.prompt(
            Severity.Info,
            localize(
                'helpUs',
                'Help us improve our support for {0}',
                languageService.getLanguageName(data.languageId) ?? data.languageId
            ),
            [
                {
                    label: localize('takeShortSurvey', 'Take Short Survey'),
                    run: () => {
                        telemetryService.publicLog(`${data.surveyId}.survey/takeShortSurvey`);
                        openerService
                            .open(
                                URI.parse(
                                    `${data.surveyUrl}?o=${encodeURIComponent(platform)}&v=${encodeURIComponent(productService.version)}&m=${encodeURIComponent(telemetryService.machineId)}`
                                )
                            )
                            ?.catch(onUnexpectedError);
                        storageService.store(IS_CANDIDATE_KEY, false, StorageScope.APPLICATION, StorageTarget.USER);
                        storageService.store(
                            SKIP_VERSION_KEY,
                            productService.version,
                            StorageScope.APPLICATION,
                            StorageTarget.USER
                        );
                    }
                },
                {
                    label: localize('remindLater', 'Remind Me Later'),
                    run: () => {
                        telemetryService.publicLog(`${data.surveyId}.survey/remindMeLater`);
                        storageService.store(
                            SESSION_COUNT_KEY,
                            sessionCount - 3,
                            StorageScope.APPLICATION,
                            StorageTarget.USER
                        );
                    }
                },
                {
                    label: localize('neverAgain', "Don't Show Again"),
                    isSecondary: true,
                    run: () => {
                        telemetryService.publicLog(`${data.surveyId}.survey/dontShowAgain`);
                        storageService.store(IS_CANDIDATE_KEY, false, StorageScope.APPLICATION, StorageTarget.USER);
                        storageService.store(
                            SKIP_VERSION_KEY,
                            productService.version,
                            StorageScope.APPLICATION,
                            StorageTarget.USER
                        );
                    }
                }
            ],
            { priority: NotificationPriority.OPTIONAL }
        );
    }
}

class LanguageSurveysContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.languageSurveys';

    constructor(
        @IStorageService private readonly storageService: IStorageService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @ITextFileService private readonly textFileService: ITextFileService,
        @IOpenerService private readonly openerService: IOpenerService,
        @IProductService private readonly productService: IProductService,
        @ILanguageService private readonly languageService: ILanguageService,
        @IExtensionService private readonly extensionService: IExtensionService
    ) {
        this.handleSurveys()?.catch(onUnexpectedError);
    }

    private async handleSurveys() {
        if (!this.productService.surveys) {
            return;
        }

        // Make sure to wait for installed extensions
        // being registered to show notifications
        // properly (https://github.com/microsoft/vscode/issues/121216)
        await this.extensionService.whenInstalledExtensionsRegistered();

        // Handle surveys
        this.productService.surveys
            .filter(
                (surveyData) =>
                    surveyData.surveyId &&
                    surveyData.editCount &&
                    surveyData.languageId &&
                    surveyData.surveyUrl &&
                    surveyData.userProbability
            )
            .map(
                (surveyData) =>
                    new LanguageSurvey(
                        surveyData,
                        this.storageService,
                        this.notificationService,
                        this.telemetryService,
                        this.languageService,
                        this.textFileService,
                        this.openerService,
                        this.productService
                    )
            );
    }
}

if (language === 'en') {
    registerWorkbenchContribution2(
        LanguageSurveysContribution.ID,
        LanguageSurveysContribution,
        WorkbenchPhase.AfterRestored
    );
}
