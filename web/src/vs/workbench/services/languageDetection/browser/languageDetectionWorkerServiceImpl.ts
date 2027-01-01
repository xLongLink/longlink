/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IBrowserWorkbenchEnvironmentService } from '@/vs/workbench/services/environment/browser/environmentService.js';
import { ILanguageDetectionService } from '@/vs/workbench/services/languageDetection/common/languageDetectionWorkerService.js';

export class LanguageDetectionService extends Disposable implements ILanguageDetectionService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IBrowserWorkbenchEnvironmentService private readonly environment: IBrowserWorkbenchEnvironmentService,
        @ILanguageService private readonly languages: ILanguageService,
        @IConfigurationService private readonly config: IConfigurationService,
        @IModelService private readonly models: IModelService
    ) {
        super();
    }

    isEnabledForLanguage(languageId: string): boolean {
        return !!languageId && this.config.getValue<boolean>('workbench.editor.languageDetection', { overrideIdentifier: languageId });
    }

    async detectLanguage(resource: URI, supportedLangs?: string[]): Promise<string | undefined> {
        const guess = this.languages.guessLanguageIdByFilepathOrFirstLine(resource);
        if (guess && guess !== 'unknown') return guess;
        const connect = this.environment.options?.workspaceLanguages;
        const model = this.models.getModel(resource);
        if (!connect || !model || !['vswork', 'untitled', 'vscode-notebook-cell'].includes(resource.scheme)) return;
        const end = model.getPositionAt(10000);
        const sample = model.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: end.lineNumber, endColumn: end.column });
        if (!sample) return;
        const version = model.getVersionId();
        const socket = connect();
        const reply = await socket.send({ op: 'detect', sample });
        if (model.isDisposed() || version !== model.getVersionId() || socket !== connect()) return;
        if (!('result' in reply) || !Array.isArray(reply.result)) return;
        for (const id of reply.result) {
            if (typeof id !== 'string') continue;
            const language = this.languages.isRegisteredLanguageId(id) ? id :
                this.languages.guessLanguageIdByFilepathOrFirstLine(URI.file(`file.${id}`));
            if (language && language !== 'unknown' && (!supportedLangs?.length || supportedLangs.includes(language))) return language;
        }
        return undefined;
    }
}

registerSingleton(ILanguageDetectionService, LanguageDetectionService, InstantiationType.Delayed);
