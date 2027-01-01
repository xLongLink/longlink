/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Queue } from '@vswork/core/common/async.js';
import * as json from '@vswork/core/common/json.js';
import { setProperty } from '@vswork/core/common/jsonEdit.js';
import { Edit } from '@vswork/core/common/jsonFormatter.js';
import { IDisposable, IReference } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { EditOperation } from '@vswork/editor/common/core/editOperation.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IFilesConfigurationService } from '@/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import { ITextFileService } from '@/vs/workbench/services/textfile/common/textfiles.js';
import { IJSONEditingService, IJSONValue, JSONEditingError, JSONEditingErrorCode } from '@/vs/workbench/services/configuration/common/jsonEditing.js';

export class JSONEditingService implements IJSONEditingService {
    public _serviceBrand: undefined;

    private queue: Queue<void>;

    constructor(
        @IFileService private readonly fileService: IFileService,
        @ITextModelService
        private readonly textModelResolverService: ITextModelService,
        @ITextFileService private readonly textFileService: ITextFileService,
        @IFilesConfigurationService
        private readonly filesConfigurationService: IFilesConfigurationService
    ) {
        this.queue = new Queue<void>();
    }

    write(resource: URI, values: IJSONValue[]): Promise<void> {
        return Promise.resolve(this.queue.queue(() => this.doWriteConfiguration(resource, values))); // queue up writes to prevent race conditions
    }

    private async doWriteConfiguration(resource: URI, values: IJSONValue[]): Promise<void> {
        const reference = await this.resolveAndValidate(resource, true);
        try {
            await this.writeToBuffer(reference.object.textEditorModel, values);
        } finally {
            reference.dispose();
        }
    }

    private async writeToBuffer(model: ITextModel, values: IJSONValue[]): Promise<URI | undefined> {
        let disposable: IDisposable | undefined;
        try {
            // Optimization: we apply edits to a text model and save it
            // right after. Use the files config service to signal this
            // to the workbench to optimise the UI during this operation.
            // For example, avoids to briefly show dirty indicators.
            disposable = this.filesConfigurationService.enableAutoSaveAfterShortDelay(model.uri);

            let hasEdits: boolean = false;
            for (const value of values) {
                const edit = this.getEdits(model, value)[0];
                hasEdits = (!!edit && this.applyEditsToBuffer(edit, model)) || hasEdits;
            }
            if (hasEdits) {
                return this.textFileService.save(model.uri);
            }
        } finally {
            disposable?.dispose();
        }

        return undefined;
    }

    private applyEditsToBuffer(edit: Edit, model: ITextModel): boolean {
        const startPosition = model.getPositionAt(edit.offset);
        const endPosition = model.getPositionAt(edit.offset + edit.length);
        const range = new Range(
            startPosition.lineNumber,
            startPosition.column,
            endPosition.lineNumber,
            endPosition.column
        );
        const currentText = model.getValueInRange(range);
        if (edit.content !== currentText) {
            const editOperation = currentText
                ? EditOperation.replace(range, edit.content)
                : EditOperation.insert(startPosition, edit.content);
            model.pushEditOperations(
                [
                    new Selection(
                        startPosition.lineNumber,
                        startPosition.column,
                        startPosition.lineNumber,
                        startPosition.column
                    )
                ],
                [editOperation],
                () => []
            );
            return true;
        }
        return false;
    }

    private getEdits(model: ITextModel, configurationValue: IJSONValue): Edit[] {
        const { tabSize, insertSpaces } = model.getOptions();
        const eol = model.getEOL();
        const { path, value } = configurationValue;

        // With empty path the entire file is being replaced, so we just use JSON.stringify
        if (!path.length) {
            const content = JSON.stringify(value, null, insertSpaces ? ' '.repeat(tabSize) : '\t');
            return [{ content, length: content.length, offset: 0 }];
        }

        return setProperty(model.getValue(), path, value, { tabSize, insertSpaces, eol });
    }

    private async resolveModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
        const exists = await this.fileService.exists(resource);
        if (!exists) {
            await this.textFileService.write(resource, '{}', { encoding: 'utf8' });
        }
        return this.textModelResolverService.createModelReference(resource);
    }

    private hasParseErrors(model: ITextModel): boolean {
        const parseErrors: json.ParseError[] = [];
        json.parse(model.getValue(), parseErrors, { allowTrailingComma: true, allowEmptyContent: true });
        return parseErrors.length > 0;
    }

    private async resolveAndValidate(
        resource: URI,
        _checkDirty: boolean
    ): Promise<IReference<IResolvedTextEditorModel>> {
        const reference = await this.resolveModelReference(resource);

        const model = reference.object.textEditorModel;

        if (this.hasParseErrors(model)) {
            reference.dispose();
            return this.reject<IReference<IResolvedTextEditorModel>>(JSONEditingErrorCode.ERROR_INVALID_FILE);
        }

        return reference;
    }

    private reject<T>(code: JSONEditingErrorCode): Promise<T> {
        const message = this.toErrorMessage(code);
        return Promise.reject(new JSONEditingError(message, code));
    }

    private toErrorMessage(error: JSONEditingErrorCode): string {
        switch (error) {
            // User issues
            case JSONEditingErrorCode.ERROR_INVALID_FILE: {
                return nls.localize(
                    'errorInvalidFile',
                    'Unable to write into the file. Please open the file to correct errors/warnings in the file and try again.'
                );
            }
        }
    }
}

registerSingleton(IJSONEditingService, JSONEditingService, InstantiationType.Delayed);
