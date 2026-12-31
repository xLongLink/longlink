/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import { Comment, CommentReaction, CommentThread } from '@vswork/editor/common/languages.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryServiceShape } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { CommentService, ICommentController } from '../../../../../../src/vs/workbench/contrib/comments/browser/commentService.js';
import { COMMENTS_THREAD_EXPERIMENTAL_STYLE_SETTING } from '../../../../../../src/vs/workbench/contrib/comments/common/commentsConfiguration.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('CommentService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createService(options?: { reaction?: Promise<void>; threadStyle?: string }) {
        const events: { eventName: string | undefined; data: unknown }[] = [];
        const disposables = store.add(new DisposableStore());
        const instantiationService = workbenchInstantiationService({}, disposables);
        instantiationService.stub(
            IConfigurationService,
            new TestConfigurationService({
                [COMMENTS_THREAD_EXPERIMENTAL_STYLE_SETTING]: options?.threadStyle ?? 'floating'
            })
        );
        instantiationService.stub(
            ITelemetryService,
            new (class extends NullTelemetryServiceShape {
                override publicLog2(eventName?: string, data?: object) {
                    events.push({ eventName, data });
                }
            })()
        );
        const service = disposables.add(instantiationService.createInstance(CommentService));
        service.registerCommentController(
            'review-github.vscode-pull-request-github',
            new (class extends mock<ICommentController>() {
                override readonly id = 'github-review-private-owner-private-repository-123';
                override readonly extensionId = 'github.vscode-pull-request-github';
                override toggleReaction() {
                    return options?.reaction ?? Promise.resolve();
                }
            })()
        );
        service.registerCommentController(
            'agentFeedback',
            new (class extends mock<ICommentController>() {
                override readonly id = 'agentFeedback';
            })()
        );
        return { service, events };
    }

    test('logs a comment action with the thread style and extension but not the controller id', () => {
        const { service, events } = createService();
        service.logCommentAction('review-github.vscode-pull-request-github', 'submit', 2);
        service.logCommentAction('agentFeedback', 'startThread', 0);

        assert.deepStrictEqual(events, [
            {
                eventName: 'comments/action',
                data: {
                    action: 'submit',
                    threadStyle: 'floating',
                    commentCount: 2,
                    extensionId: 'github.vscode-pull-request-github'
                }
            },
            {
                eventName: 'comments/action',
                data: { action: 'startThread', threadStyle: 'floating', commentCount: 0, extensionId: '' }
            }
        ]);
    });

    test('logs a setting value that is not a thread style as the inline style, which threads are then shown in', () => {
        const { service, events } = createService({ threadStyle: 'notAStyle' });
        service.logCommentAction('agentFeedback', 'submit', 1);

        assert.deepStrictEqual(
            events.map((event) => event.data),
            [{ action: 'submit', threadStyle: 'inline', commentCount: 1, extensionId: '' }]
        );
    });

    test('logs a reaction once the controller has toggled it', async () => {
        const reaction = new DeferredPromise<void>();
        const { service, events } = createService({ reaction: reaction.p });
        const thread = new (class extends mock<CommentThread<IRange>>() {
            override readonly comments: Comment[] = [{ body: 'A comment', uniqueIdInThread: 1, userName: 'Reviewer' }];
        })();
        const toggled = service.toggleReaction(
            'review-github.vscode-pull-request-github',
            URI.file('/file.ts'),
            thread,
            thread.comments[0],
            new (class extends mock<CommentReaction>() {})()
        );
        await timeout(0);
        const whileToggling = events.map((event) => event.data);
        void reaction.complete();
        await toggled;

        assert.deepStrictEqual(
            { whileToggling, afterwards: events.map((event) => event.data) },
            {
                whileToggling: [],
                afterwards: [
                    {
                        action: 'react',
                        threadStyle: 'floating',
                        commentCount: 1,
                        extensionId: 'github.vscode-pull-request-github'
                    }
                ]
            }
        );
    });
});
