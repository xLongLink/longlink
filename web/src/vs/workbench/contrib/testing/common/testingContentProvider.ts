/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { removeAnsiEscapeCodes } from '@vswork/core/common/strings.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ILanguageSelection, ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';

import { IWorkbenchContribution } from '@/vs/workbench/common/contributions.js';
import { parseTestUri, TEST_DATA_SCHEME, TestUriType } from '@/vs/workbench/contrib/testing/common/testingUri.js';
import { ITestResultService } from '@/vs/workbench/contrib/testing/common/testResultService.js';
import { TestMessageType } from '@/vs/workbench/contrib/testing/common/testTypes.js';

/**
 * A content provider that returns various outputs for tests. This is used
 * in the inline peek view.
 */
export class TestingContentProvider implements IWorkbenchContribution, ITextModelContentProvider {
    public static readonly ID = 'workbench.contrib.testing.contentProvider';

    constructor(
        @ITextModelService textModelResolverService: ITextModelService,
        @ILanguageService private readonly languageService: ILanguageService,
        @IModelService private readonly modelService: IModelService,
        @ITestResultService private readonly resultService: ITestResultService
    ) {
        textModelResolverService.registerTextModelContentProvider(TEST_DATA_SCHEME, this);
    }

    /**
     * @inheritdoc
     */
    public provideTextContent(resource: URI): Promise<ITextModel | null> {
        const existing = this.modelService.getModel(resource);
        if (existing && !existing.isDisposed()) {
            return Promise.resolve(existing);
        }

        const parsed = parseTestUri(resource);
        if (!parsed) {
            return Promise.resolve(null);
        }

        const result = this.resultService.getResult(parsed.resultId);
        if (!result) {
            return Promise.resolve(null);
        }

        if (parsed.type === TestUriType.TaskOutput) {
            const task = result.tasks[parsed.taskIndex];
            const model = this.modelService.createModel('', null, resource, false);
            const append = (text: string) =>
                model.applyEdits([
                    {
                        range: { startColumn: 1, endColumn: 1, startLineNumber: Infinity, endLineNumber: Infinity },
                        text
                    }
                ]);

            const init = VSBuffer.concat(task.output.buffers, task.output.length).toString();
            append(removeAnsiEscapeCodes(init));

            let hadContent = init.length > 0;
            const dispose = new DisposableStore();
            dispose.add(
                task.output.onDidWriteData((d) => {
                    hadContent ||= d.byteLength > 0;
                    append(removeAnsiEscapeCodes(d.toString()));
                })
            );
            task.output.endPromise
                .then(() => {
                    if (dispose.isDisposed) {
                        return;
                    }
                    if (!hadContent) {
                        append(localize('runNoOutout', 'The test run did not record any output.'));
                        dispose.dispose();
                    }
                })
                .catch(onUnexpectedError);
            dispose.add(model.onWillDispose(() => dispose.dispose()));

            return Promise.resolve(model);
        }

        const test = result?.getStateById(parsed.testExtId);
        if (!test) {
            return Promise.resolve(null);
        }

        let text: string | undefined;
        let language: ILanguageSelection | null = null;
        switch (parsed.type) {
            case TestUriType.ResultActualOutput: {
                const message = test.tasks[parsed.taskIndex].messages[parsed.messageIndex];
                if (message?.type === TestMessageType.Error) {
                    text = message.actual;
                }
                break;
            }
            case TestUriType.TestOutput: {
                text = '';
                const output = result.tasks[parsed.taskIndex].output;
                for (const message of test.tasks[parsed.taskIndex].messages) {
                    if (message.type === TestMessageType.Output) {
                        text += removeAnsiEscapeCodes(output.getRange(message.offset, message.length).toString());
                    }
                }
                break;
            }
            case TestUriType.ResultExpectedOutput: {
                const message = test.tasks[parsed.taskIndex].messages[parsed.messageIndex];
                if (message?.type === TestMessageType.Error) {
                    text = message.expected;
                }
                break;
            }
            case TestUriType.ResultMessage: {
                const message = test.tasks[parsed.taskIndex].messages[parsed.messageIndex];
                if (!message) {
                    break;
                }

                if (message.type === TestMessageType.Output) {
                    const content = result.tasks[parsed.taskIndex].output.getRange(message.offset, message.length);
                    text = removeAnsiEscapeCodes(content.toString());
                } else if (typeof message.message === 'string') {
                    text = removeAnsiEscapeCodes(message.message);
                } else {
                    text = message.message.value;
                    language = this.languageService.createById('markdown');
                }
            }
        }

        if (text === undefined) {
            return Promise.resolve(null);
        }

        return Promise.resolve(this.modelService.createModel(text, language, resource, false));
    }
}
