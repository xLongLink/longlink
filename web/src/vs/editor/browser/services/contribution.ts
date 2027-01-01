/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';

import { IEditorWorkerService } from '@/vs/editor/common/services/editorWorker.js';
import { EditorContributionInstantiation, registerEditorContribution } from '@/vs/editor/browser/editorExtensions.js';
import { EditorWorkerService } from '@/vs/editor/browser/services/editorWorkerService.js';
import { MarkerDecorationsContribution } from '@/vs/editor/browser/services/markerDecorations.js';

/* registers link detection and word based suggestions for any document */
registerSingleton(IEditorWorkerService, EditorWorkerService, InstantiationType.Eager);

// eager because it instantiates IMarkerDecorationsService which is responsible for rendering squiggles
registerEditorContribution(
    MarkerDecorationsContribution.ID,
    MarkerDecorationsContribution,
    EditorContributionInstantiation.Eager
);
