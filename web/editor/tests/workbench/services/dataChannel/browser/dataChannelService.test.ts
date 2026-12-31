/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { linkPresentationProviderKinds } from '../../../../../../src/vs/workbench/services/dataChannel/browser/dataChannelService.js';

suite('DataChannelService', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('link presentation contribution supports chat kind', () => {
        assert.ok(linkPresentationProviderKinds.includes('chat'));
    });
});
