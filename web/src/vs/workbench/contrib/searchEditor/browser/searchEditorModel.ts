/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '@vswork/core/common/event.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { createTextBufferFactoryFromStream } from '@vswork/editor/common/model/textModel.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { SEARCH_RESULT_LANGUAGE_ID } from '@/vs/workbench/services/search/common/search.js';
import { IWorkingCopyBackupService } from '@/vs/workbench/services/workingCopy/common/workingCopyBackup.js';
import { SearchConfiguration, SearchEditorWorkingCopyTypeId } from '@/vs/workbench/contrib/searchEditor/browser/constants.js';
import { parseSavedSearchEditor, parseSerializedSearchEditor } from '@/vs/workbench/contrib/searchEditor/browser/searchEditorSerialization.js';

export type SearchEditorData = { resultsModel: ITextModel; configurationModel: SearchConfigurationModel };

interface ISearchEditorModelReference {
    resolve(): Promise<SearchEditorData>;
}

export class SearchConfigurationModel {
    private _onConfigDidUpdate = new Emitter<SearchConfiguration>();
    public readonly onConfigDidUpdate = this._onConfigDidUpdate.event;

    constructor(public config: Readonly<SearchConfiguration>) {}
    updateConfig(config: SearchConfiguration) {
        this.config = config;
        this._onConfigDidUpdate.fire(config);
    }
}

export class SearchEditorModel {
    private readonly modelReference: ISearchEditorModelReference;

    constructor(private readonly resource: URI) {
        this.modelReference = assertReturnsDefined(searchEditorModelFactory.models.get(this.resource));
    }

    async resolve(): Promise<SearchEditorData> {
        return this.modelReference.resolve();
    }

    dispose(): void {
        if (searchEditorModelFactory.models.get(this.resource) === this.modelReference) {
            searchEditorModelFactory.models.delete(this.resource);
        }
    }
}

class SearchEditorModelFactory {
    models = new ResourceMap<ISearchEditorModelReference>();

    constructor() {}

    initializeModelFromExistingModel(accessor: ServicesAccessor, resource: URI, config: SearchConfiguration) {
        if (this.models.has(resource)) {
            throw Error('Unable to contruct model for resource that already exists');
        }

        const languageService = accessor.get(ILanguageService);
        const modelService = accessor.get(IModelService);
        const instantiationService = accessor.get(IInstantiationService);
        const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);

        let ongoingResolve: Promise<SearchEditorData> | undefined;

        this.models.set(resource, {
            resolve: () => {
                if (!ongoingResolve) {
                    ongoingResolve = (async () => {
                        const backup = await this.tryFetchModelFromBackupService(
                            resource,
                            languageService,
                            modelService,
                            workingCopyBackupService,
                            instantiationService
                        );
                        if (backup) {
                            return backup;
                        }

                        return Promise.resolve({
                            resultsModel:
                                modelService.getModel(resource) ??
                                modelService.createModel(
                                    '',
                                    languageService.createById(SEARCH_RESULT_LANGUAGE_ID),
                                    resource
                                ),
                            configurationModel: new SearchConfigurationModel(config)
                        });
                    })();
                }
                return ongoingResolve;
            }
        });
    }

    initializeModelFromRawData(
        accessor: ServicesAccessor,
        resource: URI,
        config: SearchConfiguration,
        contents: string | undefined
    ) {
        if (this.models.has(resource)) {
            throw Error('Unable to contruct model for resource that already exists');
        }

        const languageService = accessor.get(ILanguageService);
        const modelService = accessor.get(IModelService);
        const instantiationService = accessor.get(IInstantiationService);
        const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);

        let ongoingResolve: Promise<SearchEditorData> | undefined;

        this.models.set(resource, {
            resolve: () => {
                if (!ongoingResolve) {
                    ongoingResolve = (async () => {
                        const backup = await this.tryFetchModelFromBackupService(
                            resource,
                            languageService,
                            modelService,
                            workingCopyBackupService,
                            instantiationService
                        );
                        if (backup) {
                            return backup;
                        }

                        return Promise.resolve({
                            resultsModel: modelService.createModel(
                                contents ?? '',
                                languageService.createById(SEARCH_RESULT_LANGUAGE_ID),
                                resource
                            ),
                            configurationModel: new SearchConfigurationModel(config)
                        });
                    })();
                }
                return ongoingResolve;
            }
        });
    }

    initializeModelFromExistingFile(accessor: ServicesAccessor, resource: URI, existingFile: URI) {
        if (this.models.has(resource)) {
            throw Error('Unable to contruct model for resource that already exists');
        }

        const languageService = accessor.get(ILanguageService);
        const modelService = accessor.get(IModelService);
        const instantiationService = accessor.get(IInstantiationService);
        const workingCopyBackupService = accessor.get(IWorkingCopyBackupService);

        let ongoingResolve: Promise<SearchEditorData> | undefined;

        this.models.set(resource, {
            resolve: async () => {
                if (!ongoingResolve) {
                    ongoingResolve = (async () => {
                        const backup = await this.tryFetchModelFromBackupService(
                            resource,
                            languageService,
                            modelService,
                            workingCopyBackupService,
                            instantiationService
                        );
                        if (backup) {
                            return backup;
                        }

                        const { text, config } = await instantiationService.invokeFunction(
                            parseSavedSearchEditor,
                            existingFile
                        );
                        return {
                            resultsModel: modelService.createModel(
                                text ?? '',
                                languageService.createById(SEARCH_RESULT_LANGUAGE_ID),
                                resource
                            ),
                            configurationModel: new SearchConfigurationModel(config)
                        };
                    })();
                }
                return ongoingResolve;
            }
        });
    }

    private async tryFetchModelFromBackupService(
        resource: URI,
        languageService: ILanguageService,
        modelService: IModelService,
        workingCopyBackupService: IWorkingCopyBackupService,
        _instantiationService: IInstantiationService
    ): Promise<SearchEditorData | undefined> {
        const backup = await workingCopyBackupService.resolve({ resource, typeId: SearchEditorWorkingCopyTypeId });

        let model = modelService.getModel(resource);
        if (!model && backup) {
            const factory = await createTextBufferFactoryFromStream(backup.value);

            model = modelService.createModel(factory, languageService.createById(SEARCH_RESULT_LANGUAGE_ID), resource);
        }

        if (model) {
            const existingFile = model.getValue();
            const { text, config } = parseSerializedSearchEditor(existingFile);
            modelService.destroyModel(resource);
            return {
                resultsModel: modelService.createModel(
                    text ?? '',
                    languageService.createById(SEARCH_RESULT_LANGUAGE_ID),
                    resource
                ),
                configurationModel: new SearchConfigurationModel(config)
            };
        } else {
            return undefined;
        }
    }
}

export const searchEditorModelFactory = new SearchEditorModelFactory();
