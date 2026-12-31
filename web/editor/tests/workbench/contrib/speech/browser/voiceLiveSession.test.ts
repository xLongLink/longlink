/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';

import { SpeechService } from '../../../../../../src/vs/workbench/contrib/speech/browser/speechService.js';
import { IExtensionService } from '../../../../../../src/vs/workbench/services/extensions/common/extensions.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';

suite('Voice live session bridge', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('enforces extension identity, cancellation and provider unregistration', async () => {
        const instantiationService = workbenchInstantiationService(undefined, store);
        const extensionService = new (class extends mock<IExtensionService>() {
            activation: Promise<void> | undefined;
            override async activateByEvent(): Promise<void> {
                await this.activation;
            }
        })();
        instantiationService.stub(IExtensionService, extensionService);
        const service = store.add(instantiationService.createInstance(SpeechService));
        const extension = new ExtensionIdentifier('GitHub.Copilot');
        const source = store.add(new CancellationTokenSource());
        const offers: (string | undefined)[] = [];
        const registration = store.add(
            service.registerVoiceLiveSessionProvider('live', {
                metadata: { extension, displayName: 'Copilot' },
                createVoiceLiveSession: (sdp, token) =>
                    asPromise(() => {
                        assert.strictEqual(token, source.token);
                        offers.push(sdp);
                        return { available: true, session: { sessionId: 'live-1', sdp: 'answer' } };
                    })
            })
        );

        const rejected = await service.createVoiceLiveSession(
            'live',
            new ExtensionIdentifier('untrusted.extension'),
            'offer',
            source.token
        );
        const accepted = await service.createVoiceLiveSession(
            'live',
            new ExtensionIdentifier('github.copilot'),
            'offer\r\n',
            source.token
        );

        const activation = new DeferredPromise<void>();
        extensionService.activation = activation.p;
        const cancelled = service.createVoiceLiveSession('live', extension, 'late offer', source.token);
        source.cancel();
        void activation.complete();
        const cancelledResult = await cancelled;
        registration.dispose();
        const unregistered = await service.createVoiceLiveSession('live', extension, 'offer', CancellationToken.None);

        assert.deepStrictEqual(
            { rejected, accepted, cancelledResult, unregistered, offers },
            {
                rejected: undefined,
                accepted: { available: true, session: { sessionId: 'live-1', sdp: 'answer' } },
                cancelledResult: undefined,
                unregistered: undefined,
                offers: ['offer\r\n']
            }
        );
    });
});
