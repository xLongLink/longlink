/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { ensureNoDisposablesAreLeakedInTestSuite } from '@web/tests/editor/core/common/utils.js';

import { escapeModelIdForTelemetry, normalizeModelRouterTelemetryId } from '@/platform/telemetry/common/telemetry.js';

suite('TelemetryUtils', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    suite('model ids', () => {
        test('model routers report as modelRouter, since their names are written by users', () => {
            assert.deepStrictEqual(
                [
                    normalizeModelRouterTelemetryId('model-router:secret'),
                    normalizeModelRouterTelemetryId('copilotcli:model-router:secret'),
                    normalizeModelRouterTelemetryId('claude-opus-5'),
                    normalizeModelRouterTelemetryId(undefined),
                    escapeModelIdForTelemetry('copilot/model-router:secret'),
                    escapeModelIdForTelemetry('azure/gpt-5')
                ],
                ['modelRouter', 'modelRouter', 'claude-opus-5', undefined, 'modelRouter', 'azure|gpt-5']
            );
        });
    });
});
